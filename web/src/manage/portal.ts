import { boardView } from "./board";
import { checkManager, NotManager, SESSION_KEY, signIn, supabase } from "./db";
import { inventoryView } from "./inventory";
import { el, messageOf, run, showMessage } from "./ui";
import { workersView } from "./workers";

export type View = {
  start(): void;
  // Reads from the database, and returns the function that puts the answer on the page.
  load(): Promise<() => void>;
  clear(): void;
};

// The first one opens after sign-in. Each name is also the id of a section and the data-view of a button.
const views: Record<string, View> = { board: boardView, workers: workersView, inventory: inventoryView };

let current = "";
const loaded = new Set<string>();
let newestLoad = 0;
let loadMessage = "";

// Replaces only the last message about loading. One from a save, such as "Car added.", stays in front of it.
function showLoadMessage(text: string) {
  const kept = el("message").textContent!.replace(loadMessage, "").trim();
  loadMessage = text;
  showMessage(`${kept} ${text}`.trim());
}

function showCurrentView() {
  for (const name in views) el(name).hidden = name !== current || !loaded.has(name);
  for (const button of document.querySelectorAll<HTMLElement>("[data-view]")) {
    button.setAttribute("aria-current", button.dataset.view === current ? "page" : "false");
  }
}

function clearViews() {
  for (const view of Object.values(views)) view.clear();
  loaded.clear();
  showCurrentView();
}

async function load() {
  // A save can end after the manager signed out.
  if (el("portal").hidden) return;
  const thisLoad = ++newestLoad;
  if (!loaded.has(current)) showLoadMessage("Loading…");
  try {
    // Without the check, the database gives a removed manager empty lists, which look like an empty shop.
    const [draw] = await Promise.all([views[current].load(), checkManager()]);
    // Too late: the manager signed out, opened another view, or a newer load has started.
    if (thisLoad !== newestLoad) return;
    const focusedId = document.activeElement!.id;
    draw();
    // Drawing replaces buttons. Give the focus to the new copy.
    document.getElementById(focusedId)?.focus({ preventScroll: true });
    loaded.add(current);
    showCurrentView();
    showLoadMessage("");
  } catch (error) {
    if (thisLoad !== newestLoad) return;
    if (error instanceof NotManager) {
      clearViews();
      showMessage("");
    }
    showLoadMessage(loaded.has(current) ? "Could not refresh. This page may be out of date." : messageOf(error));
  }
}

function open(name: string) {
  current = name;
  showCurrentView();
  showMessage("");
  load();
}

function enter() {
  // The library reports the same sign-in again when the manager comes back to the tab.
  if (!el("portal").hidden) return;
  el("sign-in").hidden = true;
  el("portal").hidden = false;
  open(Object.keys(views)[0]);
}

function leave() {
  newestLoad++;
  clearViews();
  showMessage("");
  el("sign-in").hidden = false;
  if (el("portal").hidden) return;
  el("portal").hidden = true;
  el("email").focus();
}

function comeBack() {
  if (!document.hidden) load();
}

export function startPortal() {
  const form = el<HTMLFormElement>("sign-in");
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    run(form, async () => {
      await signIn(el<HTMLInputElement>("email").value, el<HTMLInputElement>("password").value);
      form.reset();
    });
  });
  for (const view of Object.values(views)) view.start();
  for (const button of document.querySelectorAll<HTMLElement>("[data-view]")) {
    button.addEventListener("click", () => open(button.dataset.view!));
  }
  el("portal").addEventListener("reload", load);
  el("refresh").addEventListener("click", () => {
    showMessage("");
    load();
  });
  el("sign-out").addEventListener("click", () => {
    leave();
    // Only this browser. The manager's other devices stay signed in.
    supabase.auth.signOut({ scope: "local" });
    // Offline with an expired sign-in, the library keeps it for half a minute. On a shared computer that is too long.
    const session = localStorage.getItem(SESSION_KEY);
    setTimeout(() => {
      if (localStorage.getItem(SESSION_KEY) === session) localStorage.removeItem(SESSION_KEY);
    }, 1000);
  });
  document.addEventListener("visibilitychange", comeBack);
  supabase.auth.onAuthStateChange((event, session) => {
    if (!["INITIAL_SESSION", "SIGNED_IN", "SIGNED_OUT"].includes(event)) return;
    // Calling Supabase inside its own callback can lock up.
    setTimeout(session ? enter : leave, 0);
  });
}
