import { defineConfig, devices } from "@playwright/test";

/**
 * Browser-Tests gegen den echten Worker (wrangler dev, lokale D1 in .wrangler/e2e, Testdaten statt
 * Event-Anmeldungen). In der Cloud-Sitzung liegt Chromium unter /opt/pw-browsers/chromium
 * (PW_CHROMIUM), in GitHub Actions installiert der Workflow den Browser.
 */
const executablePath = process.env.PW_CHROMIUM || undefined;

export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: "http://localhost:8788",
    locale: "de-DE",
    timezoneId: "Europe/Berlin",
    launchOptions: { executablePath },
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 900 } } },
  ],
  webServer: {
    command:
      "npm run build && rm -rf .wrangler/e2e && npx wrangler d1 migrations apply DB --local --persist-to .wrangler/e2e && npx wrangler dev --port 8788 --persist-to .wrangler/e2e",
    url: "http://localhost:8788/api/health",
    timeout: 180_000,
    reuseExistingServer: !process.env.CI,
  },
});
