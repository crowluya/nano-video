import { cron, health } from "@/lib/ad-studio/cron";
import { provider } from "@/lib/ad-studio/providers";
export const GET = health;
export const POST = (req: Request) => cron(req, provider);
