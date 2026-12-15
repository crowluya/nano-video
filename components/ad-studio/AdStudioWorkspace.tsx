"use client";
import { useEffect, useState } from "react";
import { ImagePlus, Clapperboard } from "lucide-react";
import { isValidVideoImage } from "@/config/video-images";
import type { Resolution } from "@/lib/ad-studio/duration";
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
  const [projects, setProjects] = useState<{ id: string; title: string }[]>([]);
  const [seconds, setSeconds] = useState(24);
  const [end, setEnd] = useState(2);
  const [resolution, setResolution] = useState<Resolution>("720p");
  const [files, setFiles] = useState<File[]>([]);
  const [login, setLogin] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [example, setExample] = useState("realistic-2");
  function open(next?: string) {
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
  const examples = [
    ["realistic-2", t("Latte pour", "咖啡拉花")],
    ["3d-1", t("Headphones", "头戴耳机")],
    ["ugc-1", t("Unboxing", "开箱")],
  ];
  async function submit(form: HTMLFormElement) {
    if (!logged) {
      setLogin(true);
      return;
    }
    if (!files.length || files.length > 6 || !files.every(isValidVideoImage)) {
      setError(
        t(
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
      const images = await Promise.all(
        files.map(async (file) => {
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
        }),
      );
      await api("projects", "POST", {
        id: projectId,
        title: data.title,
        aspectRatio: data.ratio,
        language: data.language,
        resolution,
        targetDurationSeconds: seconds,
        endCardSeconds: end,
        product: {
          images,
          features: data.features,
          cta: data.cta,
          price: data.price,
          brand: data.brand,
        },
      });
      open(projectId);
      await api("projects/" + projectId + "/plan", "POST");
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
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      {id ? (
        busy ? (
          <p role="status">{t("Planning your shots…", "正在规划分镜…")}</p>
        ) : (
          <Editor key={id} id={id} open={open} t={t} />
        )
      ) : (
        <div className={css.studio}>
          <form
            className={css.form}
            onSubmit={(e) => {
              e.preventDefault();
              void submit(e.currentTarget);
            }}
          >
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
                required
                onChange={(e) => setFiles(Array.from(e.target.files ?? []))}
              />
            </label>
            <div className={css.grid}>
              <label>
                {t("Product", "商品名")}
                <input
                  required
                  name="title"
                  maxLength={60}
                  placeholder={t("Ceramic mug", "陶瓷杯")}
                />
              </label>
              <label>
                {t("Brand", "品牌")}
                <input
                  name="brand"
                  maxLength={40}
                  placeholder={t("Optional", "选填")}
                />
              </label>
              <label className={css.full}>
                {t("Selling points", "商品卖点")}
                <input
                  name="features"
                  maxLength={500}
                  placeholder={t(
                    "Hand-glazed, wide handle, 12 oz",
                    "手工上釉、宽手柄、350 毫升",
                  )}
                />
              </label>
              <label>
                {t("Price", "价格")}
                <input
                  name="price"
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
                <select name="language" defaultValue={zh ? "中文" : "English"}>
                  {[
                    "English",
                    "中文",
                    "日本語",
                    "한국어",
                    "Español",
                    "Français",
                    "Deutsch",
                    "Italiano",
                    "Português",
                    "Polski",
                    "Русский",
                    "Nederlands",
                  ].map((l) => (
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
                  onChange={(e) => setResolution(e.target.value as Resolution)}
                >
                  {["360p", "720p", "1080p"].map((r) => (
                    <option key={r}>{r}</option>
                  ))}
                </select>
              </label>
              <label>
                {t("End card", "片尾")}
                <select
                  value={end}
                  onChange={(e) => setEnd(Number(e.target.value))}
                >
                  {[0, 1, 2, 3, 4].map((n) => (
                    <option key={n} value={n}>
                      {n}s
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <DurationSlider {...{ seconds, setSeconds, end, resolution, t }} />
            <button className={css.primary} disabled={busy}>
              <Clapperboard size={19} />
              {busy
                ? t("Uploading…", "正在上传…")
                : t("Plan storyboard · 0 credits", "生成分镜 · 0 积分")}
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
            <div className={css.strip}>
              {examples.map(([key, name]) => (
                <button
                  key={key}
                  aria-pressed={example === key}
                  onClick={() => setExample(key)}
                >
                  <span
                    style={{ backgroundImage: "url(/ads/" + key + ".jpg)" }}
                  />
                  {name}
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
      )}
      {login && <LoginDialog open={login} onOpenChange={setLogin} />}
    </>
  );
}
