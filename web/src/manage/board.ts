import { STAGES } from "../stages";
import { addJob, CarAlreadyHere, listOpenJobs, listWorkers, type Job, type Worker } from "./db";
import type { View } from "./portal";
import { copyOf, el, reload, run, showMessage } from "./ui";

const COLUMNS = STAGES.filter((stage) => stage !== "Collected");

let workers: Worker[] = [];
let cards: { job: Job; item: HTMLElement }[] = [];

const plain = (text: string) => text.replace(/[^a-z0-9]/gi, "").toUpperCase();

export const matches = (job: Job, query: string) =>
  [job.plate_number, job.job_card].some((text) => plain(text).includes(plain(query)));

function workerName(id: number | null) {
  if (id === null) return "Not assigned yet";
  return workers.find((worker) => worker.id === id)?.name ?? "Press Refresh to see the name";
}

function offerWorkers(menu: HTMLSelectElement, chosen: number | null) {
  const offered = workers.filter(({ id, active }) => active || id === chosen);
  menu.replaceChildren(new Option(workerName(null), ""), ...offered.map(({ id, name }) => new Option(name, String(id))));
  menu.value = String(chosen ?? "");
}

async function copyLink(job: Job) {
  const link = new URL(`./#${job.tracking_code}`, location.href).href;
  try {
    await navigator.clipboard.writeText(link);
    showMessage("Link copied. Send it to the customer.");
  } catch {
    showMessage(`Copy this link and send it to the customer: ${link}`);
  }
}

function cardFor(job: Job) {
  const item = copyOf("card");
  item.querySelector(".plate")!.textContent = job.plate_number;
  item.querySelector(".job-card")!.textContent = job.job_card;
  item.querySelector(".status")!.textContent = job.current_status;
  item.querySelector(".worker")!.textContent = workerName(job.worker_id);
  const copy = item.querySelector<HTMLButtonElement>(".copy")!;
  copy.id = `copy-${job.id}`;
  copy.setAttribute("aria-label", `Copy link for ${job.plate_number}`);
  copy.addEventListener("click", () => copyLink(job));
  return { job, item };
}

function applyFind() {
  const query = el<HTMLInputElement>("find").value;
  for (const { job, item } of cards) item.hidden = !matches(job, query);
  for (const stage of COLUMNS) {
    const column = el(`column-${stage}`);
    column.querySelector("h2")!.textContent = `${stage} (${column.querySelectorAll("li:not([hidden])").length})`;
  }
  el("no-jobs").textContent = cards.length ? "No open job matches." : "No open jobs.";
  el("no-jobs").hidden = cards.some(({ item }) => !item.hidden);
}

function draw(jobs: Job[]) {
  const newWorker = el<HTMLSelectElement>("new-worker");
  offerWorkers(newWorker, Number(newWorker.value) || null);
  for (const { item } of cards) item.remove();
  cards = jobs.map(cardFor);
  for (const { job, item } of cards) el(`column-${job.current_stage}`).querySelector("ul")!.append(item);
  applyFind();
}

export const boardView: View = {
  start() {
    el("columns").replaceChildren(...COLUMNS.map((stage) => {
      const column = copyOf("column");
      column.id = `column-${stage}`;
      return column;
    }));
    el("find").addEventListener("input", applyFind);
    const form = el<HTMLFormElement>("add-job");
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      run(form, async () => {
        try {
          await addJob({
            plate_number: el<HTMLInputElement>("new-plate").value.trim(),
            current_status: el<HTMLInputElement>("new-status").value.trim() || "Vehicle received",
            worker_id: Number(el<HTMLSelectElement>("new-worker").value) || null,
          });
        } catch (error) {
          // Another manager may have added it a moment ago. Show their card.
          if (error instanceof CarAlreadyHere) reload();
          throw error;
        }
        form.reset();
        showMessage("Car added.");
        reload();
      });
    });
  },
  async load() {
    const [jobs, newestWorkers] = await Promise.all([listOpenJobs(), listWorkers()]);
    return () => {
      workers = newestWorkers;
      draw(jobs);
    };
  },
  clear() {
    workers = [];
    el<HTMLFormElement>("add-job").reset();
    el<HTMLInputElement>("find").value = "";
    draw([]);
  },
};
