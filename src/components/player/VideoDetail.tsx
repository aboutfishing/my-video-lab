"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { isPending, POLL_INTERVAL_MS } from "@/lib/player/polling";
import type { VideoStatusResponse } from "@/lib/player/status";
import type { PublicVideo } from "@/lib/videos";
import { HlsPlayer } from "./HlsPlayer";

// 재생 페이지 본문. 변환이 끝나지 않았으면 10초마다 상태 API를 불러 새로고침 없이 바꾼다.
export function VideoDetail({ initial }: { initial: PublicVideo }) {
  const [video, setVideo] = useState(initial);
  const pending = isPending(video.status);

  useEffect(() => {
    if (!pending) return;
    let stopped = false;
    const timer = setInterval(async () => {
      try {
        const res = await fetch(`/api/videos/${initial.id}/status`, {
          cache: "no-store",
        });
        if (!res.ok) return;
        const next: VideoStatusResponse = await res.json();
        if (stopped) return;
        setVideo((prev) => ({
          ...prev,
          status: next.status,
          errorMessage: next.errorMessage,
          playlistUrl: next.playlistUrl,
          thumbnailUrl: next.thumbnailUrl,
          previewUrl: next.previewUrl,
        }));
      } catch {
        // 네트워크 오류는 다음 주기에 다시 시도한다
      }
    }, POLL_INTERVAL_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [pending, initial.id]);

  return (
    <main className="mx-auto w-full max-w-7xl p-4 sm:p-6">
      <header className="mb-6 flex items-center gap-3">
        <Link
          href="/"
          className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-md border border-gray-300 bg-white px-4 text-base font-medium text-gray-900 hover:bg-gray-100 active:bg-gray-200"
        >
          ← 목록
        </Link>
        <h1 className="truncate text-xl font-bold">{video.title}</h1>
      </header>
      {/* 9:16 상자. 폭은 최대 384px, 화면이 낮으면 머리글·여백(약 8rem)을 뺀 높이에 맞춰 줄인다 */}
      <div className="mx-auto aspect-[9/16] w-[min(100%,24rem,calc((100dvh-8rem)*9/16))] overflow-hidden rounded-md bg-black text-white">
        <Body video={video} />
      </div>
    </main>
  );
}

function Body({ video }: { video: PublicVideo }) {
  if (video.status === "ready") {
    if (!video.playlistUrl) return <Message title="재생할 수 없음" />;
    return (
      <HlsPlayer
        key={video.playlistUrl}
        playlistUrl={video.playlistUrl}
        posterUrl={video.thumbnailUrl}
      />
    );
  }
  if (video.status === "failed") {
    return <Message title="변환 실패" detail={video.errorMessage} />;
  }
  return <Message title="변환 중" />;
}

function Message({ title, detail }: { title: string; detail?: string | null }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 px-4 text-center">
      <p className="text-lg">{title}</p>
      {detail && <p className="text-sm break-all text-gray-400">{detail}</p>}
    </div>
  );
}
