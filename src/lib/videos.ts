// videos 행 타입, 숨김 필드 규칙(overview 2.1), 70분 판정. 서버·테스트 어디서나 import 가능한 순수 모듈.

export type VideoStatus = "uploading" | "processing" | "ready" | "failed";

// DB 행 전체 (supabase/migrations 참고). original_path, original_url은 숨김 필드다.
export type VideoRow = {
  id: string;
  original_path: string;
  original_url: string;
  title: string;
  original_file_name: string;
  content_type: string;
  size_bytes: number;
  duration_sec: number | null;
  status: VideoStatus;
  playlist_url: string | null;
  thumbnail_url: string | null;
  preview_url: string | null;
  error_message: string | null;
  created_at: string;
  uploaded_at: string | null;
  finished_at: string | null;
};

// 브라우저로 나가는 객체를 만드는 데 필요한 컬럼만. select("*") 금지.
// uploaded_at은 70분 판정에 필요해 포함하지만 공개 객체에는 넣지 않는다.
export const VIDEO_PUBLIC_COLUMNS =
  "id, title, status, duration_sec, error_message, created_at, uploaded_at, playlist_url, thumbnail_url, preview_url";

export type VideoPublicRow = Pick<
  VideoRow,
  | "id"
  | "title"
  | "status"
  | "duration_sec"
  | "error_message"
  | "created_at"
  | "uploaded_at"
  | "playlist_url"
  | "thumbnail_url"
  | "preview_url"
>;

// 브라우저로 보내는 공개 객체. original_path, original_url은 절대 넣지 않는다.
export type PublicVideo = {
  id: string;
  title: string;
  status: VideoStatus;
  durationSec: number | null;
  errorMessage: string | null;
  createdAt: string;
  playlistUrl: string | null;
  thumbnailUrl: string | null;
  previewUrl: string | null;
};

export function toPublicVideo(row: VideoPublicRow): PublicVideo {
  const ready = row.status === "ready";
  return {
    id: row.id,
    title: row.title,
    status: row.status,
    durationSec: row.duration_sec,
    errorMessage: row.error_message,
    createdAt: row.created_at,
    // ready가 아니면 세 주소는 null
    playlistUrl: ready ? row.playlist_url : null,
    thumbnailUrl: ready ? row.thumbnail_url : null,
    previewUrl: ready ? row.preview_url : null,
  };
}

export const CALLBACK_TIMEOUT_MS = 70 * 60 * 1000;
export const CALLBACK_TIMEOUT_MESSAGE = "callback timeout";

// processing이고 uploaded_at부터 70분이 지났으면 true
export function isCallbackTimedOut(
  row: Pick<VideoRow, "status" | "uploaded_at">,
  now: Date = new Date(),
): boolean {
  if (row.status !== "processing" || !row.uploaded_at) return false;
  const uploadedAt = Date.parse(row.uploaded_at);
  if (Number.isNaN(uploadedAt)) return false;
  return now.getTime() - uploadedAt > CALLBACK_TIMEOUT_MS;
}
