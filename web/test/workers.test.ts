import { beforeEach, expect, test, vi } from "vitest";
import { callsTo, el, message, messageIs, openPage, resetServer, server, signIn } from "./fakeSupabase";

const LIST = "GET /rest/v1/workers";
const worker = { id: 1, name: "Test Worker", active: true };
const other = { id: 2, name: "Other Worker", active: false };

const rows = () => [...el("worker-list").children].map((row) => row.textContent!.replace(/\s+/g, " ").trim());
const addButton = () => el("add-worker").querySelector("button")!;
const rowButton = () => el("worker-list").querySelector("button")!;

async function openWorkers() {
  await openPage();
  await vi.waitFor(() => expect(el("portal").hidden).toBe(false));
  const loads = callsTo(LIST).length;
  document.querySelector<HTMLButtonElement>("nav [data-view=workers]")!.click();
  await vi.waitFor(() => expect(callsTo(LIST).length).toBeGreaterThan(loads));
  await vi.waitFor(() => expect(el("workers").hidden).toBe(false));
}

beforeEach(() => {
  resetServer();
  signIn();
  server.answers[LIST] = { body: [other, worker] };
});

test("lists the workers", async () => {
  await openWorkers();
  expect(rows()).toEqual(["Other Worker Not working here now Mark as active", "Test Worker Mark as inactive"]);
  expect(rowButton().getAttribute("aria-label")).toBe("Mark as active: Other Worker");
  expect(callsTo(LIST).at(-1)!.query).toContain("order=name.asc");
  expect(el("no-workers").hidden).toBe(true);
  expect(document.querySelector("nav [aria-current=page]")!.textContent).toBe("Workers");
});

test("says so when there are none yet", async () => {
  server.answers[LIST] = { body: [] };
  await openWorkers();
  expect(el("no-workers").hidden).toBe(false);
  expect(el("no-workers").textContent).toBe("No workers yet. Add the first one.");
});

test("shows a name as text, not as HTML", async () => {
  server.answers[LIST] = { body: [{ ...worker, name: "<img src=x onerror=alert(1)>" }] };
  await openWorkers();
  expect(rows()[0]).toContain("<img src=x onerror=alert(1)>");
  expect(document.querySelector("img")).toBeNull();
});

test("adds a worker", async () => {
  await openWorkers();
  const loads = callsTo(LIST).length;
  el("worker-name").value = " Test Worker ";
  addButton().click();
  await messageIs("Worker added.");
  expect(callsTo("POST /rest/v1/workers")[0].body).toEqual({ name: "Test Worker" });
  expect(el("worker-name").value).toBe("");
  await vi.waitFor(() => expect(callsTo(LIST).length).toBe(loads + 1));
});

test("says when a worker is already listed, and keeps the typed name", async () => {
  await openWorkers();
  server.answers["POST /rest/v1/workers"] = { status: 409, body: { code: "23505", message: 'unique constraint "workers_name_key"' } };
  el("worker-name").value = "Test Worker";
  addButton().click();
  await messageIs("This worker is already listed.");
  expect(el("worker-name").value).toBe("Test Worker");
});

test("marks a worker as inactive, and keeps the focus on the button", async () => {
  let active = true;
  server.answers[LIST] = () => ({ body: [{ ...worker, active }] });
  server.answers["PATCH /rest/v1/workers"] = ({ body }) => { active = body.active; return { status: 204 }; };
  await openWorkers();
  rowButton().focus();
  rowButton().click();
  await vi.waitFor(() => expect(rowButton().textContent).toBe("Mark as active"));
  const [{ query, body }] = callsTo("PATCH /rest/v1/workers");
  expect(query).toBe("?id=eq.1");
  expect(body).toEqual({ active: false });
  expect(document.activeElement).toBe(rowButton());
});

test("a removed manager who saves is told so, and the names go away", async () => {
  await openWorkers();
  server.answers["PATCH /rest/v1/workers"] = { status: 204 };
  server.answers["POST /rest/v1/rpc/is_manager"] = { body: false };
  rowButton().click();
  await messageIs("This account is not a manager. Ask the owner to add it.");
  expect(el("workers").hidden).toBe(true);
  expect(document.body.textContent).not.toContain("Test Worker");
});

test("signing out clears the names and what was typed", async () => {
  await openWorkers();
  el("worker-name").value = "Test Worker";
  el("sign-out").click();
  expect(el("worker-name").value).toBe("");
  expect(document.body.textContent).not.toContain("Test Worker");
});

test("explains a failed first load, and Refresh tries again", async () => {
  server.answers[LIST] = { status: 500, body: { message: "secret details" } };
  await openPage();
  await vi.waitFor(() => expect(el("portal").hidden).toBe(false));
  document.querySelector<HTMLButtonElement>("nav [data-view=workers]")!.click();
  await messageIs("Something went wrong. Try again.");
  expect(el("workers").hidden).toBe(true);
  server.answers[LIST] = { body: [worker] };
  el("refresh").click();
  await vi.waitFor(() => expect(el("workers").hidden).toBe(false));
  expect(message()).toBe("");
});
