import type { Copy } from "./shared";
import css from "./studio.module.css";

export function Steps({ step, t }: { step: number; t: Copy }) {
  return (
    <ol className={css.steps}>
      {[
        t("Product & style", "商品与风格"),
        t("Review script", "核对脚本"),
        t("Shoot & export", "试拍与导出"),
      ].map((name, i) => (
        <li key={name} aria-current={i + 1 === step ? "step" : undefined}>
          <b>{i + 1}</b>
          {name}
        </li>
      ))}
    </ol>
  );
}
