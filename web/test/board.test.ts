import { beforeEach, expect, test, vi } from "vitest";
import { callsTo, el, message, messageIs, openPage, resetServer, server, signIn } from "./fakeSupabase";

const JOBS = "GET /rest/v1/jobs";
const OUT_OF_DATE = "Could not refresh. This page may be out of date.";
const worker = { id: 1, name: "Test Worker", active: true };
const inactive = { id: 2, name: "Other Worker", active: false };
const job = {
  id: 1, job_card: "JC-2026-001", tracking_code: "a1b2c3d4e5f6", plate_number: "ABC-1234", current_status: "Waiting for engine parts",
  current_stage: "Repair", worker_id: 1 as number | null, updated_at: "2026-12-26T07:00:00.123456+00:00",
};
const secondJob = { ...job, id: 2, job_card: "JC-2026-002", tracking_code: "b1b2c3d4e5f6", plate_number: "XYZ-5678", worker_id: null };

const headings = () => [...document.querySelectorAll("#columns h2")].map((heading) => heading.textContent);
const cards = () => [...document.querySelectorAll<HTMLElement>("#columns li:not([hidden])")];
const plates = () => cards().map((card) => card.querySelector(".plate")!.textContent);
const text = (selector: string, card = cards()[0]) => card.querySelector(selector)!.textContent;
const button = (name: string, parent: ParentNode = document) =>
  [...parent.querySelectorAll("button")].find((item) => item.textContent === name)!;
const boardShown = () => vi.waitFor(() => expect(el("board").hidden).toBe(false));
// Everything on the page, with what is typed in each field.
const everything = () => document.body.innerHTML + [...document.querySelectorAll("input")].map((input) => input.value).join();
const pause = () => new Promise((resolve) => setTimeout(resolve, 30));

async function openBoard(...jobs: unknown[]) {
  server.answers[JOBS] = { body: jobs };
  await openPage();
  await boardShown();
}
function type(id: string, value: string) {
  el(id).value = value;
  el(id).dispatchEvent(new Event("input", { bubbles: true }));
}
function comeBack() {
  document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
}

beforeEach(() => {
  resetServer();
  signIn();
  server.answers["GET /rest/v1/workers"] = { body: [inactive, worker] };
});

test("shows a column for each stage, except Collected", async () => {
  await openBoard({ ...job, id: 3, current_stage: "Intake" }, job, secondJob);
  expect(headings()).toEqual(["Intake (1)", "Diagnostics (0)", "Repair (2)", "Ready (0)"]);
  expect(document.querySelector("nav [aria-current=page]")!.textContent).toBe("Board");
  expect(message()).toBe("");
});

test("asks for open jobs only, oldest first", async () => {
  await openBoard(job);
  expect(callsTo(JOBS)[0].query).toContain("current_stage=neq.Collected");
  expect(callsTo(JOBS)[0].query).toContain("order=created_at.asc");
});

test("a card shows the plate, job card, status and worker", async () => {
  await openBoard(job, secondJob);
  expect([".plate", ".job-card", ".status", ".worker"].map((part) => text(part)))
    .toEqual(["ABC-1234", "JC-2026-001", "Waiting for engine parts", "Test Worker"]);
  expect(text(".worker", cards()[1])).toBe("Not assigned yet");
});

test("shows typed text as text, not as HTML", async () => {
  const html = "<img src=x onerror=alert(1)>";
  server.answers["GET /rest/v1/workers"] = { body: [{ ...worker, name: html }] };
  await openBoard({ ...job, plate_number: html, current_status: html });
  for (const part of [".plate", ".status", ".worker"]) expect(text(part)).toBe(html);
  expect(document.querySelector("img")).toBeNull();
});

test("says so when the shop is empty", async () => {
  await openBoard();
  expect(el("no-jobs").hidden).toBe(false);
  expect(el("no-jobs").textContent).toBe("No open jobs.");
});

test("finds a car by plate or job card, without asking the database", async () => {
  await openBoard(job, secondJob);
  const calls = server.calls.length;
  type("find", "abc1234");
  expect(plates()).toEqual(["ABC-1234"]);
  expect(headings()[2]).toBe("Repair (1)");
  type("find", "2026-002");
  expect(plates()).toEqual(["XYZ-5678"]);
  type("find", "nothing");
  expect(el("no-jobs").textContent).toBe("No open job matches.");
  type("find", " - ");
  expect(plates()).toEqual(["ABC-1234", "XYZ-5678"]);
  expect(el("no-jobs").hidden).toBe(true);
  expect(server.calls).toHaveLength(calls);
});

test("adds a car", async () => {
  await openBoard();
  server.answers[JOBS] = { body: [job] };
  type("new-plate", " ABC-1234 ");
  button("Add car").click();
  await messageIs("Car added.");
  expect(callsTo("POST /rest/v1/jobs")[0].body)
    .toEqual({ plate_number: "ABC-1234", current_status: "Vehicle received", worker_id: null });
  expect(el("new-plate").value).toBe("");
  await vi.waitFor(() => expect(plates()).toEqual(["ABC-1234"]));
  expect(message()).toBe("Car added.");
});

test("adds a car with a status and a worker", async () => {
  await openBoard();
  type("new-plate", "ABC-1234");
  type("new-status", "Strange noise");
  el("new-worker").value = "1";
  button("Add car").click();
  await messageIs("Car added.");
  expect(callsTo("POST /rest/v1/jobs")[0].body)
    .toEqual({ plate_number: "ABC-1234", current_status: "Strange noise", worker_id: 1 });
});

test("refuses a car that is already here, shows it, and keeps what was typed", async () => {
  await openBoard();
  server.answers["POST /rest/v1/jobs"] = { status: 409, body: { code: "23505", message: 'unique constraint "one_open_job_per_plate"' } };
  server.answers[JOBS] = { body: [job] };
  type("new-plate", "abc 1234");
  button("Add car").click();
  await messageIs("This car already has an open job.");
  await vi.waitFor(() => expect(plates()).toEqual(["ABC-1234"]));
  expect(message()).toBe("This car already has an open job.");
  expect(el("new-plate").value).toBe("abc 1234");
});

test("offers only active workers for a new job", async () => {
  await openBoard(job);
  expect([...el<HTMLSelectElement>("new-worker").options].map((option) => option.text)).toEqual(["Not assigned yet", "Test Worker"]);
});

test("a refresh keeps the worker that was chosen for a new job", async () => {
  await openBoard(job);
  el("new-worker").value = "1";
  server.answers[JOBS] = { body: [job, secondJob] };
  button("Refresh").click();
  await vi.waitFor(() => expect(plates()).toHaveLength(2));
  expect(el("new-worker").value).toBe("1");
});

test("copies the customer's link", async () => {
  const writeText = vi.fn(async () => {});
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  await openBoard(job);
  button("Copy link").click();
  await messageIs("Link copied. Send it to the customer.");
  expect(writeText).toHaveBeenCalledWith("http://localhost:3000/#a1b2c3d4e5f6");
  Reflect.deleteProperty(navigator, "clipboard");
});

test("shows the link when the browser blocks copying", async () => {
  await openBoard(job);
  button("Copy link").click();
  await messageIs("Copy this link and send it to the customer: http://localhost:3000/#a1b2c3d4e5f6");
});

test("a failed refresh keeps the board and says it may be old, until one works", async () => {
  await openBoard(job);
  server.answers[JOBS] = { status: 500, body: { message: "secret details" } };
  button("Refresh").click();
  await messageIs(OUT_OF_DATE);
  expect(plates()).toEqual(["ABC-1234"]);
  server.answers[JOBS] = { body: [secondJob] };
  comeBack();
  await messageIs("");
  expect(plates()).toEqual(["XYZ-5678"]);
});

test("a refresh without a connection keeps the board and says it may be old", async () => {
  await openBoard(job);
  server.offline = true;
  button("Refresh").click();
  await vi.waitFor(() => expect(message()).toBe(OUT_OF_DATE), { timeout: 15_000 });
  expect(plates()).toEqual(["ABC-1234"]);
}, 20_000);

test("coming back to the tab loads the view that is open again, and stays on it", async () => {
  await openBoard(job);
  button("Workers").click();
  await vi.waitFor(() => expect(el("workers").hidden).toBe(false));
  const loads = callsTo("GET /rest/v1/workers").length;
  comeBack();
  await vi.waitFor(() => expect(callsTo("GET /rest/v1/workers").length).toBeGreaterThan(loads));
  await pause();
  expect([el("board").hidden, el("workers").hidden]).toEqual([true, false]);
});

test("coming back to the tab when signed out asks for nothing", async () => {
  await openBoard(job);
  button("Sign out").click();
  await vi.waitFor(() => expect(localStorage).toHaveLength(0));
  await pause();
  const calls = server.calls.length;
  comeBack();
  await pause();
  expect(server.calls).toHaveLength(calls);
});

test("signing out leaves nothing about a car on the page", async () => {
  await openBoard(job);
  type("find", "ABC-1234");
  type("new-plate", "ABC-1234");
  button("Copy link").click();
  await vi.waitFor(() => expect(message()).toContain(job.tracking_code));
  expect(everything()).toContain("ABC-1234");
  button("Sign out").click();
  expect(everything()).not.toMatch(/ABC-1234|JC-2026|a1b2c3d4e5f6|Test Worker/);
  expect(el("board").hidden).toBe(true);
});

test("a late answer after signing out is not shown", async () => {
  await openBoard(job);
  let answer!: () => void;
  server.answers[JOBS] = () => new Promise((resolve) => { answer = () => resolve({ body: [job] }); });
  button("Refresh").click();
  await vi.waitFor(() => expect(answer).toBeDefined());
  button("Sign out").click();
  answer();
  await pause();
  expect(everything()).not.toContain("ABC-1234");
});

test("a late answer does not replace a newer one", async () => {
  await openBoard(job);
  let answer!: () => void;
  server.answers[JOBS] = () => new Promise((resolve) => { answer = () => resolve({ body: [job] }); });
  button("Refresh").click();
  await vi.waitFor(() => expect(answer).toBeDefined());
  server.answers[JOBS] = { body: [secondJob] };
  button("Refresh").click();
  await vi.waitFor(() => expect(plates()).toEqual(["XYZ-5678"]));
  answer();
  await pause();
  expect(plates()).toEqual(["XYZ-5678"]);
});

test("a removed manager is told so, and the cars go away", async () => {
  await openBoard(job);
  server.answers["POST /rest/v1/rpc/is_manager"] = { body: false };
  server.answers[JOBS] = { body: [] };
  button("Refresh").click();
  await messageIs("This account is not a manager. Ask the owner to add it.");
  expect(el("board").hidden).toBe(true);
  expect(everything()).not.toContain("ABC-1234");
});
