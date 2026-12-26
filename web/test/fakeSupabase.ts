import { readFileSync } from "node:fs";
import { vi } from "vitest";

type Call = { method: string; path: string; query: string; body: any };
type Answer = { status?: number; body?: unknown };

export const server = {
  calls: [] as Call[],
  answers: {} as Record<string, Answer | ((call: Call) => Answer | Promise<Answer>)>,
  offline: false,
};

const session = () => ({
  access_token: "test-token", refresh_token: "test-refresh", token_type: "bearer", expires_in: 3600,
  expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: "1", email: "manager@example.com" },
});

vi.stubGlobal("fetch", async (input: string | URL, init: RequestInit = {}) => {
  if (server.offline) throw new TypeError("Failed to fetch");
  const url = new URL(input);
  const call = {
    method: init.method ?? "GET", path: url.pathname, query: decodeURIComponent(url.search),
    body: init.body ? JSON.parse(String(init.body)) : undefined,
  };
  server.calls.push(call);
  const answer = server.answers[`${call.method} ${call.path}`] ?? { body: [] };
  const stopped = new Promise<never>((_resolve, reject) => {
    init.signal?.addEventListener("abort", () => reject(init.signal!.reason));
  });
  const { status = 200, body } = await Promise.race([typeof answer === "function" ? answer(call) : answer, stopped]);
  return new Response(status === 204 ? null : JSON.stringify(body), { status });
});
// One open page must not hear about sign-ins from the page of an earlier test.
vi.stubGlobal("BroadcastChannel", undefined);

export function resetServer() {
  localStorage.clear();
  server.calls = [];
  server.offline = false;
  server.answers = {
    "POST /auth/v1/token": () => ({ body: session() }),
    "POST /auth/v1/logout": { status: 204 },
    "POST /rest/v1/rpc/is_manager": { body: true },
  };
}

export const callsTo = (name: string) => server.calls.filter(({ method, path }) => `${method} ${path}` === name);

// As if this browser had signed in earlier.
export const signIn = () => localStorage.setItem("workshop-session", JSON.stringify(session()));

// As if the page had been open for longer than a sign-in lasts.
export const expireSession = () => localStorage.setItem("workshop-session", JSON.stringify({ ...session(), expires_at: 1 }));

const html = new DOMParser().parseFromString(readFileSync("manage.html", "utf8"), "text/html").body.innerHTML;
const listeners = vi.spyOn(document, "addEventListener");
let closePage = async () => {};

// Loads a fresh copy of the code, as a browser does when it opens the page.
export async function openPage() {
  await closePage();
  vi.resetModules();
  document.body.innerHTML = html;
  const { supabase } = await import("../src/manage/db");
  const { startPortal } = await import("../src/manage/portal");
  listeners.mockClear();
  startPortal();
  const added = [...listeners.mock.calls];
  closePage = async () => {
    for (const [type, listener] of added) document.removeEventListener(type, listener);
    await supabase.auth.dispose();
  };
}

export const el = <T extends HTMLElement = HTMLInputElement>(id: string) => document.getElementById(id) as T;
export const button = (name: string, parent: ParentNode = document) =>
  [...parent.querySelectorAll("button")].find((item) => item.textContent === name)!;
export function type(id: string, value: string) {
  el(id).value = value;
  el(id).dispatchEvent(new Event("input", { bubbles: true }));
}
export const comeBack = () => document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
export const pause = () => new Promise((resolve) => setTimeout(resolve, 30));
export const message = () => el("message").textContent;
export const messageIs = (text: string) => vi.waitFor(() => {
  if (message() !== text) throw new Error(`The message is "${message()}", not "${text}"`);
});
