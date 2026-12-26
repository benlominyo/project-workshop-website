import { createClient } from "@supabase/supabase-js";

export const supabase = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY);

export const FAILED = "Something went wrong. Try again.";

// The message of a Problem is written here, so it is safe to show. A server's own message is not.
export class Problem extends Error {}
export class NotManager extends Problem {}

export function problemFrom({ status, error }: { status: number; error: { code?: string; message: string } }) {
  if (status === 0) return new Problem("Could not connect. Check your internet and try again.");
  if (error.message.includes("one_open_job_per_plate")) return new Problem("This car already has an open job.");
  if (error.message.includes("workers_name_key")) return new Problem("This worker is already listed.");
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
