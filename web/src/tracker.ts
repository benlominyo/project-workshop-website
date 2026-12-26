import { STAGES, type Stage } from "./stages";

type Progress = {
  job_card: string;
  plate_number: string;
  current_status: string;
  current_stage: Stage;
  assigned_worker: string | null;
  updated_at: string;
};

const NOT_FOUND = "No car found for this code. Check the link from the workshop.";
const FAILED = "Could not check right now. Check your internet and try again.";

let newestCheck = 0;

const el = (id: string) => document.getElementById(id)!;

// Finds the code in a link or a whole pasted message. Otherwise it is a typed code, perhaps with spaces or dashes.
const codeFrom = (text: string) => text.match(/[0-9a-f]{12}/i)?.[0] ?? text.replace(/[^a-z0-9]/gi, "");

async function findCar(code: string): Promise<Progress | undefined> {
  const response = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/rest/v1/rpc/track_job`, {
    method: "POST",
    headers: { apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ code }),
    // Missing on iOS 15. Those phones check without a time limit.
    signal: AbortSignal.timeout?.(10_000),
  });
  if (!response.ok) throw new Error(`track_job answered ${response.status}`);
  return (await response.json())[0];
}

function showCar(car: Progress) {
  el("plate").textContent = car.plate_number;
  el("job-card").textContent = car.job_card;
  el("status").textContent = car.current_status;
  el("stages").replaceChildren(...STAGES.map((stage) => {
    const item = document.createElement("li");
    item.textContent = stage;
    if (stage === car.current_stage) item.setAttribute("aria-current", "step");
    return item;
  }));
  el("worker").textContent = car.assigned_worker ?? "Not assigned yet";
  const updated = new Date(car.updated_at).toLocaleString("en-KE", {
    timeZone: "Africa/Nairobi", dateStyle: "medium", timeStyle: "short",
  });
  el("updated").textContent = `Last updated ${updated}`;
  el("result").hidden = false;
}

async function check(code: string) {
  const thisCheck = ++newestCheck;
  (el("code") as HTMLInputElement).value = code;
  el("result").hidden = true;
  el("message").textContent = "Checking…";
  try {
    const car = await findCar(code);
    if (thisCheck !== newestCheck) return;
    if (car) showCar(car);
    el("message").textContent = car ? "" : NOT_FOUND;
  } catch {
    if (thisCheck === newestCheck) el("message").textContent = FAILED;
  }
}

function checkAddress() {
  const code = codeFrom(location.hash);
  if (code) check(code);
}

export function startTracker() {
  document.addEventListener("submit", (event) => {
    event.preventDefault();
    const code = codeFrom((el("code") as HTMLInputElement).value);
    // Unlike setting location.hash, this does not fire hashchange and check twice.
    history.replaceState(null, "", `#${code}`);
    check(code);
  });
  window.addEventListener("hashchange", checkAddress);
  checkAddress();
}
