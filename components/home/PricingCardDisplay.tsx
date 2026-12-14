"use client";

import { useTranslations } from "next-intl";
import { DEFAULT_IMAGE_RESOLUTION, IMAGE_CREDITS } from "@/config/image";
import { DEFAULT_VIDEO_MODEL_ID } from "@/config/models";
import { calculateVideoCredits } from "@/config/credits";
import PricingCTA from "@/components/home/PricingCTA";
import type { pricingPlans as pricingPlansSchema } from "@/lib/db/schema";
import { cn } from "@/lib/utils";
import type { PricingPlanTranslation } from "@/types/pricing";
import { Check, Coins } from "lucide-react";
import {
  isRecurringPaymentType,
  isYearlyInterval,
} from "@/lib/payments/provider-utils";

type PricingPlan = typeof pricingPlansSchema.$inferSelect;

interface PricingBenefits {
  monthlyCredits?: number;
  oneTimeCredits?: number;
  savePercent?: number;
}

interface PricingCardDisplayProps {
  id?: string;
  plan: PricingPlan;
  localizedPlan: PricingPlanTranslation;
}

export function PricingCardDisplay({
  id,
  plan,
  localizedPlan,
}: PricingCardDisplayProps) {
  const t = useTranslations("NanoBananaVideo.Pricing.card");
  const cardTitle = localizedPlan.cardTitle || plan.cardTitle;
  const displayPrice = localizedPlan.displayPrice || plan.displayPrice;
  const originalPrice = localizedPlan.originalPrice || plan.originalPrice;
  const benefits = plan.benefitsJsonb as PricingBenefits | null;
  const recurring = isRecurringPaymentType(plan.paymentType);
  const isYearly = recurring && isYearlyInterval(plan.recurringInterval);
  const credits =
    (recurring ? benefits?.monthlyCredits : benefits?.oneTimeCredits) ?? 0;
  const yearlyPrice = Number(plan.price);
  const original = Number(originalPrice?.replace("$", "").replaceAll(",", ""));
  const savePercent =
    original > 0 && original > yearlyPrice
      ? Math.round((1 - yearlyPrice / original) * 100)
      : (plan.annualSavePercent ?? benefits?.savePercent ?? 0);

  const features = [
    t("video"),
    t("image"),
    t("license"),
    t("refund"),
    ...(recurring ? [t("cancel")] : []),
  ];

  return (
    <div
      id={id}
      className={cn(
        "border rounded-xl shadow-xs border-t-4",
        "border-gray-300 dark:border-gray-600",
        "hover:border-primary dark:hover:border-primary hover:scale-105 hover:shadow-xl transition-all duration-300",
        plan.isHighlighted
          ? "border-primary dark:border-primary relative z-10 px-8 py-12 -my-4"
          : "p-8",
      )}
    >
      {plan.isHighlighted && (
        <div
          className={cn(
            "absolute -top-px right-0 highlight-bg text-xs px-3 py-1 rounded-bl-lg rounded-tr-lg font-medium",
          )}
        >
          {t("popular")}
        </div>
      )}
      <h3 className="text-2xl font-semibold mb-2">{cardTitle}</h3>
      <p className="text-muted-foreground mb-6">{t("description")}</p>

      <PricingCTA plan={plan} localizedPlan={localizedPlan} />

      {/* Price display - different for yearly vs monthly */}
      {isYearly ? (
        // Yearly plan display: show monthly price prominently
        <div className="mb-4">
          <div className="text-4xl font-bold mb-1">
            ${(yearlyPrice / 12).toFixed(2)}
            <span className="text-lg font-normal text-muted-foreground">
              {t("month")}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
            <span>
              {t("annual")}
              {savePercent > 0
                ? ` · ${t("save", { percent: savePercent })}`
                : ""}
            </span>
            {originalPrice ? (
              <span className="line-through text-gray-400">
                {originalPrice}
              </span>
            ) : null}
            <span className="font-medium text-foreground">
              {displayPrice || `$${yearlyPrice.toFixed(2)}`} {t("year")}
            </span>
          </div>
        </div>
      ) : (
        // Monthly plan display: original format
        <div className="text-4xl mb-4">
          {originalPrice ? (
            <span className="text-sm line-through decoration-2 text-muted-foreground mr-1">
              {originalPrice}
            </span>
          ) : null}

          {displayPrice}

          {recurring ? (
            <span className="text-sm text-muted-foreground">{t("month")}</span>
          ) : null}
        </div>
      )}

      {credits > 0 && (
        <div className="mb-6 space-y-1 text-sm">
          <p className="flex items-center gap-2 text-lg font-medium text-primary">
            <Coins className="w-5 h-5" />
            {t(recurring ? "monthlyCredits" : "credits", { credits })}
          </p>
          <p>
            {t("videos", {
              count: Math.floor(
                credits / calculateVideoCredits(DEFAULT_VIDEO_MODEL_ID),
              ),
            })}
          </p>
          <p>
            {t("drafts", {
              count: Math.floor(
                credits /
                  calculateVideoCredits(DEFAULT_VIDEO_MODEL_ID, "360p", "4"),
              ),
            })}
          </p>
          <p>
            {t("images", {
              count: Math.floor(
                credits / IMAGE_CREDITS[DEFAULT_IMAGE_RESOLUTION],
              ),
              resolution: DEFAULT_IMAGE_RESOLUTION,
            })}
          </p>
        </div>
      )}
      <ul className="space-y-3 mb-6">
        {features.map((feature) => (
          <li key={feature} className="flex items-start">
            <Check className="text-green-500 h-5 w-5 mt-1 mr-3 shrink-0" />
            <span>{feature}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
