import "server-only";
import { getSupabase } from "@/lib/supabase";
import {
  VIDEO_PUBLIC_COLUMNS,
  toPublicVideo,
  type PublicVideo,
  type VideoPublicRow,
} from "@/lib/videos";
import { expireIfTimedOut, expireTimedOutVideos } from "@/lib/videos-server";

export const LIST_LIMIT = 50;

// 목록: 최신순 50개. 70분 지난 processing은 failed로 바꿔서 돌려준다.
export async function listVideos(): Promise<PublicVideo[]> {
  const { data, error } = await getSupabase()
    .from("videos")
    .select(VIDEO_PUBLIC_COLUMNS)
    .order("created_at", { ascending: false })
    .limit(LIST_LIMIT)
    .returns<VideoPublicRow[]>();
  if (error) throw error;
  const rows = await expireTimedOutVideos(data);
  return rows.map(toPublicVideo);
}

// 한 건. 없으면 null.
export async function getVideo(id: string): Promise<PublicVideo | null> {
  const { data, error } = await getSupabase()
    .from("videos")
    .select(VIDEO_PUBLIC_COLUMNS)
    .eq("id", id)
    .maybeSingle<VideoPublicRow>();
  if (error) throw error;
  if (!data) return null;
  return toPublicVideo(await expireIfTimedOut(data));
}
