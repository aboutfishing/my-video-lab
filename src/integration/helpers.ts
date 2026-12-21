import { randomUUID } from "node:crypto";
import { afterAll, afterEach, vi } from "vitest";
import { POST as callbackPost } from "@/app/api/transcode/callback/route";
import { POST as completePost } from "@/app/api/uploads/complete/route";
import { POST as sessionPost } from "@/app/api/uploads/session/route";
import { GET as statusGet } from "@/app/api/videos/[id]/status/route";
import { afFetch } from "@/lib/af-api";
import { getSupabase } from "@/lib/supabase";
import type { VideoRow } from "@/lib/videos";

// SUPABASE_URL, SUPABASE_SECRET_KEY가 없으면 통합 테스트 전체를 건너뛴다.
export const hasIntegrationEnv = Boolean(
  process.env.SUPABASE_URL && process.env.SUPABASE_SECRET_KEY,
);

// 테스트 행은 모두 이 접두어 아래 objectPath를 쓴다 (실제 데이터와 겹치지 않는다).
export const TEST_PATH_PREFIX = "uploads/direct/2099/";
const IMAGE_HOST = "https://dev-image.aboutfishing.kr/";

export const afFetchMock = vi.mocked(afFetch);

export const supabase = () => getSupabase();

// ---- 가짜 dev-api ----

export type FakeObject = {
  id: string;
  objectPath: string;
  url: string;
  uploadUrl: string;
  dir: string;
};

export function fakeObject(ext = "mp4"): FakeObject {
  const id = randomUUID();
  const objectPath = `${TEST_PATH_PREFIX}01/01/${id}.${ext}`;
  const url = `${IMAGE_HOST}${objectPath}`;
  return {
    id,
    objectPath,
    url,
    uploadUrl: `https://fake-gcs.invalid/upload/${id}`,
    dir: url.slice(0, url.lastIndexOf("/") + 1),
  };
}

export const jsonResponse = (status: number, body: unknown = {}) =>
  Response.json(body, { status });

// 다음 afFetch 호출이 세션 200을 돌려주게 한다.
export function mockSessionOk(obj: FakeObject) {
  afFetchMock.mockResolvedValueOnce(
    jsonResponse(200, {
      uploadUrl: obj.uploadUrl,
      objectPath: obj.objectPath,
      url: obj.url,
    }),
  );
}

// 다음 afFetch 호출(complete)이 이 상태 코드를 돌려주게 한다.
export const mockCompleteStatus = (status: number) =>
  afFetchMock.mockResolvedValueOnce(jsonResponse(status));

// ---- 정리 ----

const createdIds = new Set<string>();
export const track = (id: string) => createdIds.add(id);

async function cleanup() {
  const db = supabase();
  if (createdIds.size > 0) {
    await db.from("videos").delete().in("id", [...createdIds]);
    createdIds.clear();
  }
  // 이전 실행이 중간에 죽어 남긴 행까지 접두어로 정리한다
  await db.from("videos").delete().like("original_path", `${TEST_PATH_PREFIX}%`);
}

// 각 통합 테스트 파일에서 한 번 호출한다.
export function setupIntegrationTest() {
  afterEach(async () => {
    afFetchMock.mockReset();
    await cleanup();
  });
  afterAll(cleanup);
}

// ---- Route Handler 호출 ----

const post = (path: string, body: unknown) =>
  new Request(`http://localhost${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

async function read(res: Response) {
  return { status: res.status, headers: res.headers, json: await res.json() };
}

export const validSessionBody = {
  fileName: "sample.mp4",
  contentType: "video/mp4",
  fileSize: 123_456,
  durationSec: 12.5,
  title: "통합 테스트",
};

export async function callSession(body: unknown = validSessionBody) {
  const res = await read(await sessionPost(post("/api/uploads/session", body)));
  if (typeof res.json?.id === "string") track(res.json.id);
  return res;
}

export async function callComplete(id: unknown) {
  return read(await completePost(post("/api/uploads/complete", { id })));
}

export async function callCallback(body: unknown) {
  return read(await callbackPost(post("/api/transcode/callback", body)));
}

export async function callStatus(id: string) {
  const res = await statusGet(
    new Request(`http://localhost/api/videos/${id}/status`),
    { params: Promise.resolve({ id }) },
  );
  return read(res);
}

// ---- callback 본문 ----

export const successBody = (obj: FakeObject) => ({
  source: obj.url,
  playback: `${obj.dir}${obj.id}_hls/master.m3u8`,
  thumbnail: `${obj.dir}${obj.id}_thumbnail.jpg`,
  preview: `${obj.dir}${obj.id}_preview.mp4`,
  status: "success",
  error: null,
});

export const failedBody = (obj: FakeObject, error = "duration 190.2s exceeds limit 181s") => ({
  source: obj.url,
  playback: null,
  thumbnail: null,
  preview: null,
  status: "failed",
  error,
});

// ---- DB 직접 접근 ----

export async function getRow(id: string): Promise<VideoRow> {
  const { data, error } = await supabase()
    .from("videos")
    .select("*")
    .eq("id", id)
    .single<VideoRow>();
  if (error) throw error;
  return data;
}

export async function countByPrefix(): Promise<number> {
  const { count, error } = await supabase()
    .from("videos")
    .select("id", { count: "exact", head: true })
    .like("original_path", `${TEST_PATH_PREFIX}%`);
  if (error) throw error;
  return count ?? 0;
}

// 세션 API로 행을 만들고 가짜 dev-api 응답에 쓴 객체를 함께 돌려준다.
export async function createUploadingVideo() {
  const obj = fakeObject();
  mockSessionOk(obj);
  const res = await callSession();
  if (res.status !== 200) throw new Error(`session failed: ${res.status}`);
  afFetchMock.mockClear();
  return { obj, id: res.json.id as string };
}

// uploading 행을 만들고 complete 200까지 거쳐 processing으로 만든다.
export async function createProcessingVideo() {
  const v = await createUploadingVideo();
  mockCompleteStatus(200);
  const res = await callComplete(v.id);
  if (res.status !== 200) throw new Error(`complete failed: ${res.status}`);
  afFetchMock.mockClear();
  return v;
}

export const minutesAgo = (min: number) =>
  new Date(Date.now() - min * 60_000).toISOString();

export async function updateRow(id: string, values: Partial<VideoRow>) {
  const { error } = await supabase().from("videos").update(values).eq("id", id);
  if (error) throw error;
}
