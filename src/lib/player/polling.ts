import type { PublicVideo, VideoStatus } from "@/lib/videos";

export const POLL_INTERVAL_MS = 10_000;

// 변환이 끝나지 않은 상태 (callback을 기다린다)
export function isPending(status: VideoStatus): boolean {
  return status === "processing" || status === "uploading";
}

export const UPLOADING_POLL_WINDOW_MS = 60 * 60 * 1000; // 1시간

// 목록 (player.md 2.2): processing 카드, 또는 만든 지 1시간 이내인 uploading 카드가 있으면 폴링한다.
// 1시간이 지난 uploading은 멈춘 행으로 보고 뺀다 (경계는 1시간 이내면 폴링, 초과면 제외).
export function needsListPolling(
  videos: Pick<PublicVideo, "status" | "createdAt">[],
  now: Date,
): boolean {
  return videos.some((v) => {
    if (v.status === "processing") return true;
    if (v.status !== "uploading") return false;
    const created = Date.parse(v.createdAt);
    if (Number.isNaN(created)) return false;
    return now.getTime() - created <= UPLOADING_POLL_WINDOW_MS;
  });
}
