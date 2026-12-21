import { afFetch } from "@/lib/af-api";
import { getSupabase } from "@/lib/supabase";
import { isUuid } from "@/lib/upload/rules";
import type { VideoRow, VideoStatus } from "@/lib/videos";

export const dynamic = "force-dynamic";

const REJECTED_MESSAGE = "upload rejected";

// 업로드 완료 확인 + 상태 전이 (upload.md 3장, overview 4장)
export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "invalid JSON" }, { status: 400 });
  }
  const id = (body as { id?: unknown } | null)?.id;
  if (!isUuid(id)) {
    return Response.json({ error: "invalid id" }, { status: 400 });
  }

  try {
    const supabase = getSupabase();

    // 숨김 필드(original_path)는 서버에서만 쓴다. 필요한 컬럼만 읽는다.
    const { data: row, error: findError } = await supabase
      .from("videos")
      .select("id, original_path")
      .eq("id", id)
      .maybeSingle<Pick<VideoRow, "id" | "original_path">>();
    if (findError) throw findError;
    if (!row) return Response.json({ error: "not found" }, { status: 404 });

    let res: Response;
    try {
      res = await afFetch("/upload-direct-complete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ objectPath: row.original_path }),
      });
    } catch (e) {
      console.error("upload-direct-complete request failed", e);
      return Response.json({ error: "upstream unavailable" }, { status: 502 });
    }

    if (res.status === 400) {
      // 형식·크기 위반으로 dev-api가 원본을 지웠다. 상태와 관계없이 최종 실패.
      const { error } = await supabase
        .from("videos")
        .update({
          status: "failed",
          error_message: REJECTED_MESSAGE,
          playlist_url: null,
          thumbnail_url: null,
          preview_url: null,
        })
        .eq("id", id);
      if (error) throw error;
      return Response.json(
        { error: REJECTED_MESSAGE, id, status: "failed" satisfies VideoStatus },
        { status: 400 },
      );
    }
    if (res.status === 404) {
      // 업로드가 덜 끝났다. 상태는 그대로 둔다.
      return Response.json({ error: "upload is not completed" }, { status: 409 });
    }
    if (!res.ok) {
      console.error("upload-direct-complete failed", res.status);
      return Response.json({ error: "upstream error" }, { status: 502 });
    }

    // 200: 두 번의 조건부 UPDATE로 아래 한 문장과 같은 결과를 낸다.
    //   uploaded_at = coalesce(uploaded_at, now()),
    //   status = case when status = 'uploading' then 'processing' else status end
    const { error: uploadedAtError } = await supabase
      .from("videos")
      .update({ uploaded_at: new Date().toISOString() })
      .eq("id", id)
      .is("uploaded_at", null);
    if (uploadedAtError) throw uploadedAtError;

    const { data: moved, error: statusError } = await supabase
      .from("videos")
      .update({ status: "processing" satisfies VideoStatus })
      .eq("id", id)
      .eq("status", "uploading")
      .select("status")
      .returns<Pick<VideoRow, "status">[]>();
    if (statusError) throw statusError;

    let status: VideoStatus = "processing";
    if (moved.length === 0) {
      // 이미 callback이 상태를 바꿨다. 현재 값을 그대로 돌려준다.
      const { data: current, error: readError } = await supabase
        .from("videos")
        .select("status")
        .eq("id", id)
        .single<Pick<VideoRow, "status">>();
      if (readError) throw readError;
      status = current.status;
    }
    return Response.json({ id, status });
  } catch (e) {
    console.error("upload complete failed", e);
    return Response.json({ error: "internal error" }, { status: 500 });
  }
}
