import { loadEnv } from "vite";
import { defineConfig } from "vitest/config";

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, import.meta.dirname, "VITE_");
  if (command === "build" && !(env.VITE_SUPABASE_URL && env.VITE_SUPABASE_PUBLISHABLE_KEY?.startsWith("sb_publishable_"))) {
    throw new Error("Set VITE_SUPABASE_URL and a publishable VITE_SUPABASE_PUBLISHABLE_KEY. Never use a secret key here.");
  }
  return {
    base: "./",
    build: { rolldownOptions: { input: ["index.html", "manage.html"] } },
    test: {
      environment: "jsdom",
      env: { VITE_SUPABASE_URL: "http://supabase.test", VITE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test" },
    },
  };
});
