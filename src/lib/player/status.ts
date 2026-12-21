import type { PublicVideo, VideoStatus } from "@/lib/videos";

// GET /api/videos/[id]/status 응답 (player.md 4장). original_path, original_url은 넣지 않는다.
export type VideoStatusResponse = {
  id: string;
  status: VideoStatus;
  errorMessage: string | null;
  playlistUrl: string | null;
  thumbnailUrl: string | null;
  previewUrl: string | null;
};

export function toStatusResponse(video: PublicVideo): VideoStatusResponse {
  return {
    id: video.id,
    status: video.status,
    errorMessage: video.errorMessage,
    playlistUrl: video.playlistUrl,
    thumbnailUrl: video.thumbnailUrl,
    previewUrl: video.previewUrl,
  };
}
