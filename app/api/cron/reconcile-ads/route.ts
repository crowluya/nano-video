import { cron, health } from "@/lib/ad-studio/cron";
import { provider } from "@/lib/ad-studio/providers";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
export const GET = health;
export const POST = (req: Request) => cron(req, provider);
