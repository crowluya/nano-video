"use client";

import ImageGenerationPage from "@/components/image-generation/ImageGenerationPage";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { authClient } from "@/lib/auth/auth-client";
import { Info, LogIn } from "lucide-react";
import { useTranslations } from "next-intl";
import { DEFAULT_IMAGE_RESOLUTION, IMAGE_CREDITS } from "@/config/image";
import { WELCOME_BONUS_CREDITS } from "@/config/credits";
import { Link as I18nLink } from "@/i18n/routing";
import { useState } from "react";

export default function ImageGenerationDemo() {
  const t = useTranslations("NanoBananaVideo.ImageDemo");
  const { data: session } = authClient.useSession();
  const [showLoginPrompt, setShowLoginPrompt] = useState(true);

  const isLoggedIn = !!session?.user;

  return (
    <section id="image-Generator" className="scroll-mt-20 py-20 bg-gradient-to-b from-background to-muted/20">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-center mb-8">
          <h2 className="text-center z-10 text-lg md:text-5xl font-sans font-semibold mb-4">
            <span className="title-gradient">{t("title")}</span>
          </h2>
        </div>

        {/* Login Prompt for Non-Logged In Users */}
        {!isLoggedIn && showLoginPrompt && (
          <Card className="mb-6 border-primary/50 bg-primary/5">
            <CardContent className="flex flex-wrap gap-3 items-center justify-between p-4">
              <div className="flex items-center gap-3">
                <Info className="h-5 w-5 text-primary shrink-0" />
                <p className="text-sm text-muted-foreground">
                  {t("loginPrompt", {
                    welcomeCredits: WELCOME_BONUS_CREDITS,
                    imageCredits: IMAGE_CREDITS[DEFAULT_IMAGE_RESOLUTION],
                  })}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  asChild
                  size="sm"
                  className="shrink-0"
                >
                  <I18nLink href="/login" className="flex items-center gap-2">
                    <LogIn className="h-4 w-4" />
                    {t("loginButton")}
                  </I18nLink>
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setShowLoginPrompt(false)}
                  className="shrink-0"
                >
                  ✕
                </Button>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Image Generation Component */}
        <div className="rounded-2xl border-2 border-border overflow-hidden shadow-2xl">
          <ImageGenerationPage headingAs="h3" />
        </div>
      </div>
    </section>
  );
}
