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

  const headerLinks: HeaderLink[] = [...tHeader.raw("links")];
  headerLinks.splice(1, 0, {
    name: locale === "zh" ? "商品广告" : "Ad Studio",
    href: "/ai-commercial-generator",
  });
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

  return (
    <NavigationMenu viewport={false} className="hidden xl:block">
      <NavigationMenuList className="flex-wrap justify-center">
        {headerLinks.map((link) => (
          <NavigationMenuItem key={link.name}>
            {link.items ? (
              <>
                <NavigationMenuTrigger className="bg-transparent rounded-xl px-3 py-2 lg:px-1.5 lg:py-2 flex items-center gap-x-1 hover:bg-accent-foreground/10 hover:text-accent-foreground text-sm font-normal text-muted-foreground whitespace-nowrap">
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
                  if (pathname !== "/" || !link.href.startsWith("/#")) return;
                  const hash = link.href.slice(1);
                  const section = document.getElementById(hash.slice(1));
                  if (!section) return;
                  e.preventDefault();
                  window.history.replaceState(null, "", hash);
                  section.scrollIntoView();
                }}
                prefetch={
                  link.target && link.target === "_blank" ? false : true
                }
                target={link.target || "_self"}
                rel={link.rel || undefined}
                className={cn(
                  "bg-transparent rounded-xl px-3 py-2 lg:px-1.5 lg:py-2 flex items-center gap-x-1 text-sm font-normal text-muted-foreground hover:bg-accent-foreground/10 hover:text-accent-foreground whitespace-nowrap",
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
