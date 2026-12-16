import { apiResponse } from "@/lib/api-response";
import { sendDiscordNotification } from "@/lib/discord/notifications";
import resend from "@/lib/resend";
import { redis } from "@/lib/upstash";
import { z } from "zod";

const PACK_LABELS: Record<string, { name: string; price: string }> = {
  "sku-zero-distortion": {
    name: "Zero-Distortion SKU Video Pilot (3 SKUs)",
    price: "$49",
  },
  "hook-variants-10x": {
    name: "Winning Ad -> 10 Hook & Ratio Variants",
    price: "$79",
  },
  "both-pilots": {
    name: "Combined Pilot (3 SKUs + 10 Hook Variants)",
    price: "$119",
  },
};

const pilotInquirySchema = z.object({
  email: z.string().trim().email("Please enter a valid work email."),
  pack: z.enum(["sku-zero-distortion", "hook-variants-10x", "both-pilots"]),
  storeOrAssetUrl: z
    .string()
    .trim()
    .min(4, "Please share a store, product listing, or Drive/Dropbox link.")
    .max(500),
  skuOrVideoCount: z.string().trim().max(120).optional().default(""),
  notes: z.string().trim().max(2000).optional().default(""),
  utmSource: z.string().trim().max(120).optional().default(""),
});

function getClientIp(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]?.trim() || "unknown";
  return req.headers.get("x-real-ip") || "unknown";
}

export async function POST(req: Request) {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return apiResponse.badRequest("Invalid JSON payload.");
  }

  const parsed = pilotInquirySchema.safeParse(raw);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]?.message || "Invalid submission.";
    return apiResponse.badRequest(firstIssue);
  }

  const data = parsed.data;
  const ip = getClientIp(req);

  // Soft rate-limit via Upstash when configured (max 5 inquiries / hour per IP)
  if (redis) {
    try {
      const key = `pilot_inquiry:rl:${ip}`;
      const count = await redis.incr(key);
      if (count === 1) {
        await redis.expire(key, 3600);
      }
      if (count > 5) {
        return apiResponse.error(
          "Too many requests from this IP. Please try again in an hour.",
          429,
        );
      }
    } catch (err) {
      console.warn("[pilot-inquiry] rate-limit check skipped:", err);
    }
  }

  const referenceId = `NV-${Date.now().toString(36).toUpperCase().slice(-6)}`;
  const packInfo = PACK_LABELS[data.pack];
  const submittedAt = new Date().toISOString();
  const notifiedVia: string[] = [];

  // 1. Discord real-time alert
  if (process.env.DISCORD_WEBHOOK_URL) {
    const discordRes = await sendDiscordNotification({
      webhookUrl: process.env.DISCORD_WEBHOOK_URL,
      payload: {
        embeds: [
          {
            title: `New Pilot Inquiry · ${referenceId}`,
            description: `${packInfo.name} (${packInfo.price})`,
            color: 0x0e6ba8,
            fields: [
              { name: "Email", value: data.email, inline: true },
              { name: "Pack", value: `${packInfo.name} (${packInfo.price})`, inline: true },
              {
                name: "Assets / Store URL",
                value: data.storeOrAssetUrl.slice(0, 1000),
                inline: false,
              },
              ...(data.skuOrVideoCount
                ? [{ name: "Catalog / Ad Volume", value: data.skuOrVideoCount, inline: true }]
                : []),
              ...(data.utmSource
                ? [{ name: "Source", value: data.utmSource, inline: true }]
                : []),
              ...(data.notes
                ? [{ name: "Notes", value: data.notes.slice(0, 1000), inline: false }]
                : []),
            ],
            timestamp: submittedAt,
            footer: { text: "Nano Banana Video · Demand Validation Pilot" },
          },
        ],
      },
    });
    if (discordRes.success) notifiedVia.push("discord");
  }

  // 2. Resend email alert to admin + confirmation copy if configured
  if (resend && process.env.ADMIN_EMAIL) {
    const fromName = process.env.ADMIN_NAME || "Nano Banana Video";
    const fromAddress = `${fromName} <${process.env.ADMIN_EMAIL}>`;

    try {
      await resend.emails.send({
        from: fromAddress,
        to: process.env.ADMIN_EMAIL,
        replyTo: data.email,
        subject: `[Pilot ${referenceId}] ${packInfo.price} · ${packInfo.name} — ${data.email}`,
        text: [
          `Reference: ${referenceId}`,
          `Submitted: ${submittedAt}`,
          `Pack: ${packInfo.name} (${packInfo.price})`,
          `Buyer Email: ${data.email}`,
          `Store / Asset Link: ${data.storeOrAssetUrl}`,
          `Volume: ${data.skuOrVideoCount || "Not specified"}`,
          `UTM Source: ${data.utmSource || "Direct"}`,
          `Notes: ${data.notes || "None"}`,
        ].join("\n"),
      });
      notifiedVia.push("admin_email");
    } catch (err) {
      console.error("[pilot-inquiry] admin email error:", err);
    }

    try {
      await resend.emails.send({
        from: fromAddress,
        to: data.email,
        replyTo: process.env.ADMIN_EMAIL,
        subject: `We received your pilot request (${referenceId}) — Nano Banana Video`,
        text: [
          `Hi there,`,
          ``,
          `We received your pilot request (${referenceId}) for:`,
          `${packInfo.name} (${packInfo.price})`,
          ``,
          `Asset / Store link received: ${data.storeOrAssetUrl}`,
          ``,
          `What happens next:`,
          `1. We review your product photos or base video within 12 hours and reply with a quick feasibility check.`,
          `2. You review a watermarked preview before approving delivery — zero distorted labels, zero credit traps.`,
          ``,
          `Just reply directly to this email if you want to attach extra angles or brand guidelines.`,
          ``,
          `— Nano Banana Video Pilot Team`,
        ].join("\n"),
      });
      notifiedVia.push("buyer_confirmation");
    } catch (err) {
      console.error("[pilot-inquiry] buyer confirmation email error:", err);
    }
  }

  // Always log structured record for Vercel runtime logs as an audit fallback
  console.info(
    "[pilot-inquiry]",
    JSON.stringify({
      referenceId,
      pack: data.pack,
      email: data.email,
      storeOrAssetUrl: data.storeOrAssetUrl,
      skuOrVideoCount: data.skuOrVideoCount,
      utmSource: data.utmSource,
      notifiedVia,
      submittedAt,
    }),
  );

  return apiResponse.success({
    referenceId,
    pack: data.pack,
    packName: packInfo.name,
    price: packInfo.price,
    notifiedVia,
  });
}
