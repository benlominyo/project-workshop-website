import { STAGES, type Stage } from "../stages";
import { addJob, CarAlreadyHere, listOpenJobs, listWorkers, Problem, saveJob, type Job, type JobChanges, type Worker } from "./db";
import type { View } from "./portal";
import { copyOf, el, reload, run, showMessage } from "./ui";

const COLUMNS = STAGES.filter((stage) => stage !== "Collected");

type Card = { job: Job; item: HTMLElement; saving?: boolean };
type Fields = { stage: HTMLSelectElement; worker: HTMLSelectElement; status: HTMLInputElement; plate: HTMLInputElement };

let workers: Worker[] = [];
let cards: Card[] = [];

const plain = (text: string) => text.replace(/[^a-z0-9]/gi, "").toUpperCase();

const matches = (job: Job, query: string) =>
  [job.plate_number, job.job_card].some((text) => plain(text).includes(plain(query)));

function workerName(id: number | null) {
  if (id === null) return "Not assigned yet";
  return workers.find((worker) => worker.id === id)?.name ?? "Press Refresh to see the name";
}

function offerWorkers(menu: HTMLSelectElement, chosen: number | null) {
  const offered = workers.filter(({ active }) => active).map(({ id }) => id);
  // The chosen worker is always in the menu. Otherwise the next save would take them off the job.
  if (chosen !== null && !offered.includes(chosen)) offered.push(chosen);
  menu.replaceChildren(new Option(workerName(null), ""), ...offered.map((id) => new Option(workerName(id), String(id))));
  menu.value = String(chosen ?? "");
}

async function copyLink(job: Job) {
  const link = new URL(`./#${job.tracking_code}`, location.href).href;
  try {
    await navigator.clipboard.writeText(link);
    showMessage("Link copied. Send it to the customer.");
  } catch {
    if (el("portal").hidden) return;
    showMessage(`Copy this link and send it to the customer: ${link}`);
  }
}

function fillForm(fields: Fields, job: Job) {
  fields.stage.value = job.current_stage;
  offerWorkers(fields.worker, job.worker_id);
  fields.status.value = job.current_status;
  fields.plate.value = job.plate_number;
}

function changesIn(fields: Fields, job: Job) {
  const changes: JobChanges = {};
  const workerId = Number(fields.worker.value) || null;
  const status = fields.status.value.trim();
  const plate = fields.plate.value.trim();
  if (fields.stage.value !== job.current_stage) changes.current_stage = fields.stage.value as Stage;
  if (workerId !== job.worker_id) changes.worker_id = workerId;
  if (status !== job.current_status.trim()) changes.current_status = status;
  if (plate !== job.plate_number.trim()) changes.plate_number = plate;
  return changes;
}

async function save(card: Card, fields: Fields, changes: JobChanges) {
  const { item } = card;
  const details = item.querySelector("details")!;
  if (Object.keys(changes).length === 0) {
    details.open = false;
    item.querySelector("summary")!.focus();
    return;
  }
  card.saving = true;
  const { saved, job } = await saveJob(card.job, changes).finally(() => {
    card.saving = false;
    // The manager may have closed it. If the save fails, what they typed must be in view.
    details.open = true;
  });
  // The manager signed out in the meantime. Nothing about the car may appear again.
  if (!item.isConnected) return;
  if (job && !saved) {
    card.job = job;
    fillText(card);
    // Only what this manager changed stays. The rest follows the newest version, so saving again undoes nothing.
    fillForm(fields, { ...job, ...changes });
    const what = job.current_stage === "Collected" ? "was collected" : "changed";
    throw new Problem(`This job ${what} before you saved. Check it, then press Save again if your change is still needed.`);
  }
  details.open = false;
  if (!job) {
    showMessage("This job is no longer on the board.");
  } else {
    const heading = item.closest("section")!.querySelector("h2")!;
    draw(cards.map((other) => (other === card ? job : other.job)));
    if (job.current_stage === "Collected") {
      showMessage(`${job.plate_number} was collected.`);
      heading.focus();
    } else {
      showMessage("Saved.");
      el(`update-${job.id}`).focus();
    }
  }
  reload();
}

function fillText({ job, item }: Card) {
  item.querySelector(".plate")!.textContent = job.plate_number;
  item.querySelector(".job-card")!.textContent = job.job_card;
  item.querySelector(".status")!.textContent = job.current_status;
  item.querySelector(".worker")!.textContent = workerName(job.worker_id);
  const copy = item.querySelector<HTMLButtonElement>(".copy")!;
  copy.id = `copy-${job.id}`;
  copy.setAttribute("aria-label", `Copy link for ${job.plate_number}`);
  const summary = item.querySelector("summary")!;
  summary.id = `update-${job.id}`;
  summary.setAttribute("aria-label", `Update ${job.plate_number}`);
}

function cardFor(job: Job) {
  const card = { job, item: copyOf("card") };
  fillText(card);
  card.item.querySelector(".copy")!.addEventListener("click", () => copyLink(card.job));
  const form = card.item.querySelector("form")!;
  const fields = form.elements as unknown as Fields;
  fields.stage.replaceChildren(...STAGES.map((stage) => new Option(stage)));
  fillForm(fields, job);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const changes = changesIn(fields, card.job);
    const plate = changes.plate_number ?? card.job.plate_number;
    if (changes.current_stage === "Collected" && !confirm(`Mark ${plate} as collected? It leaves the board.`)) return;
    run(form, () => save(card, fields, changes));
  });
  return card;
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
  // A card with an open form is not touched, so a refresh never takes away what a manager is typing or saving.
  const open = cards.filter(({ item, saving }) => saving || item.querySelector("details")!.open);
  for (const card of cards) if (!open.includes(card)) card.item.remove();
  const drawn = jobs
    .filter(({ id, current_stage }) => current_stage !== "Collected" && !open.some(({ job }) => job.id === id))
    .map(cardFor);
  cards = [...open, ...drawn].sort((a, b) => a.job.id - b.job.id);
  for (const card of drawn) {
    const list = el(`column-${card.job.current_stage}`).querySelector("ul")!;
    const next = cards.find(({ job, item }) => job.id > card.job.id && item.parentNode === list);
    list.insertBefore(card.item, next?.item ?? null);
  }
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
    for (const { item } of cards) item.remove();
    cards = [];
    el<HTMLFormElement>("add-job").reset();
    el<HTMLInputElement>("find").value = "";
    draw([]);
  },
};
