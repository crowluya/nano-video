import { SiteConfig } from "@/types/siteConfig";

export const BASE_URL =
  (process.env.NEXT_PUBLIC_SITE_URL?.trim() || "https://www.nanobananavideo.net").replace(/\/+$/, "");

const GITHUB_URL = ''
const TWITTER_URL = ''
const YOUTUBE_URL = ''
const INSTAGRAM_URL = ''
const TIKTOK_URL = ''
const DISCORD_URL = process.env.NEXT_PUBLIC_DISCORD_INVITE_URL
const EMAIL_URL = ''

export const siteConfig: SiteConfig = {
  name: "Nano Banana Video",
  url: BASE_URL,
  authors: [
    {
      name: "Nano Banana",
      url: BASE_URL,
    }
  ],
  creator: '@nanobanana',
  socialLinks: {
    github: GITHUB_URL,
    twitter: TWITTER_URL,
    youtube: YOUTUBE_URL,
    instagram: INSTAGRAM_URL,
    tiktok: TIKTOK_URL,
    discord: DISCORD_URL,
    email: EMAIL_URL,
    // add more social links here
  },
  themeColors: [
    { media: '(prefers-color-scheme: light)', color: 'white' },
    { media: '(prefers-color-scheme: dark)', color: 'black' },
  ],
  defaultNextTheme: 'light', // next-theme option: system | dark | light
  icons: {
    icon: "/favicon.ico",
    shortcut: "/logo.png",
    apple: "/logo.png", // apple-touch-icon.png
  },
}
