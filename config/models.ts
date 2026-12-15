import { IMAGE_MODEL_ID, PRO_IMAGE_MODEL_ID, IMAGE_PRICES, DEFAULT_IMAGE_RESOLUTION } from "./image";
export const LANGUAGE_MODELS = [
  {
    provider: "openrouter",
    name: "OpenRouter",
    models: [
      // 先放出的模型
      {
        id: "deepseek/deepseek-v3.2",
        name: "DeepSeek V3.2",
        inputSupport: ["text"],
        outputSupport: ["text"],
      },
      {
        id: "tngtech/deepseek-r1t2-chimera",
        name: "DeepSeek R1T2 Chimera",
        inputSupport: ["text"],
        outputSupport: ["text", "reasoning"],
      },
      {
        id: "google/gemini-2.5-flash",
        name: "Gemini 2.5 Flash",
        inputSupport: ["text"],
        outputSupport: ["text"],
      },
      {
        id: "google/gemini-2.0-flash-001",
        name: "Gemini 2.0 Flash",
        inputSupport: ["text"],
        outputSupport: ["text"],
      },
      {
        id: "google/gemini-2.5-flash-lite",
        name: "Gemini 2.5 Flash Lite",
        inputSupport: ["text"],
        outputSupport: ["text"],
      },
      {
        id: "openai/gpt-4o-mini",
        name: "GPT-4o Mini",
        inputSupport: ["text"],
        outputSupport: ["text"],
      },
      {
        id: "openai/gpt-5-mini",
        name: "GPT-5 Mini",
        inputSupport: ["text"],
        outputSupport: ["text"],
      },
      {
        id: "anthropic/claude-haiku-4.5",
        name: "Claude Haiku 4.5",
        inputSupport: ["text"],
        outputSupport: ["text"],
      },
      // 后续会添加的模型（暂时注释）
      // {
      //   id: "deepseek/deepseek-chat-v3-0324",
      //   name: "DeepSeek Chat V3-0324",
      //   inputSupport: ["text"],
      //   outputSupport: ["text"],
      // },
      // {
      //   id: "deepseek/deepseek-r1-0528",
      //   name: "DeepSeek R1-0528",
      //   inputSupport: ["text"],
      //   outputSupport: ["text", "reasoning"],
      // },
      // {
      //   id: "deepseek/deepseek-r1",
      //   name: "DeepSeek R1",
      //   inputSupport: ["text"],
      //   outputSupport: ["text", "reasoning"],
      // },
      // {
      //   id: "openai/gpt-oss-120b",
      //   name: "GPT OSS 120B",
      //   inputSupport: ["text"],
      //   outputSupport: ["text"],
      // },
      // {
      //   id: "openai/gpt-5-nano",
      //   name: "GPT-5 Nano",
      //   inputSupport: ["text"],
      //   outputSupport: ["text"],
      // },
      // {
      //   id: "x-ai/grok-code-fast-1",
      //   name: "Grok Code Fast 1",
      //   inputSupport: ["text"],
      //   outputSupport: ["text"],
      // },
      // {
      //   id: "z-ai/glm-4.6",
      //   name: "GLM 4.6",
      //   inputSupport: ["text"],
      //   outputSupport: ["text"],
      // },
    ]
  },
];

// =============================================================================
// Kie.ai Image Generation Models
// =============================================================================

const imageCapabilities = {
  provider: "kie",
  features: ["text-to-image", "image-to-image"],
  aspectRatios: ["1:1", "16:9", "9:16", "4:3", "3:4", "21:9", "auto"],
  outputFormats: ["png", "jpg"],
} as const;

export const KIE_IMAGE_MODELS = [
  {
    ...imageCapabilities,
    id: IMAGE_MODEL_ID,
    name: "Nano Banana 3",
    description: "Nano Banana 3 · 1K–8K",
    maxReferenceImages: 14,
    creditsPerGeneration: IMAGE_PRICES[IMAGE_MODEL_ID][DEFAULT_IMAGE_RESOLUTION],
  },
  {
    ...imageCapabilities,
    id: PRO_IMAGE_MODEL_ID,
    name: "Nano Banana Pro",
    description: "Nano Banana Pro · 1K–4K",
    maxReferenceImages: 8,
    creditsPerGeneration: IMAGE_PRICES[PRO_IMAGE_MODEL_ID][DEFAULT_IMAGE_RESOLUTION],
  },
] as const;

// =============================================================================
// Kie.ai Video Generation Models
// =============================================================================

export const GEMINI_OMNI_MODEL_ID = "google/gemini-omni-flash-1-2";
export const OMNI_FRAME_MAX_SECONDS = 10;
export const DEFAULT_VIDEO_MODEL_ID: string = GEMINI_OMNI_MODEL_ID;

export const KIE_VIDEO_MODELS = [
  {
    provider: "kie",
    id: GEMINI_OMNI_MODEL_ID,
    name: "Gemini Omni 1.2 Flash",
    description: "Google Gemini Omni 1.2 Flash",
    features: ["text-to-video", "image-to-video", "start-end-frame-to-video", "reference-to-video"],
    aspectRatios: ["16:9", "9:16"],
    durations: ["3", "4", "5", "6", "7", "8", "9", "10", "11", "12", "13", "14", "15"],
    resolutions: ["360p", "720p", "1080p", "4k"],
    maxReferenceImages: 6,
    hasNativeAudio: true,
  },
] as const;

// =============================================================================
// Kie.ai Music Generation Models (Suno)
// =============================================================================

export const KIE_MUSIC_MODELS = [
  {
    provider: "kie",
    id: "V3_5",
    name: "Suno V3.5",
    description: "Suno Music Generation - V3.5",
    features: ["text-to-music", "lyrics"],
    creditsPerGeneration: 15,
  },
  {
    provider: "kie",
    id: "V4",
    name: "Suno V4",
    description: "Suno Music Generation - V4",
    features: ["text-to-music", "lyrics", "extend"],
    creditsPerGeneration: 20,
  },
  {
    provider: "kie",
    id: "V4_5",
    name: "Suno V4.5",
    description: "Suno Music Generation - V4.5",
    features: ["text-to-music", "lyrics", "extend"],
    creditsPerGeneration: 25,
  },
  {
    provider: "kie",
    id: "V4_5_Plus",
    name: "Suno V4.5 Plus",
    description: "Suno Music Generation - V4.5 Plus",
    features: ["text-to-music", "lyrics", "extend"],
    creditsPerGeneration: 30,
  },
  {
    provider: "kie",
    id: "V5",
    name: "Suno V5",
    description: "Suno Music Generation - V5 (Latest)",
    features: ["text-to-music", "lyrics", "extend"],
    creditsPerGeneration: 35,
  },
] as const;

// =============================================================================
// Type Exports
// =============================================================================

export type KieImageModel = typeof KIE_IMAGE_MODELS[number];
export type KieVideoModel = typeof KIE_VIDEO_MODELS[number];
export type KieMusicModel = typeof KIE_MUSIC_MODELS[number];

export type KieImageModelId = KieImageModel['id'];
export type KieVideoModelId = KieVideoModel['id'];
export type KieMusicModelId = KieMusicModel['id'];

// Helper functions
export function getKieImageModel(id: string): KieImageModel | undefined {
  return KIE_IMAGE_MODELS.find(m => m.id === id);
}

export function getKieVideoModel(id: string): KieVideoModel | undefined {
  return KIE_VIDEO_MODELS.find(m => m.id === id);
}

export function getKieMusicModel(id: string): KieMusicModel | undefined {
  return KIE_MUSIC_MODELS.find(m => m.id === id);
}

// =============================================================================
// Text to Image models - using kie.ai
// =============================================================================

export const TEXT_TO_IMAGE_MODELS = KIE_IMAGE_MODELS.filter(
  (model): model is typeof KIE_IMAGE_MODELS[number] =>
    (model.features as readonly string[]).includes("text-to-image")
).map((model) => ({
  provider: model.provider,
  name: model.name,
  id: model.id,
}));

// =============================================================================
// Image to Image models - using kie.ai
// =============================================================================

export const IMAGE_TO_IMAGE_MODELS = KIE_IMAGE_MODELS.filter(
  (model): model is typeof KIE_IMAGE_MODELS[number] =>
    (model.features as readonly string[]).includes("image-to-image")
).map((model) => ({
  provider: model.provider,
  name: model.name,
  id: model.id,
}));

// =============================================================================
// Image/Text to Video models - using kie.ai
// =============================================================================

export const IMAGE_TO_VIDEO_MODELS = KIE_VIDEO_MODELS.map((model) => ({
  provider: model.provider,
  name: model.name,
  id: model.id,
}));
