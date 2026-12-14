"use client";

import { PricingCardDisplay } from "@/components/home/PricingCardDisplay";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { FormDescription } from "@/components/ui/form";
import type { Locale } from "@/i18n/routing";
import { DEFAULT_LOCALE, LOCALES } from "@/i18n/routing";
import { isValidJsonString, safeJsonParse } from "@/lib/safeJson";
import { AlertTriangle } from "lucide-react";
import { NextIntlClientProvider } from "next-intl";
import useSWRImmutable from "swr/immutable";
import { useMemo, useState } from "react";

interface PricingCardPreviewProps {
  watchedValues: any;
}

export function PricingCardPreview({ watchedValues }: PricingCardPreviewProps) {
  const [displayLocale, setDisplayLocale] = useState<Locale>(DEFAULT_LOCALE);

  const { data: messages, error } = useSWRImmutable(
    ["pricing-preview", displayLocale],
    async ([, locale]) => {
      const { default: page } = await import(`@/i18n/messages/${locale}/NanoBananaVideo.json`);
      return { NanoBananaVideo: { Pricing: page.Pricing } };
    },
  );
  if (error) throw error;

  const previewPlanData = useMemo(() => {
    const currentValues = watchedValues;
    let langJsonData = {};
    let parseError: string | null = null;

    if (currentValues.langJsonb) {
      const parsedData = safeJsonParse(currentValues.langJsonb);
      if (
        Object.keys(parsedData).length === 0 &&
        currentValues.langJsonb.trim()
      ) {
        parseError = "Unable to parse language JSON. Please check the format.";
      } else {
        langJsonData = parsedData;
      }
    }

    const benefits = currentValues.benefitsJsonb?.trim();
    const validBenefits = !benefits || isValidJsonString(benefits);
    if (!validBenefits) {
      parseError = "Unable to parse benefits JSON. Please check the format.";
    }
    const planForPreview = {
      id: "preview-id",
      ...currentValues,
      benefitsJsonb: benefits && validBenefits ? JSON.parse(benefits) : {},
    };

    let localizedPlan = {};
    if (langJsonData && typeof langJsonData === "object") {
      localizedPlan = (langJsonData as any)[displayLocale] || {};
    }

    return {
      plan: planForPreview,
      localizedPlan,
      parseError,
    };
  }, [watchedValues, displayLocale]);

  return (
    <div className="mt-8 md:col-span-1 space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>
            <div className="flex items-center justify-between">
              <span>Preview</span>
              <div className="flex items-center space-x-1">
                {LOCALES.map((l) => (
                  <Button
                    key={l}
                    onClick={(e) => {
                      e.preventDefault();
                      setDisplayLocale(l);
                    }}
                    variant={displayLocale === l ? "secondary" : "outline"}
                    size="sm"
                    className="min-w-8 px-2"
                  >
                    {l.toUpperCase()}
                  </Button>
                ))}
              </div>
            </div>
          </CardTitle>
          <FormDescription>
            This is a preview of the pricing card.
          </FormDescription>
        </CardHeader>
        <CardContent className="m-2">
          {previewPlanData.parseError && (
            <Alert variant="destructive" className="mb-4">
              <AlertTriangle className="h-4 w-4" />
              <AlertDescription>{previewPlanData.parseError}</AlertDescription>
            </Alert>
          )}

          {messages && (
            <NextIntlClientProvider locale={displayLocale} messages={messages}>
              <PricingCardDisplay
                plan={previewPlanData.plan}
                localizedPlan={previewPlanData.localizedPlan}
              />
            </NextIntlClientProvider>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
