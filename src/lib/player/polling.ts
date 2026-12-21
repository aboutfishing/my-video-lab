import type { PublicVideo, VideoStatus } from "@/lib/videos";

export const POLL_INTERVAL_MS = 10_000;

// 변환이 끝나지 않은 상태 (callback을 기다린다)
export function isPending(status: VideoStatus): boolean {
  return status === "processing" || status === "uploading";
}

// 목록: processing이나 uploading 카드가 하나라도 있으면 폴링한다
export function needsListPolling(videos: Pick<PublicVideo, "status">[]): boolean {
  return videos.some((v) => isPending(v.status));
}
