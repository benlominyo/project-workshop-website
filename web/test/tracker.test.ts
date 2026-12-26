import { readFileSync } from "node:fs";
import { beforeAll, beforeEach, expect, test, vi } from "vitest";
import { STAGES } from "../src/stages";
import { startTracker } from "../src/tracker";

const CODE = "a1b2c3d4e5f6";
const OTHER_CODE = "b1b2c3d4e5f6";
const NOT_FOUND = "No car found for this code. Check the link from the workshop.";
const FAILED = "Could not check right now. Check your internet and try again.";
const car = {
  job_card: "JC-2026-001", plate_number: "ABC-1234", current_status: "Waiting for engine parts",
  current_stage: "Repair", assigned_worker: "Test Worker", updated_at: "2026-12-26T21:30:00.123456+00:00",
};

const page = new DOMParser().parseFromString(readFileSync("index.html", "utf8"), "text/html").body.innerHTML;
const fetchMock = vi.fn<typeof fetch>();
const el = (id: string) => document.getElementById(id)!;
const input = () => el("code") as HTMLInputElement;
const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const sentCodes = () => fetchMock.mock.calls.map(([, init]) => JSON.parse(String(init!.body)).code);
const settled = () => vi.waitFor(() => expect(el("message").textContent).not.toBe("Checking…"));

function submit(code: string) {
  input().value = code;
  document.querySelector("button")!.click();
}
function openLink(code: string) {
  history.replaceState(null, "", `#${code}`);
  window.dispatchEvent(new HashChangeEvent("hashchange"));
}
function resetPage() {
  document.body.innerHTML = page;
  history.replaceState(null, "", location.pathname);
  fetchMock.mockReset().mockImplementation(async () => answer([car]));
}

let codesSentAtStart: string[];
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchMock);
  resetPage();
  history.replaceState(null, "", `#${CODE}`);
  startTracker();
  await settled();
  codesSentAtStart = sentCodes();
});
beforeEach(resetPage);

test("opening a tracking link checks its code at once", () => {
  expect(codesSentAtStart).toEqual([CODE]);
});

test("asks the database for one car", async () => {
  submit(CODE);
  await settled();
  expect(fetchMock).toHaveBeenCalledTimes(1);
  const [url, init] = fetchMock.mock.calls[0];
  expect(url).toBe("http://supabase.test/rest/v1/rpc/track_job");
  expect(init!.method).toBe("POST");
  expect(init!.body).toBe(`{"code":"${CODE}"}`);
  expect(new Headers(init!.headers).get("apikey")).toBe("sb_publishable_test");
  expect(init!.signal).toBeInstanceOf(AbortSignal);
});

test("shows the car", async () => {
  submit(CODE);
  await settled();
  expect(el("result").hidden).toBe(false);
  expect(el("message").textContent).toBe("");
  expect(el("plate").textContent).toBe("ABC-1234");
  expect(el("job-card").textContent).toBe("JC-2026-001");
  expect(el("status").textContent).toBe("Waiting for engine parts");
  expect(el("worker").textContent).toBe("Test Worker");
  expect(el("updated").textContent).toBe("Last updated 27 Dec 2026, 00:30");
});

test("marks only the current stage", async () => {
  submit(CODE);
  await settled();
  const items = [...el("stages").children];
  expect(items.map((li) => li.textContent)).toEqual([...STAGES]);
  expect(items.filter((li) => li.getAttribute("aria-current") === "step").map((li) => li.textContent)).toEqual(["Repair"]);
});

test("says so when no worker is assigned", async () => {
  fetchMock.mockResolvedValue(answer([{ ...car, assigned_worker: null }]));
  submit(CODE);
  await settled();
  expect(el("worker").textContent).toBe("Not assigned yet");
});

test("shows typed text as text, not as HTML", async () => {
  const html = "<img src=x onerror=alert(1)>";
  fetchMock.mockResolvedValue(answer([{ ...car, plate_number: html, current_status: html, assigned_worker: html }]));
  submit(CODE);
  await settled();
  for (const id of ["plate", "status", "worker"]) expect(el(id).textContent).toBe(html);
  expect(document.querySelector("img")).toBeNull();
});

test("says when no car has the code", async () => {
  fetchMock.mockResolvedValue(answer([]));
  submit(CODE);
  await settled();
  expect(el("message").textContent).toBe(NOT_FOUND);
  expect(el("result").hidden).toBe(true);
});

test("shows that it is checking", () => {
  fetchMock.mockReturnValue(new Promise(() => {}));
  submit(CODE);
  expect(el("message").textContent).toBe("Checking…");
  expect(el("result").hidden).toBe(true);
});

test("removes the old car when the connection fails", async () => {
  submit(CODE);
  await settled();
  expect(el("result").hidden).toBe(false);
  fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
  submit(OTHER_CODE);
  await settled();
  expect(el("message").textContent).toBe(FAILED);
  expect(el("result").hidden).toBe(true);
});

test("explains a server error", async () => {
  fetchMock.mockResolvedValue(answer({}, 500));
  submit(CODE);
  await settled();
  expect(el("message").textContent).toBe(FAILED);
  expect(el("result").hidden).toBe(true);
});

test.each([
  ["a late car", () => answer([car])],
  ["a late error", () => answer({}, 500)],
])("%s does not replace a newer answer", async (_name, lateAnswer) => {
  let answerFirst!: (response: Response) => void;
  fetchMock.mockReturnValueOnce(new Promise((resolve) => { answerFirst = resolve; }));
  fetchMock.mockResolvedValueOnce(answer([{ ...car, plate_number: "XYZ-5678" }]));
  submit(CODE);
  submit(OTHER_CODE);
  await settled();
  answerFirst(lateAnswer());
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(el("plate").textContent).toBe("XYZ-5678");
  expect(el("result").hidden).toBe(false);
  expect(el("message").textContent).toBe("");
});

test("opening a second link in the same tab checks the new code", async () => {
  openLink(CODE);
  await settled();
  expect(input().value).toBe(CODE);
  openLink(OTHER_CODE);
  await settled();
  expect(input().value).toBe(OTHER_CODE);
  expect(sentCodes()).toEqual([CODE, OTHER_CODE]);
});

test("puts a typed code in the address, without spaces or dashes", async () => {
  submit(" a1b2-c3d4 e5f6 ");
  await settled();
  expect(location.hash).toBe(`#${CODE}`);
  expect(sentCodes()).toEqual([CODE]);
});

test.each([
  ["a whole link", `https://example.com/#${CODE}`],
  ["a whole message", `Your car: https://example.com/#${CODE} Thank you`],
  ["a message with only the code", `Your code is ${CODE.toUpperCase()}.`],
])("finds the code in %s", async (_name, text) => {
  submit(text);
  await settled();
  expect(sentCodes().map((code) => code.toLowerCase())).toEqual([CODE]);
});

test("opens a link that has something after the code", async () => {
  openLink(`${CODE}%20`);
  await settled();
  expect(sentCodes()).toEqual([CODE]);
});

test("the browser itself never sends the code to the web host", () => {
  input().value = CODE;
  expect([...new FormData(el("search") as HTMLFormElement)]).toEqual([]);
});

test("works on phones without AbortSignal.timeout, such as iOS 15", async () => {
  const { timeout } = AbortSignal;
  AbortSignal.timeout = undefined as never;
  try {
    submit(CODE);
    await settled();
  } finally {
    AbortSignal.timeout = timeout;
  }
  expect(el("plate").textContent).toBe("ABC-1234");
});

test("Enter starts a check", async () => {
  input().value = CODE;
  (el("search") as HTMLFormElement).requestSubmit();
  await settled();
  expect(sentCodes()).toEqual([CODE]);
});

test("an empty box sends nothing", () => {
  submit("");
  expect(fetchMock).not.toHaveBeenCalled();
});
