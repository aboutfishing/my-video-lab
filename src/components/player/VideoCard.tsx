"use client";

import Link from "next/link";
import { useState } from "react";
import { formatDuration } from "@/lib/player/format";
import type { PublicVideo } from "@/lib/videos";
import { RelativeTime } from "./RelativeTime";

const PLACEHOLDER_TEXT = {
  processing: "변환 중",
  uploading: "업로드 중",
  failed: "실패",
} as const;

export function VideoCard({ video }: { video: PublicVideo }) {
  const [hovering, setHovering] = useState(false);
  const duration = formatDuration(video.durationSec);

  // 마우스가 있는 기기(hover: hover)에서만 미리보기를 재생한다
  const canHover = () => window.matchMedia("(hover: hover)").matches;

  return (
    <Link
      href={`/videos/${video.id}`}
      className="block min-w-0"
      onMouseEnter={() => {
        if (video.previewUrl && canHover()) setHovering(true);
      }}
      onMouseLeave={() => setHovering(false)}
    >
      <div className="relative aspect-[9/16] overflow-hidden rounded-md bg-gray-200">
        {video.status === "ready" ? (
          <>
            {video.thumbnailUrl && (
              // eslint-disable-next-line @next/next/no-img-element -- 외부 주소를 그대로 쓴다
              <img
                src={video.thumbnailUrl}
                alt=""
                className="absolute inset-0 h-full w-full bg-black object-contain"
              />
            )}
            {hovering && video.previewUrl && (
              <video
                src={video.previewUrl}
                autoPlay
                muted
                loop
                playsInline
                className="absolute inset-0 h-full w-full bg-black object-contain"
              />
            )}
          </>
        ) : (
          <div className="absolute inset-0 flex items-center justify-center text-sm text-gray-600">
            {PLACEHOLDER_TEXT[video.status]}
          </div>
        )}
        {duration && (
          <span className="absolute right-1 bottom-1 rounded bg-black/70 px-1.5 py-0.5 text-xs text-white">
            {duration}
          </span>
        )}
      </div>
      <p className="mt-2 truncate text-sm font-medium">{video.title}</p>
      <p className="h-4 text-xs text-gray-500">
        <RelativeTime createdAt={video.createdAt} />
      </p>
    </Link>
  );
}
