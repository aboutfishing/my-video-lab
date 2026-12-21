"use client";

import { useSyncExternalStore } from "react";
import { formatRelativeTime } from "@/lib/player/format";

function subscribe(onChange: () => void) {
  const timer = setInterval(onChange, 30_000);
  return () => clearInterval(timer);
}

// 서버 렌더링과 hydration 때는 빈 글자, 마운트된 뒤 브라우저 시각으로 채운다 (hydration 오류 방지).
export function RelativeTime({ createdAt }: { createdAt: string }) {
  const text = useSyncExternalStore(
    subscribe,
    () => formatRelativeTime(createdAt, new Date()),
    () => "",
  );
  return <span suppressHydrationWarning>{text}</span>;
}
