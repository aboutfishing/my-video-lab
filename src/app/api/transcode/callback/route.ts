import { getSupabase } from "@/lib/supabase";
import {
  buildCallbackUpdate,
  parseCallbackBody,
  resultUrlsInOriginalDirectory,
} from "@/lib/transcode-callback";

export const dynamic = "force-dynamic";

const IGNORED = { ok: true, ignored: true } as const;

// 변환 잡이 결과를 알리는 callback (overview 5장). 테스트 단계라 인증은 없다.
export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ ok: false, error: "invalid JSON" }, { status: 400 });
  }

  // 1. 여섯 필드 검증
  const parsed = parseCallbackBody(body);
  if (!parsed.ok) {
    return Response.json({ ok: false, error: parsed.message }, { status: 400 });
  }
  const { payload } = parsed;

  try {
    const supabase = getSupabase();

    // 2. source와 같은 original_url 행 찾기
    const { data: row, error: findError } = await supabase
      .from("videos")
      .select("id")
      .eq("original_url", payload.source)
      .maybeSingle<{ id: string }>();
    if (findError) throw findError;
    if (!row) return Response.json(IGNORED);

    // 3. 성공이면 결과 주소가 원본 디렉토리 아래에 있는지 검사
    if (!resultUrlsInOriginalDirectory(payload)) {
      return Response.json(
        { ok: false, error: "result urls must be under the source directory" },
        { status: 400 },
      );
    }

    // 4·5. 최종 실패("upload rejected")가 아니면 UPDATE 한 번으로 반영
    // = where id = :id and error_message is distinct from 'upload rejected' (NULL 안전)
    const { data: updated, error: updateError } = await supabase
      .from("videos")
      .update(buildCallbackUpdate(payload, new Date()))
      .eq("id", row.id)
      .or("error_message.is.null,error_message.neq.upload rejected")
      .select("id");
    if (updateError) throw updateError;
    if (updated.length === 0) return Response.json(IGNORED);

    return Response.json({ ok: true });
  } catch (e) {
    console.error("transcode callback failed", e);
    return Response.json({ ok: false, error: "internal error" }, { status: 500 });
  }
}
