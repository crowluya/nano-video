"use client";

import { useEffect, useRef, useState } from "react";
import { Check, CheckCircle2, Film, Layers, Play, ShieldCheck } from "lucide-react";

type PilotTab = "sku" | "hooks";
type SkuId = "serum" | "matcha";
type RatioOption = "9x16" | "1x1";
type PackChoice = "sku-zero-distortion" | "hook-variants-10x" | "both-pilots";

interface SkuDemo {
  id: SkuId;
  label: string;
  formatLabel: string;
  aspectClass: string;
  beforeImage: string;
  afterVideo: string;
  verifiedText: string;
  notes: string;
  frames: { time: string; src: string }[];
}

const SKU_DEMOS: Record<SkuId, SkuDemo> = {
  serum: {
    id: "serum",
    label: "Skincare Dropper Bottle (9:16)",
    formatLabel: "Shopify PDP / Reels · 9:16",
    aspectClass: "aspect-[9/16] max-w-[270px] mx-auto",
    beforeImage: "/pilot/sku1-before.png",
    afterVideo: "/pilot/sku1-after.mp4",
    verifiedText: "SOLIS LABS / VITAMIN C 15% SERUM / 30mL / 1.0 FL OZ",
    notes: "Single studio packshot animated with controlled morning light glide and 10-degree dolly push-in.",
    frames: [
      { time: "0.5s", src: "/pilot/audit-sku1-t1.jpg" },
      { time: "2.5s", src: "/pilot/audit-sku1-t2.jpg" },
      { time: "5.0s", src: "/pilot/audit-sku1-t3.jpg" },
      { time: "7.5s", src: "/pilot/audit-sku1-t4.jpg" },
    ],
  },
  matcha: {
    id: "matcha",
    label: "Matcha Tea Tin (16:9)",
    formatLabel: "Amazon Listing / A+ · 16:9",
    aspectClass: "aspect-video w-full",
    beforeImage: "/pilot/sku2-before.png",
    afterVideo: "/pilot/sku2-after.mp4",
    verifiedText: "KYOTO BLOOM / CEREMONIAL MATCHA / FIRST HARVEST 40g",
    notes: "Horizontal tabletop studio push-in preserving matte tin geometry, fine serif typography, and ceramic matcha texture.",
    frames: [
      { time: "0.5s", src: "/pilot/audit-sku2-t1.jpg" },
      { time: "2.5s", src: "/pilot/audit-sku2-t2.jpg" },
      { time: "5.0s", src: "/pilot/audit-sku2-t3.jpg" },
      { time: "7.5s", src: "/pilot/audit-sku2-t4.jpg" },
    ],
  },
};

const HOOK_VARIANTS = [
  {
    id: "hook1",
    name: "Hook 1 — ASMR Macro Droplet",
    angle: "Texture & formulation close-up",
    src9x16: "/pilot/variant-hook1-9x16.mp4",
    src1x1: "/pilot/variant-hook1-1x1.mp4",
  },
  {
    id: "hook2",
    name: "Hook 2 — Backlit Morning Mist",
    angle: "Sensory pattern interrupt behind locked SKU",
    src9x16: "/pilot/variant-hook2-9x16.mp4",
    src1x1: "/pilot/variant-hook2-1x1.mp4",
  },
  {
    id: "hook3",
    name: "Hook 3 — Citrus Sunbeams",
    angle: "Ingredient visual cue (Vitamin C freshness)",
    src9x16: "/pilot/variant-hook3-9x16.mp4",
    src1x1: "/pilot/variant-hook3-1x1.mp4",
  },
  {
    id: "hook4",
    name: "Hook 4 — Botanical Shadow Wipe",
    angle: "Architectural lighting reveal",
    src9x16: "/pilot/variant-hook4-9x16.mp4",
    src1x1: "/pilot/variant-hook4-1x1.mp4",
  },
  {
    id: "hook5",
    name: "Hook 5 — POV Cap Reach",
    angle: "Human touch cue without blocking front label",
    src9x16: "/pilot/variant-hook5-9x16.mp4",
    src1x1: "/pilot/variant-hook5-1x1.mp4",
  },
];

export default function PilotShowcaseClient() {
  const [activeTab, setActiveTab] = useState<PilotTab>("sku");
  const [activeSku, setActiveSku] = useState<SkuId>("serum");
  const [activeHookIdx, setActiveHookIdx] = useState<number>(0);
  const [activeRatio, setActiveRatio] = useState<RatioOption>("9x16");

  // Form state
  const [pack, setPack] = useState<PackChoice>("sku-zero-distortion");
  const [email, setEmail] = useState("");
  const [storeOrAssetUrl, setStoreOrAssetUrl] = useState("");
  const [skuOrVideoCount, setSkuOrVideoCount] = useState("");
  const [notes, setNotes] = useState("");
  const [utmSource, setUtmSource] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submittedRef, setSubmittedRef] = useState<{
    referenceId: string;
    packName: string;
    price: string;
  } | null>(null);

  const formRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const src = params.get("utm_source") || params.get("ref") || "";
    if (src) setUtmSource(src);
    const presetPack = params.get("pack");
    if (presetPack === "hooks") {
      setActiveTab("hooks");
      setPack("hook-variants-10x");
    }
  }, []);

  const currentSku = SKU_DEMOS[activeSku];
  const currentHook = HOOK_VARIANTS[activeHookIdx];
  const currentHookSrc =
    activeRatio === "9x16" ? currentHook.src9x16 : currentHook.src1x1;

  function jumpToForm(selectedPack: PackChoice) {
    setPack(selectedPack);
    formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/pilot-inquiry", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          pack,
          storeOrAssetUrl,
          skuOrVideoCount,
          notes,
          utmSource,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setErrorMsg(json.error || "Could not submit request. Please check your inputs.");
      } else {
        setSubmittedRef({
          referenceId: json.data.referenceId,
          packName: json.data.packName,
          price: json.data.price,
        });
      }
    } catch {
      setErrorMsg("Network error while submitting. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="w-full bg-[#F7F8F5] text-[#11181C] min-h-screen">
      {/* Top Studio Proofing Header & Interactive Demo */}
      <section className="max-w-6xl mx-auto px-5 sm:px-8 pt-10 pb-16">
        <div className="max-w-3xl">
          <div className="inline-flex items-center gap-2 text-sm font-medium text-[#0E6BA8] mb-4">
            <ShieldCheck className="w-4 h-4" />
            <span>Fixed-scope commercial pilot · Preview before sign-off</span>
          </div>
          <h1 className="text-3xl sm:text-5xl font-semibold tracking-[-0.03em] leading-[1.08] text-[#11181C]">
            Product videos without warped labels, and 10 ad hooks from one winning clip.
          </h1>
          <p className="mt-5 text-base sm:text-lg text-[#4D5961] leading-relaxed max-w-2xl">
            Most AI video tools scramble small packaging text or lock you into monthly credits that burn on unusable drafts. We deliver flat-fee pilot packs with frame-by-frame label verification before you approve.
          </p>

          <div className="mt-7 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => jumpToForm("sku-zero-distortion")}
              className="px-5 py-3 rounded-lg bg-[#0E6BA8] text-white font-medium text-sm sm:text-base hover:bg-[#0B5789] transition-colors cursor-pointer"
            >
              Book 3-SKU Pilot ($49)
            </button>
            <button
              type="button"
              onClick={() => jumpToForm("hook-variants-10x")}
              className="px-5 py-3 rounded-lg bg-white text-[#11181C] border border-[#D4DCE0] font-medium text-sm sm:text-base hover:border-[#11181C] transition-colors cursor-pointer"
            >
              Book 10-Variant Hook Pack ($79)
            </button>
          </div>
        </div>

        {/* Interactive Proofing Stage */}
        <div className="mt-12 bg-white border border-[#DCE3E6] rounded-xl overflow-hidden">
          <div className="border-b border-[#DCE3E6] px-5 sm:px-7 py-4 flex flex-wrap items-center justify-between gap-4 bg-[#FAFBF9]">
            <div className="flex flex-wrap gap-2" role="tablist" aria-label="Pilot examples">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "sku"}
                onClick={() => setActiveTab("sku")}
                className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer flex items-center gap-2 ${
                  activeTab === "sku"
                    ? "bg-[#11181C] text-white"
                    : "bg-white text-[#4D5961] border border-[#DCE3E6] hover:text-[#11181C]"
                }`}
              >
                <Film className="w-4 h-4" />
                <span>Pilot 1: Zero-Distortion SKU Video ($49)</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "hooks"}
                onClick={() => setActiveTab("hooks")}
                className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer flex items-center gap-2 ${
                  activeTab === "hooks"
                    ? "bg-[#11181C] text-white"
                    : "bg-white text-[#4D5961] border border-[#DCE3E6] hover:text-[#11181C]"
                }`}
              >
                <Layers className="w-4 h-4" />
                <span>Pilot 2: 1 Ad to 10 Hook Variants ($79)</span>
              </button>
            </div>
            <div className="text-xs sm:text-sm text-[#4D5961] tabular-nums">
              Unretouched real outputs from our production pipeline
            </div>
          </div>

          {activeTab === "sku" ? (
            <div className="p-5 sm:p-8">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
                <div className="flex flex-wrap gap-2">
                  {(Object.keys(SKU_DEMOS) as SkuId[]).map((id) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setActiveSku(id)}
                      className={`px-3.5 py-1.5 rounded-md text-sm font-medium border transition-colors cursor-pointer ${
                        activeSku === id
                          ? "border-[#0E6BA8] bg-[#EBF4FA] text-[#0E6BA8]"
                          : "border-[#DCE3E6] bg-white text-[#4D5961] hover:text-[#11181C]"
                      }`}
                    >
                      {SKU_DEMOS[id].label}
                    </button>
                  ))}
                </div>
                <span className="text-xs sm:text-sm text-[#4D5961]">
                  {currentSku.formatLabel}
                </span>
              </div>

              {/* Before vs After Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
                <div className="bg-[#F7F8F5] border border-[#E3E8EB] rounded-lg p-4">
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-sm font-medium text-[#11181C]">
                      Input: Static product photo
                    </span>
                    <span className="text-xs text-[#4D5961]">100% original packaging</span>
                  </div>
                  <div className={`overflow-hidden rounded-md bg-white ${currentSku.aspectClass}`}>
                    <img
                      src={currentSku.beforeImage}
                      alt={`Original static product photo for ${currentSku.label}`}
                      className="w-full h-full object-cover"
                    />
                  </div>
                </div>

                <div className="bg-[#F7F8F5] border border-[#E3E8EB] rounded-lg p-4">
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-sm font-medium text-[#11181C]">
                      Output: Listing video (720p/1080p)
                    </span>
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-[#157F3D]">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Label lock verified
                    </span>
                  </div>
                  <div className={`overflow-hidden rounded-md bg-black ${currentSku.aspectClass}`}>
                    <video
                      key={currentSku.afterVideo}
                      src={currentSku.afterVideo}
                      controls
                      playsInline
                      loop
                      muted
                      autoPlay
                      className="w-full h-full object-cover"
                    />
                  </div>
                </div>
              </div>

              {/* Frame-by-Frame Label Audit Strip */}
              <div className="mt-8 pt-6 border-t border-[#E6ECEF]">
                <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4">
                  <div>
                    <h2 className="text-base font-semibold text-[#11181C]">
                      Frame-by-frame label inspection
                    </h2>
                    <p className="text-sm text-[#4D5961] mt-0.5">
                      Verified string: <span className="font-mono text-xs bg-[#F1F4F6] px-2 py-0.5 rounded text-[#11181C]">{currentSku.verifiedText}</span>
                    </p>
                  </div>
                  <span className="text-xs text-[#4D5961]">{currentSku.notes}</span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {currentSku.frames.map((frame) => (
                    <figure
                      key={frame.src}
                      className="border border-[#E3E8EB] rounded-lg overflow-hidden bg-[#FAFBF9]"
                    >
                      <img
                        src={frame.src}
                        alt={`Extracted frame at ${frame.time} for ${currentSku.label}`}
                        className="w-full h-44 object-cover"
                      />
                      <figcaption className="px-3 py-2 flex items-center justify-between text-xs text-[#4D5961] tabular-nums">
                        <span>Frame {frame.time}</span>
                        <span className="text-[#157F3D] font-medium">Legible</span>
                      </figcaption>
                    </figure>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="p-5 sm:p-8">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
                {/* Left: Active Variant Video Player */}
                <div className="lg:col-span-5">
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-sm font-medium text-[#11181C]">
                      {currentHook.name}
                    </span>
                    <div className="inline-flex rounded-md border border-[#DCE3E6] overflow-hidden text-xs">
                      <button
                        type="button"
                        onClick={() => setActiveRatio("9x16")}
                        className={`px-2.5 py-1 font-medium cursor-pointer ${
                          activeRatio === "9x16"
                            ? "bg-[#11181C] text-white"
                            : "bg-white text-[#4D5961]"
                        }`}
                      >
                        9:16 Reels
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveRatio("1x1")}
                        className={`px-2.5 py-1 font-medium cursor-pointer ${
                          activeRatio === "1x1"
                            ? "bg-[#11181C] text-white"
                            : "bg-white text-[#4D5961]"
                        }`}
                      >
                        1:1 Feed
                      </button>
                    </div>
                  </div>

                  <div
                    className={`overflow-hidden rounded-lg bg-black border border-[#DCE3E6] ${
                      activeRatio === "9x16"
                        ? "aspect-[9/16] max-w-[280px] mx-auto"
                        : "aspect-square max-w-[360px] mx-auto"
                    }`}
                  >
                    <video
                      key={currentHookSrc}
                      src={currentHookSrc}
                      controls
                      playsInline
                      loop
                      muted
                      autoPlay
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <p className="mt-3 text-xs text-center text-[#4D5961]">
                    3.0s fresh visual hook spliced seamlessly into your existing winning 8s product body clip.
                  </p>
                </div>

                {/* Right: All 5 Hooks Selector + Side-by-Side Matrix */}
                <div className="lg:col-span-7 space-y-5">
                  <div>
                    <h2 className="text-lg font-semibold text-[#11181C]">
                      One winning body clip, 5 fresh 3-second hooks, 2 ad placements (10 files)
                    </h2>
                    <p className="text-sm text-[#4D5961] mt-1">
                      Stop reshooting entire commercials every 7 days when Meta ROAS decays. Keep the winning body clip that already converts, and test 5 distinct visual openings across Reels (9:16) and Feed (1:1).
                    </p>
                  </div>

                  <div className="space-y-2">
                    {HOOK_VARIANTS.map((hook, idx) => (
                      <button
                        key={hook.id}
                        type="button"
                        onClick={() => setActiveHookIdx(idx)}
                        className={`w-full text-left px-4 py-3 rounded-lg border transition-colors flex items-center justify-between gap-4 cursor-pointer ${
                          activeHookIdx === idx
                            ? "border-[#0E6BA8] bg-[#EBF4FA]"
                            : "border-[#E3E8EB] bg-white hover:border-[#B6C3CA]"
                        }`}
                      >
                        <div>
                          <div className="text-sm font-medium text-[#11181C]">
                            {hook.name}
                          </div>
                          <div className="text-xs text-[#4D5961] mt-0.5">
                            {hook.angle}
                          </div>
                        </div>
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-[#0E6BA8] shrink-0">
                          <Play className="w-3.5 h-3.5" />
                          Inspect
                        </span>
                      </button>
                    ))}
                  </div>

                  <div className="bg-[#F7F8F5] border border-[#E3E8EB] rounded-lg p-4">
                    <div className="text-xs font-medium text-[#11181C] mb-2">
                      Full 5-hook comparison reel (side-by-side preview)
                    </div>
                    <video
                      src="/pilot/hook-showcase-reel.mp4"
                      controls
                      playsInline
                      muted
                      className="w-full rounded-md bg-black aspect-video object-contain"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Fixed-Scope Offers Comparison */}
      <section className="max-w-6xl mx-auto px-5 sm:px-8 py-12 border-t border-[#DCE3E6]">
        <div className="max-w-2xl mb-8">
          <h2 className="text-2xl sm:text-3xl font-semibold tracking-[-0.02em]">
            Two flat-fee pilot packs. No subscription traps.
          </h2>
          <p className="text-[#4D5961] mt-2">
            Built for sellers and media buyers who want real assets tested on their own store or ad account before committing to any software plan.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Offer 1 */}
          <div className="bg-white border border-[#DCE3E6] rounded-xl p-6 sm:p-8 flex flex-col justify-between">
            <div>
              <div className="flex items-baseline justify-between gap-4">
                <h3 className="text-xl font-semibold">Zero-Distortion SKU Pilot</h3>
                <div className="text-right tabular-nums">
                  <span className="text-3xl font-semibold">$49</span>
                  <span className="text-sm text-[#4D5961] block">for 3 SKUs</span>
                </div>
              </div>
              <p className="mt-3 text-sm text-[#4D5961]">
                For Shopify, Amazon, and Etsy brands with long-tail SKUs that have clean product photos but no studio video budget.
              </p>

              <ul className="mt-6 space-y-3 text-sm text-[#11181C]">
                <li className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-[#157F3D] mt-0.5 shrink-0" />
                  <span>3 finished product listing videos (8–15s each, 9:16 or 16:9) from your existing product photos</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-[#157F3D] mt-0.5 shrink-0" />
                  <span>Manual frame-by-frame QC on every label, logo, and ingredient string before delivery</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-[#157F3D] mt-0.5 shrink-0" />
                  <span>Watermarked preview within 48 hours — approve only when text fidelity passes your check</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-[#157F3D] mt-0.5 shrink-0" />
                  <span>Batch expansion available at $12/SKU for 10+ SKUs after pilot approval</span>
                </li>
              </ul>
            </div>

            <button
              type="button"
              onClick={() => jumpToForm("sku-zero-distortion")}
              className="mt-8 w-full py-3 rounded-lg bg-[#0E6BA8] text-white font-medium text-sm hover:bg-[#0B5789] transition-colors cursor-pointer"
            >
              Request 3-SKU Pilot ($49)
            </button>
          </div>

          {/* Offer 2 */}
          <div className="bg-white border border-[#DCE3E6] rounded-xl p-6 sm:p-8 flex flex-col justify-between">
            <div>
              <div className="flex items-baseline justify-between gap-4">
                <h3 className="text-xl font-semibold">10-Variant Hook Refresh Pack</h3>
                <div className="text-right tabular-nums">
                  <span className="text-3xl font-semibold">$79</span>
                  <span className="text-sm text-[#4D5961] block">10 ad-ready files</span>
                </div>
              </div>
              <p className="mt-3 text-sm text-[#4D5961]">
                For Meta and TikTok ad buyers fighting 3–10 day creative fatigue who already have 1 winning video clip.
              </p>

              <ul className="mt-6 space-y-3 text-sm text-[#11181C]">
                <li className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-[#157F3D] mt-0.5 shrink-0" />
                  <span>Send 1 winning ad or product body clip + 1–2 product photos</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-[#157F3D] mt-0.5 shrink-0" />
                  <span>5 genuinely distinct 3-second visual scroll-stoppers spliced cleanly into your body clip</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-[#157F3D] mt-0.5 shrink-0" />
                  <span>Delivered in both 9:16 (Reels/TikTok) and 1:1 (Meta Feed) = 10 upload-ready MP4s</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-[#157F3D] mt-0.5 shrink-0" />
                  <span>24-hour turnaround with watermarked preview before final sign-off</span>
                </li>
              </ul>
            </div>

            <button
              type="button"
              onClick={() => jumpToForm("hook-variants-10x")}
              className="mt-8 w-full py-3 rounded-lg bg-[#11181C] text-white font-medium text-sm hover:bg-[#232F36] transition-colors cursor-pointer"
            >
              Request 10-Variant Hook Pack ($79)
            </button>
          </div>
        </div>
      </section>

      {/* Chronological 3-Step Workflow */}
      <section className="max-w-6xl mx-auto px-5 sm:px-8 py-12 border-t border-[#DCE3E6]">
        <h2 className="text-2xl font-semibold tracking-[-0.02em] mb-8">
          How the pilot runs
        </h2>
        <ol className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <li className="bg-white border border-[#DCE3E6] rounded-lg p-6">
            <div className="text-sm font-mono text-[#0E6BA8] mb-2">01</div>
            <h3 className="font-semibold text-base">Send your existing assets</h3>
            <p className="text-sm text-[#4D5961] mt-2 leading-relaxed">
              Drop a link to your Shopify/Amazon listings, product photos (Google Drive/Dropbox), or your current winning ad clip below.
            </p>
          </li>
          <li className="bg-white border border-[#DCE3E6] rounded-lg p-6">
            <div className="text-sm font-mono text-[#0E6BA8] mb-2">02</div>
            <h3 className="font-semibold text-base">Review watermarked previews</h3>
            <p className="text-sm text-[#4D5961] mt-2 leading-relaxed">
              Within 24–48 hours we send a private preview link plus frame checks. If any label letter warps, we redo that shot at zero cost.
            </p>
          </li>
          <li className="bg-white border border-[#DCE3E6] rounded-lg p-6">
            <div className="text-sm font-mono text-[#0E6BA8] mb-2">03</div>
            <h3 className="font-semibold text-base">Approve and launch</h3>
            <p className="text-sm text-[#4D5961] mt-2 leading-relaxed">
              Once you approve the preview, complete the flat pilot invoice ($49 or $79) and download clean, watermark-free MP4s with full commercial rights.
            </p>
          </li>
        </ol>
      </section>

      {/* Direct Pilot Intake Form */}
      <section
        ref={formRef}
        id="pilot-form"
        className="max-w-3xl mx-auto px-5 sm:px-8 pt-8 pb-20"
      >
        <div className="bg-white border border-[#DCE3E6] rounded-xl p-6 sm:p-9">
          <h2 className="text-2xl font-semibold tracking-[-0.02em]">
            Start a pilot request
          </h2>
          <p className="text-sm text-[#4D5961] mt-1.5">
            No upfront payment required to submit assets. We confirm technical feasibility for your packaging or base clip within 12 hours.
          </p>

          {submittedRef ? (
            <div className="mt-6 rounded-lg border border-[#BCE3CA] bg-[#F2FBF5] p-6">
              <div className="flex items-center gap-2 text-[#157F3D] font-semibold">
                <CheckCircle2 className="w-5 h-5" />
                <span>Pilot request logged ({submittedRef.referenceId})</span>
              </div>
              <p className="mt-2 text-sm text-[#11181C] leading-relaxed">
                We received your request for <strong>{submittedRef.packName} ({submittedRef.price})</strong>. We will inspect your link and reply to <strong>{email}</strong> within 12 hours with next steps and a feasibility check.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSubmittedRef(null);
                  setStoreOrAssetUrl("");
                  setNotes("");
                }}
                className="mt-4 text-sm font-medium text-[#0E6BA8] underline cursor-pointer"
              >
                Submit another request
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="mt-6 space-y-5">
              <div>
                <label className="block text-sm font-medium text-[#11181C] mb-2">
                  Which pilot pack do you want to test?
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {[
                    { id: "sku-zero-distortion" as const, title: "3-SKU Videos", price: "$49" },
                    { id: "hook-variants-10x" as const, title: "10 Hook Variants", price: "$79" },
                    { id: "both-pilots" as const, title: "Both Pilots", price: "$119" },
                  ].map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setPack(item.id)}
                      className={`px-3.5 py-3 rounded-lg border text-left transition-colors cursor-pointer ${
                        pack === item.id
                          ? "border-[#0E6BA8] bg-[#EBF4FA] text-[#11181C]"
                          : "border-[#DCE3E6] bg-white text-[#4D5961]"
                      }`}
                    >
                      <div className="text-sm font-medium">{item.title}</div>
                      <div className="text-xs text-[#4D5961] tabular-nums mt-0.5">
                        {item.price} flat fee
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="pilot-email"
                    className="block text-sm font-medium text-[#11181C] mb-1.5"
                  >
                    Work email
                  </label>
                  <input
                    id="pilot-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="founder@yourstore.com"
                    className="w-full rounded-lg border border-[#CDD7DC] bg-white px-3.5 py-2.5 text-sm text-[#11181C] focus:outline-none focus:border-[#0E6BA8]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="pilot-volume"
                    className="block text-sm font-medium text-[#11181C] mb-1.5"
                  >
                    Catalog size or monthly ad spend (optional)
                  </label>
                  <input
                    id="pilot-volume"
                    type="text"
                    value={skuOrVideoCount}
                    onChange={(e) => setSkuOrVideoCount(e.target.value)}
                    placeholder="e.g. 45 SKUs on Shopify / $15k mo Meta"
                    className="w-full rounded-lg border border-[#CDD7DC] bg-white px-3.5 py-2.5 text-sm text-[#11181C] focus:outline-none focus:border-[#0E6BA8]"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="pilot-url"
                  className="block text-sm font-medium text-[#11181C] mb-1.5"
                >
                  Store URL, product listing, or Drive/Dropbox folder link
                </label>
                <input
                  id="pilot-url"
                  type="text"
                  required
                  value={storeOrAssetUrl}
                  onChange={(e) => setStoreOrAssetUrl(e.target.value)}
                  placeholder="https://yourstore.com/products/... or Drive link"
                  className="w-full rounded-lg border border-[#CDD7DC] bg-white px-3.5 py-2.5 text-sm text-[#11181C] focus:outline-none focus:border-[#0E6BA8]"
                />
              </div>

              <div>
                <label
                  htmlFor="pilot-notes"
                  className="block text-sm font-medium text-[#11181C] mb-1.5"
                >
                  Specific packaging text to protect or hook angles to test (optional)
                </label>
                <textarea
                  id="pilot-notes"
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="e.g. Keep ingredient table and logo sharp; need 9:16 for Reels and 1:1 for Meta Feed."
                  className="w-full rounded-lg border border-[#CDD7DC] bg-white px-3.5 py-2.5 text-sm text-[#11181C] focus:outline-none focus:border-[#0E6BA8]"
                />
              </div>

              {errorMsg && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
                  {errorMsg}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-3 rounded-lg bg-[#0E6BA8] text-white font-medium text-sm sm:text-base hover:bg-[#0B5789] disabled:opacity-60 transition-colors cursor-pointer"
              >
                {submitting ? "Sending pilot request..." : "Send assets for feasibility check"}
              </button>
            </form>
          )}
        </div>
      </section>
    </div>
  );
}
