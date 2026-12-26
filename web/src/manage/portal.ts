import { checkManager, signIn, supabase } from "./db";
import { el, messageOf, run, showMessage } from "./ui";

let newestLoad = 0;
let loadMessage = "";

function showLoadMessage(text: string) {
  loadMessage = text;
  showMessage(text);
}

async function load() {
  const thisLoad = ++newestLoad;
  showLoadMessage("Loading…");
  try {
    await checkManager();
    if (thisLoad !== newestLoad) return;
    // Only a message about loading goes away. One from a save must stay readable.
    if (el("message").textContent === loadMessage) showMessage("");
  } catch (error) {
    if (thisLoad === newestLoad) showLoadMessage(messageOf(error));
  }
}

function enter() {
  // The library reports the same sign-in again when the manager comes back to the tab.
  if (!el("portal").hidden) return;
  el("sign-in").hidden = true;
  el("portal").hidden = false;
  load();
}

function leave() {
  newestLoad++;
  showMessage("");
  el("sign-in").hidden = false;
  if (el("portal").hidden) return;
  el("portal").hidden = true;
  el("email").focus();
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
  el("refresh").addEventListener("click", load);
  el("sign-out").addEventListener("click", () => {
    // Clear the page first. Offline, the library can take half a minute.
    leave();
    // Only this browser. The manager's other devices stay signed in.
    supabase.auth.signOut({ scope: "local" });
  });
  supabase.auth.onAuthStateChange((event, session) => {
    if (!["INITIAL_SESSION", "SIGNED_IN", "SIGNED_OUT"].includes(event)) return;
    // Calling Supabase inside its own callback can lock up.
    setTimeout(session ? enter : leave, 0);
  });
}
