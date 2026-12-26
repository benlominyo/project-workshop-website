import { nairobiTime } from "../time";
import { addPart, listMoves, listOpenJobs, listParts, recordMove, type Job, type Move, type Part } from "./db";
import type { View } from "./portal";
import { copyOf, el, reload, run, showMessage } from "./ui";

// Below zero means taken from the shelf.
const KINDS = [
  { name: "Used on a car", sign: -1, onCar: true },
  { name: "Put back from a car", sign: 1, onCar: true },
  { name: "Added to stock", sign: 1, onCar: false },
  { name: "Removed from stock", sign: -1, onCar: false },
];

// The last line that was sent and is not known to be saved. The same line again gets the same ID, so the database counts it once.
let unsaved = { id: "", line: "" };

const menu = (id: string) => el<HTMLSelectElement>(id);
const typed = (id: string) => el<HTMLInputElement>(id).value.trim();
const kind = () => KINDS[menu("move-kind").selectedIndex];

function showCarField() {
  el("move-car-field").hidden = !kind().onCar;
  menu("move-car").required = kind().onCar;
}

function clearMove() {
  unsaved = { id: "", line: "" };
  el<HTMLFormElement>("record-move").reset();
  showCarField();
}

// Keeps what is chosen, because a refresh can come while a manager fills in the form.
function offer(id: string, options: HTMLOptionElement[]) {
  const chosen = menu(id).value;
  menu(id).replaceChildren(menu(id).options[0], ...options);
  menu(id).value = options.some(({ value }) => value === chosen) ? chosen : "";
}

function partRow({ name, unit, quantity }: Part) {
  const item = copyOf("part-row");
  item.querySelector(".name")!.textContent = name;
  item.querySelector(".amount")!.textContent = `${quantity} ${unit}`;
  return item;
}

function moveRow({ change, created_at, parts, jobs }: Move) {
  const item = copyOf("move-row");
  item.querySelector(".time")!.textContent = nairobiTime(created_at);
  item.querySelector(".amount")!.textContent = `${change > 0 ? "+" : ""}${change} ${parts.unit}`;
  item.querySelector(".name")!.textContent = parts.name;
  item.querySelector(".car")!.textContent = jobs ? `${jobs.job_card} ${jobs.plate_number}` : "";
  return item;
}

function draw(parts: Part[], moves: Move[], jobs: Job[]) {
  el("stock").replaceChildren(...parts.map(partRow));
  el("no-parts").hidden = parts.length > 0;
  el("log").replaceChildren(...moves.map(moveRow));
  el("no-moves").hidden = moves.length > 0;
  offer("move-part", parts.map(({ id, name, unit }) => new Option(`${name} (${unit})`, String(id))));
  offer("move-car", jobs.map(({ id, plate_number, job_card }) => new Option(`${plate_number} (${job_card})`, String(id))));
}

export const inventoryView: View = {
  start() {
    const newPart = el<HTMLFormElement>("add-part");
    newPart.addEventListener("submit", (event) => {
      event.preventDefault();
      run(newPart, async () => {
        await addPart(typed("part-name"), typed("part-unit"));
        newPart.reset();
        showMessage("Part added.");
        reload();
      });
    });

    menu("move-kind").replaceChildren(...KINDS.map(({ name }) => new Option(name)));
    const newMove = el<HTMLFormElement>("record-move");
    menu("move-kind").addEventListener("input", showCarField);
    newMove.addEventListener("submit", (event) => {
      event.preventDefault();
      run(newMove, async () => {
        const { sign, onCar } = kind();
        const move = {
          part_id: Number(menu("move-part").value),
          job_id: onCar ? Number(menu("move-car").value) : null,
          change: sign * Number(typed("move-quantity")),
        };
        const line = JSON.stringify(move);
        if (line !== unsaved.line) unsaved = { id: crypto.randomUUID(), line };
        await recordMove({ id: unsaved.id, ...move });
        clearMove();
        showMessage("Saved.");
        reload();
      });
    });
  },
  async load() {
    const [parts, moves, jobs] = await Promise.all([listParts(), listMoves(), listOpenJobs()]);
    return () => draw(parts, moves, jobs);
  },
  clear() {
    draw([], [], []);
    el<HTMLFormElement>("add-part").reset();
    clearMove();
  },
};
