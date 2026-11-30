import { defineConfig } from "vitest/config";
import path from "path";

export default defineConfig({
  test: {
    environment: "node",
    setupFiles: ["./src/test/setup.ts"],
    globals: true,
    include: ["src/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}"],
    exclude: ["node_modules", ".next"],
    coverage: {
      provider: "v8",
      reporter: ["text", "json", "html"],
      exclude: ["node_modules/", ".next/", "src/test/"],
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  // tsconfig sets "jsx": "preserve" because Next compiles JSX itself. esbuild
  // then falls back to the classic transform under vitest and fails with
  // "React is not defined", so component tests need the automatic runtime
  // named explicitly here. Affects tests only; the Next build is untouched.
  esbuild: {
    jsx: "automatic",
  },
});
