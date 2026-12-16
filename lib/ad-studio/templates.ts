export const templateIds = [
  "before_after",
  "hero_showcase",
  "faceless_demo",
  "voice_pitch",
] as const;
export type TemplateId = (typeof templateIds)[number];
export const templates = {
  before_after: {
    seconds: 10,
    end: 0,
    sample: "ugc-1",
    direction:
      "Match the angle before and after a space transformation. Show the product in place. Finish with a clean reveal.",
  },
  hero_showcase: {
    seconds: 12,
    end: 2,
    sample: "3d-1",
    direction:
      "Start on the hero product, slowly push into material details, then show it in context.",
  },
  faceless_demo: {
    seconds: 12,
    end: 2,
    sample: "realistic-2",
    direction:
      "Use hands and close texture shots to demonstrate one action and its visible result. Keep faces out.",
  },
  voice_pitch: {
    seconds: 18,
    end: 2,
    sample: "realistic-1",
    direction:
      "Open with a relatable problem, demonstrate the product, and close with a spoken invitation. Write narration for every shot.",
  },
} as const;
export const languages = {
  en: "English",
  zh: "中文",
  ja: "日本語",
  ko: "한국어",
  es: "Español",
  fr: "Français",
  de: "Deutsch",
  it: "Italiano",
  pt: "Português",
  pl: "Polski",
  ru: "Русский",
  nl: "Nederlands",
};
