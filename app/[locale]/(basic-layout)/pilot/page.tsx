import PilotShowcaseClient from "@/components/pilot/PilotShowcaseClient";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Commercial Video Pilot — Zero-Distortion SKU Videos & Ad Hook Packs | Nano Banana Video",
  description:
    "Fixed-price commercial video pilots for Shopify, Amazon, and Meta ad teams. 3 zero-distortion SKU listing videos for $49, or 10 scroll-stopping Hook & ratio variants from your winning ad for $79. Preview before sign-off.",
  robots: {
    index: true,
    follow: true,
  },
};

export default function PilotPage() {
  return <PilotShowcaseClient />;
}
