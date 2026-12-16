// Local production-build browser checks with a disposable Better Auth fixture.
import { createRequire } from "node:module";
import http from "node:http";
import crypto from "node:crypto";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdir } from "node:fs/promises";
import postgres from "postgres";
import next from "next";
const requireModule = createRequire(import.meta.url);
const { chromium } = requireModule(
  process.env.AD_PLAYWRIGHT_MODULE || "playwright",
);
const exec = promisify(execFile);
const base = process.env.NEXT_PUBLIC_SITE_URL;
const origin = new URL(base);
assert.ok(
  ["localhost", "127.0.0.1"].includes(origin.hostname) &&
    origin.protocol === "http:" &&
    origin.port,
);
const url = base + "/ai-commercial-generator";
const database = process.env.VIDEO_TEST_DATABASE_URL;
const scratch = new URL(database);
assert.ok(
  ["localhost", "127.0.0.1"].includes(scratch.hostname) &&
    /^\/(omni_|test_)/.test(scratch.pathname) &&
    !scratch.search,
);
process.env.DATABASE_URL = database;
process.env.BETTER_AUTH_SECRET = crypto.randomBytes(32).toString("hex");
const app = next({
  dev: false,
  hostname: origin.hostname,
  port: Number(origin.port),
});
const db = postgres(database);
const screenshots = ".next/ads-test";
await mkdir(screenshots, { recursive: true });
const uid = crypto.randomUUID(),
  id = crypto.randomUUID(),
  token = crypto.randomUUID();
let server, browser;
async function main() {
  await app.prepare();
  server = http.createServer(app.getRequestHandler());
  await new Promise((resolve) =>
    server.listen(Number(origin.port), "127.0.0.1", resolve),
  );
  const { stdout } = await exec(process.execPath, ["tests/ads-ssr.mjs"]);
  console.log(stdout);
  const health = await fetch(base + "/api/cron/reconcile-ads");
  assert.deepEqual(await health.json(), { ok: true, status: "healthy" });
  assert.equal(
    (await fetch(base + "/api/cron/reconcile-ads", { method: "POST" })).status,
    401,
  );
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 960 },
    locale: "en-US",
  });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => {
    console.error(e.name, e.message.slice(0, 90));
    process.exitCode = 1;
  });
  for (const [width, height] of [
    [1440, 960],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height });
    await page.goto(url, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("#duration");
    await page.waitForFunction(
      () =>
        Object.keys(document.querySelector("#duration")).some((s) =>
          s.startsWith("__reactProps"),
        ),
      {},
      { timeout: 90000 },
    );

    console.log("ready", width, await page.locator("#duration").inputValue());
    await page.locator("#duration").fill("37");
    await page.waitForFunction(
      () => document.querySelector("input[type=range]").value === "37",
    );
    await page.locator("#duration").blur();
    await page.waitForTimeout(1600);
    const view = await page.evaluate(() => ({
      width: document.documentElement.scrollWidth,
      bottom: Array.from(document.querySelectorAll("main form button"))
        .at(-1)
        .getBoundingClientRect().bottom,
      visibleSections: Array.from(
        document.querySelectorAll("main [data-ad-guide] > section"),
      ).filter(
        (el) => !el.closest("details") && el.getBoundingClientRect().height > 0,
      ).length,
    }));
    console.log("TC-19", width, view);
    await page.screenshot({
      path: screenshots + "/commercial-" + width + ".png",
    });
    assert.ok(
      view.width <= width &&
        view.bottom <= height &&
        view.visibleSections === 7,
    );
    const bar = await page.locator("input[type=range]").boundingBox();
    await page.mouse.move(bar.x + bar.width * 0.21, bar.y + bar.height * 0.5);
    await page.mouse.down();
    await page.mouse.move(bar.x + bar.width * 0.81, bar.y + bar.height * 0.5, {
      steps: 10,
    });
    await page.mouse.up();
    assert.ok(Number(await page.locator("#duration").inputValue()) > 90);
    await page.locator("input[type=range]").press("End");
    assert.equal(await page.locator("#duration").inputValue(), "120");
    await page.locator("input[type=range]").press("Home");
    assert.equal(await page.locator("#duration").inputValue(), "15");
  }
  await db`insert into "user"(id,name,email) values (${uid},'Studio QA',${uid + "@example.test"})`;
  await db`insert into session (user_id,token,expires_at) values (${uid},${token},now()+interval '30 minutes')`;
  const shots = [
    "Slow push towards the headphones in soft light.",
    "Arc around the ear cups to reveal the padded headband.",
  ].map((prompt, i) => ({
    prompt,
    shotId: crypto.randomUUID(),
    durationSeconds: 8,
    subtitleText: i ? "Listen your way" : "Hear the details",
    fingerprint: JSON.stringify([8, prompt]),
    versions: [],
    beats: ["0–8s"],
    stale: false,
  }));
  const voiceId = crypto.randomUUID();
  shots[0].voiceoverText = "Every beat. Every detail.";
  shots[1].voiceoverText = "Find your sound.";
  shots[0].selectedVoiceoverId = voiceId;
  shots[0].voiceoverVersions = [
    {
      id: voiceId,
      url: base + "/ads/dawn.mp3",
      durationMs: 10000,
      fingerprint: JSON.stringify(["en_female_bright", shots[0].voiceoverText]),
    },
  ];
  const product = {
    brand: "Studio",
    images: [base + "/ads/3d-1.jpg"],
    features: "Black over-ear headphones",
    cta: "Explore",
    price: "",
  };
  await db`insert into ad_projects(id,user_id,title,aspect_ratio,target_duration_seconds,end_card_seconds,resolution,language,product_profile_json,storyboard_json,timeline_config_json) values (${id},${uid},'Studio headphones','9:16',18,2,'360p','English',${db.json(product)},${db.json(shots)},${db.json({ music: "dawn", safe: true, captions: true })})`;
  const value = encodeURIComponent(
    token +
      "." +
      crypto
        .createHmac("sha256", process.env.BETTER_AUTH_SECRET)
        .update(token)
        .digest("base64"),
  );
  await ctx.addCookies([
    { name: "better-auth.session_token", value, url: base },
  ]);
  await page.setViewportSize({ width: 1440, height: 1020 });
  await page.goto(url + "?project=" + id, { waitUntil: "domcontentloaded" });
  await page.getByText("Shot 1", { exact: true }).waitFor({ timeout: 13000 });
  assert.equal(
    await page
      .locator("main details[data-ad-guide]")
      .first()
      .evaluate((el) => el.open),
    false,
  );
  await page.getByText("0–8s", { exact: true }).waitFor();
  await page.getByText("8–16s", { exact: true }).waitFor();
  const srt = await page
    .getByRole("link", { name: "Download SRT" })
    .getAttribute("href");
  assert.match(decodeURIComponent(srt), /00:00:08,000 --> 00:00:16,000/);
  await page.waitForTimeout(1200);
  await page.screenshot({ path: screenshots + "/commercial-editor.png" });
  const voice = page.getByRole("combobox", { name: "Voice", exact: true });
  assert.equal(await voice.inputValue(), "off");
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 1020 });
    await voice.selectOption("en_female_bright");
    const listen = page.getByLabel("Listen to voiceover");
    await listen.waitFor({ state: "attached" });
    assert.equal(await listen.getAttribute("preload"), "none");
    await page.getByText(/Voiceover will be cut/).waitFor();
    await page.getByText("Generate missing voiceovers · 2 credits").waitFor();
    await listen.evaluate(async (el) => {
      await el.play();
      el.pause();
    });
    await page
      .getByText("Shot 1", { exact: true })
      .evaluate((el) =>
        window.scrollBy(0, el.getBoundingClientRect().top - 145),
      );
    await page.waitForTimeout(300);
    const actual = await page.evaluate(
      () => document.documentElement.scrollWidth,
    );
    assert.ok(actual <= width, String(actual));
    await page.screenshot({ path: screenshots + "/tts-" + width + ".png" });
    const script = page
      .getByRole("textbox", { name: "Voiceover", exact: true })
      .first();
    await script.fill("Alternate take");
    assert.equal(await listen.count(), 0);
    await page
      .getByRole("combobox", { name: "Voiceover version" })
      .selectOption(voiceId);
    assert.equal(await script.inputValue(), shots[0].voiceoverText);
    await listen.waitFor({ state: "attached" });
    await voice.selectOption("zh_male_steady");
    await page.getByText("Generate missing voiceovers · 4 credits").waitFor();
    assert.equal(await listen.count(), 0);
    await voice.selectOption("off");
    assert.equal(
      await page.getByLabel("Voiceover", { exact: true }).count(),
      0,
    );
    console.log(
      "TC-TTS-13",
      width,
      actual,
      "audition, missing counts, duration warning, switch and off",
    );
  }
  await page.setViewportSize({ width: 1440, height: 1020 });
  await page.getByText("Add shot", { exact: false }).click();
  await page.getByText("Shot 3", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Remove" }).last().click();
  await page.getByRole("button", { name: "Move up" }).last().click();
  const saved = page.waitForResponse(
    (res) =>
      res.request().method() === "PATCH" &&
      res.url().endsWith("/projects/" + id),
  );
  await page.getByRole("button", { name: "Save", exact: true }).click();
  assert.equal((await saved).status(), 200);
  await page.reload();
  await page.getByText("Shot 1", { exact: true }).waitFor();
  assert.equal(
    await page.locator("textarea").first().inputValue(),
    shots[1].prompt,
  );
  assert.equal(new URL(page.url()).pathname, "/ai-commercial-generator");
  console.log("TC-20 signed-in editor saved and reloaded, same URL");
  await db`update ad_projects set latest_export_url='https://cdn.example.test/original.mp4' where id=${id}`;
  const readOriginal = async () =>
    (
      await db`select revision,latest_export_url,product_profile_json,storyboard_json from ad_projects where id=${id}`
    )[0];
  const original = await readOriginal();
  for (const name of ["Copy for new price", "New opening"]) {
    await page.goto(url + "?project=" + id, { waitUntil: "domcontentloaded" });
    await page.getByLabel("Price", { exact: true }).fill("$29");
    await page
      .getByLabel("Call to action", { exact: true })
      .fill("See details");
    await page.getByLabel("Shot duration").first().selectOption("12");
    await page.getByText("12–20s", { exact: true }).waitFor();
    await page.getByText(/Beats 0–4s/).waitFor();
    const copied = page.waitForResponse((r) =>
      r.url().endsWith("/projects/" + id + "/variant"),
    );
    await page.getByRole("button", { name, exact: true }).click();
    const res = await copied;
    assert.equal(res.status(), 200);
    const child = await res.json();
    assert.equal(child.parentProjectId, id);
    assert.equal(child.product.price, "$29");
    assert.equal(child.product.cta, "See details");
    assert.equal(child.targetDurationSeconds, 22);
    assert.equal(child.latestExportUrl, null);
    assert.equal(
      child.shots[0].shotId === shots[1].shotId,
      name === "Copy for new price",
    );
    assert.deepEqual(await readOriginal(), original);
    await page.waitForURL(url + "?project=" + child.id);
  }
  console.log(
    "Both variants preserve original export, timeline, price, CTA and revision",
  );
}
main()
  .catch((e) => {
    console.error(e.name, e.message.slice(0, 450));
    process.exitCode = 1;
  })
  .finally(async () => {
    await browser?.close();
    await db`delete from "user" where id=${uid}`;
    await db.end();
    server?.close();
    await app.close();
    process.exit(process.exitCode || 0);
  });
