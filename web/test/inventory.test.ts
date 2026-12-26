import { beforeEach, expect, test, vi } from "vitest";
import { button, callsTo, comeBack, el, messageIs, openPage, pause, resetServer, server, signIn, type } from "./fakeSupabase";

const PARTS = "GET /rest/v1/parts";
const MOVES = "GET /rest/v1/stock_moves";
const RECORD = "POST /rest/v1/stock_moves";
const NO_ANSWER = "Could not connect. Press Save again. It will not count twice.";
const oil = { id: 1, name: "Engine oil", unit: "litre", quantity: 0.5 };
const pads = { id: 2, name: "Brake pad set", unit: "piece", quantity: 4 };
const job = {
  id: 7, job_card: "JC-2026-001", tracking_code: "a1b2c3d4e5f6", plate_number: "ABC-1234", current_status: "Engine work",
  current_stage: "Repair", worker_id: null, updated_at: "2026-12-26T07:00:00.123456+00:00",
};
const used = {
  id: "m1", change: -4.5, created_at: "2026-12-26T21:30:00.123456+00:00",
  parts: { name: "Engine oil", unit: "litre" }, jobs: { job_card: "JC-2026-001", plate_number: "ABC-1234" },
};
const delivered = { ...used, id: "m2", change: 5, created_at: "2026-12-26T06:10:00+00:00", jobs: null };

const rows = (id: string) => [...el(id).children].map((row) => row.textContent!.replace(/\s+/g, " ").trim());
const options = (id: string) => [...el<HTMLSelectElement>(id).options].map((option) => option.text);
const sent = () => callsTo(RECORD).map((call) => call.body);

async function openInventory() {
  await openPage();
  await vi.waitFor(() => expect(el("portal").hidden).toBe(false));
  button("Inventory").click();
  await vi.waitFor(() => expect(el("inventory").hidden).toBe(false));
}
function choose(id: string, text: string) {
  type(id, [...el<HTMLSelectElement>(id).options].find((option) => option.text === text)!.value);
}
function fill(kind = "Used on a car", quantity = "2") {
  choose("move-kind", kind);
  choose("move-part", "Engine oil (litre)");
  if (!el("move-car-field").hidden) choose("move-car", "ABC-1234 (JC-2026-001)");
  type("move-quantity", quantity);
}
const save = () => button("Save", el("record-move")).click();

beforeEach(() => {
  resetServer();
  signIn();
  server.answers[PARTS] = { body: [pads, oil] };
  server.answers[MOVES] = { body: [used, delivered] };
  server.answers["GET /rest/v1/jobs"] = { body: [job] };
  server.answers[RECORD] = { status: 201 };
});

test("shows what is in stock, by name", async () => {
  await openInventory();
  expect(rows("stock")).toEqual(["Brake pad set 4 piece", "Engine oil 0.5 litre"]);
  expect(callsTo(PARTS)[0].query).toContain("order=name.asc");
  expect(el("no-parts").hidden).toBe(true);
});

test("shows the latest 50 lines of the log, in Nairobi time", async () => {
  await openInventory();
  expect(rows("log")).toEqual([
    "27 Dec 2026, 00:30 -4.5 litre Engine oil JC-2026-001 ABC-1234",
    "26 Dec 2026, 09:10 +5 litre Engine oil",
  ]);
  expect(callsTo(MOVES)[0].query).toContain("order=created_at.desc");
  expect(callsTo(MOVES)[0].query).toContain("limit=50");
});

test("shows a part name as text, not as HTML", async () => {
  const html = "<img src=x onerror=alert(1)>";
  server.answers[PARTS] = { body: [{ ...oil, name: html, unit: html }] };
  server.answers[MOVES] = { body: [{ ...used, parts: { name: html, unit: html } }] };
  await openInventory();
  expect(rows("stock")[0]).toContain(html);
  expect(rows("log")[0]).toContain(html);
  expect(document.querySelector("img")).toBeNull();
});

test("says so when there is nothing yet", async () => {
  server.answers[PARTS] = server.answers[MOVES] = { body: [] };
  await openInventory();
  expect(el("no-parts").hidden).toBe(false);
  expect(el("no-parts").textContent).toBe("No parts yet. Add the first one.");
  expect(el("no-moves").hidden).toBe(false);
});

test("adds a part", async () => {
  await openInventory();
  expect(el("part-unit").value).toBe("piece");
  const loads = callsTo(PARTS).length;
  type("part-name", " Engine oil ");
  type("part-unit", "litre");
  button("Add part").click();
  await messageIs("Part added.");
  expect(callsTo("POST /rest/v1/parts")[0].body).toEqual({ name: "Engine oil", unit: "litre" });
  expect([el("part-name").value, el("part-unit").value]).toEqual(["", "piece"]);
  await vi.waitFor(() => expect(callsTo(PARTS).length).toBeGreaterThan(loads));
});

test("says when a part is already listed", async () => {
  await openInventory();
  server.answers["POST /rest/v1/parts"] = { status: 409, body: { code: "23505", message: 'unique constraint "parts_name_key"' } };
  server.answers[PARTS] = { body: [{ ...oil, name: "engine oil" }] };
  type("part-name", "Engine oil");
  button("Add part").click();
  await messageIs("This part is already listed.");
  await vi.waitFor(() => expect(rows("stock")).toEqual(["engine oil 0.5 litre"]));
  expect(el("part-name").value).toBe("Engine oil");
});

test("offers the parts with their unit, and the open jobs", async () => {
  await openInventory();
  expect(options("move-part")).toEqual(["Choose a part", "Brake pad set (piece)", "Engine oil (litre)"]);
  expect(options("move-car")).toEqual(["Choose a car", "ABC-1234 (JC-2026-001)"]);
});

test.each([
  ["Used on a car", -2, 7],
  ["Put back from a car", 2, 7],
  ["Added to stock", 2, null],
  ["Removed from stock", -2, null],
])("records %s", async (kind, change, job_id) => {
  await openInventory();
  // A car chosen before the kind changes must not be sent.
  choose("move-car", "ABC-1234 (JC-2026-001)");
  fill(kind);
  expect(el("move-car-field").hidden).toBe(job_id === null);
  save();
  await messageIs("Saved.");
  expect(sent()).toEqual([{ id: expect.stringMatching(/^[0-9a-f-]{36}$/), part_id: 1, job_id, change }]);
});

test("clears the form after a save, and shows the car field again", async () => {
  await openInventory();
  fill("Added to stock");
  const loads = callsTo(PARTS).length;
  save();
  await messageIs("Saved.");
  expect([el("move-part").value, el("move-quantity").value, el("move-car-field").hidden]).toEqual(["", "", false]);
  await vi.waitFor(() => expect(callsTo(PARTS).length).toBeGreaterThan(loads));
});

test.each([["no car", "move-car", ""], ["a quantity of zero", "move-quantity", "0"], ["three decimals", "move-quantity", "0.125"]])(
  "sends nothing with %s", async (_name, id, value) => {
    await openInventory();
    fill();
    type(id, value);
    save();
    await pause();
    expect(sent()).toEqual([]);
  });

test("says when there is not enough, keeps what was typed, and shows the stock again", async () => {
  await openInventory();
  server.answers[RECORD] = { status: 400, body: { code: "23514", message: 'check constraint "enough_stock"' } };
  server.answers[PARTS] = { body: [{ ...oil, quantity: 0.25 }] };
  fill();
  save();
  await messageIs("There is not enough in stock.");
  await vi.waitFor(() => expect(rows("stock")).toEqual(["Engine oil 0.25 litre"]));
  expect([el("move-part").value, el("move-car").value, el("move-quantity").value]).toEqual(["1", "7", "2"]);
});

test("a line that is sent again after a lost connection keeps its ID", async () => {
  await openInventory();
  const ids: string[] = [];
  // The database saves the first one, but the answer gets lost.
  server.answers[RECORD] = ({ body }) => { ids.push(body.id); throw new TypeError("Failed to fetch"); };
  fill();
  save();
  await messageIs(NO_ANSWER);
  comeBack();
  await pause();
  expect(el("move-quantity").value).toBe("2");
  server.answers[RECORD] = ({ body }) => {
    ids.push(body.id);
    return { status: 409, body: { code: "23505", message: 'unique constraint "stock_moves_pkey"' } };
  };
  save();
  await messageIs("Saved.");
  expect(ids).toHaveLength(2);
  expect(ids[0]).toBe(ids[1]);
  expect(el("move-quantity").value).toBe("");
});

test("the same line typed again after a lost connection keeps its ID", async () => {
  await openInventory();
  const ids: string[] = [];
  server.answers[RECORD] = ({ body }) => { ids.push(body.id); throw new TypeError("Failed to fetch"); };
  fill();
  save();
  await messageIs(NO_ANSWER);
  type("move-quantity", "3");
  fill();
  save();
  await vi.waitFor(() => expect(ids).toHaveLength(2));
  expect(ids[0]).toBe(ids[1]);
});

test("a server that never answers is given up after ten seconds", async () => {
  await openInventory();
  const limit = new AbortController();
  const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(limit.signal);
  server.answers[RECORD] = () => new Promise(() => {});
  fill();
  save();
  await vi.waitFor(() => expect(sent()).toHaveLength(1));
  expect(timeout).toHaveBeenCalledWith(10_000);
  limit.abort(new DOMException("The operation timed out.", "TimeoutError"));
  await messageIs(NO_ANSWER);
  expect(el("move-quantity").value).toBe("2");
  timeout.mockRestore();
});

test.each([["quantity", () => type("move-quantity", "3")], ["kind", () => choose("move-kind", "Put back from a car")]])(
  "a line with a changed %s gets a new ID", async (_name, change) => {
    await openInventory();
    const ids: string[] = [];
    server.answers[RECORD] = ({ body }) => { ids.push(body.id); throw new TypeError("Failed to fetch"); };
    fill();
    save();
    await messageIs(NO_ANSWER);
    change();
    save();
    await vi.waitFor(() => expect(ids).toHaveLength(2));
    expect(ids[0]).not.toBe(ids[1]);
  });

test("the next line gets a new ID, and the log shows both", async () => {
  await openInventory();
  fill();
  save();
  await messageIs("Saved.");
  server.answers[MOVES] = { body: [{ ...used, id: "m3", change: 4.5 }, used] };
  fill("Put back from a car");
  save();
  await vi.waitFor(() => expect(sent()).toHaveLength(2));
  expect(sent()[0].id).not.toBe(sent()[1].id);
  await vi.waitFor(() => expect(rows("log").map((row) => row.match(/[+-][\d.]+/)![0])).toEqual(["+4.5", "-4.5"]));
});

test("the same line again gets its own ID, also when a tool fills in the form without telling the page", async () => {
  await openInventory();
  fill();
  save();
  await messageIs("Saved.");
  el("move-part").value = "1";
  el("move-car").value = "7";
  el("move-quantity").value = "2";
  save();
  await vi.waitFor(() => expect(sent()).toHaveLength(2));
  expect(sent()[0].id).not.toBe(sent()[1].id);
});

test("a refresh keeps what a manager is filling in", async () => {
  await openInventory();
  fill();
  server.answers[PARTS] = { body: [oil, { ...pads, quantity: 3 }] };
  comeBack();
  await vi.waitFor(() => expect(rows("stock")).toContain("Brake pad set 3 piece"));
  expect([el("move-part").value, el("move-car").value, el("move-quantity").value]).toEqual(["1", "7", "2"]);
});

test("signing out leaves nothing on the page", async () => {
  await openInventory();
  fill();
  type("part-name", "Engine oil");
  button("Sign out").click();
  expect(document.body.textContent).not.toMatch(/ABC-1234|JC-2026|Engine oil|Brake pad/);
  expect([el("part-name").value, el("move-quantity").value]).toEqual(["", ""]);
});
