"use client";

import {
  NavigationMenu,
  NavigationMenuContent,
  NavigationMenuItem,
  NavigationMenuLink,
  NavigationMenuList,
  NavigationMenuTrigger,
} from "@/components/ui/navigation-menu";
import { Link as I18nLink, usePathname } from "@/i18n/routing";
import { getLocalizedInternalLinks, getInternalLinksUiCopy } from "@/lib/seo/internal-links-localized";
import { cn } from "@/lib/utils";
import { HeaderLink } from "@/types/common";
import { ExternalLink } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";

const HeaderLinks = () => {
  const tHeader = useTranslations("Header");
  const locale = useLocale();
  const pathname = usePathname();
  const copy = getInternalLinksUiCopy(locale);

  const headerLinks: HeaderLink[] = tHeader.raw("links");
  const pricingLink = headerLinks.find((link) => link.id === "pricing");
  if (pricingLink) {
    pricingLink.href = process.env.NEXT_PUBLIC_PRICING_PATH || pricingLink.href || "/#pricing";
  }

  const promptGeneratorLink = headerLinks.find(
    (link) => link.href === "/prompt-generator"
  );
  if (promptGeneratorLink) {
    promptGeneratorLink.href = "/#prompt-generator";
  }

  const exploreLinks: HeaderLink = {
    name: copy.navExplore,
    href: "#",
    items: getLocalizedInternalLinks(locale, [
      "videoGenerator",
      "imageToVideo",
      "textToVideo",
      "videoPrompts",
      "videoFree",
      "videoPricingLimits",
    ]).map((link) => ({
      name: link.title,
      href: link.href,
      description: link.description,
    })),
  };

  const guideLinks: HeaderLink = {
    name: copy.navGuides,
    href: "#",
    items: getLocalizedInternalLinks(locale, [
      "guideHowTo",
      "guideBestPrompts",
      "guideSettingsLimits",
    ]).map((link) => ({
      name: link.title,
      href: link.href,
      description: link.description,
    })),
  };

  const blogIndex = headerLinks.findIndex((link) => link.href === "/blog");
  if (!headerLinks.some((link) => link.name === exploreLinks.name)) {
    if (blogIndex >= 0) {
      headerLinks.splice(blogIndex, 0, exploreLinks, guideLinks);
    } else {
      headerLinks.push(exploreLinks, guideLinks);
    }
  }

  const scrollToSection = (sectionId: string, behavior: ScrollBehavior = "smooth") => {
    const offset=(document.querySelector("header")?.getBoundingClientRect().height||72)+8;
    const byId = document.getElementById(sectionId);
    if (byId) {
      const top = byId.getBoundingClientRect().top + window.scrollY - offset;
      window.scrollTo({ top, behavior });
      return true;
    }

    // Fallback to finding by heading text
    const headingMap: Record<string, string> = {
      "prompt-generator": "Prompt Generator",
      "image-Generator": "nano banana image generator",
      "video-Generator": "nano banana video generator",
    };

    const headingText = headingMap[sectionId];
    if (headingText) {
      const heading = Array.from(document.querySelectorAll("h1,h2,h3,h4"))
        .find((el) => (el.textContent || "").trim().toLowerCase().includes(headingText.toLowerCase()));
      if (heading) {
        const container = heading.closest("section") || heading.closest("div");
        const target = container || heading;
        if (target instanceof HTMLElement) {
          if (!target.id) {
            target.id = sectionId;
          }
          const top = target.getBoundingClientRect().top + window.scrollY - offset;
          window.scrollTo({ top, behavior });
          return true;
        }
      }
    }

    return false;
  };

  return (
    <NavigationMenu viewport={false} className="hidden xl:block">
      <NavigationMenuList className="flex-wrap justify-center">
        {headerLinks.map((link) => (
          <NavigationMenuItem key={link.name}>
            {link.items ? (
              <>
                <NavigationMenuTrigger className="bg-transparent rounded-xl px-3 py-2 lg:px-2 lg:py-2 flex items-center gap-x-1 hover:bg-accent-foreground/10 hover:text-accent-foreground text-sm font-normal text-muted-foreground whitespace-nowrap">
                  {link.name}
                </NavigationMenuTrigger>
                <NavigationMenuContent>
                  <ul className="w-[280px] gap-1">
                    {link.items.map((child) => (
                      <li
                        key={child.name}
                        className="hover:bg-accent-foreground/10"
                      >
                        <NavigationMenuLink asChild>
                          <I18nLink
                            href={child.href}
                            title={child.name}
                            prefetch={
                              child.target && child.target === "_blank"
                                ? false
                                : true
                            }
                            target={child.target || "_self"}
                            rel={child.rel || undefined}
                            className={cn(
                              "flex flex-col gap-y-1 text-sm text-muted-foreground hover:text-accent-foreground"
                            )}
                          >
                            <div className="flex items-center gap-x-1">
                              {child.name}
                              {child.target === "_blank" && (
                                <span className="text-xs">
                                  <ExternalLink className="w-4 h-4" />
                                </span>
                              )}
                            </div>
                            {child.description && (
                              <div className="text-xs text-muted-foreground">
                                {child.description}
                              </div>
                            )}
                          </I18nLink>
                        </NavigationMenuLink>
                      </li>
                    ))}
                  </ul>
                </NavigationMenuContent>
              </>
            ) : (
              <I18nLink
                key={link.name}
                href={link.href}
                title={link.name}
                onClick={(e) => {
                  const anchorLinks = ["/#prompt-generator", "/#image-Generator", "/#video-Generator"];
                  const isAnchorLink = anchorLinks.some(anchor => link.href === anchor);
                  if (!isAnchorLink) return;
                  if (!pathname || pathname !== "/") return;
                  e.preventDefault();

                  const sectionId = link.href.replace("/#", "");
                  window.history.replaceState(null, "", link.href);

                  const tryScroll = () => scrollToSection(sectionId, "auto");
                  const ok = tryScroll();

                  if (!ok) {
                    return;
                  }

                  requestAnimationFrame(() => {
                    tryScroll();
                    setTimeout(() => {
                      const el = document.getElementById(sectionId);
                      if (!el) return;
                      const top = el.getBoundingClientRect().top;
                      if (Math.abs(top) > 24) {
                        tryScroll();
                      }
                    }, 250);
                  });
                }}
                prefetch={
                  link.target && link.target === "_blank" ? false : true
                }
                target={link.target || "_self"}
                rel={link.rel || undefined}
                className={cn(
                  "bg-transparent rounded-xl px-3 py-2 lg:px-2 lg:py-2 flex items-center gap-x-1 text-sm font-normal text-muted-foreground hover:bg-accent-foreground/10 hover:text-accent-foreground whitespace-nowrap",
                  pathname === link.href && "font-medium text-accent-foreground"
                )}
              >
                {link.name}
                {link.target === "_blank" && (
                  <span className="text-xs">
                    <ExternalLink className="w-4 h-4" />
                  </span>
                )}
              </I18nLink>
            )}
          </NavigationMenuItem>
        ))}
      </NavigationMenuList>
    </NavigationMenu>
  );
};

export default HeaderLinks;
