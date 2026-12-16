"use client";
import { useState } from "react";
import { z } from "zod";
import type { AdProject } from "@/lib/db/schema";
import {
  draft,
  type Draft,
  type CreativeRequest,
} from "@/lib/ad-studio/creative";
import type { Copy } from "./shared";
import { DurationSlider } from "./DurationSlider";
import css from "./studio.module.css";

const stored = z.object({
  revision: z.number().int(),
  value: draft.extend({ title: z.string().max(60), seconds: z.number() }),
});
function restore(key: string) {
  try {
    const parsed = stored.safeParse(
      JSON.parse(sessionStorage.getItem(key) ?? "null"),
    );
    if (parsed.success) return parsed.data;
  } catch {
    /* Storage may be unavailable. Keep the in-memory editor usable. */
  }
}
export function draftKey(id: string) {
  return "ad-studio:draft:" + id;
}
export function initialDraft(p: AdProject): Draft {
  const c = p.product.creative;
  return {
    title: p.title,
    features: p.product.features,
    seconds: p.targetDurationSeconds,
    idea: c?.idea ?? "",
    direction: c?.direction ?? "",
    script:
      c?.script ??
      p.shots
        .map((s) =>
          [
            s.sceneSummary || s.prompt.slice(0, 120),
            s.voiceoverText,
            s.subtitleText,
          ]
            .filter(Boolean)
            .join(" · "),
        )
        .join("\n"),
  };
}

export function CreativeDesk({
  p,
  step,
  t,
  go,
  submit,
  busy,
}: {
  p: AdProject;
  step: number;
  t: Copy;
  go: (n: number) => void;
  submit: (input: CreativeRequest) => void;
  busy: boolean;
}) {
  const creative = p.product.creative;
  const report = creative?.analysis;
  const key = draftKey(p.id);
  const [local, setLocal] = useState(() => restore(key));
  const [instruction, notes] = useState("");
  const [storageError, failed] = useState(false);
  const value = local?.value ?? initialDraft(p);
  const conflict = local && local.revision !== p.revision;
  const change = (patch: Partial<Draft>) => {
    const next = { revision: p.revision, value: { ...value, ...patch } };
    setLocal(next);
    try {
      sessionStorage.setItem(key, JSON.stringify(next));
    } catch {
      failed(true);
    }
  };
  const valid = draft.safeParse(value).success;
  function send(action: CreativeRequest["action"]) {
    submit({ ...value, revision: p.revision, action, instruction });
  }
  return (
    <>
      {conflict && (
        <div role="alert">
          {t(
            "Another edit was saved. Copy your draft before loading the latest version.",
            "项目已有更新，请先复制本地草稿，再加载最新版本。",
          )}
          <button
            onClick={() => {
              sessionStorage.removeItem(key);
              setLocal(undefined);
            }}
          >
            {t("Use latest version", "使用最新版本")}
          </button>
        </div>
      )}
      <fieldset className={css.studio} disabled={busy || !!conflict}>
        <div className={css.form}>
          <h2>
            {step === 1
              ? t("Product details", "核对商品")
              : step === 2
                ? t("Choose your ad concept", "用什么打动顾客？")
                : t("Commercial script", "广告脚本与文案")}
          </h2>
          {step !== 1 && (
            <small>
              {t(
                "Confirm the name shown on the end card.",
                "请核对片尾商品名。",
              )}
            </small>
          )}
          <label>
            {t("Product", "商品名")}
            <input
              maxLength={60}
              value={value.title}
              onChange={(e) => change({ title: e.target.value })}
            />
          </label>
          {step === 1 && (
            <>
              <label>
                {t("Your idea", "广告想法")}
                <textarea
                  rows={3}
                  maxLength={1000}
                  value={value.idea}
                  onChange={(e) => change({ idea: e.target.value })}
                />
              </label>
            </>
          )}
          {step === 2 &&
            report &&
            report.concepts.map((c, i) => {
              const text = [c.title, c.hook, c.story].join("\n");
              return (
                <button
                  className={css.concept}
                  key={i}
                  aria-pressed={value.direction === text}
                  onClick={() => change({ direction: text })}
                >
                  <strong>{c.title}</strong>
                  <span>{c.hook}</span>
                  <small>{c.story}</small>
                </button>
              );
            })}
          {step === 2 && (
            <label>
              {t(
                "Choose above or write your direction",
                "选一个创意，或写下自己的方向",
              )}
              <textarea
                rows={4}
                maxLength={1200}
                value={value.direction}
                onChange={(e) => change({ direction: e.target.value })}
              />
            </label>
          )}
          {step === 3 && (
            <>
              <label>
                {t(
                  "Edit the full script before planning shots",
                  "先确认完整脚本，再拆分镜",
                )}
                <textarea
                  rows={12}
                  maxLength={5000}
                  value={value.script}
                  onChange={(e) => change({ script: e.target.value })}
                />
              </label>
              <label>
                {t("Revision notes", "修改意见")}
                <input
                  maxLength={600}
                  value={instruction}
                  onChange={(e) => notes(e.target.value)}
                  placeholder={t(
                    "Keep the story, show only the product",
                    "保留故事，画面不要出现人物",
                  )}
                />
              </label>
              <button
                disabled={!valid || !instruction.trim() || !value.script.trim()}
                onClick={() => send("write")}
              >
                {t("Revise script", "按意见改稿")}
              </button>
            </>
          )}
          <DurationSlider
            seconds={value.seconds}
            setSeconds={(seconds) => change({ seconds })}
            end={Math.max(0, Math.min(p.endCardSeconds, value.seconds - 3))}
            resolution={p.resolution}
            t={t}
          />
          {p.shots.length > 0 && (
            <small>
              {t(
                "Replanning creates a separate project. This cut stays intact.",
                "整篇重做会另存新项目，原项目和已付费镜头保留。",
              )}
            </small>
          )}
          {step === 1 && (
            <button
              className={css.primary}
              disabled={!valid}
              onClick={() => send("analyze")}
            >
              {t("Analyze and suggest concepts", "分析素材并推荐创意")}
            </button>
          )}
          {step === 2 && (
            <>
              {!report && (
                <button onClick={() => send("analyze")} disabled={!valid}>
                  {t("Analyze product and references", "分析商品和参考画面")}
                </button>
              )}
              <button
                className={css.primary}
                disabled={!valid || !value.direction.trim()}
                onClick={() => send("write")}
              >
                {t("Write script", "创作完整脚本")}
              </button>
              <button onClick={() => go(3)}>
                {t("Use my own script", "使用自己的脚本")}
              </button>
            </>
          )}
          {step === 3 && (
            <button
              className={css.primary}
              disabled={!valid || !value.script.trim()}
              onClick={() => send("board")}
            >
              {t("Plan storyboard · 0 credits", "确认并拆镜 · 0 积分")}
            </button>
          )}
          {local && (
            <small role="status">
              {storageError
                ? t(
                    "Storage unavailable. Keep this page open.",
                    "无法存储草稿，请保持页面打开。",
                  )
                : t("Draft saved in this tab", "此标签页已保存草稿")}
            </small>
          )}
        </div>
        <aside className={css.tools}>
          <div className={css.film}>
            {p.product.images.map((image) => (
              <span
                key={image}
                role="img"
                aria-label={value.title}
                style={{ backgroundImage: "url(" + image + ")" }}
              />
            ))}
          </div>
          {report && (
            <>
              <strong>{t("Visible details", "可见商品特征")}</strong>
              <p>{report.product}</p>
              <strong>{t("Likely audience", "潜在受众")}</strong>
              <p>{report.audience}</p>
              <strong>{t("Why they might buy", "可能的购买动机")}</strong>
              <p>{report.motivation}</p>
            </>
          )}
          <label>
            {t("Confirmed selling points", "已确认的商品卖点")}
            <textarea
              rows={3}
              maxLength={500}
              value={value.features}
              onChange={(e) => change({ features: e.target.value })}
            />
          </label>
          <small>
            {p.product.brand} {p.product.price} {p.product.cta}
          </small>
          {!!creative?.frames.length && (
            <>
              <strong>
                {t("Reference · sampled frames", "参考广告 · 抽帧分析")}
              </strong>
              {creative.frames.map(({ image, at }, i) => (
                <div className={css.reference} key={image}>
                  <span style={{ backgroundImage: "url(" + image + ")" }} />
                  <p>
                    <b>{at}s</b> {report?.reference[i]?.observation}
                  </p>
                </div>
              ))}
            </>
          )}
        </aside>
      </fieldset>
    </>
  );
}
