import "server-only";
import { getSupabase } from "@/lib/supabase";
import {
  CALLBACK_TIMEOUT_MESSAGE,
  VIDEO_PUBLIC_COLUMNS,
  isCallbackTimedOut,
  type VideoPublicRow,
} from "@/lib/videos";

// 70분 시간 초과 처리 (overview 4장, player.md 4장).
// 시간 초과면 `where id = :id and status = 'processing'` 조건부 UPDATE로 failed로 바꾼다.
// UPDATE 1건이면 returning 행을, 0건(그사이 callback이 상태를 바꿈)이면 행을 다시 읽어 돌려준다.
export async function expireIfTimedOut(
  row: VideoPublicRow,
  now: Date = new Date(),
): Promise<VideoPublicRow> {
  if (!isCallbackTimedOut(row, now)) return row;

  const supabase = getSupabase();
  const { data: updated, error } = await supabase
    .from("videos")
    .update({ status: "failed", error_message: CALLBACK_TIMEOUT_MESSAGE })
    .eq("id", row.id)
    .eq("status", "processing")
    .select(VIDEO_PUBLIC_COLUMNS)
    .returns<VideoPublicRow[]>();
  if (error) throw error;
  if (updated.length === 1) return updated[0];

  const { data: reread, error: rereadError } = await supabase
    .from("videos")
    .select(VIDEO_PUBLIC_COLUMNS)
    .eq("id", row.id)
    .maybeSingle<VideoPublicRow>();
  if (rereadError) throw rereadError;
  // 행이 사라진 경우는 없다고 보지만, 그때는 읽은 그대로 돌려준다
  return reread ?? row;
}

// 목록용. 행마다 같은 규칙을 적용하고 순서를 유지한다.
export async function expireTimedOutVideos(
  rows: VideoPublicRow[],
  now: Date = new Date(),
): Promise<VideoPublicRow[]> {
  return Promise.all(rows.map((row) => expireIfTimedOut(row, now)));
}
