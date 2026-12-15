"use client";

import PromptGeneratorChat from "@/components/prompt-generator/PromptGeneratorChat";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import VideoGenerationPage from "@/components/video-generation/VideoGenerationPage";
import { calculateVideoCredits, WELCOME_BONUS_CREDITS } from "@/config/credits";
import { DEFAULT_VIDEO_MODEL_ID } from "@/config/models";
import { Link as I18nLink } from "@/i18n/routing";
import { authClient } from "@/lib/auth/auth-client";
import { Info, LogIn } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

export default function VideoGenerationDemo() {
  const t = useTranslations("NanoBananaVideo");
  const { data: session } = authClient.useSession();
  const [showLoginPrompt, setShowLoginPrompt] = useState(true);

  const isLoggedIn = !!session?.user;

  return (
    <section id="video-Generator" className="scroll-mt-20 py-8 lg:py-16 bg-gradient-to-b from-background to-muted/20">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-center mb-8">
          <h2 className="text-center z-10 text-lg md:text-5xl font-sans font-semibold mb-4">
            <span className="title-gradient">{t("VideoDemo.title")}</span>
          </h2>
        </div>

        {/* Login Prompt for Non-Logged In Users */}
        {!isLoggedIn && showLoginPrompt && (
          <Card className="mb-6 border-primary/50 bg-primary/5">
            <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div className="flex items-center gap-3">
                <Info className="h-5 w-5 text-primary shrink-0" />
                <p className="text-sm text-muted-foreground">
                  {t("CTA.description", {
                    welcomeCredits: WELCOME_BONUS_CREDITS,
                    videoCredits: calculateVideoCredits(DEFAULT_VIDEO_MODEL_ID, "360p", "4"),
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
                    {t("VideoDemo.loginButton")}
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

        {/* Video Generation Component */}
        <div className="rounded-2xl border-2 border-border overflow-hidden shadow-2xl">
          <VideoGenerationPage headingAs="h3" initialMode="image-to-video" />
        </div>

        <div className="mt-6 grid gap-4 text-sm leading-6 text-muted-foreground md:grid-cols-3">
          <p>{t("VideoDemo.fromPhoto")}</p>
          <p>{t("VideoDemo.fromFrames")}</p>
          <p>{t("VideoDemo.fromText")}</p>
        </div>

        <div id="prompt-generator" className="scroll-mt-20 mt-10 rounded-2xl border-2 border-border overflow-hidden shadow-2xl bg-background">
          <PromptGeneratorChat headingAs="h2" />
        </div>
      </div>
    </section>
  );
}

