# Commercial voiceover V1

Base PR #8, 49554bd. Keep the SSR form, schema migration 0017, existing 15–120 second clock, welcome credits and video pricing unchanged.

## M0 findings and decisions

MiniMax Speech-02 Turbo on Fal accepted voice_setting.voice_id, audio_setting, language_boost=auto and output_format=url. Six working IDs produced audio.url and duration_ms. English_Captivating_Female returned 422 and was replaced with English_Upbeat_Woman. Status requests use fal-ai/minimax/requests/{id}.

A six-second Fal compose with a 3200 Hz embedded tone, an external 550 Hz bed and a 4536 ms speech file starting at 1000 ms suppressed the embedded tone. Both external tracks played. Despite duration=1500, speech continued past 2500 ms (RMS −24.3 dBFS at 3–3.25 s vs −42.5 dBFS bed). The original dual-track proposal would bleed across cuts. Use a bounded server-side PCM mix in cloud mode, decoded via WASM without a system executable. Send one full-length audio track. No separate lowered MP3 copies. Keep local FFmpeg clipping and mixing. Verify the replacement with a real compose.

## Implementation and acceptance

1. Extend JSON with a project voice, script and selected audio versions. Derive validity from the voice and trimmed text independently from the camera prompt. Default existing projects to off. Guard planned claims. A price variant reuses both asset sets. An opening variant resets the first pair only.
2. Charge two credits per requested nonblank shot. Lock the project and balance, reuse active targets, replay permanent keys and refund the original buckets exactly once. Scope export locks and hourly quota to export_compose. Require matching narration or voice off for export. Preserve late results in history. Verify callback signatures and re-fetch Fal state before storing bounded MP3s in R2.
3. Add bilingual controls, version selection, audition, cost and length warnings. Align preview with the shot clock and reduce music to 18% during narrated projects.
4. TC-TTS-01–05 cover fingerprints, old JSON, claims, variants and MP3 duration. 06–10 use disposable Postgres for concurrency, refunds, partial batches, quota and stale jobs. 11–12 cover payloads, storage and measured audio in both modes. 13 checks authenticated desktop/mobile, SSR and SEO. 14 checks small paid Fal samples and final composition. Run ads, video, credits, typecheck, lint and production build. Hand off for independent review before release.

## Smoke results and release checks

- Matched presets to successful MiniMax calls. The six-voice audition in UI order contains English Graceful Lady, Trustworthy Man, Upbeat Woman and Mandarin Sweet Lady, Reliable Executive, Gentle Senior. The voice list excludes the unsupported ID and the lyrical male sample. Both short and overlong lines are covered by local media fixtures.
- A PNG appended to a video track produced 12 seconds of video against a 15-second score. A standalone 3-second image keyframe produced only 40 ms. The first encoded card used a 90 kHz clock and stretched the picture because Fal interpreted timestamps in the first clip's 15360 Hz clock. The worker now uses Sharp and the WASM H.264 encoder to render a card with a matching media clock. Tests cover 12288, 15360 and 90000 Hz.
- Final paid smoke used two edits of the existing headphones gallery video, two real English lines, pulse, and a 3-second CTA. The two voices took 5.37 and 4.77 seconds to return. Final Fal compose took 8.00 seconds before download. ffprobe measured H.264 640×360 at 30 fps with 450 frames, AAC mono 24 kHz, both tracks 15.000 s. The container is 15.033 s because the first picture starts at 0.033 s. Mean volume −24.4 dB, peak −3.9 dB. The last frame contains the CTA.
- Smoke inputs used Fal temporary storage. The local network resolved media hosts to reserved addresses. The standalone harness supplied the generated audio bytes directly and read the clock from its local source clip. Production address validation remains enabled. The storage integration and callback checks use fixtures. Real R2, deployed callbacks, scheduler and serverless limits require staging verification before production.
