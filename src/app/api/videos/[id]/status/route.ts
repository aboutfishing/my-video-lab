import { isUuid } from "@/lib/player/format";
import { getVideo } from "@/lib/player/queries";
import { toStatusResponse } from "@/lib/player/status";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

// 변환 상태 조회 (player.md 4장). 파일은 확인하지 않고 Supabase 행만 읽는다.
// 70분이 지난 processing은 getVideo 안에서 failed로 바뀐다.
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  if (!isUuid(id)) {
    return Response.json({ error: "not found" }, { status: 404, headers: NO_STORE });
  }

  try {
    const video = await getVideo(id);
    if (!video) {
      return Response.json({ error: "not found" }, { status: 404, headers: NO_STORE });
    }
    return Response.json(toStatusResponse(video), { headers: NO_STORE });
  } catch (e) {
    console.error("status 조회 실패", e);
    return Response.json({ error: "internal error" }, { status: 500, headers: NO_STORE });
  }
}
