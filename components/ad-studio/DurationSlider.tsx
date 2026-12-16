import {
  splitDuration,
  trialPacing,
  estimateAdCredits,
  type Resolution,
} from "@/lib/ad-studio/duration";
import type { Copy } from "./shared";
import css from "./studio.module.css";
export function DurationSlider({
  seconds,
  setSeconds,
  end,
  resolution,
  t,
}: {
  seconds: number;
  setSeconds: (s: number) => void;
  end: number;
  resolution: Resolution;
  t: Copy;
}) {
  const valid =
    Number.isInteger(seconds) &&
    seconds >= 6 &&
    seconds - end >= 3 &&
    seconds <= 120;
  const parts = valid
    ? trialPacing(splitDuration(seconds, end, false, resolution), resolution)
    : [];
  return (
    <>
      <div className={css.line}>
        <label htmlFor="duration">{t("Ad length", "广告时长")}</label>
        <div className={css.line}>
          <input
            type="number"
            id="duration"
            inputMode="numeric"
            min={6}
            max={120}
            step={1}
            required
            value={seconds || ""}
            onChange={(e) => setSeconds(Number(e.target.value))}
          />{" "}
          {t("sec", "秒")}
        </div>
      </div>
      <div className={css.line}>
        <small>6s</small>
        <input
          type="range"
          aria-label={t("Duration slider", "调整时长")}
          min={6}
          max={120}
          step={1}
          value={seconds}
          onChange={(e) => setSeconds(Number(e.target.value))}
        />
        <small>120s</small>
      </div>
      <div className={css.line}>
        {[6, 10, 12, 18, 30, 60].map((s) => (
          <button
            key={s}
            type="button"
            aria-pressed={seconds === s}
            onClick={() => setSeconds(s)}
          >
            {s}s
          </button>
        ))}
      </div>
      {valid && resolution === "360p" && (
        <small>
          {t("First shot", "首镜试拍")} · {parts[0]}s ·{" "}
          {estimateAdCredits([parts[0]], resolution)} {t("credits", "积分")}
        </small>
      )}
      <div aria-live="polite" className={css.estimate}>
        {valid ? (
          <>
            <span>
              {t("Video estimate", "视频预估")} · {parts.length}{" "}
              {t(parts.length === 1 ? "shot" : "shots", "镜")} + {end}s{" "}
              {t("end card", "片尾")}
            </span>
            <strong>
              {estimateAdCredits(parts, resolution)} {t("credits", "积分")}
            </strong>
          </>
        ) : (
          t("Choose a whole second from 6 to 120", "请输入 6 到 120 的整数")
        )}
      </div>
    </>
  );
}
