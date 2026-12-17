// Local production-build browser checks with a disposable Better Auth fixture.
import { createRequire } from "node:module";
import http from "node:http";
import crypto from "node:crypto";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdir, readFile } from "node:fs/promises";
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
    viewport: { width: 1440, height: 900 },
    locale: "en-US",
  });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => {
    console.error(e.name, e.message.slice(0, 90));
    process.exitCode = 1;
  });
  for (const [width, height] of [
    [1440, 900],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height });
    await page.goto(url, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("#duration", { state: "attached" });
    await page.waitForFunction(
      () =>
        Object.keys(document.querySelector("#duration")).some((s) =>
          s.startsWith("__reactProps"),
        ),
      {},
      { timeout: 90000 },
    );

    const settings = page.locator("form summary").last();
    assert.equal(await page.locator("#duration").isVisible(), true);
    assert.equal(
      await page
        .getByRole("group", { name: "Sample shots" })
        .locator("button")
        .count(),
      4,
    );
    await page.getByRole("button", { name: "Product link" }).click();
    await page.getByLabel("Product URL").waitFor();
    await page.getByLabel("Product URL").fill("store.example/product");
    await page.getByRole("button", { name: "Import", exact: true }).click();
    await page
      .getByText("Enter a valid product link starting with https://", {
        exact: true,
      })
      .waitFor();
    await page.getByRole("button", { name: "Upload photos" }).click();
    await page.locator("#duration").fill("37");
    await page.getByRole("button", { name: /Before & after/ }).click();
    assert.equal(await page.locator("#duration").inputValue(), "37");
    assert.match(
      await page.locator("main aside video").getAttribute("poster"),
      /ugc-1/,
    );
    await page.getByRole("button", { name: /Product close-up/ }).click();
    await settings.click();
    console.log("ready", width, await page.locator("#duration").inputValue());
    await page.locator("#duration").fill("37");
    await page.waitForFunction(
      () => document.querySelector("input[type=range]").value === "37",
    );
    await page.locator("#duration").blur();
    await page.waitForTimeout(1600);
    await page.locator("#duration").fill("15");
    const quality = page.getByLabel("Quality");
    for (const [resolution, credits] of [
      ["720p", 195],
      ["1080p", 286],
      ["360p", 104],
    ]) {
      await quality.selectOption(resolution);
      await page.getByText(credits + " credits", { exact: true }).waitFor();
    }
    await page.getByText("First shot · 3s · 24 credits").waitFor();
    await page.locator("#duration").fill("7");
    await page.getByText("First shot · 5s · 40 credits").waitFor();
    await quality.selectOption("720p");
    await page.locator("#duration").fill("12");
    await settings.click();
    await page.evaluate(() => window.scrollTo(0, 0));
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
    await settings.click();
    await page.locator("input[type=range]").scrollIntoViewIfNeeded();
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
    assert.equal(await page.locator("#duration").inputValue(), "6");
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
  await page.setViewportSize({ width: 1440, height: 900 });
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
  assert.equal(
    await page.getByRole("link", { name: "Download SRT" }).count(),
    0,
  );
  process.env.AD_EXPORT_MODE = "cloud";
  await page.reload({ waitUntil: "domcontentloaded" });
  const navigate = async (name) =>
    page.locator("main ol button").filter({ hasText: name }).click();
  await navigate("Export");
  const srt = await page
    .getByRole("link", { name: "Download SRT" })
    .getAttribute("href");
  assert.match(decodeURIComponent(srt), /00:00:08,000 --> 00:00:16,000/);
  await page.waitForTimeout(1200);
  await page.screenshot({ path: screenshots + "/commercial-editor.png" });
  await navigate("Shoot");
  assert.equal(
    await page.getByText("Generate shot · 64 credits", { exact: true }).count(),
    2,
  );
  await page.getByText("Generate missing shots · 128 credits").waitFor();
  const voice = page.getByRole("combobox", { name: "Voice", exact: true });
  assert.equal(await voice.count(), 0);
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    const prompt = page.getByLabel("Camera direction").first();
    assert.equal(await prompt.isVisible(), false);
    await page.getByText("Fine-tune shot").first().click();
    assert.equal(await prompt.inputValue(), shots[0].prompt);
    await page.getByText("Fine-tune shot").first().click();
    await page.getByLabel("Nano Banana keyframes").check();
    await page
      .getByText("Create keyframe · 15 credits", { exact: true })
      .first()
      .waitFor();
    await page.getByText("Create missing keyframes · 30 credits").waitFor();
    await page
      .getByText("Shot 1", { exact: true })
      .evaluate((el) =>
        window.scrollBy(0, el.getBoundingClientRect().top - 100),
      );
    assert.ok(
      (await page.evaluate(() => document.documentElement.scrollWidth)) <=
        width,
    );
    await page.screenshot({
      path: screenshots + "/keyframes-" + width + ".png",
    });
    await page.getByLabel("Nano Banana keyframes").uncheck();
    await page.getByRole("button", { name: "Listen · 3s" }).click();
    await page.getByRole("button", { name: "Stop", exact: true }).waitFor();
    await page
      .getByRole("button", { name: "Listen · 3s" })
      .waitFor({ timeout: 4800 });
    await navigate("Export");
    await page.getByText("Create a variant", { exact: true }).click();
    for (const name of [
      "Change scene",
      "New opening",
      "Translate",
      "Copy for new price",
    ])
      assert.ok(
        await page.getByRole("button", { name, exact: true }).isVisible(),
      );
    await page
      .getByText("Create a variant", { exact: true })
      .scrollIntoViewIfNeeded();
    await page.screenshot({
      path: screenshots + "/variants-" + width + ".png",
    });
    await page.getByText("Create a variant", { exact: true }).click();
    await navigate("Shoot");
    await page
      .getByRole("button", { name: "AI voiceover", exact: true })
      .click();
    await voice.selectOption("en_female_bright");
    const listen = page.getByLabel("Listen to voiceover");
    await listen.waitFor({ state: "attached" });
    assert.equal(await listen.getAttribute("preload"), "none");
    await page.getByText(/Export blocked by long voiceover/).waitFor();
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
    await page.getByRole("button", { name: /Music only/ }).click();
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
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByText("Add shot", { exact: false }).click();
  await page.getByText("Shot 3", { exact: true }).waitFor();
  await page.getByText("Fine-tune shot").last().click();
  await page.getByRole("button", { name: "Remove" }).last().click();
  await page.getByText("Fine-tune shot").last().click();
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
    await page.getByLabel("Camera direction").first().inputValue(),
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
  // Exercise the real authorization, revision and insert paths without a paid planner call.
  process.env.OPENROUTER_API_KEY = "fixture";
  const originalFetch = globalThis.fetch;
  let responseMode = "hook";
  let target = 6,
    frameCount = 0;
  const photo = await readFile("public/ads/3d-1.jpg");
  process.env.R2_PUBLIC_URL = "https://ad-media.example.test";

  globalThis.fetch = async (input, init) => {
    if (String(input).startsWith(process.env.R2_PUBLIC_URL + "/"))
      return new Response(photo, { headers: { "content-type": "image/jpeg" } });
    if (!String(input).startsWith("https://openrouter.ai/"))
      return originalFetch(input, init);
    const row = {
      sceneSummary: "Reveal the ear cups",
      prompt: "Macro on the padded headband",
      keyframePrompt: "Soft studio light",
      subtitleText: "Listen",
      voiceoverText: "Find your sound.",
    };
    const output =
      responseMode === "analyze"
        ? {
            product: "Black padded ear cups",
            productName: "Headphones",
            audience: "Commuters",
            motivation: "Time to unwind",
            reference: Array.from({ length: frameCount }, (_, i) => ({
              at: i,
              observation: "Detail " + i,
            })),
            concepts: [
              {
                title: "Evening train",
                hook: "Leave the bustle behind",
                story:
                  "A commuter presses play as the lights of the city slide past.",
              },
              {
                title: "Desk break",
                hook: "Give your screen a rest",
                story: "Close the laptop and reach for a favorite album.",
              },
              {
                title: "Weekend walk",
                hook: "What does your city sound like?",
                story:
                  "Match the rhythm of the music to steps along the waterfront.",
              },
            ],
          }
        : responseMode === "write"
          ? {
              script:
                "0–2s   City lights pass a train window.\nOn the train, press play.\n\n2–4s   The listener puts on the headphones.\nListen your way.\n\n4–6s   Product and price.",
            }
          : responseMode === "shot"
            ? {
                ...row,
                prompt: "Evening light on the headphones",
                sceneSummary: "Headphones at sunset",
              }
            : responseMode === "plan"
              ? {
                  appearance: "Black headphones",
                  shots: Array.from(
                    { length: Math.ceil((target - 2) / 8) },
                    () => ({ ...row, durationSeconds: 4 }),
                  ),
                }
              : {
                  ...(responseMode === "localize"
                    ? { cta: "See details" }
                    : {}),
                  shots: responseMode === "hook" ? [row] : [row, row],
                };
    return Response.json({
      id: "fixture",
      model: "google/gemini-2.5-flash",
      created: 1,
      choices: [
        {
          index: 0,
          message: {
            role: "assistant",
            content: JSON.stringify(output),
          },
          finish_reason: "stop",
        },
      ],
      usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
    });
  };
  for (const [name, mode] of [
    ["Copy for new price", "price"],
    ["New opening", "hook"],
    ["Change scene", "scene"],
    ["Translate", "localize"],
  ]) {
    responseMode = mode;
    await page.goto(url + "?project=" + id, { waitUntil: "domcontentloaded" });
    await navigate("Shoot");
    await page.getByText("End card, price & captions").click();
    await page.getByText("Fine-tune shot").first().click();
    await page.getByLabel("Price", { exact: true }).fill("$29");
    await page
      .getByLabel("Call to action", { exact: true })
      .fill("See details");
    await page.getByLabel("Shot duration").first().selectOption("12");
    await page.getByText("12–20s", { exact: true }).waitFor();
    await page.getByText(/Beats 0–4s/).waitFor();
    await navigate("Export");
    const copied = page.waitForResponse((r) =>
      r.url().endsWith("/projects/" + id + "/variant"),
    );
    if (!(await page.getByRole("button", { name, exact: true }).isVisible()))
      await page.getByText("Create a variant", { exact: true }).click();
    await page.getByRole("button", { name, exact: true }).click();
    const res = await copied;
    assert.equal(res.status(), 200);
    const child = await res.json();
    assert.equal(child.parentProjectId, id);
    assert.equal(child.product.variantMode, mode);
    assert.equal(child.product.price, "$29");
    assert.equal(child.product.cta, "See details");
    assert.equal(child.targetDurationSeconds, 22);
    assert.equal(child.latestExportUrl, null);
    assert.equal(
      child.shots[0].shotId === shots[1].shotId,
      mode === "price" || mode === "localize",
    );
    assert.deepEqual(await readOriginal(), original);
    await page.waitForURL(url + "?project=" + child.id);
  }
  console.log(
    "Four variants preserve original export, timeline, price, CTA and revision",
  );
  responseMode = "plan";
  const denied = await ctx.request.post(base + "/api/ad-studio/import-url", {
    data: { url: "https://127.0.0.1/product" },
  });
  assert.equal(denied.status(), 422);
  // Browser fixtures substitute only the storefront, R2 and the model response.
  await page.route("**/api/ad-studio/import-url", (route) =>
    route.fulfill({
      json: {
        title: "Headphones",
        brand: "Studio",
        price: "$29",
        language: "English",
        features: "Over-ear",
        candidateImages: ["https://store.example/a.jpg"],
        previews: ["data:image/jpeg;base64," + photo.toString("base64")],
      },
    }),
  );
  await page.route("**/api/ad-studio/import-images", (route) => {
    const { projectId, images } = route.request().postDataJSON();
    assert.deepEqual(images, ["https://store.example/a.jpg"]);
    return route.fulfill({
      json: {
        images: [
          process.env.R2_PUBLIC_URL +
            "/ad-studio/" +
            uid +
            "/" +
            projectId +
            "/" +
            crypto.randomUUID() +
            ".webp",
        ],
      },
    });
  });
  await page.route("https://ad-media.example.test/**", (route) =>
    route.fulfill({ contentType: "image/jpeg", body: photo }),
  );
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page
    .getByLabel("My projects")
    .locator("option")
    .nth(1)
    .waitFor({ state: "attached" });
  const projectOptions = page.getByLabel("My projects").locator("option");
  await projectOptions.nth(5).waitFor({ state: "attached" });
  const names = (await projectOptions.allTextContents()).slice(1);
  assert.equal(new Set(names).size, 5);
  for (const suffix of [
    "English · 18s",
    "English · 22s · New opening",
    "English · 22s · New scene",
    "English · 22s · Price / CTA",
    "中文 · 22s · Translation",
  ]) {
    assert.ok(
      names.includes("Studio headphones · " + suffix),
      names.join(", "),
    );
  }
  console.log("Project menu distinguishes parent and all four variants");
  await page.getByRole("button", { name: "Product link", exact: true }).click();
  await page.getByLabel("Product URL").fill("https://store.example/lamp");
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await page.getByRole("button", { name: "Photo 1", exact: true }).waitFor();
  assert.equal(
    await page.locator("form input[name=title]").inputValue(),
    "Headphones",
  );
  await page.locator("form summary").last().click();
  await page.locator("#duration").fill("6");
  await page.getByLabel("Quality").selectOption("360p");
  await page.locator("form summary").last().click();
  await page.screenshot({ path: screenshots + "/import-1440.png" });
  async function request(action, button) {
    responseMode = action;
    const wait = page.waitForResponse((r) => r.url().endsWith("/direct"));
    await page.getByRole("button", { name: button }).click();
    const res = await wait;
    const saved = await res.json();
    assert.equal(res.status(), 200, JSON.stringify(saved).slice(0, 350));
    return saved;
  }
  const report = await request("analyze", /Find ad ideas/);
  assert.equal(report.product.creative.analysis.concepts.length, 3);
  await page.getByRole("button", { name: /Evening train/ }).click();
  await page.screenshot({ path: screenshots + "/concept.png", fullPage: true });
  await request("write", /Write script/);
  const scriptField = page.getByLabel(
    "Edit the full script before planning shots",
  );
  await scriptField.fill("Edit before reload");
  await page.reload();
  assert.equal(await scriptField.inputValue(), "Edit before reload");
  await page.getByLabel("Revision notes").fill("Return to the train");
  await request("write", /Revise script/);
  await scriptField.waitFor();
  await page.screenshot({ path: screenshots + "/script.png", fullPage: true });
  responseMode = "plan";
  const planning = page.waitForResponse(
    (r) =>
      r.url().endsWith("/direct") ||
      (r.url().endsWith("/projects") && r.status() >= 400),
  );
  await page.getByRole("button", { name: /Plan storyboard/ }).click();
  assert.equal((await planning).status(), 200);
  await page
    .getByText("Generate shot · 32 credits", { exact: true })
    .waitFor({ timeout: 15000 });
  const childId = new URL(page.url()).searchParams.get("project");
  const [created] =
    await db`select target_duration_seconds,product_profile_json,timeline_config_json from ad_projects where id=${childId}`;
  assert.equal(created.target_duration_seconds, 6);
  assert.equal(created.timeline_config_json.voice, "off");
  assert.equal(created.product_profile_json.templateId, undefined);
  assert.match(
    created.product_profile_json.creative.direction,
    /Evening train/,
  );
  assert.match(created.product_profile_json.creative.script, /press play/);
  console.log(
    "Link fixture → real project + plan routes → six-second draft with a 32-credit four-second shot and free end card",
  );
  await page.route("**/api/ad-studio/upload-url", (route) => {
    const { projectId } = route.request().postDataJSON();
    const publicObjectUrl =
      process.env.R2_PUBLIC_URL +
      "/ad-studio/" +
      uid +
      "/" +
      projectId +
      "/" +
      crypto.randomUUID() +
      ".jpeg";
    return route.fulfill({
      json: { publicObjectUrl, presignedUrl: base + "/fixture-upload" },
    });
  });
  await page.route("**/fixture-upload", (route) =>
    route.fulfill({ status: 200, body: "" }),
  );
  await exec(
    "ffmpeg",
    [
      "-loglevel",
      "error",
      "-f",
      "lavfi",
      "-i",
      "testsrc2=size=320x240:rate=12",
      "-t",
      "2",
      "-f",
      "webm",
      "-c:v",
      "libvpx",
      "-y",
      screenshots + "/reference.webm",
    ],
    { encoding: "buffer" },
  );
  const clip = await readFile(screenshots + "/reference.webm");
  for (target of [37, 45, 60]) {
    // Independent browser cases share a disposable account. Advance its quota window.
    await db`update activity_logs set created_at=now()-interval '2 minutes' where user_id=${uid} and action='ad-creative'`;
    await page.getByRole("button", { name: "New ad", exact: true }).click();
    await page.locator("#duration").fill(String(target));
    if (target === 45) {
      await page
        .getByRole("button", { name: "Product link", exact: true })
        .click();
      await page
        .getByLabel("Product URL")
        .fill("https://store.example/earphones");
      await page.getByRole("button", { name: "Import", exact: true }).click();
      await page
        .getByRole("button", { name: "Photo 1", exact: true })
        .waitFor();
    } else
      await page
        .getByLabel("Product photos")
        .setInputFiles("public/ads/3d-1.jpg");
    await page.locator("form summary").first().click();
    await page
      .getByLabel("Existing script")
      .fill("First listen. Then a product close-up.");
    if (target === 60) {
      frameCount = 8;
      await page.getByLabel("Reference video", { exact: true }).setInputFiles({
        name: "ref.webm",
        mimeType: "video/webm",
        buffer: clip,
      });
    }
    if (target !== 45) {
      const source = await request("analyze", /Review my script/);
      assert.equal(source.product.creative.frames.length, frameCount);
      if (frameCount)
        assert.equal(source.product.creative.analysis.reference.length, 8);
    } else await page.getByRole("button", { name: /Review my script/ }).click();
    await scriptField.waitFor();
    assert.equal(
      await scriptField.inputValue(),
      "First listen. Then a product close-up.",
    );
    const board = await request("plan", /Plan storyboard/);
    assert.equal(board.targetDurationSeconds, target);
    assert.equal(
      board.shots.reduce((n, s) => n + s.durationSeconds, board.endCardSeconds),
      target,
    );
    await page.getByText("Shot 1", { exact: true }).waitFor();
    if (target === 60) {
      await page.getByText("Revise this shot with AI").first().click();
      await page
        .getByLabel("Change request")
        .first()
        .fill("Use an evening setting.");
      const revised = await request("shot", /Rewrite this shot/);
      assert.equal(revised.shots[0].shotId, board.shots[0].shotId);
      assert.equal(revised.shots[0].prompt, "Evening light on the headphones");
      assert.deepEqual(revised.shots.slice(1), board.shots.slice(1));
      await navigate("Concept");
      await page.getByText("Reference · sampled frames").waitFor();
      await page.screenshot({
        path: screenshots + "/reference.png",
        fullPage: true,
      });
    }
    console.log("Guided board", target, board.shots.length, frameCount);
  }
  await page.getByRole("button", { name: "New ad", exact: true }).click();
  await page.route("https://store.example/advert.webm", (route) =>
    route.fulfill({
      headers: { "access-control-allow-origin": "*" },
      contentType: "video/webm",
      body: clip,
    }),
  );
  await page.getByLabel("Product photos").setInputFiles("public/ads/3d-1.jpg");
  await page.locator("form summary").first().click();
  await page
    .getByLabel("Direct video URL")
    .fill("https://store.example/advert.webm");
  const linked = await request("analyze", /Find ad ideas/);
  assert.equal(linked.product.creative.frames.length, 8);
  // The 2s fixture starts sampling at 2% to avoid the initial unloaded frame.
  assert.deepEqual(
    linked.product.creative.frames.map((frame) => frame.at),
    [0.04, 0.08, 0.3, 0.6, 1, 1.4, 1.74, 1.94],
  );
  assert.ok(linked.product.creative.frames.at(-1).at > 1.8);
  console.log("HTTPS direct video sampled in the browser");
  globalThis.fetch = originalFetch;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(base + "/zh/ai-commercial-generator", {
    waitUntil: "domcontentloaded",
  });
  await page
    .getByLabel("我的项目")
    .locator("option")
    .nth(1)
    .waitFor({ state: "attached" });
  await page.getByRole("button", { name: "商品链接", exact: true }).click();
  await page.getByLabel("商品网址").fill("store.example/lamp");
  await page.getByLabel("商品网址").press("Enter");
  const hint = page.getByText("请输入以 https:// 开头的有效商品链接。", {
    exact: true,
  });
  await hint.waitFor();
  assert.equal(
    await page.getByLabel("商品网址").getAttribute("aria-invalid"),
    "true",
  );
  await hint.click({ trial: true });
  const dismiss = page.getByRole("button", {
    name: "Dismiss language suggestion",
  });
  if (await dismiss.isVisible()) {
    await dismiss.click();
    await dismiss.waitFor({ state: "hidden" });
  }
  assert.ok(
    (await page.evaluate(() => document.documentElement.scrollWidth)) <= 390,
  );
  await page.screenshot({ path: screenshots + "/link-validation-zh.png" });
  await page.getByLabel("商品网址").fill("https://store.example/lamp");
  await hint.waitFor({ state: "hidden" });
  await ctx.close();
  console.log("HTTPS validation in English and Chinese, click and Enter");
}
main()
  .catch((e) => {
    console.error(e.name, e.message.slice(0, 2400));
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
