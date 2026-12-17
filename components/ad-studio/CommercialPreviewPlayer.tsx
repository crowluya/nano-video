"use client";
import { Player } from "@remotion/player";
import { Img, Audio, Sequence } from "remotion";
import { VideoComposition } from "@/components/remotion/VideoComposition";
import type { TimelineTrack } from "@/lib/remotion/types";
import type { AdProject } from "@/lib/db/schema";
import { captionSvg } from "@/lib/ad-studio/captions";
import {
  selectedKeyframe,
  selected,
  selectedVoiceover,
} from "@/lib/ad-studio/model";

function Cut({ p }: { p: AdProject }) {
  const vertical = p.aspectRatio === "9:16";
  const overlay = (text: string, card: boolean) =>
    "data:image/svg+xml;charset=utf-8," +
    encodeURIComponent(
      captionSvg(
        text,
        card,
        vertical ? 720 : 1280,
        vertical ? 1280 : 720,
        p.timeline.captionPosition,
      ),
    );
  const tracks: TimelineTrack[] = [];
  const captions = [];
  const narration = [];
  let at = 0;
  for (const s of p.shots) {
    const url = selected(s)?.url;
    const line = selectedVoiceover(s, p.timeline.voice);
    if (line)
      narration.push(
        <Sequence
          key={s.shotId + ":" + line.id}
          from={at * 30}
          durationInFrames={s.durationSeconds * 30}
        >
          <Audio src={line.url} />
        </Sequence>,
      );
    const base = { startTime: at, duration: s.durationSeconds };
    if (url)
      tracks.push({
        ...base,
        id: s.shotId,
        type: "video",
        src: url,
        layer: 0,
        muted: true,
      });
    else
      tracks.push({
        ...base,
        id: s.shotId,
        type: "image",
        src: selectedKeyframe(s)?.url ?? p.product.images[0],
        layer: 0,
        fit: "contain",
      });
    if (p.timeline.captions && s.subtitleText)
      captions.push(
        <Sequence
          key={s.shotId}
          from={at * 30}
          durationInFrames={s.durationSeconds * 30}
        >
          <Img src={overlay(s.subtitleText, false)} />
        </Sequence>,
      );
    at += s.durationSeconds;
  }

  return (
    <>
      <VideoComposition
        tracks={tracks}
        resolution={
          vertical ? { height: 1280, width: 720 } : { width: 1280, height: 720 }
        }
        backgroundColor="#12202e"
      />
      {captions}
      {narration}
      {p.timeline.music !== "off" && (
        <Audio
          volume={narration.length ? 0.18 : 1}
          src={"/ads/" + p.timeline.music + ".mp3"}
          loop
        />
      )}
      {!!p.endCardSeconds && (
        <Sequence from={at * 30} durationInFrames={p.endCardSeconds * 30}>
          <Img
            src={overlay(
              [p.product.brand || p.title, p.product.price, p.product.cta]
                .filter(Boolean)
                .join("\n"),
              true,
            )}
          />
        </Sequence>
      )}
      {vertical && p.timeline.safe && (
        <div
          style={{
            position: "absolute",
            inset: "10% 12% 20% 8%",
            border: "3px dashed #fff9",
          }}
        />
      )}
    </>
  );
}
export default function CommercialPreviewPlayer({ p }: { p: AdProject }) {
  const vertical = p.aspectRatio === "9:16";
  return (
    <Player
      component={Cut}
      inputProps={{ p }}
      durationInFrames={p.targetDurationSeconds * 30}
      compositionHeight={vertical ? 1280 : 720}
      compositionWidth={vertical ? 720 : 1280}
      fps={30}
      controls
      style={{
        width: "100%",
        maxWidth: vertical ? 300 : "100%",
        margin: "auto",
      }}
    />
  );
}
