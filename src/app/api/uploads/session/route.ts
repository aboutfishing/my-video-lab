import { afFetch } from "@/lib/af-api";
import { getSupabase } from "@/lib/supabase";
import { extractVideoId } from "@/lib/upload/rules";
import {
  parseDevApiSession,
  parseSessionBody,
} from "@/lib/upload/session-request";

export const dynamic = "force-dynamic";

// 업로드 세션 발급 + videos 행 생성 (upload.md 3장)
export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "invalid JSON" }, { status: 400 });
  }
  const parsed = parseSessionBody(body);
  if (!parsed.ok) {
    return Response.json({ error: parsed.message }, { status: 400 });
  }
  const input = parsed.value;

  // dev-api가 세션 URL의 CORS 허용 범위를 요청의 Origin으로 정한다
  const origin = request.headers.get("origin") ?? new URL(request.url).origin;

  let res: Response;
  try {
    res = await afFetch("/upload-direct-session", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: origin },
      body: JSON.stringify({
        fileName: input.fileName,
        contentType: input.contentType,
        fileSize: input.fileSize,
      }),
    });
  } catch (e) {
    console.error("upload-direct-session request failed", e);
    return Response.json({ error: "upstream unavailable" }, { status: 502 });
  }
  if (res.status === 400) {
    return Response.json({ error: "upload rejected" }, { status: 400 });
  }
  if (!res.ok) {
    console.error("upload-direct-session failed", res.status);
    return Response.json({ error: "upstream error" }, { status: 502 });
  }

  const session = parseDevApiSession(await res.json().catch(() => null));
  const id = session ? extractVideoId(session.objectPath) : null;
  if (!session || !id) {
    console.error("upload-direct-session returned an unexpected response");
    return Response.json({ error: "unexpected upstream response" }, { status: 502 });
  }

  try {
    const { error } = await getSupabase().from("videos").insert({
      id,
      original_path: session.objectPath,
      original_url: session.url,
      title: input.title,
      original_file_name: input.fileName,
      content_type: input.contentType,
      size_bytes: input.fileSize,
      duration_sec: input.durationSec,
      status: "uploading",
    });
    if (error) throw error;
  } catch (e) {
    console.error("videos insert failed", e);
    return Response.json({ error: "internal error" }, { status: 500 });
  }

  // objectPath와 url은 브라우저로 보내지 않는다 (overview 2.1)
  return Response.json({ id, uploadUrl: session.uploadUrl });
}
