import { beforeEach, expect, test, vi } from "vitest";
import { callsTo, el, expireSession, message, messageIs, openPage, resetServer, server, signIn } from "./fakeSupabase";

const NOT_MANAGER = "This account is not a manager. Ask the owner to add it.";
const NO_CONNECTION = "Could not connect. Check your internet and try again.";
const FAILED = "Something went wrong. Try again.";
const TOKEN = "POST /auth/v1/token";

const formShown = () => vi.waitFor(() => expect([el("sign-in").hidden, el("portal").hidden]).toEqual([false, true]));
const portalShown = () => vi.waitFor(() => expect([el("sign-in").hidden, el("portal").hidden]).toEqual([true, false]));
const submitButton = () => el("sign-in").querySelector("button")!;

function submit() {
  el("email").value = "manager@example.com";
  el("password").value = "made-up password";
  submitButton().click();
}

beforeEach(resetServer);

test("shows nothing until it knows whether someone is signed in", async () => {
  await openPage();
  expect([el("sign-in").hidden, el("portal").hidden]).toEqual([true, true]);
  await formShown();
});

test("signs in", async () => {
  await openPage();
  await formShown();
  submit();
  await portalShown();
  expect(callsTo(TOKEN)[0].body).toMatchObject({ email: "manager@example.com", password: "made-up password" });
  await vi.waitFor(() => expect(el("password").value).toBe(""));
});

test("a saved sign-in opens the portal", async () => {
  signIn();
  await openPage();
  await portalShown();
  await messageIs("");
});

test("an account that is not a manager is told so, and can sign out", async () => {
  signIn();
  server.answers["POST /rest/v1/rpc/is_manager"] = { body: false };
  await openPage();
  await messageIs(NOT_MANAGER);
  el("sign-out").click();
  await formShown();
  expect(message()).toBe("");
});

test("Refresh lets someone in who was made a manager just now", async () => {
  signIn();
  server.answers["POST /rest/v1/rpc/is_manager"] = { body: false };
  await openPage();
  await messageIs(NOT_MANAGER);
  server.answers["POST /rest/v1/rpc/is_manager"] = { body: true };
  el("refresh").click();
  await messageIs("");
});

test.each([["online", false], ["offline", true]])("signs out %s", async (_name, offline) => {
  signIn();
  await openPage();
  await portalShown();
  server.offline = offline;
  el("sign-out").click();
  await formShown();
  await vi.waitFor(() => expect(localStorage).toHaveLength(0));
  expect(document.activeElement).toBe(el("email"));
});

test("signs out this browser only", async () => {
  signIn();
  await openPage();
  await portalShown();
  el("sign-out").click();
  await vi.waitFor(() => expect(callsTo("POST /auth/v1/logout")[0].query).toBe("?scope=local"));
});

test("signs out within two seconds when offline with an expired sign-in", async () => {
  signIn();
  await openPage();
  await portalShown();
  expireSession();
  server.offline = true;
  el("sign-out").click();
  await vi.waitFor(() => expect(localStorage).toHaveLength(0), { timeout: 2000 });
});

test("two taps sign in once", async () => {
  let answer!: () => void;
  const token = server.answers[TOKEN] as () => { body: unknown };
  server.answers[TOKEN] = () => new Promise((resolve) => { answer = () => resolve(token()); });
  await openPage();
  await formShown();
  submit();
  submit();
  await vi.waitFor(() => expect(callsTo(TOKEN)).toHaveLength(1));
  expect(submitButton().disabled).toBe(true);
  answer();
  await portalShown();
  expect(callsTo(TOKEN)).toHaveLength(1);
});

test.each([
  ["a wrong password", { status: 400, body: { error_code: "invalid_credentials", msg: "x" } }, "Email or password is incorrect."],
  ["too many attempts", { status: 429, body: { error_code: "over_request_rate_limit", msg: "x" } }, "Too many attempts. Wait a few minutes and try again."],
  ["a server error", { status: 500, body: { msg: "x" } }, FAILED],
  ["no connection", null, NO_CONNECTION],
])("explains %s", async (_name, answer, text) => {
  await openPage();
  await formShown();
  if (answer) server.answers[TOKEN] = answer;
  else server.offline = true;
  submit();
  await messageIs(text);
  expect(el("sign-in").hidden).toBe(false);
  expect(el("password").value).toBe("made-up password");
  await vi.waitFor(() => expect(submitButton().disabled).toBe(false));
});

test.each([
  ["no connection", 0, "", "TypeError: Failed to fetch", NO_CONNECTION],
  ["a car that is already here", 409, "23505", 'violates unique constraint "one_open_job_per_plate"', "This car already has an open job."],
  ["a worker who is already listed", 409, "23505", 'violates unique constraint "workers_name_key"', "This worker is already listed."],
  ["a part that is already listed", 409, "23505", 'violates unique constraint "parts_name_key"', "This part is already listed."],
  ["too little stock", 400, "23514", 'violates check constraint "enough_stock"', "There is not enough in stock."],
  ["a value the database refuses", 400, "23514", "violates check constraint", "Check what you typed. Something is empty, too long or not allowed."],
  ["no permission", 403, "42501", "permission denied", "This account cannot do that. Sign out, then sign in again."],
  ["an expired sign-in", 401, "PGRST303", "JWT expired", "This account cannot do that. Sign out, then sign in again."],
  ["anything else", 500, "XX000", "secret details", FAILED],
])("has a message for %s", async (_name, status, code, text, expected) => {
  const { problemFrom } = await import("../src/manage/db");
  expect(problemFrom({ status, error: { code, message: text } }).message).toBe(expected);
});
