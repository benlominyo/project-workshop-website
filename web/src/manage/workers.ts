import { addWorker, listWorkers, setWorkerActive, type Worker } from "./db";
import type { View } from "./portal";
import { copyOf, el, reload, run, showMessage } from "./ui";

function row(worker: Worker) {
  const item = copyOf("worker-row");
  item.querySelector(".name")!.textContent = worker.name;
  item.querySelector(".inactive")!.textContent = worker.active ? "" : "Not working here now";
  const button = item.querySelector("button")!;
  button.id = `worker-${worker.id}`;
  button.textContent = worker.active ? "Mark as inactive" : "Mark as active";
  button.setAttribute("aria-label", `${button.textContent}: ${worker.name}`);
  const form = item.querySelector("form")!;
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    run(form, async () => {
      await setWorkerActive(worker.id, !worker.active);
      reload();
    });
  });
  return item;
}

function draw(workers: Worker[]) {
  el("worker-list").replaceChildren(...workers.map(row));
  el("no-workers").hidden = workers.length > 0;
}

export const workersView: View = {
  start() {
    const form = el<HTMLFormElement>("add-worker");
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      run(form, async () => {
        await addWorker(el<HTMLInputElement>("worker-name").value.trim());
        form.reset();
        showMessage("Worker added.");
        reload();
      });
    });
  },
  async load() {
    const workers = await listWorkers();
    return () => draw(workers);
  },
  clear() {
    draw([]);
    el<HTMLFormElement>("add-worker").reset();
  },
};
