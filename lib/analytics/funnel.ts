type FunnelEvent =
  | "generator_view"
  | "image_uploaded"
  | "preset_selected"
  | "draft_mode_toggled"
  | "image_to_video_handoff"
  | "video_generate_submit"
  | "video_generate_succeeded"
  | "video_downloaded"
  | "pricing_cta_clicked";

// Never send prompts, filenames, task IDs or user details.
export function trackFunnel(
  event: FunnelEvent,
  props: {
    preset?: string;
    quality?: string;
    credits?: number;
    mode?: string;
    surface?: string;
  } = {},
) {
  if (typeof window === "undefined") return;
  const client = window as Window & {
    gtag?: (action: string, event: string, props: object) => void;
    plausible?: (event: string, options: object) => void;
  };
  try {
    if (process.env.NEXT_PUBLIC_GOOGLE_ID) client.gtag?.("event", event, props);
    if (process.env.NEXT_PUBLIC_PLAUSIBLE_DOMAIN)
      client.plausible?.(event, { props });
  } catch {
    // Analytics may be blocked independently of the application.
  }
}
