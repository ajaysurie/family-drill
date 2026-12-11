import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("optional web organizer tools are honest and keep the bot primary", async () => {
  const [admin, household] = await Promise.all([
    read("../app/admin/page.tsx"),
    read("../app/household/page.tsx"),
  ]);

  for (const page of [admin, household]) {
    assert.match(page, /optional organizer tool/);
    assert.match(page, /href="\/docs\/bot"/);
    assert.match(page, /See assistant setup/);
    assert.doesNotMatch(page, /demo|console only/i);
  }
  assert.match(admin, /Send drill/);
  assert.match(admin, /role="alert"/);
  assert.match(household, /Add family member/);
  assert.match(household, /activate household/);
});

test("documentation navigation leads with bot installation", async () => {
  const layout = await read("../app/docs/layout.tsx");
  assert.ok(layout.indexOf('href="/docs/bot"') < layout.indexOf('href="/docs/start"'));
  assert.doesNotMatch(layout, /Family Drill docs/);
});

test("published bot install is available across organizer-facing pages", async () => {
  const [page, setup, home, start, installConfig, readme, contract] = await Promise.all([
    read("../app/docs/bot/page.tsx"),
    read("../app/assistant-setup.tsx"),
    read("../app/page.tsx"),
    read("../app/docs/start/page.tsx"),
    read("../lib/bot-install.ts"),
    read("../README.md"),
    read("../docs/bot-api.md"),
  ]);

  // The Grok Bot template link stays null until it is republished; every page hides the link while it is null.
  assert.match(installConfig, /BOT_INSTALL_URL: string \| null = (?:null|"https:\/\/x\.ai\/bot\/[\w-]+")/);
  for (const organizerPage of [page, home, start]) {
    assert.match(organizerPage, /BOT_INSTALL_URL/);
    assert.doesNotMatch(organizerPage, /Template not published|not public yet|not published yet/i);
  }
  assert.match(page, /<AssistantSetup appUrl=\{appBaseUrl\(\)\} \/>/);
  assert.match(setup, /href="\/agent\.md"/);
  assert.match(setup, /github\.com\/ajaysurie\/family-drill\/blob\/main\/docs\/bot-api\.md/);
  assert.doesNotMatch(page, /\/api\/bot\//);
  assert.doesNotMatch(page, /Authorization:/);
  assert.doesNotMatch(page, /JSON|\.map\(/);
  assert.match(readme, /\[bot API contract\]\(docs\/bot-api\.md\)/);
  assert.match(contract, /POST \/api\/bot\/drills/);
  assert.match(contract, /Authorization: Bearer/);
  assert.match(contract, /drill\.revealed/);
  assert.match(contract, /POST \/api\/bot\/pause/);
});

test("organizer pages explain the complete bot-chat onboarding path", async () => {
  const [home, bot, steps, layout, account] = await Promise.all([
    read("../app/page.tsx"),
    read("../app/docs/bot/page.tsx"),
    read("../app/onboarding-steps.tsx"),
    read("../app/layout.tsx"),
    read("../app/header-account.tsx"),
  ]);

  for (const page of [home, bot]) {
    assert.match(page, /OnboardingSteps/);
    assert.match(page, /Claude, ChatGPT, Grok (?:and|or) Meta Muse/);
  }
  for (const phrase of ["Sign in with your email", "Connect your AI assistant", "choose Allow", "name and email", "assistant sends the drills", "assistant records the win"]) {
    assert.match(steps, new RegExp(phrase.replaceAll(".", "\\.")));
  }
  assert.match(steps, /href="\/login"/);
  assert.match(steps, /land on your setup page/);
  // Public pages stay static; the header checks the session in the browser and links signed-in organizers to their setup.
  assert.match(account, /session\?\.user/);
  assert.match(account, /href="\/install">Your setup/);
  assert.match(layout, /href="\/login">Organizer sign in</);
  assert.doesNotMatch(layout, /href="\/(?:household|admin)"/);
});

test("public chrome keeps organizer access visible and legacy demos private", async () => {
  const [layout, styles, contact] = await Promise.all([
    read("../app/layout.tsx"),
    read("../app/styles.css"),
    read("../app/docs/contact/page.tsx"),
  ]);

  assert.match(layout, /href="\/login">Organizer sign in</);
  assert.doesNotMatch(layout, /href="\/(?:household|admin)"/);
  assert.match(styles, /header nav\{align-items:center\}/);
  assert.doesNotMatch(styles, /header nav a:nth-child\(2\)\{display:none\}/);
  assert.match(contact, /mailto:support@familydrill\.com/);
  assert.match(contact, />support@familydrill\.com</);
});
