"use client";
import { useState, useEffect } from "react";
import dynamic from "next/dynamic";
import { estimateAdCredits } from "@/lib/ad-studio/duration";
import {
  selected,
  needsVoiceover,
  subtitles,
  editShot,
  shotInput,
  type Shot,
} from "@/lib/ad-studio/model";
import type { AdProject } from "@/lib/db/schema";
import { api, pricing, type Copy } from "./shared";
import { ShotVoiceover, VoiceSettings } from "./Voiceover";
import css from "./studio.module.css";
const Preview = dynamic(() => import("./CommercialPreviewPlayer"), {
  ssr: false,
});
type Project = AdProject & {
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
  const [p, set] = useState<Project>();
  const [busy, work] = useState(false);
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
            if (!stopped) set(project);
          })
          .catch((e) => warn(e.message)),
      p ? 5500 : 0,
    );
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [base, p, polling, busy]);
  if (!p)
    return (
      <p role="status">{error || t("Opening storyboard…", "正在打开分镜…")}</p>
    );
  const srt = p.timeline.captions ? subtitles(p.shots) : "";
  const ready = p.shots.length > 0 && p.shots.every(selected);
  const voice = p.timeline.voice;
  const missingLines = p.shots.filter((s) => needsVoiceover(s, voice)).length;
  const missing = p.shots.filter((s) => !selected(s));
  const cost = estimateAdCredits(
    missing.map((s) => s.durationSeconds),
    p.resolution,
  );
  const valid =
    p.targetDurationSeconds >= 15 &&
    p.targetDurationSeconds <= 120 &&
    p.shots.every((s) => s.prompt.trim());
  function update(next: Partial<Project>) {
    const value = { ...p!, ...next, latestExportUrl: null };
    value.targetDurationSeconds = value.shots.reduce(
      (n, s) => n + s.durationSeconds,
      value.endCardSeconds,
    );
    set(value);
    mark(true);
  }
  async function run(action: string) {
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
      if (action === "opening" || action === "price") {
        const next = await api(base + "/variant", "POST", {
          ...draft(),
          opening: action === "opening",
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
      <h2>
        {p.title} · {p.targetDurationSeconds}s · {p.resolution} ·{" "}
        {p.aspectRatio}
      </h2>
      {error && (
        <p role="alert">
          {error} <a href={pricing}>{t("See plans", "查看套餐")}</a>
        </p>
      )}
      {!valid && p.shots.length > 0 && (
        <p role="alert">
          {t(
            "Use 15–120 seconds and fill every prompt.",
            "请将总时长调整为 15～120 秒并填写每镜提示词。",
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
      <fieldset disabled={polling || busy} className={css.studio}>
        <div className={css.form}>
          {p.shots.length === 0 ? (
            <button className={css.primary} onClick={() => run("plan")}>
              {t("Plan storyboard", "生成分镜")}
            </button>
          ) : (
            <>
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
                    </div>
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
                    <textarea
                      aria-label={t("Camera direction", "画面提示词")}
                      maxLength={2000}
                      rows={3}
                      value={s.prompt}
                      onChange={(e) => change({ prompt: e.target.value })}
                    />
                    <input
                      aria-label={t("Caption", "字幕")}
                      maxLength={80}
                      placeholder={t("Caption", "字幕")}
                      value={s.subtitleText}
                      onChange={(e) => change({ subtitleText: e.target.value })}
                    />
                    <div className={css.line}>
                      {!!s.versions.length && (
                        <select
                          aria-label={t("Version", "选择版本")}
                          value={s.selectedAssetId ?? ""}
                          onChange={(e) => {
                            const v = s.versions.find(
                              (item) => item.id === e.target.value,
                            )!;
                            const [durationSeconds, prompt] = JSON.parse(
                              v.fingerprint,
                            );
                            change({
                              selectedAssetId: v.id,
                              durationSeconds,
                              prompt,
                            });
                          }}
                        >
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
                        · {estimateAdCredits([s.durationSeconds], p.resolution)}{" "}
                        {t("credits", "积分")}
                      </button>
                    </div>
                    {voice !== "off" && (
                      <ShotVoiceover
                        shot={s}
                        voice={voice}
                        change={change}
                        valid={valid}
                        generate={() => run("shots/" + s.shotId + "/voiceover")}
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
                    "Unfinished shots use your product photo in preview.",
                    "未生成的镜头使用商品图预览。",
                  )}
                </small>
              )}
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
                  {t("Music", "配乐")}
                  <select
                    value={p.timeline.music}
                    onChange={(e) =>
                      update({
                        timeline: {
                          ...p.timeline,
                          music: e.target.value as Project["timeline"]["music"],
                        },
                      })
                    }
                  >
                    {[
                      "pulse",
                      "dawn",
                      "drift",
                      "bloom",
                      "glass",
                      "tide",
                      "off",
                    ].map((m) => (
                      <option key={m}>{m}</option>
                    ))}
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
                          timeline: { ...p.timeline, [k]: e.target.checked },
                        })
                      }
                    />{" "}
                    {k === "safe"
                      ? t("9:16 guides", "竖屏安全区")
                      : t("Captions", "字幕")}
                  </label>
                ))}
              </div>
              {srt && (
                <div>
                  <small>
                    {t(
                      "Cloud exports use a separate subtitle file. Local exports include captions in the video.",
                      "云端导出请另存字幕，本地转码会把字幕嵌入视频。",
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
              <button
                className={css.primary}
                disabled={!valid || (ready && missingLines > 0)}
                onClick={() => run(ready ? "export" : "generate-batch")}
              >
                {ready
                  ? t("Export MP4", "导出 MP4")
                  : t("Generate missing shots", "生成剩余分镜") +
                    " · " +
                    cost +
                    t(" credits", " 积分")}
              </button>
              {p.latestExportUrl && (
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
                <button disabled={!valid} onClick={() => run("opening")}>
                  {t("New opening", "换开头副本")}
                </button>
                <button disabled={!valid} onClick={() => run("price")}>
                  {t("Copy for new price", "改价副本")}
                </button>
              </div>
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
    </div>
  );
}
