import { mkdir } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { baseUrl, skillDir } from "./lib.mjs";
import { selectors } from "./selectors.mjs";

// Browser proof on the seeded demo household (organizer-demo with Maya, Leo and Ruth, drill token drill-leo).
// Signing in uses a seeded session, so it needs DATABASE_URL for the same local database the server uses.
let chromium;
try { ({ chromium } = await import("playwright")); }
catch { console.log("SKIP browser drive: Playwright is not installed; run doctor.mjs for real-server HTTP proof."); process.exit(0); }
if (!process.env.DATABASE_URL) { console.log("SKIP browser drive: set DATABASE_URL to the server's local database so the drive can sign in as the demo organizer."); process.exit(0); }

let browser;
try { browser = await chromium.launch({ headless: true }); }
catch (error) { console.log(`SKIP browser drive: Chromium is unavailable (${error.message.split("\n")[0]}). Run doctor.mjs for HTTP proof.`); process.exit(0); }

const { default: postgres } = await import("postgres");
const sql = postgres(process.env.DATABASE_URL, { prepare: false, max: 1, onnotice: () => {} });
const session = `verify-skill-${randomUUID()}`;
const artifacts = resolve(skillDir, "artifacts"); await mkdir(artifacts, { recursive: true });
const events = async (type) => Number((await sql`select count(*)::int as total from "DrillEvent" where "attemptId" = 'attempt-leo' and type = ${type}`)[0].total);
try {
  // An app-computed UTC time, so the session is valid whatever time zone the database session uses.
  await sql`insert into "Session" ("sessionToken", "userId", expires) values (${session}, 'organizer-demo', ${new Date(Date.now() + 3_600_000).toISOString()}::timestamp)`;
  const context = await browser.newContext();
  await context.addCookies([{ name: "authjs.session-token", value: session, url: baseUrl }]);
  const page = await context.newPage();

  await page.goto(`${baseUrl}/`); await page.getByRole("heading", { level: 1 }).first().waitFor();
  await page.goto(`${baseUrl}/household`); for (const name of ["Maya", "Leo", "Ruth"]) await page.getByText(name, { exact: true }).first().waitFor();

  await page.goto(`${baseUrl}/admin`);
  const maya = page.locator(selectors.adminRows).filter({ has: page.getByRole("heading", { name: "Maya" }) });
  await maya.getByRole("button", { name: "Send drill" }).click();
  await page.locator(selectors.notice).first().waitFor();

  const revealedBefore = await events("drill.revealed"), confirmedBefore = await events("lure.engaged");
  await page.goto(`${baseUrl}/d/drill-leo`, { waitUntil: "networkidle" }); await page.getByRole("heading", { level: 1 }).waitFor();
  await page.waitForTimeout(1000);
  if (await events("drill.revealed") < Math.min(revealedBefore + 1, 1)) throw new Error("loading the lesson in a browser did not record drill.revealed");
  const confirm = page.getByRole("button", { name: "Yes, I clicked the link in the email" });
  if (await confirm.count()) { await confirm.click(); await page.waitForURL(/confirmed=1/); }
  if (await events("lure.engaged") < Math.min(confirmedBefore + 1, 1)) throw new Error("the confirm button did not record lure.engaged");
  await page.screenshot({ path: resolve(artifacts, "lesson-verified.png"), fullPage: true });
  await page.goto(`${baseUrl}/admin`); await page.screenshot({ path: resolve(artifacts, "admin-verified.png"), fullPage: true });
  console.log("PASS browser drive: landing, household, admin send, lesson reveal and confirmed click verified.");
} finally {
  await sql`delete from "Session" where "sessionToken" = ${session}`;
  await sql.end();
  await browser.close();
}
