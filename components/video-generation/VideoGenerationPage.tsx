"use client";
import { MotionPresets } from "./MotionPresets";
import { trackFunnel } from "@/lib/analytics/funnel";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { calculateVideoCredits } from "@/config/credits";
import {
  DEFAULT_VIDEO_MODEL_ID,
  KIE_VIDEO_MODELS,
  OMNI_FRAME_MAX_SECONDS,
  type KieVideoModel,
} from "@/config/models";
import { useUserBenefits } from "@/hooks/useUserBenefits";
import { cn } from "@/lib/utils";
import {
  Coins,
  Loader2,
  Sparkles,
  Upload,
  X,
  Zap,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import Image from "next/image";
import { Link } from "@/i18n/routing";
import {
  uploadImage,
  validateImageSelection,
  videoBody,
  videoImageAccept,
} from "./upload";
import { defaults, draft } from "./OmniOptions";
import { useRef, useEffect, useState } from "react";
import { toast } from "sonner";
import {
  GenerationTypeSelector,
  GenerationTypeType,
  ImageToVideoMode,
} from "./GenerationTypeSelector";
import { VideoModelSelector } from "./VideoModelSelector";
import { VideoParameterPanel } from "./VideoParameterPanel";
import { VideoPreviewPanel } from "./VideoPreviewPanel";

export type VideoModel = KieVideoModel;

export interface VideoGenerationParams {
  duration?: string;
  resolution?: string;
  aspectRatio?: "16:9" | "9:16";
}

interface ChatBotPromptBoxProps {
  prompt: string;
  onPromptChange: (prompt: string) => void;
  images: string[];
  onImagesChange: (images: string[]) => void;
  loading: boolean;
  modelType: "omni";
  frameMode: string;
  showInsufficientCredits: boolean;
  insufficientCreditsText: string;
  creditsLinkText: string;
  onGenerate: () => void;
  canGenerate: boolean;
  generateLabel: string;
  optimizingLabel: string;
  placeholder: string;
  promptLabel: string;
}

function ChatBotPromptBox({
  prompt,
  onPromptChange,
  images,
  onImagesChange,
  loading,
  modelType,
  frameMode,
  showInsufficientCredits,
  insufficientCreditsText,
  creditsLinkText,
  onGenerate,
  canGenerate,
  generateLabel,
  optimizingLabel,
  placeholder,
  promptLabel,
}: ChatBotPromptBoxProps) {
  const [optimizing, setOptimizing] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewImage, setPreviewImage] = useState<string | null>(null);
  const [previewScale, setPreviewScale] = useState(1);

  const removeImage = (index: number) => {
    onImagesChange(images.filter((_, i) => i !== index));
  };

  const handleFile = (file: File) => {
    if (!validateImageSelection(file)) return;

    const reader = new FileReader();
    reader.onloadend = () => {
      const result = reader.result as string;
      onImagesChange([result]);
    };
    reader.onerror = () => {
      toast.error("Failed to read the image file");
    };
    reader.readAsDataURL(file);
  };

  const handleOptimizePrompt = async () => {
    if (optimizing || loading) return;
    if (images.length === 0) {
      toast.error("Please upload at least one image");
      return;
    }

    setOptimizing(true);
    try {
      const response = await fetch("/api/generation/storyboard-prompt", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: videoBody({
          images,
          mode: "fast",
          modelType,
          frameMode,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Failed to generate prompt");
      }
      if (!data.prompt) {
        throw new Error("No prompt returned");
      }
      onPromptChange(data.prompt);
      toast.success("Prompt optimized");
    } catch (e: unknown) {
      const errorMessage =
        e instanceof Error ? e.message : "Failed to optimize prompt";
      toast.error(errorMessage);
    } finally {
      setOptimizing(false);
    }
  };

  const openPreview = (src: string) => {
    setPreviewImage(src);
    setPreviewScale(1);
    setPreviewOpen(true);
  };

  return (
    <div className="flex gap-2">
      {/* 左侧 Prompt 标签和 Optimize 按钮 */}
      <div className="flex-1 min-w-0 flex flex-col gap-1.5 overflow-hidden">
        <div className="flex items-center justify-between shrink-0">
          <Label className="text-sm font-medium">{promptLabel}</Label>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleOptimizePrompt}
            disabled={loading || optimizing || images.length === 0}
            className="gap-1 h-6 text-xs text-muted-foreground hover:text-foreground"
          >
            {optimizing ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <Sparkles className="h-3 w-3" />
            )}
            {optimizing ? optimizingLabel : "Optimize"}
          </Button>
        </div>

        {/* 文本输入区域 */}
        <div className="flex-1 min-h-0 flex flex-col sm:flex-row gap-2">
          <Textarea
            value={prompt}
            onChange={(e) => onPromptChange(e.target.value)}
            placeholder={placeholder}
            disabled={loading}
            className="flex-1 min-h-24 resize-none overflow-y-auto rounded-md border border-border bg-background px-2 py-1.5 text-sm focus-visible:ring-1 focus-visible:ring-primary"
          />

          <div className="flex flex-col justify-end gap-1 shrink-0">
            {showInsufficientCredits && (
              <span className="text-xs text-destructive sm:max-w-44 sm:text-right">
                {insufficientCreditsText}{" "}
                <Link
                  href="/#pricing"
                  onClick={() =>
                    trackFunnel("pricing_cta_clicked", { surface: "generator" })
                  }
                  className="underline"
                >
                  {creditsLinkText}
                </Link>
              </span>
            )}

            <Button
              type="button"
              onClick={onGenerate}
              disabled={!canGenerate}
              className="min-h-10 px-3 text-xs"
              size="sm"
            >
              {loading ? (
                <>
                  <Loader2 className="mr-1 h-3 w-3 animate-spin" />
                  {generateLabel}
                </>
              ) : (
                <>
                  <Zap className="mr-1 h-3 w-3" />
                  {generateLabel}
                </>
              )}
            </Button>
          </div>
        </div>
      </div>

      <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
        <DialogContent className="max-w-4xl">
          <DialogHeader>
            <DialogTitle>Image Preview</DialogTitle>
          </DialogHeader>
          {previewImage && (
            <div className="space-y-4">
              <div className="flex items-center justify-center gap-3">
                <ZoomOut className="h-4 w-4 text-muted-foreground" />
                <input
                  type="range"
                  min={1}
                  max={3}
                  step={0.05}
                  value={previewScale}
                  onChange={(e) => setPreviewScale(Number(e.target.value))}
                  className="w-full"
                />
                <ZoomIn className="h-4 w-4 text-muted-foreground" />
              </div>
              <div className="relative w-full h-[60vh] overflow-auto rounded-lg border border-border bg-black/5">
                <div className="w-full h-full flex items-center justify-center p-4">
                  <Image
                    unoptimized
                    src={previewImage}
                    alt="Preview"
                    width={1200}
                    height={800}
                    className="max-w-full max-h-full object-contain"
                    style={{
                      transform: `scale(${previewScale})`,
                      transformOrigin: "center center",
                    }}
                  />
                </div>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

interface VideoGenerationPageProps {
  headingAs?: "h1" | "h2" | "h3";
  stillToken?: string;
  initialPrompt?: string;
  initialRatio?: "16:9" | "9:16";
  initialMode?: GenerationTypeType | "start-end-frame-to-video";
}

export default function VideoGenerationPage({
  headingAs: Heading = "h1",
  initialMode = "text-to-video",
  stillToken,
  initialPrompt = "",
  initialRatio = "16:9",
}: VideoGenerationPageProps) {
  const t = useTranslations("NanoBananaVideo.VideoGeneration");
  const { benefits, mutate } = useUserBenefits();

  // Generation Type State
  const [generationType, setGenerationType] = useState<GenerationTypeType>(
    initialMode === "text-to-video" ? "text-to-video" : "image-to-video",
  );
  const [imageToVideoMode, setImageToVideoMode] = useState<ImageToVideoMode>(
    initialMode === "start-end-frame-to-video" ? "startEnd" : "single",
  );

  const [selectedModel, setSelectedModel] = useState<VideoModel | null>(
    () =>
      KIE_VIDEO_MODELS.find((model) => model.id === DEFAULT_VIDEO_MODEL_ID) ??
      null,
  );

  const submitLock = useRef(false);
  const [submittedModel, setSubmittedModel] = useState<string>();
  const maxImages =
    selectedModel && "maxReferenceImages" in selectedModel
      ? selectedModel.maxReferenceImages
      : 4;
  const [prompt, setPrompt] = useState(initialPrompt);
  const [images, setImages] = useState<string[]>([]);
  // 首位帧模式的图片
  const [startImage, setStartImage] = useState<string | null>(null);
  const [endImage, setEndImage] = useState<string | null>(null);
  // 参考图模式的图片
  const [referenceImages, setReferenceImages] = useState<string[]>([]);

  const [manual, setManual] = useState<VideoGenerationParams>();
  const [ratio, setRatio] = useState(initialRatio);
  const paid = ["active", "trialing", "scheduled_cancel"].includes(
    benefits?.subscriptionStatus ?? "",
  );
  const quality =
    manual ??
    (paid || (benefits?.totalAvailableCredits ?? 0) > 100 ? defaults : draft);
  const pairedFrames = generationType === "image-to-video" && imageToVideoMode === "startEnd";
  const params = {
    ...quality,
    duration: pairedFrames && Number(quality.duration) > OMNI_FRAME_MAX_SECONDS
      ? String(OMNI_FRAME_MAX_SECONDS)
      : quality.duration,
    aspectRatio: ratio,
  };
  function setParams(next: VideoGenerationParams) {
    if (next.aspectRatio) setRatio(next.aspectRatio);
    if (next.aspectRatio === ratio) setManual(next);
  }

  const [loading, setLoading] = useState(false);
  const [taskId, setTaskId] = useState<string | null>(null);
  const [resultVideoUrl, setResultVideoUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Auto-set generation mode based on model and images
  const getEffectiveGenerationMode = (): string => {
    if (generationType === "text-to-video") {
      return "text-to-video";
    }

    // Image to Video
    if (imageToVideoMode === "single") {
      return "image-to-video";
    } else if (imageToVideoMode === "startEnd") {
      return "start-end-frame-to-video";
    } else if (imageToVideoMode === "reference") {
      return "reference-to-video";
    }

    return "text-to-video";
  };

  const activeImages =
    generationType === "text-to-video"
      ? []
      : imageToVideoMode === "single"
        ? images
        : imageToVideoMode === "startEnd"
          ? [startImage, endImage].filter((img): img is string => !!img)
          : referenceImages;
  const [uploads, setUploads] = useState<Map<string, string>>(new Map());
  const locale = useLocale();
  const generator = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = generator.current;
    if (!element || !("IntersectionObserver" in window)) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        observer.disconnect();
        trackFunnel("generator_view", {
          surface: element.closest("#video-Generator") ? "home" : "tool",
        });
      }
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const target = document.getElementById("video-Generator");
    function takeStill(url: string) {
      if (!/^(https:\/\/|data:image\/)/.test(url)) return;
      trackFunnel("image_to_video_handoff");
      setGenerationType("image-to-video");
      setImageToVideoMode("single");
      setUploads((prev) => new Map(prev).set(url, url));
      setImages([url]);
      setPrompt(
        locale === "zh"
          ? "保持主体外观、颜色和文字一致。镜头缓慢推近，保持柔和自然光，最后停在清晰的细节特写。"
          : "Keep the subject, colors and lettering unchanged. Push in gently under soft natural light and settle on a sharp detail shot.",
      );
    }
    function receive(event: Event) {
      takeStill((event as CustomEvent<string>).detail);
    }
    target?.addEventListener("animate-still", receive);
    if (stillToken) {
      const key = "video-still:" + stillToken;
      const url = sessionStorage.getItem(key);
      if (url) {
        sessionStorage.removeItem(key);
        takeStill(url);
      }
    }
    return () => target?.removeEventListener("animate-still", receive);
  }, [locale, stillToken]);
  const pending = useRef(new Set<string>());
  const upload = async (src: string) => {
    if (pending.current.has(src)) return;
    pending.current.add(src);
    setUploads((prev) => new Map(prev).set(src, "pending"));
    try {
      const url = await uploadImage(await (await fetch(src)).blob());
      setUploads((prev) => new Map(prev).set(src, url));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Upload failed");
      setUploads((prev) => new Map(prev).set(src, "failed"));
    } finally {
      pending.current.delete(src);
    }
  };
  useEffect(() => {
    const selected = [...images, ...referenceImages, startImage, endImage];
    if (benefits)
      for (const src of selected)
        if (src && !uploads.has(src)) void upload(src);
    for (const src of uploads.keys())
      if (!selected.includes(src))
        setUploads((prev) => {
          const next = new Map(prev);
          next.delete(src);
          return next;
        });
    if (referenceImages.length > maxImages) {
      toast.info("Reference image limit: " + maxImages);
      setReferenceImages((prev) => prev.slice(0, maxImages));
    }
  }, [
    images,
    referenceImages,
    startImage,
    endImage,
    benefits,
    uploads,
    maxImages,
  ]);
  const ready = activeImages.every((src) =>
    /^(https:|data:)/.test(uploads.get(src) ?? ""),
  );
  const inputs = ready ? activeImages.map((src) => uploads.get(src)!) : [];
  const handleGenerate = async () => {
    if (!selectedModel) {
      toast.error("Please select a model");
      return;
    }

    if (!prompt.trim()) {
      toast.error("Please enter a prompt");
      return;
    }

    if (!hasEnoughCredits()) {
      toast.error(
        `Insufficient credits. Required: ${getCreditsCost()}, Available: ${benefits?.totalAvailableCredits || 0}`,
      );
      return;
    }

    if (submitLock.current || !ready) return;

    // Validate images based on mode
    if (generationType === "image-to-video") {
      if (imageToVideoMode === "single") {
        if (images.length === 0) {
          toast.error("Please upload at least one image");
          return;
        }
      } else if (imageToVideoMode === "startEnd") {
        if (!startImage || !endImage) {
          toast.error("Please upload start and end frames");
          return;
        }
      } else if (imageToVideoMode === "reference") {
        if (referenceImages.length === 0) {
          toast.error("Please upload at least one reference image");
          return;
        }
      }
    }

    submitLock.current = true;
    setSubmittedModel(selectedModel.id);
    setLoading(true);
    setError(null);
    setResultVideoUrl(null);
    setTaskId(null);

    try {
      const requestBody = {
        modelId: selectedModel.id,
        provider: "kie",
        prompt: prompt.trim(),
        aspectRatio: params.aspectRatio,
        resolution: params.resolution,
        duration: params.duration,
        generationType:
          generationType === "text-to-video"
            ? "TEXT_2_VIDEO"
            : imageToVideoMode === "single"
              ? "IMAGE_2_VIDEO"
              : imageToVideoMode === "reference"
                ? "REFERENCE_2_VIDEO"
                : "FIRST_AND_LAST_FRAMES_2_VIDEO",
        ...(inputs[0]?.startsWith("data:")
          ? { images: inputs }
          : { imageUrls: inputs }),
      };
      trackFunnel("video_generate_submit", {
        credits: getCreditsCost(),
        mode: getEffectiveGenerationMode(),
      });
      const response = await fetch("/api/generation/video", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": crypto.randomUUID(),
        },
        body: videoBody(requestBody),
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(
          result.error || `HTTP error! status: ${response.status}`,
        );
      }

      if (!result.success) {
        throw new Error(result.error || "Failed to generate video");
      }

      // If async mode (taskId returned)
      if (result.data?.taskId) {
        setTaskId(result.data.taskId);
        void mutate();
      } else if (result.data?.videoUrl) {
        // If sync mode (videoUrl returned directly)
        trackFunnel("video_generate_succeeded");
        setResultVideoUrl(result.data.videoUrl);
        submitLock.current = false;
        setLoading(false);
      } else {
        throw new Error("API did not return a video URL or task ID");
      }
    } catch (err: any) {
      console.error("Video generation failed:", err);
      const errorMessage = err.message || "Failed to generate video";
      setError(errorMessage);
      toast.error(errorMessage);
      submitLock.current = false;
      setLoading(false);
    }
  };

  const handleVideoComplete = (videoUrls: string[]) => {
    if (videoUrls.length > 0) {
      trackFunnel("video_generate_succeeded");
      setResultVideoUrl(videoUrls[0]);
    }
    submitLock.current = false;
    setLoading(false);
  };

  const handleVideoError = (error: string) => {
    void mutate();
    setError(error);
    submitLock.current = false;
    setLoading(false);
  };

  const getCreditsCost = () => {
    if (!selectedModel) return 0;
    return calculateVideoCredits(
      selectedModel.id,
      params.resolution,
      params.duration,
    );
  };

  const hasEnoughCredits = () => {
    if (!benefits || !selectedModel) return false;
    const required = getCreditsCost();
    return benefits.totalAvailableCredits >= required;
  };

  const canGenerate = () => {
    return (
      ready &&
      !loading &&
      !!selectedModel &&
      !!prompt.trim() &&
      hasEnoughCredits()
    );
  };

  return (
    <div ref={generator} className="w-full h-full flex flex-col bg-background">
      {/* Header - 简洁版 */}
      <div className="bg-gradient-to-r from-purple-600 to-indigo-600 text-white p-3 shrink-0">
        <div className="flex flex-wrap items-center gap-2 justify-between">
          <div>
            <Heading className="text-lg font-bold">{t("title")}</Heading>
            <p className="text-xs opacity-90">
              {selectedModel?.name} ·{" "}
              {params.resolution === "4k" ? "4K" : params.resolution} ·{" "}
              {params.duration}s · {getCreditsCost()}{" "}
              {t("parameterPanel.credits")}
            </p>
          </div>
          {benefits && (
            <div className="text-right">
              <div className="text-sm flex items-center gap-1 justify-end">
                <Coins className="h-4 w-4" />
                <span>
                  {t("availableCredits")}: {benefits.totalAvailableCredits}
                </span>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Main Layout - 左右分栏 */}
      <div className="flex-1 flex flex-col lg:flex-row lg:overflow-hidden min-h-0">
        {/* Left Panel: Generation Type + Model + Parameters */}
        <div className="bg-muted/30 border-b lg:border-b-0 lg:border-r border-border lg:overflow-y-auto p-4 lg:w-[260px] lg:shrink-0 space-y-4">
          {/* Generation Type Selector */}
          <GenerationTypeSelector
            generationType={generationType}
            imageToVideoMode={imageToVideoMode}
            onGenerationTypeChange={setGenerationType}
            onImageToVideoModeChange={setImageToVideoMode}
          />

          {/* Model Selector */}
          {selectedModel && (
            <VideoModelSelector
              selectedModel={selectedModel}
              onModelChange={setSelectedModel}
              generationType={generationType}
              imageToVideoMode={imageToVideoMode}
            />
          )}

          {/* 图片上传区域 - 只在 Image to Video 模式显示 */}
          {generationType === "image-to-video" && (
            <div>
              <Label className="text-xs text-muted-foreground mb-2 block">
                {imageToVideoMode === "single"
                  ? "Reference Image"
                  : imageToVideoMode === "startEnd"
                    ? "Start & End Frames"
                    : "Reference Images"}
              </Label>

              {/* 单图模式 */}
              {imageToVideoMode === "single" && (
                <>
                  <input
                    type="file"
                    accept={videoImageAccept}
                    disabled={loading}
                    className="hidden"
                    id="param-image-upload"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file && validateImageSelection(file)) {
                        const reader = new FileReader();
                        reader.onloadend = () => {
                          setImages([reader.result as string]);
                        };
                        reader.readAsDataURL(file);
                      }
                      e.currentTarget.value = "";
                    }}
                  />

                  {images.length === 0 ? (
                    <label
                      htmlFor="param-image-upload"
                      className={cn(
                        "flex flex-col items-center justify-center w-full h-16 rounded-lg border-2 border-dashed border-border bg-muted/20 cursor-pointer hover:bg-muted/40 transition-colors",
                        loading && "opacity-50 cursor-not-allowed",
                      )}
                    >
                      <Upload className="h-4 w-4 text-muted-foreground mb-1" />
                      <span className="text-xs text-muted-foreground">
                        Click to upload
                      </span>
                    </label>
                  ) : (
                    <div className="relative">
                      <div className="w-full h-16 rounded-lg overflow-hidden border border-border">
                        <Image
                          unoptimized
                          src={images[0]}
                          alt="Reference"
                          width={200}
                          height={64}
                          className="w-full h-full object-cover"
                        />
                      </div>
                      {!loading && (
                        <button
                          type="button"
                          onClick={() => setImages([])}
                          className="absolute -top-2 -right-2 h-5 w-5 rounded-full bg-destructive text-destructive-foreground flex items-center justify-center shadow-md"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  )}
                  <p className="text-xs text-muted-foreground mt-1">
                    PNG · JPEG · WebP · ≤ 10 MB
                  </p>
                </>
              )}

              {/* 首位帧模式 */}
              {imageToVideoMode === "startEnd" && (
                <div className="space-y-2">
                  {/* Start Frame */}
                  <div>
                    <p className="text-xs text-muted-foreground mb-1">
                      Start Frame
                    </p>
                    <input
                      type="file"
                      accept={videoImageAccept}
                      disabled={loading}
                      className="hidden"
                      id="start-frame-upload"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file && validateImageSelection(file)) {
                          const reader = new FileReader();
                          reader.onloadend = () => {
                            setStartImage(reader.result as string);
                          };
                          reader.readAsDataURL(file);
                        }
                        e.currentTarget.value = "";
                      }}
                    />
                    {!startImage ? (
                      <label
                        htmlFor="start-frame-upload"
                        className={cn(
                          "flex flex-col items-center justify-center w-full h-14 rounded-lg border-2 border-dashed border-border bg-muted/20 cursor-pointer hover:bg-muted/40 transition-colors",
                          loading && "opacity-50 cursor-not-allowed",
                        )}
                      >
                        <Upload className="h-3 w-3 text-muted-foreground mb-0.5" />
                        <span className="text-xs text-muted-foreground">
                          Start
                        </span>
                      </label>
                    ) : (
                      <div className="relative">
                        <div className="w-full h-14 rounded-lg overflow-hidden border border-border">
                          <Image
                            src={startImage}
                            alt="Start"
                            width={200}
                            height={56}
                            className="w-full h-full object-cover"
                          />
                        </div>
                        {!loading && (
                          <button
                            type="button"
                            onClick={() => setStartImage(null)}
                            className="absolute -top-1 -right-1 h-4 w-4 rounded-full bg-destructive text-destructive-foreground flex items-center justify-center"
                          >
                            <X className="h-2.5 w-2.5" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                  {/* End Frame */}
                  <div>
                    <p className="text-xs text-muted-foreground mb-1">
                      End Frame
                    </p>
                    <input
                      type="file"
                      accept={videoImageAccept}
                      disabled={loading}
                      className="hidden"
                      id="end-frame-upload"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file && validateImageSelection(file)) {
                          const reader = new FileReader();
                          reader.onloadend = () => {
                            setEndImage(reader.result as string);
                          };
                          reader.readAsDataURL(file);
                        }
                        e.currentTarget.value = "";
                      }}
                    />
                    {!endImage ? (
                      <label
                        htmlFor="end-frame-upload"
                        className={cn(
                          "flex flex-col items-center justify-center w-full h-14 rounded-lg border-2 border-dashed border-border bg-muted/20 cursor-pointer hover:bg-muted/40 transition-colors",
                          loading && "opacity-50 cursor-not-allowed",
                        )}
                      >
                        <Upload className="h-3 w-3 text-muted-foreground mb-0.5" />
                        <span className="text-xs text-muted-foreground">
                          End
                        </span>
                      </label>
                    ) : (
                      <div className="relative">
                        <div className="w-full h-14 rounded-lg overflow-hidden border border-border">
                          <Image
                            src={endImage}
                            alt="End"
                            width={200}
                            height={56}
                            className="w-full h-full object-cover"
                          />
                        </div>
                        {!loading && (
                          <button
                            type="button"
                            onClick={() => setEndImage(null)}
                            className="absolute -top-1 -right-1 h-4 w-4 rounded-full bg-destructive text-destructive-foreground flex items-center justify-center"
                          >
                            <X className="h-2.5 w-2.5" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* 参考图模式 */}
              {imageToVideoMode === "reference" && (
                <div className="space-y-2">
                  <input
                    type="file"
                    accept={videoImageAccept}
                    disabled={loading}
                    className="hidden"
                    id="reference-images-upload"
                    multiple
                    onChange={(e) => {
                      const files = e.target.files;
                      if (files) {
                        const remaining = maxImages - referenceImages.length;
                        if (files.length > remaining)
                          toast.info("Reference image limit: " + maxImages);
                        Array.from(files)
                          .slice(0, remaining)
                          .forEach((file) => {
                            if (!validateImageSelection(file)) return;
                            const reader = new FileReader();
                            reader.onloadend = () => {
                              setReferenceImages((prev) =>
                                [...prev, reader.result as string].slice(
                                  0,
                                  maxImages,
                                ),
                              );
                            };
                            reader.readAsDataURL(file);
                          });
                      }
                      e.currentTarget.value = "";
                    }}
                  />
                  <div className="grid grid-cols-2 gap-2">
                    {referenceImages.map((img, idx) => (
                      <div key={idx} className="relative">
                        <div className="w-full h-14 rounded-lg overflow-hidden border border-border">
                          <Image
                            src={img}
                            alt={`Ref ${idx + 1}`}
                            width={100}
                            height={56}
                            className="w-full h-full object-cover"
                          />
                        </div>
                        {!loading && (
                          <button
                            type="button"
                            onClick={() =>
                              setReferenceImages((prev) =>
                                prev.filter((_, i) => i !== idx),
                              )
                            }
                            className="absolute -top-1 -right-1 h-4 w-4 rounded-full bg-destructive text-destructive-foreground flex items-center justify-center"
                          >
                            <X className="h-2.5 w-2.5" />
                          </button>
                        )}
                      </div>
                    ))}
                    {referenceImages.length < maxImages && (
                      <label
                        htmlFor="reference-images-upload"
                        className={cn(
                          "flex flex-col items-center justify-center w-full h-14 rounded-lg border-2 border-dashed border-border bg-muted/20 cursor-pointer hover:bg-muted/40 transition-colors",
                          loading && "opacity-50 cursor-not-allowed",
                        )}
                      >
                        <Upload className="h-3 w-3 text-muted-foreground mb-0.5" />
                        <span className="text-xs text-muted-foreground">
                          Add
                        </span>
                      </label>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Up to {maxImages} reference images
                  </p>
                </div>
              )}
            </div>
          )}

          {/* 参数面板 */}
          {benefits &&
            activeImages.map((src, index) => (
              <div className="text-xs" key={index}>
                #{index + 1}{" "}
                {uploads.get(src) === "failed" ? (
                  <button
                    type="button"
                    className="underline min-h-10"
                    onClick={() => upload(src)}
                  >
                    Retry upload
                  </button>
                ) : uploads.get(src) === "pending" ? (
                  "Uploading…"
                ) : (
                  "✓"
                )}
              </div>
            ))}
          {selectedModel && (
            <div>
              <Label className="text-sm font-semibold mb-3 block">
                {t("parameters")}
              </Label>
              <VideoParameterPanel
                model={selectedModel}
                pairedFrames={pairedFrames}
                params={params}
                onParamsChange={setParams}
              />
            </div>
          )}
        </div>

        {/* Right Panel: Preview (Top) + Prompt (Bottom) */}
        <div className="flex-1 min-w-0 flex flex-col lg:overflow-hidden min-h-0">
          {/* 预览区域 */}
          <div className="flex-1 min-h-48 bg-black lg:min-h-0">
            <VideoPreviewPanel
              taskId={taskId}
              videoUrl={resultVideoUrl}
              loading={loading}
              error={error}
              modelId={submittedModel}
              onComplete={handleVideoComplete}
              onError={handleVideoError}
            />
          </div>

          {/* Prompt 区域 - 调整高度 */}
          <div className="min-h-[150px] shrink-0 border-t border-border bg-background p-3 overflow-hidden">
            <MotionPresets
              disabled={loading}
              onSelect={(text, vertical) => {
                setPrompt((current) =>
                  current.trim() ? current.trim() + "\n" + text : text,
                );
                if (vertical) setRatio("9:16");
              }}
            />
            <ChatBotPromptBox
              prompt={prompt}
              onPromptChange={setPrompt}
              images={inputs}
              frameMode={getEffectiveGenerationMode()}
              onImagesChange={setImages}
              loading={loading}
              modelType={"omni"}
              showInsufficientCredits={
                !!benefits && !hasEnoughCredits() && !!selectedModel
              }
              insufficientCreditsText={t("insufficientCredits", {
                required: getCreditsCost(),
                available: benefits?.totalAvailableCredits || 0,
              })}
              creditsLinkText={t("getMoreCredits")}
              onGenerate={handleGenerate}
              canGenerate={canGenerate()}
              generateLabel={
                loading
                  ? t("generating")
                  : `${getCreditsCost()} ${t("generate")}`
              }
              optimizingLabel={t("generating")}
              placeholder={t("promptPlaceholder")}
              promptLabel={t("prompt")}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
