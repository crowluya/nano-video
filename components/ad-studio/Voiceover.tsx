"use client";
import {
  VOICE_PRESETS,
  selectedVoiceover,
  TTS_SHOT_CREDITS,
  type Voice,
  type Shot,
} from "@/lib/ad-studio/model";
import type { Copy } from "./shared";
import css from "./studio.module.css";

export function VoiceSettings({
  voice,
  setVoice,
  count,
  generate,
  valid,
  t,
}: {
  voice: Voice;
  setVoice: (voice: Voice) => void;
  count: number;
  generate: () => void;
  valid: boolean;
  t: Copy;
}) {
  const labels: Record<Voice, string> = {
    off: t("Off", "关闭"),
    en_female_warm: t("English · Warm female", "英语 · 温暖女声"),
    en_male_trust: t("English · Confident male", "英语 · 沉稳男声"),
    en_female_bright: t("English · Bright female", "英语 · 明快女声"),
    zh_female_promo: t("Mandarin · Sweet female", "普通话 · 甜美女声"),
    zh_male_steady: t("Mandarin · Steady male", "普通话 · 沉稳男声"),
    zh_female_soft: t("Mandarin · Gentle female", "普通话 · 柔和女声"),
  };
  return (
    <>
      <label>
        {t("Voice", "配音")}
        <select
          value={voice}
          onChange={(e) => setVoice(e.target.value as Voice)}
        >
          {VOICE_PRESETS.map((id) => (
            <option key={id} value={id}>
              {labels[id]}
            </option>
          ))}
        </select>
      </label>
      {count > 0 && (
        <>
          <button disabled={!valid} onClick={generate}>
            {t("Generate missing voiceovers", "批量生成配音")} ·{" "}
            {count * TTS_SHOT_CREDITS} {t("credits", "积分")}
          </button>
          <small>
            {t(
              "Generate missing lines or turn voice off to export.",
              "请补齐缺失的配音或关闭配音后再导出。",
            )}
          </small>
        </>
      )}
    </>
  );
}

export function ShotVoiceover({
  shot,
  voice,
  change,
  generate,
  valid,
  t,
}: {
  shot: Shot;
  voice: Voice;
  change: (patch: Partial<Shot>) => void;
  generate: () => void;
  valid: boolean;
  t: Copy;
}) {
  const asset = selectedVoiceover(shot, voice);
  const versions =
    shot.voiceoverVersions?.filter(
      (a) => JSON.parse(a.fingerprint)[0] === voice,
    ) ?? [];
  const chinese = voice.startsWith("zh_");
  const text = shot.voiceoverText ?? "";
  const count = chinese
    ? Array.from(text.replace(/\s/g, "")).length
    : text.trim().split(/\s+/).filter(Boolean).length;
  const limit = Math.floor(shot.durationSeconds * (chinese ? 3.6 : 2.3));
  return (
    <div className={css.voice}>
      <label>
        {t("Voiceover", "口播词")}
        <textarea
          rows={2}
          maxLength={300}
          placeholder={t("Leave blank for no narration", "留空则本镜无口播")}
          value={text}
          onChange={(e) => change({ voiceoverText: e.target.value })}
        />
      </label>
      <small>
        {count} {chinese ? t("characters", "字") : t("words", "词")} ·{" "}
        {t("Aim for about", "建议约")} {limit}{" "}
        {chinese ? t("characters", "字") : t("words", "词")}
      </small>
      <div className={css.line}>
        {versions.length > 0 && (
          <select
            aria-label={t("Voiceover version", "配音版本")}
            value={asset?.id ?? ""}
            onChange={(e) => {
              const v = versions.find((a) => a.id === e.target.value);
              if (v)
                change({
                  selectedVoiceoverId: v.id,
                  voiceoverText: JSON.parse(v.fingerprint)[1],
                });
            }}
          >
            {!asset && (
              <option value="" disabled>
                {t("Restore version", "恢复版本")}
              </option>
            )}
            {versions.map((a, i) => (
              <option value={a.id} key={a.id}>
                V{i + 1} · {(a.durationMs / 1000).toFixed(2)}s
              </option>
            ))}
          </select>
        )}
        {!!text.trim() && (
          <button disabled={!valid} onClick={generate}>
            {asset
              ? t("Redo voice", "重新配音")
              : t("Generate voice", "生成配音")}{" "}
            · {TTS_SHOT_CREDITS} {t("credits", "积分")}
          </button>
        )}
      </div>
      {asset && (
        <>
          <audio
            key={asset.id}
            aria-label={t("Listen to voiceover", "试听配音")}
            controls
            preload="none"
            src={asset.url}
          />
          {asset.durationMs > shot.durationSeconds * 1000 && (
            <small role="status">
              {t(
                "Voiceover will be cut at the end of this shot. Shorten the line or extend the shot.",
                "口播将在镜头末尾截断。建议精简文案或加长镜头。",
              )}
            </small>
          )}
        </>
      )}
    </div>
  );
}
