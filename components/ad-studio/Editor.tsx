"use client";
import { useState, useEffect } from "react";
import dynamic from "next/dynamic";
import { estimateAdCredits, studioRates } from "@/lib/ad-studio/duration";
import {
  selected,
  overlongVoice,
  narrationVoice,
  selectedKeyframe,
  KEYFRAME_CREDITS,
  needsVoiceover,
  subtitles,
  editShot,
  shotInput,
  type Shot,
} from "@/lib/ad-studio/model";
import type { AdProject } from "@/lib/db/schema";
import { api, pricing, type Copy } from "./shared";
import { CreativeDesk, initialDraft, draftKey } from "./CreativeDesk";
import type { CreativeRequest } from "@/lib/ad-studio/creative";
import { Steps } from "./Steps";
import { Music, Keyframe, Variants } from "./StudioControls";
import { ShotVoiceover, VoiceSettings } from "./Voiceover";
import css from "./studio.module.css";
const Preview = dynamic(() => import("./CommercialPreviewPlayer"), {
  ssr: false,
});
type Project = AdProject & {
  exportCapabilities: { burnedCaptions: boolean };
  pending: { targetKey: string; status: string }[];
  failures: { target: string; refunded: boolean }[];
};
export function Editor({
  id,
  open,
  t,
}: {
  id: string;
  open: (id?: string) => void;
  t: Copy;
}) {
  const base = "projects/" + id;
  const [stage, setStage] = useState<number>();
  const stageKey = "ad-studio:step:" + id;
  function show(n: number) {
    setStage(n);
    try {
      sessionStorage.setItem(stageKey, String(n));
    } catch {
      /* Optional navigation memory. */
    }
  }
  const [note, revise] = useState({ id: "", text: "" });
  const [p, set] = useState<Project>();
  const [busy, work] = useState(false);
  const [frames, showFrames] = useState<boolean>();
  const [dirty, mark] = useState(false);
  const [error, warn] = useState("");
  const polling = !p || !!p.pending?.length || p.status === "planning";
  useEffect(() => {
    if (!polling || busy) return;
    let stopped = false;
    const timer = setTimeout(
      () =>
        api(base)
          .then((project) => {
            if (stopped) return;
            if (!p && !project.pending.length && !project.latestExportUrl) {
              try {
                const prior = Number(sessionStorage.getItem(stageKey));
                if (
                  Number.isInteger(prior) &&
                  prior >= 1 &&
                  prior <= (project.shots.length ? 5 : 3)
                )
                  setStage(prior);
              } catch {
                /* Default to the latest saved stage. */
              }
            }
            set(project);
          })
          .catch((e) => warn(e.message)),
      p ? 5500 : 0,
    );
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [base, p, polling, busy, stageKey]);
  if (!p)
    return (
      <p role="status">{error || t("Opening storyboard…", "正在打开分镜…")}</p>
    );
  const step =
    stage ??
    (p.latestExportUrl
      ? 5
      : p.shots.length
        ? 4
        : p.product.creative?.script
          ? 3
          : 2);
  const enableFrames = frames ?? p.product.keyframes ?? false;
  const missingFrames = p.shots.filter((s) => !selectedKeyframe(s)).length;
  const srt =
    p.exportCapabilities?.burnedCaptions === false && p.timeline.captions
      ? subtitles(p.shots)
      : "";
  const ready = p.shots.length > 0 && p.shots.every(selected);
  const voice = p.timeline.voice;
  const over = p.shots.findIndex((s) => overlongVoice(s, voice));
  const missingLines = p.shots.filter((s) => needsVoiceover(s, voice)).length;
  const missing = p.shots.filter((s) => !selected(s));
  const cost = estimateAdCredits(
    missing.map((s) => s.durationSeconds),
    p.resolution,
  );
  const valid =
    p.targetDurationSeconds >= 6 &&
    p.targetDurationSeconds <= 120 &&
    p.shots.every((s) => s.prompt.trim());
  function update(next: Partial<Project>) {
    show(step);
    const value = { ...p!, ...next, latestExportUrl: null };
    value.targetDurationSeconds = value.shots.reduce(
      (n, s) => n + s.durationSeconds,
      value.endCardSeconds,
    );
    set(value);
    mark(true);
  }
  async function direct(input: CreativeRequest) {
    if (!p || busy || dirty) return;
    work(true);
    warn("");
    try {
      const next: AdProject = await api(base + "/direct", "POST", input);
      if (input.action !== "shot") {
        try {
          sessionStorage.removeItem(draftKey(id));
        } catch {
          /* session storage disabled */
        }
      }
      if (next.id !== id) {
        try {
          sessionStorage.setItem(
            "ad-studio:step:" + next.id,
            input.action === "analyze"
              ? "2"
              : input.action === "write"
                ? "3"
                : "4",
          );
        } catch {
          /* Optional navigation memory. */
        }
        open(next.id);
        return;
      }
      set({ ...p, ...next });
      revise({ id: "", text: "" });
      show(input.action === "analyze" ? 2 : input.action === "write" ? 3 : 4);
    } catch (e) {
      warn((e as Error).message);
    } finally {
      work(false);
    }
  }
  async function run(action: string, options?: Record<string, string>) {
    if (!p || busy) return;
    work(true);
    warn("");
    try {
      if (action === "delete") {
        await api(base, "DELETE");
        open();
        return;
      }
      const draft = () => ({
        shots: p.shots.map((s) => shotInput.parse(s)),
        timeline: p.timeline,
        endCardSeconds: p.endCardSeconds,
        price: p.product.price,
        cta: p.product.cta,
        revision: p.revision,
      });
      if (["price", "hook", "localize", "scene"].includes(action)) {
        const next = await api(base + "/variant", "POST", {
          ...draft(),
          mode: action,
          ...options,
        });
        open(next.id);
        return;
      }
      let revision = p.revision;
      if (dirty) {
        const saved = await api(base, "PATCH", draft());
        revision = saved.revision;
        set({ ...p, ...saved });
        mark(false);
      }
      if (action) {
        const result = await api(
          base + "/" + action,
          "POST",
          { revision },
          crypto.randomUUID(),
        );
        if (result.insufficient?.length)
          warn(
            t("Insufficient credits. Shots skipped", "积分不足，已跳过镜头数") +
              " " +
              result.insufficient.length,
          );
      }
      set(await api(base));
    } catch (e) {
      warn((e as Error).message);
    } finally {
      work(false);
    }
  }
  return (
    <div>
      <Steps
        step={step}
        t={t}
        max={p.shots.length ? 5 : 3}
        disabled={busy || polling}
        go={(n) => {
          if (n < 4 && dirty) {
            warn(
              t(
                "Save shot changes before going back.",
                "请先保存分镜修改再返回。",
              ),
            );
            return;
          }
          warn("");
          show(n);
        }}
      />
      <h2>
        {p.title} · {p.targetDurationSeconds}s · {p.resolution} ·{" "}
        {p.aspectRatio}
      </h2>
      {error && (
        <p role="alert">
          {error}{" "}
          {error.includes("credits") && (
            <a href={pricing}>{t("See plans", "查看套餐")}</a>
          )}
        </p>
      )}
      {!valid && p.shots.length > 0 && (
        <p role="alert">
          {t(
            "Use 6–120 seconds and fill every prompt.",
            "请将总时长调整为 6～120 秒并填写每镜提示词。",
          )}
        </p>
      )}
      {p.pending.length > 0 && (
        <p role="status">
          {t("Processing", "处理中")} · {p.pending.length}
        </p>
      )}
      {p.failures.length > 0 && (
        <p>
          {t("Recent failed attempts", "最近失败记录")} ·{" "}
          {p.failures
            .map((f) =>
              f.refunded
                ? t("Credits refunded", "积分已退回")
                : t("Export failed", "导出失败"),
            )
            .join(" · ")}
        </p>
      )}
      {busy && <p role="status">{t("Working on your ad…", "正在处理广告…")}</p>}
      {step <= 3 ? (
        <>
          <CreativeDesk
            key={p.revision}
            p={p}
            t={t}
            step={step}
            go={show}
            submit={direct}
            busy={busy || polling}
          />
          <button
            disabled={busy || polling}
            onClick={() => {
              if (confirm(t("Delete this project?", "确认删除项目？")))
                void run("delete");
            }}
          >
            {t("Delete project", "删除项目")}
          </button>
        </>
      ) : (
        <fieldset disabled={polling || busy} className={css.studio}>
          <div className={css.form}>
            {step === 5 ? (
              <div className={css.form}>
                <h2>{t("Final review", "成片检查")}</h2>
                <p>
                  {t(
                    "Check product details, offers and caption placement in the preview.",
                    "请预览并核实商品外观、优惠信息和字幕位置。",
                  )}
                </p>
                <strong>
                  {p.product.brand} {p.product.price} {p.product.cta}
                </strong>
                {p.shots.map((s, i) => (
                  <article key={s.shotId} className={css.shot}>
                    <strong>
                      {i + 1} · {s.durationSeconds}s ·{" "}
                      {selected(s)
                        ? t("Ready", "已生成")
                        : t("Needs footage", "待生成")}
                    </strong>
                    <p>{s.sceneSummary}</p>
                    <p>{s.subtitleText}</p>
                    {voice !== "off" && <p>{s.voiceoverText}</p>}
                  </article>
                ))}
                <button onClick={() => show(4)}>
                  {t("Edit shots", "返回修改分镜")}
                </button>
              </div>
            ) : (
              <>
                <small>
                  {p.resolution} · {studioRates[p.resolution]}{" "}
                  {t(
                    "credits/s of generated footage",
                    "积分/秒，仅计生成的动态画面",
                  )}
                </small>
                {p.shots.map((s, i) => {
                  const start = p.shots
                    .slice(0, i)
                    .reduce((sum, item) => sum + item.durationSeconds, 0);
                  const change = (patch: Partial<Shot>) =>
                    update({
                      shots: p.shots.map((item) =>
                        item === s ? editShot({ ...s, ...patch }, s) : item,
                      ),
                    });
                  const move = (by: number) => {
                    const shots = p.shots.slice();
                    shots.splice(i, 1);
                    shots.splice(i + by, 0, s);
                    update({ shots });
                  };
                  return (
                    <article className={css.shot} key={s.shotId}>
                      <div className={css.line}>
                        <b>
                          {t("Shot", "分镜")} {i + 1}
                        </b>
                        <small>
                          <span>
                            {start}–{start + s.durationSeconds}s
                          </span>
                          {s.beats.length > 1 && (
                            <span>
                              {" "}
                              · {t("Beats", "镜内节拍")} {s.beats.join(" / ")}
                            </span>
                          )}{" "}
                          {s.stale && t("· Regenerate this shot", "· 需重做")}
                        </small>
                      </div>
                      <p>
                        {s.sceneSummary ||
                          t("Show the product in detail", "展示商品细节")}
                      </p>
                      <details className={css.tune}>
                        <summary>
                          {t("Revise this shot with AI", "用 AI 修改这一镜")}
                        </summary>
                        <input
                          aria-label={t("Change request", "单镜修改意见")}
                          placeholder={t(
                            "Move this scene to a bedroom",
                            "把场景改成卧室",
                          )}
                          maxLength={600}
                          value={note.id === s.shotId ? note.text : ""}
                          onChange={(e) =>
                            revise({ id: s.shotId, text: e.target.value })
                          }
                        />
                        <button
                          disabled={
                            dirty || note.id !== s.shotId || !note.text.trim()
                          }
                          onClick={() =>
                            direct({
                              ...initialDraft(p),
                              script: "",
                              revision: p.revision,
                              action: "shot",
                              shotId: s.shotId,
                              instruction: note.text,
                            })
                          }
                        >
                          {dirty
                            ? t("Save edits first", "请先保存编辑")
                            : t("Rewrite this shot", "只改本镜")}
                        </button>
                      </details>
                      <label>
                        {t("On-screen text", "画面大字")}
                        <input
                          aria-label={t("Caption", "字幕")}
                          maxLength={80}
                          placeholder={t("Caption", "字幕")}
                          value={s.subtitleText}
                          onChange={(e) =>
                            change({ subtitleText: e.target.value })
                          }
                        />
                      </label>
                      {(enableFrames || !!s.keyframeVersions?.length) && (
                        <Keyframe
                          s={s}
                          change={change}
                          valid={valid}
                          t={t}
                          generate={() =>
                            run("shots/" + s.shotId + "/keyframe")
                          }
                        />
                      )}
                      <details className={css.tune}>
                        <summary>{t("Fine-tune shot", "高级微调")}</summary>
                        <div className={css.line}>
                          {" "}
                          <select
                            aria-label={t("Shot duration", "镜头秒数")}
                            value={s.durationSeconds}
                            onChange={(e) =>
                              change({ durationSeconds: +e.target.value })
                            }
                          >
                            {Array.from({ length: 13 }, (_, n) => (
                              <option key={n} value={n + 3}>
                                {n + 3}s
                              </option>
                            ))}
                          </select>
                          <button
                            aria-label={t("Move up", "上移")}
                            disabled={!i}
                            onClick={() => move(-1)}
                          >
                            ↑
                          </button>
                          <button
                            aria-label={t("Move down", "下移")}
                            disabled={i === p.shots.length - 1}
                            onClick={() => move(1)}
                          >
                            ↓
                          </button>
                          <button
                            disabled={p.shots.length === 1}
                            onClick={() =>
                              update({
                                shots: p.shots.filter((item) => item !== s),
                              })
                            }
                          >
                            {t("Remove", "删除")}
                          </button>
                        </div>{" "}
                        <textarea
                          aria-label={t("Camera direction", "画面提示词")}
                          maxLength={2000}
                          rows={3}
                          value={s.prompt}
                          onChange={(e) => change({ prompt: e.target.value })}
                        />
                        <textarea
                          aria-label={t("Keyframe prompt", "定妆提示词")}
                          maxLength={2000}
                          rows={2}
                          placeholder={t(
                            "Use camera direction for the keyframe",
                            "留空则使用画面提示词",
                          )}
                          value={s.keyframePrompt ?? ""}
                          onChange={(e) =>
                            change({ keyframePrompt: e.target.value })
                          }
                        />
                      </details>
                      {i === 0 && !selected(s) && (
                        <small>
                          {t(
                            "Test this shot first to check product details.",
                            "建议先试拍本镜，核对商品细节。",
                          )}
                        </small>
                      )}
                      <div className={css.line}>
                        {!!s.versions.length && (
                          <select
                            aria-label={t("Version", "选择版本")}
                            value={selected(s)?.id ?? ""}
                            onChange={(e) => {
                              const v = s.versions.find(
                                (item) => item.id === e.target.value,
                              )!;
                              const [durationSeconds, prompt, frameId] =
                                JSON.parse(v.fingerprint);
                              change({
                                selectedAssetId: v.id,
                                selectedKeyframeId: frameId ?? null,
                                keyframePrompt:
                                  s.keyframeVersions?.find(
                                    (item) => item.id === frameId,
                                  )?.fingerprint ?? s.keyframePrompt,
                                durationSeconds,
                                prompt,
                              });
                            }}
                          >
                            {!selected(s) && (
                              <option value="" disabled>
                                {t("Restore version", "恢复版本")}
                              </option>
                            )}
                            {s.versions.map((v, n) => (
                              <option value={v.id} key={v.id}>
                                V{n + 1}
                              </option>
                            ))}
                          </select>
                        )}
                        <button
                          disabled={!valid}
                          onClick={() => run("shots/" + s.shotId + "/generate")}
                        >
                          {selected(s)
                            ? t("Redo", "重做")
                            : t("Generate shot", "单镜试拍")}{" "}
                          ·{" "}
                          {estimateAdCredits([s.durationSeconds], p.resolution)}{" "}
                          {t("credits", "积分")}
                        </button>
                      </div>
                      {voice !== "off" && (
                        <ShotVoiceover
                          shot={s}
                          voice={voice}
                          change={change}
                          valid={valid}
                          generate={() =>
                            run("shots/" + s.shotId + "/voiceover")
                          }
                          t={t}
                        />
                      )}
                    </article>
                  );
                })}
                <button
                  disabled={p.shots.length >= 40}
                  onClick={() =>
                    update({
                      shots: [
                        ...p.shots,
                        editShot({
                          shotId: crypto.randomUUID(),
                          durationSeconds: 4,
                          prompt: "",
                          subtitleText: "",
                        }),
                      ],
                    })
                  }
                >
                  + {t("Add shot", "新增分镜")}
                </button>
              </>
            )}
          </div>
          <div className={css.tools}>
            {p.shots.length > 0 && (
              <>
                <Preview p={p} />
                {!ready && (
                  <small>
                    {t(
                      "Preview uses keyframes or product photos until each shot is ready.",
                      "未生成的镜头优先预览定妆图或商品图。",
                    )}
                  </small>
                )}
                <div className={css.segment}>
                  <button
                    aria-pressed={voice === "off"}
                    onClick={() =>
                      update({ timeline: { ...p.timeline, voice: "off" } })
                    }
                  >
                    {t("Music only · recommended", "纯音乐 · 推荐")}
                  </button>
                  <button
                    aria-pressed={voice !== "off"}
                    onClick={() =>
                      update({
                        timeline: {
                          ...p.timeline,
                          voice:
                            voice !== "off"
                              ? voice
                              : narrationVoice(p.language),
                        },
                      })
                    }
                  >
                    {t("AI voiceover", "AI 配音")}
                  </button>
                </div>
                {voice !== "off" && (
                  <VoiceSettings
                    t={t}
                    voice={voice}
                    count={missingLines}
                    setVoice={(value) =>
                      update({ timeline: { ...p.timeline, voice: value } })
                    }
                    valid={valid}
                    generate={() => run("generate-voiceover-batch")}
                  />
                )}
                <Music
                  key={p.timeline.music}
                  t={t}
                  music={p.timeline.music}
                  change={(music) =>
                    update({ timeline: { ...p.timeline, music } })
                  }
                />
                <label>
                  <input
                    type="checkbox"
                    checked={enableFrames}
                    onChange={(e) => showFrames(e.target.checked)}
                  />{" "}
                  {t("Nano Banana keyframes", "Nano Banana 定妆首帧")}
                </label>
                {enableFrames && missingFrames > 0 && (
                  <button
                    disabled={!valid}
                    onClick={() => run("generate-keyframe-batch")}
                  >
                    {t("Create missing keyframes", "补齐定妆图")} ·{" "}
                    {missingFrames * KEYFRAME_CREDITS} {t("credits", "积分")}
                  </button>
                )}
                <details className={css.tune}>
                  <summary>
                    {t("End card, price & captions", "片尾、价格和字幕")}
                  </summary>
                  <div className={css.grid}>
                    <label>
                      {t("End card", "片尾")}
                      <select
                        value={p.endCardSeconds}
                        onChange={(e) =>
                          update({ endCardSeconds: +e.target.value })
                        }
                      >
                        {[0, 1, 2, 3, 4].map((n) => (
                          <option key={n} value={n}>
                            {n}s
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      {t("Text position", "大字位置")}
                      <select
                        value={p.timeline.captionPosition ?? "center"}
                        onChange={(e) =>
                          update({
                            timeline: {
                              ...p.timeline,
                              captionPosition:
                                e.target.value === "lower" ? "lower" : "center",
                            },
                          })
                        }
                      >
                        <option value="center">{t("Center", "居中")}</option>
                        <option value="lower">{t("Lower", "中下")}</option>
                      </select>
                    </label>
                    {(["price", "cta"] as const).map((k) => (
                      <label key={k}>
                        {k === "price"
                          ? t("Price", "价格")
                          : t("Call to action", "行动文案")}
                        <input
                          value={p.product[k]}
                          maxLength={k === "price" ? 32 : 48}
                          onChange={(e) =>
                            update({
                              product: { ...p.product, [k]: e.target.value },
                            })
                          }
                        />
                      </label>
                    ))}
                    {(["captions", "safe"] as const).map((k) => (
                      <label key={k}>
                        <input
                          type="checkbox"
                          checked={p.timeline[k]}
                          onChange={(e) =>
                            update({
                              timeline: {
                                ...p.timeline,
                                [k]: e.target.checked,
                              },
                            })
                          }
                        />{" "}
                        {k === "safe"
                          ? t("9:16 guides", "竖屏安全区")
                          : t("Captions", "字幕")}
                      </label>
                    ))}
                  </div>
                </details>
                {step === 5 && srt && (
                  <div>
                    <small>
                      {t(
                        "This export needs a separate subtitle file.",
                        "本次导出需另存字幕文件。",
                      )}
                    </small>{" "}
                    <a
                      download="captions.srt"
                      href={
                        "data:application/x-subrip;charset=utf-8," +
                        encodeURIComponent(srt)
                      }
                    >
                      {t("Download SRT", "下载 SRT 字幕")}
                    </a>
                  </div>
                )}
                {over >= 0 && (
                  <p role="alert">
                    {t("Voiceover exceeds shot", "口播超过镜头时长")} {over + 1}{" "}
                    ·{" "}
                    {t(
                      "Shorten the line or extend the shot before exporting.",
                      "请缩短口播或延长镜头再导出。",
                    )}
                  </p>
                )}
                {step === 4 && (
                  <button onClick={() => show(5)}>
                    {t("Review timeline", "预览完整时间线")}
                  </button>
                )}
                {(step === 5 || !ready) && (
                  <button
                    className={css.primary}
                    disabled={
                      !valid || (ready && (missingLines > 0 || over >= 0))
                    }
                    onClick={() => run(ready ? "export" : "generate-batch")}
                  >
                    {ready
                      ? t("Export MP4", "导出 MP4")
                      : t("Generate missing shots", "生成剩余分镜") +
                        " · " +
                        cost +
                        t(" credits", " 积分")}
                  </button>
                )}
                {step === 5 && p.latestExportUrl && (
                  <>
                    <video controls src={p.latestExportUrl} />
                    <a
                      download
                      target="_blank"
                      rel="noreferrer"
                      href={p.latestExportUrl}
                    >
                      {t("Download MP4", "下载 MP4")}
                    </a>
                  </>
                )}
                <div className={css.line}>
                  <button disabled={!valid || !dirty} onClick={() => run("")}>
                    {t("Save", "保存")}
                  </button>
                </div>
                {step === 5 && (
                  <details
                    className={css.tune}
                    open={!!p.latestExportUrl || undefined}
                  >
                    <summary>{t("Create a variant", "一键生成变体")}</summary>
                    <Variants p={p} t={t} valid={valid} run={run} />
                  </details>
                )}
              </>
            )}
            <button
              onClick={() => {
                if (confirm(t("Delete this project?", "确认删除项目？")))
                  void run("delete");
              }}
            >
              {t("Delete project", "删除项目")}
            </button>
          </div>
        </fieldset>
      )}
    </div>
  );
}
