import { useEffect, useRef, useState } from "react";
import type { AdProject } from "@/lib/db/schema";
import {
  KEYFRAME_CREDITS,
  selectedKeyframe,
  type Shot,
} from "@/lib/ad-studio/model";
import { languages } from "@/lib/ad-studio/templates";
import type { Copy } from "./shared";
import css from "./studio.module.css";

type Track = AdProject["timeline"]["music"];
export function Music({
  music,
  change,
  t,
}: {
  music: Track;
  change: (track: Track) => void;
  t: Copy;
}) {
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, play] = useState(false);
  const [failed, fail] = useState(false);
  const labels: Record<Track, string> = {
    pulse: t("Pulse · energetic", "Pulse · 动感"),
    dawn: t("Dawn · warm", "Dawn · 温暖"),
    drift: t("Drift · relaxed", "Drift · 松弛"),
    bloom: t("Bloom · bright", "Bloom · 轻快"),
    glass: t("Glass · minimal", "Glass · 极简"),
    tide: t("Tide · flowing", "Tide · 舒缓"),
    off: t("Off", "无配乐"),
  };
  useEffect(() => {
    if (!playing) return;
    const timer = setTimeout(() => audio.current?.pause(), 3000);
    return () => clearTimeout(timer);
  }, [playing]);
  return (
    <>
      <div className={css.line}>
        <label>
          {t("Music", "配乐")}
          <select
            value={music}
            onChange={(e) => change(e.target.value as Track)}
          >
            {(Object.keys(labels) as Track[]).map((m) => (
              <option key={m} value={m}>
                {labels[m]}
              </option>
            ))}
          </select>
        </label>
        {music !== "off" && (
          <>
            <audio
              ref={audio}
              preload="none"
              src={"/ads/" + music + ".mp3"}
              onPlaying={() => play(true)}
              onPause={() => play(false)}
            />
            <button
              onClick={() => {
                const el = audio.current;
                if (!el) return;
                if (!el.paused) {
                  el.pause();
                  return;
                }
                fail(false);
                el.currentTime = 0;
                void el.play().catch(() => fail(true));
              }}
            >
              {playing ? t("Stop", "停止") : t("Listen · 3s", "试听 3 秒")}
            </button>
          </>
        )}
      </div>
      {failed && (
        <small role="alert">{t("Audio unavailable", "暂时无法播放")}</small>
      )}
    </>
  );
}

export function Keyframe({
  s,
  change,
  t,
  valid,
  generate,
}: {
  s: Shot;
  change: (patch: Partial<Shot>) => void;
  t: Copy;
  valid: boolean;
  generate: () => void;
}) {
  const frame = selectedKeyframe(s);
  return (
    <div className={css.line}>
      {frame && (
        <a
          href={frame.url}
          target="_blank"
          rel="noreferrer"
          aria-label={t("View keyframe", "查看定妆图")}
          className={css.frame}
          style={{ backgroundImage: "url(" + frame.url + ")" }}
        />
      )}
      {!!s.keyframeVersions?.length && (
        <select
          aria-label={t("Keyframe version", "定妆版本")}
          value={frame?.id ?? ""}
          onChange={(e) => {
            const selected = s.keyframeVersions?.find(
              (v) => v.id === e.target.value,
            );
            change({
              selectedKeyframeId: selected?.id ?? null,
              keyframePrompt: selected?.fingerprint ?? s.keyframePrompt,
            });
          }}
        >
          <option value="">{t("Product photos", "原商品图")}</option>
          {s.keyframeVersions.map((v, i) => (
            <option key={v.id} value={v.id}>
              {t("Frame", "定妆")} {i + 1}
            </option>
          ))}
        </select>
      )}
      <button disabled={!valid} onClick={generate}>
        {frame
          ? t("Redo keyframe", "重做定妆")
          : t("Create keyframe", "生成定妆图")}{" "}
        · {KEYFRAME_CREDITS} {t("credits", "积分")}
      </button>
    </div>
  );
}

export function Variants({
  p,
  t,
  valid,
  run,
}: {
  p: AdProject;
  t: Copy;
  valid: boolean;
  run: (mode: string, options?: Record<string, string>) => void;
}) {
  const targets = Object.values(languages).filter(
    (lang) => lang !== p.language,
  );
  const [language, select] = useState(targets[0]);
  const [scene, setScene] = useState("");
  return (
    <div className={css.variants}>
      <small>
        {t(
          "Keep the original. Generating new footage, keyframes or voiceovers costs credits.",
          "原片保留，仅在生成新素材时扣积分。",
        )}
      </small>
      {!p.endCardSeconds && (
        <small>
          {t(
            "Enable an end card to display the price and call to action.",
            "需启用片尾才能显示价格和行动文案。",
          )}
        </small>
      )}
      <div className={css.grid}>
        <button disabled={!valid} onClick={() => run("hook")}>
          {t("New opening", "换开场钩子")}
        </button>
        <button disabled={!valid} onClick={() => run("price")}>
          {t("Copy for new price", "改价或行动文案")}
        </button>
      </div>
      <div className={css.grid}>
        <input
          aria-label={t("New setting", "新场景")}
          placeholder={t("e.g. Sunlit kitchen", "例如，阳光厨房")}
          maxLength={240}
          value={scene}
          onChange={(e) => setScene(e.target.value)}
        />
        <button disabled={!valid} onClick={() => run("scene", { scene })}>
          {t("Change scene", "换场景")}
        </button>
        <select
          aria-label={t("Target language", "目标语言")}
          value={language}
          onChange={(e) => select(e.target.value)}
        >
          {targets.map((lang) => (
            <option key={lang}>{lang}</option>
          ))}
        </select>
        <button disabled={!valid} onClick={() => run("localize", { language })}>
          {t("Translate", "翻译多语种")}
        </button>
      </div>
    </div>
  );
}
