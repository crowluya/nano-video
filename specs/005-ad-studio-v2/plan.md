# Product Ad Studio V2

Base d1285ef on feat/ad-studio-tts. Preserve the credit tables, welcome grant, ownership checks, locked ledger, worker leases and SEO surface.

1. Validate the new planning model with one photo. Store template choices on product JSON, provide optional storyboard fields for old rows and constrain both API and SQL to 6–120 seconds with at least 3 seconds of footage. Make the first 360p shot affordable whenever a 3–4 second cut is possible.
2. Share caption layout between the preview and Sharp. Detect the actual export path. Offer SRT on cloud jobs. Check a local encoded frame and duration with FFmpeg.
3. Read product pages via the existing pinned HTTPS transport. Bound redirects, bytes, time and image decoding. Validate and re-encode selected files under the authenticated project prefix.
4. Charge explicit 2K keyframe requests through the existing ledger. Serialize conflicting video and keyframe operations. Include only valid frame IDs in video identity. The repo caps reference inputs at six. Put the selected frame first and retain up to five original photos, preserving the full 3–15 second reference mode. This guides composition without guaranteeing a locked first frame.
5. Plan variants outside the DB transaction, recheck revision and idle state before insert. Keep old opening payloads. Verify reuse of unaffected shots, speech and original exports.
6. Build the bilingual flow and verify it with production SSR and authenticated Playwright at 1440×900 and 390×844. Run ads with disposable PostgreSQL, video, credits, typecheck, lint and build. Separate live provider results from fixtures.

## Interface

Use site type with strong shot titles, regular labels and tabular timecodes. Use ink #12202e, paper #ffffff, muted blue #526478, line #dbe4eb and selected teal #08766c. Align the product and shot controls left, with the actual sample to their right. On phones keep the main action above the sample. Replace a separate sample picker with selectable shot styles tied to product photography. Spend vertical space on the product and captions. Keep editing parameters inside disclosures.

    product / script / shoot
    photos or URL     | sample
    name + benefit    | linked to style
    four styles       | shot duration
    settings + plan   | trial guidance

## Implementation notes

- The previous storyboard default selected the video model. V2 selects gemini-2.5-flash through the existing Google/OpenRouter factory and honors AD_PLANNER_MODEL. The old timeout cause and live provider behavior still need a paid check. The fixture checks model ID, image count, JSON and normalization.
- The 360p trial uses the existing per-second prices. Three seconds cost 19 credits and four cost 25. If a five-second footage budget is chosen, the minimum three-second shot rule prevents splitting. Show 32 credits in this case. No welcome grant, image, voice or video pricing changes.
- URL import requires authentication. Upstash limits imports to ten and AI variants to three per minute per user. Without Redis the same limits use locked activity log rows. Revalidate DNS on every request including redirects. Product previews are sanitized thumbnails. Only selected images are copied to the existing project-scoped R2 namespace. R2_PUBLIC_URL still serves assets by URL, so the namespace is not a private ACL. Configure a public media origin, bucket and credentials before staging. Firecrawl is optional.
- Keyframes use Nano Banana 3, 2K and 15 credits per explicit request. Selecting another valid frame changes the video fingerprint. The former video remains in version history. Conflicting video and keyframe jobs on the same shot cannot overlap. English and Mandarin have dedicated voices. Other languages use the warm voice with automatic language detection when voice is enabled. Pronunciation needs provider verification.
- Local and cloud paths share the single-visual-track composition contract. The actual worker mode is read back for completed exports. Install FFmpeg and fonts for all target languages on the worker for burned captions. Without FFmpeg the MP4 requires the separate SRT. The editor and encoder use the same SVG layout. Font rendering depends on installed fonts.
- The four style previews reuse eight-second gallery shots. They illustrate product camera work and do not show completed template ads.
- Apply lib/db/migrations/0018_ad_studio_v2.sql after 0017 before deploying the new client. This repository's Drizzle journal stops at 0014. Follow the existing manual SQL sequence. Deploy API and worker together before enabling keyframe submission. Do not restore the old duration constraint while short projects exist.

## Local verification on 2026-12-16

- Applied 0018 to the 0017 duration constraint in disposable PostgreSQL. Verified acceptance of 6/3 and rejection of 6/4 for total seconds and end-card seconds.
- With VIDEO_TEST_DATABASE_URL pointing to the isolated database, pnpm test:ads passed 58 tests, pnpm test:video passed 56 and pnpm test:credits passed 25, with none skipped. Ten concurrent frame submissions resulted in one 15-credit debit. Concurrent failure settlement restored the nine subscription and six one-time credits spent. A 20-credit batch stopped after the first frame. The original selected video was stale after a successful frame change.
- pnpm exec tsc --noEmit, pnpm lint and pnpm build completed. The baseline browser data warning is unrelated to the changed routes. Build and run with the same NEXT_PUBLIC_SITE_URL using localhost to avoid the local next-intl host redirect. Run node tests/ads-browser.mjs against the build with AD_PLAYWRIGHT_MODULE pointing at Playwright. This invokes node tests/ads-ssr.mjs inside the server lifetime.
- Chrome at 1440×900 and 390×844 measured document widths of 1440 and 390 and primary action bottoms of 745 and 649 pixels. Verified all seven guide sections, slider limits, samples, authenticated save and reload, cloud-only SRT, voice selection, three-second audition and frame prices. All four variant routes preserved the parent row. The real import endpoint rejected loopback. Storefront and image transfer fixtures plus a mock model exercised the six-second draft with a 25-credit first shot.
- Actual local FFmpeg and ffprobe verified H.264 360×640, 6.000 seconds and both caption placements using a generated white clip and mixed Chinese/English text. Provider calls, R2 uploads and generation status were simulated. No paid generation, real R2 writes, deployed cron, production migration or public callbacks were exercised. Verify paid planner and keyframe behavior separately once approved.
