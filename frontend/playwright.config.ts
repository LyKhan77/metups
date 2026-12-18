import { defineConfig, devices } from "@playwright/test";

/**
 * E2E terhadap tumpukan yang sudah berjalan dalam mode demo:
 *   PROVIDERS_MODE=demo docker compose up -d --build && cd frontend && npx playwright test
 * `E2E_BASE_URL` mengganti alamat (bawaan http://localhost:3000). Tanpa `E2E_ADMIN_EMAIL` dan `E2E_ADMIN_PASSWORD`, setup global membuat
 * admin sekali pakai lewat \`docker compose exec\`.
 */
export default defineConfig({
  testDir: "./e2e",
  timeout: 90_000,
  expect: { timeout: 15_000 },
  workers: 1, // satu tumpukan bersama, satu worker pemrosesan: berurutan agar antrean tak berebut
  retries: 0,
  reporter: [["list"]],
  globalSetup: "./e2e/global-setup.ts",
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3000",
    ignoreHTTPSErrors: true, // CA internal Caddy belum dipercaya di mesin uji
    trace: "retain-on-failure",
    viewport: { width: 1440, height: 900 },
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } }],
});
