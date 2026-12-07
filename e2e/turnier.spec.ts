/**
 * Durchlauf wie am Turniertag: Turnier mit Event anlegen, Anmeldungen übernehmen, planen,
 * Eingabe freischalten, mit PIN Ergebnisse eintragen (auch offline), Rangliste, Live-Ansicht,
 * Abgleich nach kurzfristiger Abmeldung. Screenshots (Desktop 1280 px, Mobil 390 px) nach
 * test-results/screens/, dabei Prüfung auf waagerechtes Scrollen.
 */
import { expect, test, type Page } from "@playwright/test";

const SHOTS = "test-results/screens";

async function noHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, "kein waagerechtes Scrollen").toBeLessThanOrEqual(0);
}

async function shoot(page: Page, name: string) {
  await noHorizontalScroll(page);
  await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
}

test.describe.configure({ mode: "serial" });

let tournamentUrl = "";
let entryUrl = "";
let liveUrl = "";
let pin = "";

test("Turnier anlegen und Anmeldungen übernehmen", async ({ page, request }) => {
  await request.post("/api/dev/events-variant", { data: { variant: 1 }, headers: { Origin: "http://localhost:8788" } });
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "Turniere" })).toBeVisible();
  await shoot(page, "01-admin-leer-desktop");
  await page.getByRole("button", { name: "Turnier anlegen" }).click();
  const dialog = page.getByRole("dialog", { name: "Turnier anlegen" });
  await dialog.getByLabel("Event mit Anmeldungen").selectOption("winter-americano-2026");
  await expect(dialog.getByLabel("Name")).toHaveValue("Winter-Americano 2026");
  await expect(dialog.getByLabel("Datum")).toHaveValue("2026-12-19");
  await dialog.getByRole("button", { name: "Turnier anlegen" }).click();

  await expect(page.getByRole("dialog", { name: "Anmeldungen übernehmen" })).toBeVisible();
  const imp = page.getByRole("dialog", { name: "Anmeldungen übernehmen" });
  await expect(imp.getByText("36 dabei")).toBeVisible();
  await imp.getByRole("button", { name: "36 Personen übernehmen und verteilen" }).click();
  await expect(imp).toBeHidden();
  await expect(page.getByRole("heading", { name: "36 Personen in 3 Gruppen" })).toBeVisible();
  tournamentUrl = page.url().replace(/\?.*$/, "");
  await shoot(page, "02-teilnehmende-desktop");
});

test("Plan erstellen: 15 Runden, Gruppen im Wechsel", async ({ page }) => {
  await page.goto(`${tournamentUrl}?tab=plan`);
  await page.getByRole("button", { name: "Plan erstellen" }).click();
  await expect(page.getByText("Der Spielplan steht.")).toBeVisible();
  await expect(page.getByRole("heading", { name: /^Runde 15/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: /^Runde 16/ })).toHaveCount(0);
  await shoot(page, "03-spielplan-desktop");
});

test("Eingabe und Live-Ansicht freischalten", async ({ page }) => {
  await page.goto(`${tournamentUrl}?tab=freigaben`);
  await page.getByRole("button", { name: "Eingabe freischalten" }).click();
  await page.getByRole("button", { name: "Live-Ansicht freischalten" }).click();
  const codes = page.locator("code");
  await expect(codes).toHaveCount(2);
  entryUrl = (await codes.nth(0).textContent())!;
  liveUrl = (await codes.nth(1).textContent())!;
  pin = (await page.locator("text=PIN:").locator("..").locator(".type-big-number").textContent())!.trim();
  expect(pin).toMatch(/^\d{6}$/);
  await shoot(page, "04-freigaben-desktop");
});

test("Eingabe vor Ort (mobil): PIN, Ergebnisse, offline", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, locale: "de-DE" });
  const page = await ctx.newPage();
  await page.goto(entryUrl);
  await page.getByLabel("PIN").fill("000000");
  await page.getByRole("button", { name: "Weiter zur Eingabe" }).click();
  await expect(page.getByText("Fehler: Die PIN stimmt nicht.")).toBeVisible();
  await shoot(page, "05-pin-mobil");
  await page.getByLabel("PIN").fill(pin);
  await page.getByRole("button", { name: "Weiter zur Eingabe" }).click();
  await expect(page.getByText("Runde 1", { exact: true })).toBeVisible();
  await shoot(page, "06-eingabe-mobil");

  // Runde 1: drei Courts eintragen
  for (let c = 1; c <= 3; c++) {
    const card = page.getByRole("article", { name: `Court ${c}` });
    const inputs = card.getByRole("spinbutton");
    await inputs.nth(0).fill(String(14 + c));
    await inputs.nth(1).fill("11");
    await card.getByRole("button", { name: "Ergebnis speichern" }).click();
  }
  await expect(page.getByText("Runde 2", { exact: true })).toBeVisible();
  await expect(page.getByText("Alles gespeichert")).toBeVisible();

  // Plausibilität: 0:0 warnt
  const c1 = page.getByRole("article", { name: "Court 1" });
  await c1.getByRole("spinbutton").nth(0).fill("0");
  await c1.getByRole("spinbutton").nth(1).fill("0");
  await c1.getByRole("button", { name: "Ergebnis speichern" }).click();
  await expect(page.getByText("0:0 eingetragen.")).toBeVisible();
  await c1.getByRole("button", { name: "Korrigieren" }).click();

  // Offline: Ergebnisse warten im Gerät und gehen danach raus
  await ctx.setOffline(true);
  for (let c = 1; c <= 3; c++) {
    const card = page.getByRole("article", { name: `Court ${c}` });
    await card.getByRole("spinbutton").nth(0).fill("12");
    await card.getByRole("spinbutton").nth(1).fill(String(10 + c));
    await card.getByRole("button", { name: "Ergebnis speichern" }).click();
  }
  await expect(page.getByText(/Offline – 3 Ergebnisse warten im Gerät/)).toBeVisible();
  await shoot(page, "07-eingabe-offline-mobil");
  await ctx.setOffline(false);
  await expect(page.getByText("Alles gespeichert")).toBeVisible({ timeout: 15000 });
  await expect(page.getByText("Runde 3", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Rangliste" }).click();
  await expect(page.getByRole("heading", { name: "Gruppe A" })).toBeVisible();
  await shoot(page, "08-rangliste-mobil");
  await page.getByRole("button", { name: "Spielplan" }).click();
  await shoot(page, "09-spielplan-mobil");
  await ctx.close();
});

test("Konflikt: Admin und Eingabe ändern dasselbe Match", async ({ page, browser }) => {
  // Admin korrigiert Runde 1, Court 1
  await page.goto(`${tournamentUrl}?tab=ergebnisse`);
  await page.getByRole("button", { name: "Vorherige Runde" }).click();
  await page.getByRole("button", { name: "Vorherige Runde" }).click();
  await expect(page.getByText("Runde 1", { exact: true })).toBeVisible();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "de-DE", timezoneId: "Europe/Berlin" });
  const mobile = await ctx.newPage();
  await mobile.goto(entryUrl);
  await mobile.getByLabel("PIN").fill(pin);
  await mobile.getByRole("button", { name: "Weiter zur Eingabe" }).click();
  await mobile.getByRole("button", { name: "Vorherige Runde" }).click();
  await mobile.getByRole("button", { name: "Vorherige Runde" }).click();
  await expect(mobile.getByText("Runde 1", { exact: true })).toBeVisible();

  const adminCard = page.getByRole("article", { name: "Court 1" });
  await adminCard.getByRole("spinbutton").nth(0).fill("16");
  await adminCard.getByRole("button", { name: "Ergebnis ändern" }).click();
  await expect(page.getByText("Alles gespeichert")).toBeVisible();

  const mCard = mobile.getByRole("article", { name: "Court 1" });
  await mCard.getByRole("spinbutton").nth(0).fill("17");
  await mCard.getByRole("button", { name: "Ergebnis ändern" }).click();
  await expect(mobile.getByText(/hat inzwischen jemand anderes ein Ergebnis gespeichert/)).toBeVisible();
  await shoot(mobile, "10-konflikt-mobil");
  await mobile.getByRole("button", { name: "Gespeicherten Wert behalten" }).click();
  await ctx.close();
});

test("Live-Ansicht (mobil)", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "de-DE", timezoneId: "Europe/Berlin" });
  const page = await ctx.newPage();
  await page.goto(liveUrl);
  await expect(page.getByText("Jetzt", { exact: true }).first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "Runde 3" })).toBeVisible();
  await shoot(page, "11-live-mobil");
  await page.getByLabel("Mein Spielplan").fill(await page.locator("li").filter({ hasText: "Court 1:" }).first().evaluate((el) => el.textContent!.split(":")[1]!.split("&")[0]!.trim()));
  await page.locator("ul[aria-live] button").first().click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await shoot(page, "12-live-person-mobil");
  await ctx.close();
});

test("Abgleich nach Abmeldung und Nachrücken, Neuplanung", async ({ page, request }) => {
  await request.post("/api/dev/events-variant", { data: { variant: 2 }, headers: { Origin: "http://localhost:8788" } });
  await page.goto(`${tournamentUrl}?tab=teilnehmende`);
  await page.getByRole("button", { name: "Mit Anmeldungen abgleichen" }).click();
  const dlg = page.getByRole("dialog", { name: "Mit Anmeldungen abgleichen" });
  await expect(dlg.getByRole("heading", { name: "Neu dabei (1)" })).toBeVisible();
  await expect(dlg.getByRole("heading", { name: "Nicht mehr dabei (2)" })).toBeVisible();
  await expect(dlg.getByRole("heading", { name: "Geändert (1)" })).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/13-abgleich-desktop.png` });
  await dlg.getByRole("button", { name: "Übernehmen und neu planen" }).click();
  await expect(dlg).toBeHidden();
  await expect(page.getByText(/Gespeichert:/)).toBeVisible();
  await shoot(page, "14-nach-abgleich-desktop");
  await page.goto(`${tournamentUrl}?tab=rangliste`);
  await shoot(page, "15-rangliste-desktop");
});

test("Mobil: Admin-Seiten ohne waagerechtes Scrollen", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "de-DE", timezoneId: "Europe/Berlin" });
  const page = await ctx.newPage();
  for (const tab of ["teilnehmende", "format", "plan", "ergebnisse", "rangliste", "freigaben", "verlauf"]) {
    await page.goto(`${tournamentUrl}?tab=${tab}`);
    await page.waitForLoadState("networkidle");
    await shoot(page, `20-admin-${tab}-mobil`);
  }
  await page.goto("/");
  await shoot(page, "21-start-mobil");
  await ctx.close();
});
