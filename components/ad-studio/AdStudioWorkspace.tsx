"use client";
import { useEffect, useState } from "react";
import { ImagePlus, Clapperboard } from "lucide-react";
import { isValidVideoImage } from "@/config/video-images";
import type { Resolution } from "@/lib/ad-studio/duration";
import {
  templates,
  templateIds,
  languages,
  type TemplateId,
} from "@/lib/ad-studio/templates";
import type { VariantMode } from "@/lib/ad-studio/variants";
import { KEYFRAME_CREDITS } from "@/lib/ad-studio/model";
import { sampleReference } from "./reference-frames";
import { Steps } from "./Steps";
import { DurationSlider } from "./DurationSlider";
import { sample, api } from "./shared";
import { Editor } from "./Editor";
import LoginDialog from "@/components/auth/LoginDialog";
import css from "./studio.module.css";

export default function AdStudioWorkspace({
  logged,
  zh,
  project,
}: {
  logged: boolean;
  zh: boolean;
  project?: string;
}) {
  const t = (en: string, cn: string) => (zh ? cn : en);
  const [id, setId] = useState(logged ? project : undefined);
  const [projects, setProjects] = useState<
    {
      id: string;
      title: string;
      language: string;
      targetDurationSeconds: number;
      variantMode: VariantMode | null;
    }[]
  >([]);
  const variantLabels: Record<VariantMode, string> = {
    hook: t("New opening", "换开场"),
    scene: t("New scene", "换场景"),
    localize: t("Translation", "翻译"),
    price: t("Price / CTA", "改价或文案"),
  };
  const projectLabels = projects.map((p) =>
    [
      p.title,
      p.language,
      p.targetDurationSeconds + "s",
      p.variantMode && variantLabels[p.variantMode],
    ]
      .filter(Boolean)
      .join(" · "),
  );
  const [seconds, setSeconds] = useState(12);
  const [end, setEnd] = useState(2);
  const [resolution, setResolution] = useState<Resolution>("720p");
  const [files, setFiles] = useState<File[]>([]);
  const [login, setLogin] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [reference, setReference] = useState<File>();
  const [referenceLink, setReferenceLink] = useState("");
  const [hasScript, setHasScript] = useState(false);
  const [style, choose] = useState<TemplateId>("hero_showcase");
  const [link, setLinkMode] = useState(false);
  const [url, setUrl] = useState("");
  const [invalidUrl, setInvalidUrl] = useState(false);
  const [candidates, setCandidates] = useState<
    { src: string; preview: string }[]
  >([]);
  const [chosen, pick] = useState<string[]>([]);
  const [fields, fill] = useState({
    title: "",
    brand: "",
    features: "",
    price: "",
    language: zh ? "中文" : "English",
  });
  const example = templates[style].sample;
  const labels = {
    before_after: [
      t("Before & after", "前后改造"),
      t("Reveal a change", "同角度看变化"),
    ],
    hero_showcase: [
      t("Product close-up", "质感特写"),
      t("Show the finish", "慢推展示细节"),
    ],
    faceless_demo: [
      t("Hands-on demo", "无露脸演示"),
      t("Show it in use", "实拍使用动作"),
    ],
    voice_pitch: [
      t("Spoken pitch", "痛点口播"),
      t("Solve a problem", "用口播讲卖点"),
    ],
  };
  function field(name: keyof typeof fields) {
    return {
      name,
      value: fields[name],
      onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
        fill({ ...fields, [name]: e.target.value }),
    };
  }
  async function loadProduct() {
    if (busy) return;
    const source = url.trim();
    if (
      !/^https:\/\//i.test(source) ||
      !URL.canParse(source) ||
      source.length > 4096
    ) {
      setError("");
      setInvalidUrl(true);
      return;
    }
    if (!logged) {
      setLogin(true);
      return;
    }
    setBusy(true);
    setError("");
    pick([]);
    setCandidates([]);
    try {
      const data = await api("import-url", "POST", { url: source });
      fill({
        title: data.title,
        brand: data.brand,
        features: data.features,
        price: data.price,
        language: data.language || fields.language,
      });
      setCandidates(
        data.candidateImages.map((src: string, i: number) => ({
          src,
          preview: data.previews[i],
        })),
      );
      pick([data.candidateImages[0]]);
    } catch (e) {
      if (e instanceof Error && !e.message.startsWith("Could not import")) {
        setError(e.message);
        return;
      }
      setError(
        t(
          "Could not read the page. Upload 1–3 product photos instead.",
          "未能读取商品页，请直接上传 1～3 张商品图。",
        ),
      );
    } finally {
      setBusy(false);
    }
  }
  function open(next?: string) {
    if (!next) {
      setFiles([]);
      setReference(undefined);
      setReferenceLink("");
      setHasScript(false);
      setUrl("");
      setCandidates([]);
      pick([]);
      setLinkMode(false);
      fill({
        title: "",
        features: "",
        price: "",
        brand: "",
        language: zh ? "中文" : "English",
      });
    }
    setId(next);
    setError("");
    history.replaceState(
      null,
      "",
      location.pathname + (next ? "?project=" + next : ""),
    );
  }
  useEffect(() => {
    if (logged)
      api("projects")
        .then(setProjects)
        .catch((e) => setError(e.message));
  }, [logged, id]);
  async function submit(form: HTMLFormElement) {
    if (busy) return;
    if (!logged) {
      setLogin(true);
      return;
    }
    if (
      link
        ? !chosen.length
        : !files.length || files.length > 6 || !files.every(isValidVideoImage)
    ) {
      setError(
        link
          ? t("Import a link and select a photo.", "请导入链接并选择商品图。")
          : t(
              "Add 1–6 JPG, PNG or WebP images up to 10 MB each.",
              "请选择 1～6 张 JPG、PNG 或 WebP 图片，每张不超过 10 MB。",
            ),
      );
      return;
    }
    setBusy(true);
    setError("");
    try {
      const data = Object.fromEntries(new FormData(form));
      const projectId = crypto.randomUUID();
      async function uploadImage(file: Blob) {
        const { presignedUrl, publicObjectUrl } = await api(
          "upload-url",
          "POST",
          { projectId, contentType: file.type, size: file.size },
        );
        const upload = await fetch(presignedUrl, {
          method: "PUT",
          headers: { "Content-Type": file.type },
          body: file,
        });
        if (!upload.ok)
          throw new Error(t("Image upload failed", "图片上传失败"));
        return publicObjectUrl;
      }
      const ref = reference || referenceLink.trim();
      const sampled = ref
        ? await sampleReference(ref).catch(() => {
            throw new Error(
              t(
                "Use a shareable HTTPS video file with CORS or upload a playable 1–600s video up to 100 MB.",
                "请使用允许跨域读取的 HTTPS 视频直链，或上传 1～600 秒、100 MB 以内的可播放视频。",
              ),
            );
          })
        : [];
      const images = link
        ? (await api("import-images", "POST", { projectId, images: chosen }))
            .images
        : await Promise.all(files.map(uploadImage));
      const frames = await Promise.all(
        sampled.map(async ({ frame, at }) => ({
          at,
          image: await uploadImage(frame),
        })),
      );
      const idea = String(data.idea || "").trim();
      const script = String(data.script || "").trim();
      const title =
        String(data.title || "").trim() || t("My product", "我的商品");
      const project = await api("projects", "POST", {
        creative: { idea, script, frames },
        id: projectId,
        title,
        aspectRatio: data.ratio,
        language: data.language,
        resolution,
        targetDurationSeconds: seconds,
        endCardSeconds: end,
        product: {
          images,
          keyframes: data.keyframes === "on",
          features: data.features,
          cta: data.cta,
          price: data.price,
          brand: data.brand,
        },
      });
      open(projectId);
      if (!script || frames.length || !String(data.title || "").trim())
        await api("projects/" + projectId + "/direct", "POST", {
          revision: project.revision,
          action: "analyze",
          title,
          features: data.features,
          idea,
          direction: "",
          script,
          seconds,
        });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      {logged && (
        <div className={css.projects}>
          <button disabled={busy} onClick={() => open()}>
            {t("New ad", "新建广告")}
          </button>
          <select
            aria-label={t("My projects", "我的项目")}
            disabled={busy}
            value={id || ""}
            onChange={(e) => open(e.target.value || undefined)}
          >
            <option value="">{t("My projects", "我的项目")}</option>
            {projects.map((p, i) => (
              <option key={p.id} value={p.id}>
                {projectLabels[i]}
                {projectLabels.indexOf(projectLabels[i]) !==
                  projectLabels.lastIndexOf(projectLabels[i]) &&
                  " · " + p.id.slice(0, 6)}
              </option>
            ))}
          </select>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      {id ? (
        busy ? (
          <p role="status">
            {t(
              "Reading your product and references…",
              "正在分析商品和参考素材…",
            )}
          </p>
        ) : (
          <Editor key={id} id={id} open={open} t={t} />
        )
      ) : (
        <>
          <Steps step={1} t={t} />
          <div className={css.studio}>
            <form
              className={css.form}
              inert={busy}
              onSubmit={(e) => {
                e.preventDefault();
                void submit(e.currentTarget);
              }}
            >
              <div className={css.segment}>
                <button
                  type="button"
                  aria-pressed={!link}
                  disabled={busy}
                  onClick={() => {
                    setLinkMode(false);
                    setInvalidUrl(false);
                    setError("");
                  }}
                >
                  {t("Upload photos", "上传商品图")}
                </button>
                <button
                  type="button"
                  aria-pressed={link}
                  disabled={busy}
                  onClick={() => {
                    setLinkMode(true);
                    setError("");
                  }}
                >
                  {t("Product link", "商品链接")}
                </button>
              </div>
              {link ? (
                <>
                  <div className={css.line}>
                    <input
                      aria-label={t("Product URL", "商品网址")}
                      aria-invalid={invalidUrl}
                      aria-describedby={
                        invalidUrl ? "product-url-error" : undefined
                      }
                      type="url"
                      required
                      placeholder="https://…"
                      disabled={busy}
                      value={url}
                      onChange={(e) => {
                        setUrl(e.target.value);
                        setInvalidUrl(false);
                        setError("");
                        pick([]);
                        setCandidates([]);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          void loadProduct();
                        }
                      }}
                    />
                    <button
                      type="button"
                      disabled={busy || !url}
                      onClick={loadProduct}
                    >
                      {t("Import", "导入")}
                    </button>
                  </div>
                  {invalidUrl && (
                    <p role="alert" id="product-url-error">
                      {t(
                        "Enter a valid product link starting with https://",
                        "请输入以 https:// 开头的有效商品链接。",
                      )}
                    </p>
                  )}
                  {!!candidates.length && (
                    <>
                      <small>
                        {t(
                          "Select photos and verify the imported details.",
                          "选择商品图，并核对导入的信息。",
                        )}{" "}
                        {fields.brand} {fields.price}
                      </small>
                      <div className={css.photos}>
                        {candidates.map(({ src, preview }, i) => (
                          <button
                            key={src}
                            type="button"
                            aria-label={t("Photo ", "商品图 ") + (i + 1)}
                            aria-pressed={chosen.includes(src)}
                            onClick={() =>
                              pick(
                                chosen.includes(src)
                                  ? chosen.filter((v) => v !== src)
                                  : [...chosen, src],
                              )
                            }
                            style={{ backgroundImage: "url(" + preview + ")" }}
                          />
                        ))}
                      </div>
                    </>
                  )}
                </>
              ) : (
                <label className={css.upload}>
                  <ImagePlus size={24} />
                  <span>
                    {files.length
                      ? files.map((f) => f.name).join(", ")
                      : t("Add 1–6 product photos", "上传 1～6 张商品图")}
                    <small>
                      {t(
                        "JPG, PNG or WebP · 10 MB each",
                        "JPG、PNG、WebP · 每张 10 MB",
                      )}
                    </small>
                  </span>
                  <input
                    aria-label={t("Product photos", "商品图")}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    multiple
                    required={!files.length}
                    onChange={(e) => setFiles(Array.from(e.target.files ?? []))}
                  />
                </label>
              )}
              <label>
                {t("Your idea · optional", "广告想法 · 选填")}
                <input
                  name="idea"
                  maxLength={1000}
                  placeholder={t(
                    "Show a quiet evening with this lamp",
                    "想拍一条下班回家开灯阅读的广告",
                  )}
                />
              </label>
              <details className={css.tune}>
                <summary>
                  {t(
                    "Add a reference ad or your own script",
                    "添加参考广告或已有脚本",
                  )}
                </summary>
                <small>
                  {t(
                    "We upload 8 frames for visual analysis. Audio stays on your device.",
                    "仅上传 8 张参考帧分析画面，不上传音轨。",
                  )}
                </small>
                <input
                  aria-label={t("Reference video", "参考视频")}
                  type="file"
                  accept="video/*"
                  disabled={!!referenceLink.trim()}
                  onChange={(e) => setReference(e.target.files?.[0])}
                />
                {reference && (
                  <button
                    type="button"
                    onClick={(e) => {
                      const el = e.currentTarget
                        .closest("details")
                        ?.querySelector("input");
                      if (el) el.value = "";
                      setReference(undefined);
                    }}
                  >
                    {t("Remove video", "移除视频")}
                  </button>
                )}
                <input
                  aria-label={t("Direct video URL", "视频直链")}
                  placeholder={t(
                    "Or paste an HTTPS video file link",
                    "或粘贴 HTTPS 视频文件直链",
                  )}
                  type="url"
                  disabled={!!reference}
                  value={referenceLink}
                  onChange={(e) => setReferenceLink(e.target.value)}
                />
                <textarea
                  aria-label={t("Existing script", "已有脚本")}
                  name="script"
                  rows={4}
                  maxLength={5000}
                  placeholder={t(
                    "Paste a script to skip concept selection",
                    "可粘贴已有脚本，跳过创意选择",
                  )}
                  onChange={(e) => setHasScript(!!e.target.value.trim())}
                />
              </details>
              <DurationSlider
                seconds={seconds}
                setSeconds={(n) => {
                  setSeconds(n);
                  if (Number.isInteger(n) && n >= 6)
                    setEnd(Math.min(n - 3, end));
                }}
                {...{ end, resolution, t }}
              />
              <details className={css.tune}>
                <summary>
                  {t("Advanced settings", "高级设置")} · {seconds}s ·{" "}
                  {resolution}
                </summary>
                <div className={css.grid}>
                  <label>
                    {t("Product", "商品名")}
                    <input
                      {...field("title")}
                      maxLength={60}
                      placeholder={t("Ceramic mug", "陶瓷杯")}
                    />
                  </label>
                  <label>
                    {t("Selling points · optional", "商品卖点 · 选填")}
                    <input
                      {...field("features")}
                      maxLength={500}
                      placeholder={t("Or let AI read photos", "留空由 AI 识图")}
                    />
                  </label>
                </div>
                <div className={css.grid}>
                  <label>
                    {t("Brand", "品牌")}
                    <input
                      {...field("brand")}
                      maxLength={40}
                      placeholder={t("Optional", "选填")}
                    />
                  </label>
                  <label>
                    {t("Price", "价格")}
                    <input
                      {...field("price")}
                      maxLength={32}
                      placeholder={t("Optional", "选填")}
                    />
                  </label>
                  <label>
                    {t("Call to action", "行动文案")}
                    <input
                      name="cta"
                      maxLength={48}
                      placeholder={t("Shop now", "立即选购")}
                    />
                  </label>
                </div>
                <div className={css.options}>
                  <label>
                    {t("Language", "语言")}
                    <select {...field("language")}>
                      {Object.values(languages).map((l) => (
                        <option key={l}>{l}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    {t("Ratio", "比例")}
                    <select name="ratio">
                      <option>9:16</option>
                      <option>16:9</option>
                    </select>
                  </label>
                  <label>
                    {t("Quality", "清晰度")}
                    <select
                      value={resolution}
                      onChange={(e) =>
                        setResolution(e.target.value as Resolution)
                      }
                    >
                      {["360p", "720p", "1080p"].map((r) => (
                        <option key={r} value={r}>
                          {r === "360p"
                            ? t("360p · low-cost test", "360p · 省积分试拍")
                            : r}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    {t("End card", "片尾")}
                    <select
                      value={end}
                      onChange={(e) => setEnd(Number(e.target.value))}
                    >
                      {[0, 1, 2, 3, 4]
                        .filter((n) => n <= Math.max(6, seconds) - 3)
                        .map((n) => (
                          <option key={n} value={n}>
                            {n}s
                          </option>
                        ))}
                    </select>
                  </label>
                </div>
                <label>
                  <input name="keyframes" type="checkbox" />{" "}
                  {t(
                    "Show Nano Banana keyframe tools",
                    "显示 Nano Banana 定妆工具",
                  )}{" "}
                  · {KEYFRAME_CREDITS}{" "}
                  {t("credits per frame on request", "积分/张，点击生成才扣费")}
                </label>
              </details>
              <button
                className={css.primary}
                disabled={
                  busy ||
                  seconds < 6 ||
                  seconds > 120 ||
                  seconds - end < 3 ||
                  !Number.isInteger(seconds)
                }
              >
                <Clapperboard size={19} />
                {busy
                  ? t("Preparing…", "正在准备…")
                  : hasScript
                    ? t("Review my script · 0 credits", "核对已有脚本 · 0 积分")
                    : t("Find ad ideas · 0 credits", "开始创作 · 0 积分")}
              </button>
            </form>
            <aside className={css.screen}>
              <div className={css.line}>
                <h2>{t("Shot preview", "样镜预览")}</h2>
                <span>00:08</span>
              </div>
              <video
                controls
                playsInline
                preload="none"
                key={example}
                poster={"/ads/" + example + ".jpg"}
                src={sample(example)}
              />
              <strong>
                {labels[style][0]} · {t("Sample shot", "单镜示例")}
              </strong>
              <div
                className={css.strip}
                role="group"
                aria-label={t("Sample shots", "示例镜头")}
              >
                {templateIds.map((key) => (
                  <button
                    type="button"
                    key={key}
                    aria-pressed={style === key}
                    onClick={() => choose(key)}
                  >
                    <span
                      style={{
                        backgroundImage:
                          "url(/ads/" + templates[key].sample + ".jpg)",
                      }}
                    />
                    {labels[key][0]}
                  </button>
                ))}
              </div>
              <p>
                {t(
                  "Start with one shot. Check the product details before spending credits on the rest.",
                  "先试拍一个镜头，确认商品细节后再花积分生成其余镜头。",
                )}
              </p>
            </aside>
          </div>
        </>
      )}
      {login && <LoginDialog open={login} onOpenChange={setLogin} />}
    </>
  );
}
