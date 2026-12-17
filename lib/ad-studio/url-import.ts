import { Parser } from "htmlparser2";
import { z } from "zod";
import { serverUploadFile } from "@/lib/cloudflare/r2";
import { MAX_VIDEO_IMAGE_BYTES } from "@/config/video-images";
import { scrapeWebsite } from "@/lib/scraping";
import {
  boundedBody,
  mediaTarget,
  pinnedRequest,
  rasterImage,
} from "./providers/r2-persist";
import { AdError } from "./model";
import { languages } from "./templates";

const maxCandidates = 18;
const maxImages = 6;
const pageLimit = 2 * 1024 * 1024;
const failure = () =>
  new AdError(
    422,
    "Could not import this product. Upload 1–3 product photos instead.",
  );
const address = z.string().url().max(4096);
export const pageInput = z.object({ url: address });
export const imageInput = z.object({
  projectId: z.string().uuid(),
  images: z.array(address).min(1).max(maxImages),
});

export async function readExternal(
  source: string,
  limit: number,
  signal: AbortSignal,
  request = pinnedRequest,
) {
  let url = new URL(source);
  for (let hop = 0; hop <= 3; hop++) {
    signal.throwIfAborted();
    const response = await request(url.href, signal);
    const status = response.statusCode;
    if (status !== 200) {
      response.destroy();
      if (
        status &&
        [301, 302, 303, 307, 308].includes(status) &&
        response.headers.location
      ) {
        url = new URL(response.headers.location, url);
        continue;
      }
      throw failure();
    }
    const size =
      response.headers["content-length"] === undefined
        ? undefined
        : Number(response.headers["content-length"]);
    if (
      size !== undefined &&
      (!Number.isSafeInteger(size) || size < 1 || size > limit)
    ) {
      response.destroy();
      throw failure();
    }
    const chunks: Buffer[] = [];
    for await (const chunk of boundedBody(response, size, limit))
      chunks.push(Buffer.from(chunk));
    return { data: Buffer.concat(chunks), url };
  }
  throw failure();
}
type RecordValue = Record<string, unknown>;
const record = (v: unknown): RecordValue =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as RecordValue) : {};
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [v]);
function value(...values: unknown[]) {
  for (const item of values) {
    if (typeof item === "number") return String(item);
    if (typeof item === "string" && item.trim()) return item.trim();
  }
  return "";
}
function productJson(data: unknown) {
  for (const row of list(data)) {
    const obj = record(row);
    for (const candidate of [
      obj,
      ...list(obj["@graph"]).map(record),
      record(obj.mainEntity),
    ]) {
      if (
        list(candidate["@type"]).some((type) =>
          /(^|\/)Product$/i.test(value(type)),
        )
      )
        return candidate;
    }
  }
}
function plain(text: string) {
  let result = "";
  new Parser({
    ontext(str) {
      result += str + " ";
    },
  }).end(text);
  return result.replace(/\s+/g, " ").trim().slice(0, 500);
}
function addCandidate(pool: Set<string>, base: URL, raw: unknown) {
  if (pool.size >= maxCandidates) return;
  const image = record(raw);
  const src = value(image.url, image.contentUrl, image.src, raw);
  if (!src || src.length > 4096) return;
  try {
    const url = new URL(src, base);
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.port ||
      url.href.length > 4096 ||
      /\.(?:svgz?|ico|gif)$/i.test(url.pathname)
    )
      return;
    url.hash = "";
    pool.add(url.href);
  } catch {
    // Ignore malformed image references without discarding the product.
  }
}

export function parseProduct(
  html: string,
  base: URL,
  shop: RecordValue = {},
  fallback: RecordValue = {},
) {
  const meta = new Map<string, string>();
  const images = new Set<string>();
  const mainImages = new Set<string>();
  const socialImages = new Set<string>();
  let inMain = false;
  let format = "",
    content = "",
    title = "",
    lang = "",
    ld: RecordValue | undefined;
  new Parser({
    onopentag(tag, attrs) {
      if (tag === "main") inMain = true;
      if (tag === "html") lang = attrs.lang || "";
      if (tag === "title") format = "title";
      if (tag === "script" && attrs.type?.toLowerCase().includes("ld+json")) {
        format = "json";
        content = "";
      }
      if (tag === "meta" && attrs.content) {
        const name = (attrs.property || attrs.name || "").toLowerCase();
        if (!meta.has(name)) meta.set(name, attrs.content);
        if (name === "og:image" || name === "twitter:image")
          addCandidate(socialImages, base, attrs.content);
      }
      if (tag === "img" || tag === "source") {
        const pool = inMain ? mainImages : images;
        const srcset = value(attrs["data-srcset"], attrs.srcset);
        if (srcset) addCandidate(pool, base, srcset.split(/[\s,]/, 1)[0]);
        if (tag === "img")
          addCandidate(pool, base, value(attrs["data-src"], attrs.src));
      }
    },
    ontext(str) {
      if (format === "json") content += str;
      else if (format === "title") title += str;
    },
    onclosetag(tag) {
      if (tag === "main") inMain = false;
      if (tag === "script" && format === "json" && !ld) {
        try {
          ld = productJson(JSON.parse(content));
        } catch {
          /* Other scripts can contain malformed JSON-LD. */
        }
      }
      if (tag === "title" || tag === "script") format = "";
    },
  }).end(html);
  const product = ld ?? {};
  const offer = record(list(product.offers)[0]);
  const amount = value(
    offer.price,
    offer.lowPrice,
    meta.get("product:price:amount"),
    record(list(shop.variants)[0]).price,
    record(fallback.pricing).startingPrice,
  );
  const currency = value(
    offer.priceCurrency,
    meta.get("product:price:currency"),
  );
  const candidates = new Set<string>();
  for (const group of [
    list(product.image),
    list(shop.images),
    socialImages,
    mainImages,
    images,
    list(fallback.screenshots),
  ]) {
    for (const raw of group) {
      if (candidates.size === maxCandidates) break;
      addCandidate(candidates, base, raw);
    }
  }
  const code = value(lang, meta.get("og:locale"))
    .toLowerCase()
    .split(/[-_]/)[0];
  return {
    title: value(
      product.name,
      shop.title,
      meta.get("og:title"),
      fallback.productName,
      fallback.title,
      title,
    ).slice(0, 60),
    brand: value(
      record(product.brand).name,
      product.brand,
      shop.vendor,
      meta.get("product:brand"),
      fallback.company,
    ).slice(0, 40),
    features: plain(
      value(
        product.description,
        shop.body_html,
        meta.get("og:description"),
        meta.get("description"),
        fallback.description,
        list(fallback.features)
          .filter((item) => typeof item === "string")
          .join(" · "),
      ),
    ),
    price: amount
      ? [currency, amount].filter(Boolean).join(" ").slice(0, 32)
      : "",
    language: Object.hasOwn(languages, code)
      ? languages[code as keyof typeof languages]
      : "",
    candidateImages: [...candidates],
  };
}

async function extract(source: string, signal: AbortSignal) {
  const { url } = await mediaTarget(source, undefined, signal);
  const page = await readExternal(url.href, pageLimit, signal).catch(
    () => null,
  );
  const base = page?.url ?? url;
  const html = page?.data.toString("utf8") ?? "";
  let info = parseProduct(html, base);
  if (
    /\/products\/[^/]+\/?$/.test(base.pathname) &&
    (!info.price || !info.brand || !info.candidateImages.length)
  ) {
    const shop = new URL(base);
    shop.search = "";
    shop.pathname = shop.pathname.replace(/\/$/, "") + ".json";
    try {
      const response = await readExternal(shop.href, pageLimit, signal);
      if (response.url.origin === base.origin)
        info = parseProduct(
          html,
          base,
          record(JSON.parse(response.data.toString()).product),
        );
    } catch {
      signal.throwIfAborted();
    }
  }
  if (
    (!info.title || !info.candidateImages.length) &&
    process.env.FIRECRAWL_API_KEY
  ) {
    const scraped = await scrapeWebsite(base.href, signal);
    const data = record(scraped.data);
    info = parseProduct(html, base, {}, record(data.json));
  }
  if (!info.candidateImages.length) throw failure();
  return info;
}

export async function previewCandidates(
  sources: string[],
  signal: AbortSignal,
  read = readExternal,
) {
  const candidates: { src: string; preview: string }[] = [];
  for (const src of sources) {
    try {
      const { data } = await read(src, MAX_VIDEO_IMAGE_BYTES, signal);
      const preview = await rasterImage(data)
        .resize(144, 144, { fit: "contain", background: "white" })
        .webp()
        .toBuffer();
      candidates.push({
        src,
        preview: "data:image/webp;base64," + preview.toString("base64"),
      });
      if (candidates.length === maxImages) break;
    } catch {
      if (signal.aborted) break;
    }
  }
  return candidates;
}

// Serve thumbnails from sanitized bytes. The browser never loads an arbitrary
// URL from imported markup, even if it points at a private network.
export async function importProduct(source: string) {
  try {
    const signal = AbortSignal.timeout(12000);
    const info = await extract(source, signal);
    const candidates = await previewCandidates(info.candidateImages, signal);
    if (!candidates.length) throw failure();
    return {
      ...info,
      candidateImages: candidates.map((c) => c.src),
      previews: candidates.map((c) => c.preview),
    };
  } catch {
    throw failure();
  }
}

export async function importImages(
  userId: string,
  input: z.infer<typeof imageInput>,
  read = readExternal,
  upload = serverUploadFile,
) {
  const signal = AbortSignal.timeout(12000);
  const images: string[] = [];
  for (const src of input.images) {
    let data: Buffer;
    try {
      const response = await read(src, MAX_VIDEO_IMAGE_BYTES, signal);
      data = await rasterImage(response.data).webp({ quality: 92 }).toBuffer();
      if (data.length > MAX_VIDEO_IMAGE_BYTES) throw failure();
    } catch {
      throw failure();
    }
    const key = `ad-studio/${userId}/${input.projectId}/${crypto.randomUUID()}.webp`;
    const stored = await upload({ key, data, contentType: "image/webp" });
    images.push(stored.url);
  }
  return { images };
}
