import tailwindcss from "@tailwindcss/vite";
import solid from "vite-plugin-solid";
import { defineConfig } from "vitest/config";

/** Separate config so the 25k-word benchmark never runs in normal CI. */
export default defineConfig({
  plugins: [solid(), tailwindcss()],
  test: {
    environment: "jsdom",
    include: ["scripts/**/*.test.ts"],
    testTimeout: 120_000,
    hookTimeout: 120_000,
  },
});
