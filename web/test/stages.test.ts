import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { STAGES } from "../src/stages";

test("the website and the database use the same stages", () => {
  const sql = readFileSync("../supabase/migrations/20261228090000_jobs.sql", "utf8");
  const list = sql.match(/job_stage as enum \(([^)]*)\)/)![1];
  expect([...list.matchAll(/'([^']+)'/g)].map((m) => m[1])).toEqual([...STAGES]);
});
