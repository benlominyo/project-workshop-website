import { beforeEach, expect, test, vi } from "vitest";
import { button, callsTo, comeBack, el, message, messageIs, openPage, pause, resetServer, server, signIn, type } from "./fakeSupabase";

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
const boardShown = () => vi.waitFor(() => expect(el("board").hidden).toBe(false));
// Everything on the page, with what is typed in each field.
const everything = () => document.body.innerHTML + [...document.querySelectorAll("input")].map((input) => input.value).join();

async function openBoard(...jobs: unknown[]) {
  server.answers[JOBS] = { body: jobs };
  await openPage();
  await boardShown();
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

test("a failed refresh does not hide the message of a save", async () => {
  await openBoard();
  type("new-plate", "ABC-1234");
  server.answers["POST /rest/v1/jobs"] = () => {
    server.answers[JOBS] = { status: 500, body: { message: "secret details" } };
    return { status: 201 };
  };
  button("Add car").click();
  await messageIs(`Car added. ${OUT_OF_DATE}`);
  server.answers[JOBS] = { body: [job] };
  comeBack();
  await messageIs("Car added.");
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
  await pause();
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

const PATCH = "PATCH /rest/v1/jobs";
const CHANGED = "This job changed before you saved. Check it, then press Save again if your change is still needed.";
const field = (name: string, card = cards()[0]) => card.querySelector<HTMLInputElement>(`[name=${name}]`)!;
const details = (card = cards()[0]) => card.querySelector("details")!;
const columnOf = (card = cards()[0]) => card.closest("section")!.querySelector("h2")!.textContent;
const save = (card = cards()[0]) => button("Save", card).click();
const saved = () => vi.waitFor(() => expect(callsTo(PATCH)).toHaveLength(1));

// A small database with one row: a save only works with the newest updated_at.
function databaseWith(row: typeof job) {
  let version = 100;
  const change = (changes: object) => { row = { ...row, ...changes, updated_at: `2026-12-26T08:00:00.000${++version}+00:00` }; };
  server.answers[JOBS] = ({ query }) => ({ body: query.includes("neq.Collected") && row.current_stage === "Collected" ? [] : [row] });
  server.answers[PATCH] = ({ query, body }) => {
    if (!query.includes(`updated_at=eq.${row.updated_at}`)) return { body: [] };
    change(body);
    return { body: [row] };
  };
  return change;
}
async function openCard(row = job) {
  const change = databaseWith(row);
  await openPage();
  await boardShown();
  details().open = true;
  return change;
}

test("moves a car to another stage", async () => {
  await openCard({ ...job, current_stage: "Intake" });
  field("stage").value = "Repair";
  save();
  await messageIs("Saved.");
  const [{ query, body }] = callsTo(PATCH);
  expect(query).toContain("id=eq.1");
  expect(query).toContain("updated_at=eq.2026-12-26T07:00:00.123456+00:00");
  expect(body).toEqual({ current_stage: "Repair" });
  expect(columnOf()).toBe("Repair (1)");
  expect(details().open).toBe(false);
  expect(document.activeElement).toBe(cards()[0].querySelector("summary"));
});

test("assigns a worker", async () => {
  await openCard({ ...job, worker_id: null });
  field("worker").value = "1";
  save();
  await messageIs("Saved.");
  expect(callsTo(PATCH)[0].body).toEqual({ worker_id: 1 });
  expect(text(".worker")).toBe("Test Worker");
});

test("takes the worker off a job", async () => {
  await openCard();
  field("worker").value = "";
  save();
  await messageIs("Saved.");
  expect(callsTo(PATCH)[0].body).toEqual({ worker_id: null });
  expect(text(".worker")).toBe("Not assigned yet");
});

test.each([["inactive", 2, "Other Worker"], ["not in the list yet", 9, "Press Refresh to see the name"]])(
  "keeps a worker who is %s on the job", async (_name, id, name) => {
    await openCard({ ...job, worker_id: id });
    expect(field("worker").value).toBe(String(id));
    expect((field("worker") as unknown as HTMLSelectElement).selectedOptions[0].text).toBe(name);
    field("status").value = "Parts arrived";
    save();
    await messageIs("Saved.");
    expect(callsTo(PATCH)[0].body).toEqual({ current_status: "Parts arrived" });
  });

test("fixes a mistyped plate", async () => {
  await openCard({ ...job, plate_number: "ABC-1243" });
  field("plate").value = " ABC-1234 ";
  save();
  await messageIs("Saved.");
  expect(callsTo(PATCH)[0].body).toEqual({ plate_number: "ABC-1234" });
  expect(text(".plate")).toBe("ABC-1234");
});

test("saving without a change asks for nothing and closes the form", async () => {
  await openCard();
  const calls = server.calls.length;
  save();
  await vi.waitFor(() => expect(details().open).toBe(false));
  expect(server.calls).toHaveLength(calls);
});

test("says when someone else changed the job first, and keeps what was typed", async () => {
  const someoneElse = await openCard();
  field("stage").value = "Ready";
  someoneElse({ current_status: "Parts arrived" });
  save();
  await messageIs(CHANGED);
  await pause();
  expect(message()).toBe(CHANGED);
  expect(text(".status")).toBe("Parts arrived");
  expect(details().open).toBe(true);
  expect(field("stage").value).toBe("Ready");
});

test("saving again after that keeps the other manager's change", async () => {
  const someoneElse = await openCard();
  field("stage").value = "Ready";
  someoneElse({ current_status: "Parts arrived", worker_id: null });
  save();
  await messageIs(CHANGED);
  save();
  await messageIs("Saved.");
  expect(callsTo(PATCH)[1].body).toEqual({ current_stage: "Ready" });
  expect(callsTo(PATCH)[1].query).toContain("updated_at=eq.2026-12-26T08:00:00.000101+00:00");
  expect([text(".status"), text(".worker"), columnOf()]).toEqual(["Parts arrived", "Not assigned yet", "Ready (1)"]);
});

test("says when someone else marked the car as collected first", async () => {
  const someoneElse = await openCard();
  field("status").value = "Parts arrived";
  someoneElse({ current_stage: "Collected" });
  save();
  await messageIs(CHANGED.replace("changed", "was collected"));
  expect(field("status").value).toBe("Parts arrived");
  expect(field("stage").value).toBe("Collected");
});

test("says when the owner deleted the job", async () => {
  await openCard();
  field("status").value = "Parts arrived";
  server.answers[PATCH] = server.answers[JOBS] = { body: [] };
  save();
  await messageIs("This job is no longer on the board.");
  await vi.waitFor(() => expect(cards()).toEqual([]));
});

test("a refresh keeps an open form as it is, and updates the other cards", async () => {
  await openBoard(job, secondJob);
  details().open = true;
  field("status").value = "Typing";
  field("status").focus();
  const typing = field("status");
  server.answers[JOBS] = { body: [{ ...job, current_status: "New" }, { ...secondJob, current_status: "New" }] };
  comeBack();
  await vi.waitFor(() => expect(text(".status", cards()[1])).toBe("New"));
  expect(plates()).toEqual(["ABC-1234", "XYZ-5678"]);
  expect(field("status")).toBe(typing);
  expect(typing.value).toBe("Typing");
  expect(document.activeElement).toBe(typing);
});

test("marks a car as collected after a question", async () => {
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
  await openCard();
  field("stage").value = "Collected";
  save();
  await messageIs("ABC-1234 was collected.");
  expect(confirm).toHaveBeenCalledWith("Mark ABC-1234 as collected? It leaves the board.");
  expect(cards()).toEqual([]);
  expect(headings()[2]).toBe("Repair (0)");
  expect(document.activeElement!.textContent).toBe("Repair (0)");
});

test("does nothing when the question is refused", async () => {
  vi.spyOn(window, "confirm").mockReturnValue(false);
  await openCard();
  field("stage").value = "Collected";
  save();
  await pause();
  expect(callsTo(PATCH)).toEqual([]);
  expect(plates()).toEqual(["ABC-1234"]);
  expect(details().open).toBe(true);
});

test("keeps what was typed when the connection is lost", async () => {
  await openCard();
  field("status").value = "Parts arrived";
  server.offline = true;
  save();
  await messageIs("Could not connect. Check your internet and try again.");
  expect(details().open).toBe(true);
  expect(field("status").value).toBe("Parts arrived");
});

test("a save that ends after signing out shows nothing", async () => {
  vi.spyOn(window, "confirm").mockReturnValue(true);
  await openCard();
  let answer!: () => void;
  server.answers[PATCH] = () => new Promise((resolve) => { answer = () => resolve({ body: [{ ...job, current_stage: "Collected" }] }); });
  field("stage").value = "Collected";
  save();
  await saved();
  button("Sign out").click();
  await vi.waitFor(() => expect(localStorage).toHaveLength(0));
  await pause();
  answer();
  await pause();
  expect(everything()).not.toContain("ABC-1234");
  expect(message()).toBe("");
});

// Holds the answer to a save until the test lets it go.
function holdSave() {
  const save = server.answers[PATCH] as (call: unknown) => object;
  let answer!: () => void;
  server.answers[PATCH] = (call) => new Promise((resolve) => { answer = () => resolve(save(call)); });
  return () => answer();
}

test("nobody can type in a form while it is being saved", async () => {
  await openCard();
  const answer = holdSave();
  field("stage").value = "Ready";
  save();
  await saved();
  const form = field("stage").closest("form")!;
  expect(form.querySelectorAll(":disabled")).toHaveLength(5);
  server.offline = true;
  answer();
  await vi.waitFor(() => expect(form.querySelectorAll(":disabled")).toHaveLength(0));
});

test("a conflict is not lost when the form was closed and the board refreshed", async () => {
  const someoneElse = await openCard();
  const answer = holdSave();
  field("stage").value = "Ready";
  someoneElse({ current_status: "Parts arrived" });
  save();
  await saved();
  details().open = false;
  const loads = callsTo(JOBS).length;
  comeBack();
  await vi.waitFor(() => expect(callsTo(JOBS).length).toBeGreaterThan(loads));
  await pause();
  answer();
  await messageIs(CHANGED);
  expect(details().open).toBe(true);
  expect(field("stage").value).toBe("Ready");
});

test("a save is shown when the form was closed and the board refreshed", async () => {
  await openCard();
  const answer = holdSave();
  field("status").value = "Parts arrived";
  save();
  await saved();
  details().open = false;
  comeBack();
  await pause();
  answer();
  await messageIs("Saved.");
  expect(text(".status")).toBe("Parts arrived");
});

test("a car that is added while signing out starts no new load", async () => {
  await openBoard();
  let answer!: () => void;
  server.answers["POST /rest/v1/jobs"] = () => new Promise((resolve) => { answer = () => resolve({ status: 201 }); });
  type("new-plate", "ABC-1234");
  button("Add car").click();
  await vi.waitFor(() => expect(answer).toBeDefined());
  button("Sign out").click();
  await pause();
  const loads = callsTo(JOBS).length;
  answer();
  await pause();
  expect(callsTo(JOBS)).toHaveLength(loads);
});

test("a link that could not be copied is not shown after signing out", async () => {
  let refuse!: () => void;
  const writeText = () => new Promise((_resolve, reject) => { refuse = () => reject(new Error("refused")); });
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  await openBoard(job);
  button("Copy link").click();
  button("Sign out").click();
  await pause();
  refuse();
  await pause();
  expect(message()).toBe("");
  Reflect.deleteProperty(navigator, "clipboard");
});
