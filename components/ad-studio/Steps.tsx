import type { Copy } from "./shared";
import css from "./studio.module.css";

export function Steps({
  step,
  t,
  go,
  max = 1,
  disabled = false,
}: {
  step: number;
  t: Copy;
  go?: (n: number) => void;
  max?: number;
  disabled?: boolean;
}) {
  return (
    <ol className={css.steps}>
      {[
        t("Sources", "素材"),
        t("Concept", "创意"),
        t("Script", "脚本"),
        t("Shoot", "制作"),
        t("Export", "导出"),
      ].map((name, i) => (
        <li key={name} aria-current={i + 1 === step ? "step" : undefined}>
          <button
            type="button"
            disabled={disabled || i + 1 > max || !go || step === i + 1}
            onClick={() => go?.(i + 1)}
          >
            <b>{i + 1}</b>
            {name}
          </button>
        </li>
      ))}
    </ol>
  );
}
