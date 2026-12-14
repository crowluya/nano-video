"use client";

import { useCallback, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Play, Pause } from "lucide-react";

interface VideoCardProps {
  id: string;
  title: string;
  description: string;
  videoUrl: string;
}

export default function VideoCard({
  id,
  title,
  description,
  videoUrl,
}: VideoCardProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const t = useTranslations("NanoBananaVideo.Hero.player");
  const [duration, setDuration] = useState<number>();
  const [failed, setFailed] = useState(false);

  function readMetadata(video: HTMLVideoElement) {
    if (Number.isFinite(video.duration) && video.duration > 0) {
      setDuration(Math.round(video.duration));
    }
    if (video.error) setFailed(true);
  }

  // Cached videos can finish loading before hydration attaches the handlers.
  const attachVideo = useCallback((video: HTMLVideoElement | null) => {
    videoRef.current = video;
    if (video) readMetadata(video);
  }, []);

  async function play() {
    try {
      await videoRef.current?.play();
    } catch (error) {
      // Leaving a hovered card interrupts a pending play request.
      if (error instanceof DOMException && error.name === "AbortError") return;
      console.error("Unable to play video", id, error);
    }
  }

  return (
    <div
      className="group relative rounded-lg overflow-hidden border bg-card hover:shadow-lg transition-all duration-300"
      onPointerEnter={(event) => {
        if (event.pointerType === "mouse") void play();
      }}
      onPointerLeave={(event) => {
        if (event.pointerType === "mouse") videoRef.current?.pause();
      }}
    >
      <div className="relative aspect-video bg-muted">
        <video
          ref={attachVideo}
          src={videoUrl}
          loop
          muted
          playsInline
          controls={isPlaying}
          className="w-full h-full object-cover"
          onPlaying={() => setIsPlaying(true)}
          onPause={() => setIsPlaying(false)}
          onLoadedMetadata={({ currentTarget }) => readMetadata(currentTarget)}
          onError={() => setFailed(true)}
        />
        {failed ? (
          <p className="absolute inset-0 grid place-items-center">
            {t("unsupported")}
          </p>
        ) : (
          <button
            type="button"
            className={
              isPlaying
                ? "absolute top-2 right-2 p-2 rounded-full bg-black/70 text-white"
                : "absolute inset-0 flex items-center justify-center bg-black/20"
            }
            aria-label={t(isPlaying ? "pause" : "play") + " · " + title}
            onClick={() =>
              isPlaying ? videoRef.current?.pause() : void play()
            }
          >
            {isPlaying ? (
              <Pause />
            ) : (
              <Play className="rounded-full bg-white/90 text-primary p-3 size-12" />
            )}
          </button>
        )}
        {!failed && !isPlaying && (
          <span className="pointer-events-none absolute bottom-2 right-2 bg-black/75 text-white text-xs px-2 py-1 rounded">
            {duration === undefined ? t("loading") : `${duration}s`}
          </span>
        )}
      </div>

      {/* Video Info */}
      <div className="p-4">
        <h3 className="font-semibold text-lg mb-2 line-clamp-1">{title}</h3>
        <p className="text-sm text-muted-foreground line-clamp-2">
          {description}
        </p>
      </div>
    </div>
  );
}
