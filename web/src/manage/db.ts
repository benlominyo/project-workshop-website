import { createClient } from "@supabase/supabase-js";
import type { Stage } from "../stages";

export const SESSION_KEY = "workshop-session";
export const supabase = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY, {
  auth: { storageKey: SESSION_KEY },
  global: {
    // A phone that loses its signal can wait for minutes. Sending any request again is safe.
    // AbortSignal.timeout is missing on iOS 15. Those phones wait without a limit.
    fetch: (input, init) => fetch(input, { ...init, signal: init?.signal ?? AbortSignal.timeout?.(10_000) }),
  },
});

export const FAILED = "Something went wrong. Try again.";

// The message of a Problem is written here, so it is safe to show. A server's own message is not.
export class Problem extends Error {}
export class NotManager extends Problem {}
// The page shows something old. It loads again after the message.
export class OutOfDate extends Problem {}

export function problemFrom({ status, error }: { status: number; error: { code?: string; message: string } }) {
  if (status === 0) return new Problem("Could not connect. Check your internet and try again.");
  if (error.message.includes("one_open_job_per_plate")) return new OutOfDate("This car already has an open job.");
  if (error.message.includes("workers_name_key")) return new OutOfDate("This worker is already listed.");
  if (error.message.includes("parts_name_key")) return new OutOfDate("This part is already listed.");
  if (error.message.includes("enough_stock")) return new OutOfDate("There is not enough in stock.");
  if (error.code === "23514") return new Problem("Check what you typed. Something is empty, too long or not allowed.");
  if (error.code === "42501" || status === 401) return new Problem("This account cannot do that. Sign out, then sign in again.");
  return new Problem(FAILED);
}

export async function signIn(email: string, password: string) {
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (!error) return;
  if (error.code === "invalid_credentials") throw new Problem("Email or password is incorrect.");
  if (error.status === 429) throw new Problem("Too many attempts. Wait a few minutes and try again.");
  throw problemFrom({ status: error.status ?? 500, error });
}

export async function checkManager() {
  const { data, error, status } = await supabase.rpc("is_manager");
  if (error) throw problemFrom({ status, error });
  if (!data) throw new NotManager("This account is not a manager. Ask the owner to add it.");
}

export type Worker = { id: number; name: string; active: boolean };

export async function listWorkers(): Promise<Worker[]> {
  const { data, error, status } = await supabase.from("workers").select("id,name,active").order("name");
  if (error) throw problemFrom({ status, error });
  return data;
}

export async function addWorker(name: string) {
  const { error, status } = await supabase.from("workers").insert({ name });
  if (error) throw problemFrom({ status, error });
}

export async function setWorkerActive(id: number, active: boolean) {
  const { error, status } = await supabase.from("workers").update({ active }).eq("id", id);
  if (error) throw problemFrom({ status, error });
}

export type Job = {
  id: number;
  job_card: string;
  tracking_code: string;
  plate_number: string;
  current_status: string;
  current_stage: Stage;
  worker_id: number | null;
  updated_at: string;
};
const JOB_FIELDS = "id,job_card,tracking_code,plate_number,current_status,current_stage,worker_id,updated_at";

export async function listOpenJobs(): Promise<Job[]> {
  const { data, error, status } = await supabase.from("jobs").select(JOB_FIELDS)
    .neq("current_stage", "Collected").order("created_at");
  if (error) throw problemFrom({ status, error });
  return data;
}

export async function addJob(input: Pick<Job, "plate_number" | "current_status" | "worker_id">) {
  const { error, status } = await supabase.from("jobs").insert(input);
  if (error) throw problemFrom({ status, error });
}

export type JobChanges = Partial<Pick<Job, "plate_number" | "current_status" | "current_stage" | "worker_id">>;

// Saves only if the job is still the one the manager saw. updated_at goes back exactly as it came: a Date would drop digits.
// When saved is false, job is the newest version, or null if it cannot be read any more.
export async function saveJob(job: Job, changes: JobChanges): Promise<{ saved: boolean; job: Job | null }> {
  const save = await supabase.from("jobs").update(changes).eq("id", job.id).eq("updated_at", job.updated_at)
    .select(JOB_FIELDS).maybeSingle();
  if (save.error) throw problemFrom(save);
  if (save.data) return { saved: true, job: save.data };
  const newest = await supabase.from("jobs").select(JOB_FIELDS).eq("id", job.id).maybeSingle();
  if (newest.error) throw problemFrom(newest);
  return { saved: false, job: newest.data };
}

export type Part = { id: number; name: string; unit: string; quantity: number };

export async function listParts(): Promise<Part[]> {
  const { data, error, status } = await supabase.from("parts").select("id,name,unit,quantity").order("name");
  if (error) throw problemFrom({ status, error });
  return data;
}

export async function addPart(name: string, unit: string) {
  const { error, status } = await supabase.from("parts").insert({ name, unit });
  if (error) throw problemFrom({ status, error });
}

// change is below zero when stock was taken.
export type Move = {
  id: string;
  change: number;
  created_at: string;
  parts: { name: string; unit: string };
  jobs: { job_card: string; plate_number: string } | null;
};

export async function listMoves(): Promise<Move[]> {
  const { data, error, status } = await supabase.from("stock_moves")
    .select("id,change,created_at,parts(name,unit),jobs(job_card,plate_number)")
    .order("created_at", { ascending: false }).limit(50).overrideTypes<Move[], { merge: false }>();
  if (error) throw problemFrom({ status, error });
  return data;
}

export async function recordMove(move: { id: string; part_id: number; job_id: number | null; change: number }) {
  const { error, status } = await supabase.from("stock_moves").insert(move);
  // This ID is already in the log: an earlier try was saved, but its answer got lost.
  if (!error || error.message.includes("stock_moves_pkey")) return;
  if (status === 0) throw new Problem("Could not connect. Press Save again. It will not count twice.");
  throw problemFrom({ status, error });
}
