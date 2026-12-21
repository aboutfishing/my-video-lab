"use client";

import { useEffect, useRef, useState } from "react";

// HLS를 직접 재생하는 브라우저(Safari 등)는 <video src>에 바로 넣고, 그 밖은 hls.js로 붙인다.
export function HlsPlayer({
  playlistUrl,
  posterUrl,
}: {
  playlistUrl: string;
  posterUrl: string | null;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    if (video.canPlayType("application/vnd.apple.mpegurl")) {
      const onError = () => setError("재생 중 오류가 발생했습니다");
      video.addEventListener("error", onError);
      video.src = playlistUrl;
      return () => {
        video.removeEventListener("error", onError);
        video.removeAttribute("src");
        video.load();
      };
    }

    let cancelled = false;
    let destroy: (() => void) | undefined;
    import("hls.js").then(({ default: Hls }) => {
      if (cancelled) return;
      if (!Hls.isSupported()) {
        setError("이 브라우저에서는 재생할 수 없음");
        return;
      }
      const hls = new Hls();
      destroy = () => hls.destroy();
      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (data.fatal) setError("재생 중 오류가 발생했습니다");
      });
      hls.loadSource(playlistUrl);
      hls.attachMedia(video);
    }).catch(() => {
      if (!cancelled) setError("재생 중 오류가 발생했습니다");
    });
    return () => {
      cancelled = true;
      destroy?.();
    };
  }, [playlistUrl]);

  return (
    <div className="relative h-full w-full">
      <video
        ref={videoRef}
        controls
        playsInline
        poster={posterUrl ?? undefined}
        className="h-full w-full bg-black object-contain"
      />
      {error && (
        <p className="absolute inset-x-0 bottom-4 text-center text-sm text-red-400">
          {error}
        </p>
      )}
    </div>
  );
}
