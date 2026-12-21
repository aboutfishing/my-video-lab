import { defineConfig, devices } from "@playwright/test";

// E2E: 실제 dev Supabase에 붙은 `pnpm dev` 서버(localhost:3000)를 대상으로 한다.
// 서버가 이미 떠 있으면 그대로 쓰고, 없으면 `pnpm dev`를 띄운다.
export default defineConfig({
  testDir: "e2e",
  globalSetup: "./e2e/global-setup.ts",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: "http://localhost:3000",
    trace: "retain-on-failure",
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "webkit", use: { ...devices["Desktop Safari"] } },
    // hover 없는 터치 기기 (matchMedia("(hover: hover)")가 false)
    { name: "mobile-chrome", use: { ...devices["Pixel 7"] } },
  ],
  webServer: {
    command: "pnpm dev",
    url: "http://localhost:3000",
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
