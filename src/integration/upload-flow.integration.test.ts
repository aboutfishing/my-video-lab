import { describe, expect, it } from "vitest";
import {
  afFetchMock,
  callCallback,
  callComplete,
  callSession,
  callStatus,
  createProcessingVideo,
  createUploadingVideo,
  fakeObject,
  failedBody,
  getRow,
  hasIntegrationEnv,
  mockCompleteStatus,
  mockSessionOk,
  setupIntegrationTest,
  successBody,
  validSessionBody,
} from "./helpers";

describe.skipIf(!hasIntegrationEnv)("업로드 → 변환 → 재생 흐름", () => {
  setupIntegrationTest();

  it("1. 정상 흐름: session → complete → 성공 callback → 상태 API", async () => {
    // session
    const obj = fakeObject();
    mockSessionOk(obj);
    const session = await callSession({
      ...validSessionBody,
      title: "  정상 흐름  ",
    });
    expect(session.status).toBe(200);
    expect(Object.keys(session.json).sort()).toEqual(["id", "uploadUrl"]);
    expect(session.json.id).toBe(obj.id);
    expect(session.json.uploadUrl).toBe(obj.uploadUrl);
    expect(JSON.stringify(session.json)).not.toContain(obj.objectPath);
    expect(JSON.stringify(session.json)).not.toContain(obj.url);

    expect(afFetchMock).toHaveBeenCalledTimes(1);
    const [path, init] = afFetchMock.mock.calls[0];
    expect(path).toBe("/upload-direct-session");
    expect(JSON.parse(init?.body as string)).toEqual({
      fileName: validSessionBody.fileName,
      contentType: validSessionBody.contentType,
      fileSize: validSessionBody.fileSize,
    });

    let row = await getRow(obj.id);
    expect(row).toMatchObject({
      status: "uploading",
      original_path: obj.objectPath,
      original_url: obj.url,
      title: "정상 흐름",
      original_file_name: validSessionBody.fileName,
      content_type: validSessionBody.contentType,
      size_bytes: validSessionBody.fileSize,
      uploaded_at: null,
      finished_at: null,
    });
    expect(Number(row.duration_sec)).toBe(validSessionBody.durationSec);

    // complete
    afFetchMock.mockClear();
    mockCompleteStatus(200);
    const complete = await callComplete(obj.id);
    expect(complete.status).toBe(200);
    expect(complete.json).toEqual({ id: obj.id, status: "processing" });
    const [completePath, completeInit] = afFetchMock.mock.calls[0];
    expect(completePath).toBe("/upload-direct-complete");
    expect(JSON.parse(completeInit?.body as string)).toEqual({
      objectPath: obj.objectPath,
    });
    row = await getRow(obj.id);
    expect(row.status).toBe("processing");
    expect(row.uploaded_at).not.toBeNull();

    // 성공 callback
    const body = successBody(obj);
    const cb = await callCallback(body);
    expect(cb.status).toBe(200);
    expect(cb.json).toEqual({ ok: true });
    row = await getRow(obj.id);
    expect(row).toMatchObject({
      status: "ready",
      playlist_url: body.playback,
      thumbnail_url: body.thumbnail,
      preview_url: body.preview,
      error_message: null,
    });
    expect(row.finished_at).not.toBeNull();

    // 상태 API
    const status = await callStatus(obj.id);
    expect(status.status).toBe(200);
    expect(status.headers.get("Cache-Control")).toBe("no-store");
    expect(status.json).toEqual({
      id: obj.id,
      status: "ready",
      errorMessage: null,
      playlistUrl: body.playback,
      thumbnailUrl: body.thumbnail,
      previewUrl: body.preview,
    });
    const text = JSON.stringify(status.json);
    expect(text).not.toContain("original_path");
    expect(text).not.toContain("original_url");
    expect(text).not.toContain(obj.objectPath);
  });

  it("2. 실패 callback: processing → failed, 세 주소 null", async () => {
    const { obj, id } = await createProcessingVideo();

    const cb = await callCallback(failedBody(obj, "unsupported codec"));
    expect(cb.status).toBe(200);
    expect(cb.json).toEqual({ ok: true });

    const row = await getRow(id);
    expect(row).toMatchObject({
      status: "failed",
      error_message: "unsupported codec",
      playlist_url: null,
      thumbnail_url: null,
      preview_url: null,
    });
    expect(row.finished_at).not.toBeNull();

    const status = await callStatus(id);
    expect(status.json).toMatchObject({
      status: "failed",
      errorMessage: "unsupported codec",
      playlistUrl: null,
      thumbnailUrl: null,
      previewUrl: null,
    });
  });

  it("3. callback이 complete보다 먼저 오면 ready를 유지하고 uploaded_at만 기록한다", async () => {
    const { obj, id } = await createUploadingVideo();

    const cb = await callCallback(successBody(obj));
    expect(cb.json).toEqual({ ok: true });
    let row = await getRow(id);
    expect(row.status).toBe("ready");
    expect(row.uploaded_at).toBeNull();

    mockCompleteStatus(200);
    const complete = await callComplete(id);
    expect(complete.status).toBe(200);
    expect(complete.json).toEqual({ id, status: "ready" });

    row = await getRow(id);
    expect(row.status).toBe("ready");
    expect(row.uploaded_at).not.toBeNull();
    expect(row.playlist_url).toBe(successBody(obj).playback);
  });

  it("4. complete를 두 번 불러도 uploaded_at이 바뀌지 않는다", async () => {
    const { id } = await createUploadingVideo();

    mockCompleteStatus(200);
    expect((await callComplete(id)).status).toBe(200);
    const first = (await getRow(id)).uploaded_at;
    expect(first).not.toBeNull();

    await new Promise((r) => setTimeout(r, 50));
    mockCompleteStatus(200);
    const second = await callComplete(id);
    expect(second.status).toBe(200);
    expect(second.json).toEqual({ id, status: "processing" });
    expect((await getRow(id)).uploaded_at).toBe(first);
  });

  it("5. complete 400이면 ready였던 행도 failed가 되고 이후 callback은 무시된다", async () => {
    const { obj, id } = await createUploadingVideo();
    expect((await callCallback(successBody(obj))).json).toEqual({ ok: true });
    expect((await getRow(id)).status).toBe("ready");

    mockCompleteStatus(400);
    const complete = await callComplete(id);
    expect(complete.status).toBe(400);
    expect(complete.json).toMatchObject({ error: "upload rejected" });

    const rejected = await getRow(id);
    expect(rejected).toMatchObject({
      status: "failed",
      error_message: "upload rejected",
      playlist_url: null,
      thumbnail_url: null,
      preview_url: null,
    });

    const cb = await callCallback(successBody(obj));
    expect(cb.status).toBe(200);
    expect(cb.json).toEqual({ ok: true, ignored: true });
    expect(await getRow(id)).toEqual(rejected);
  });

  it("6. complete 404는 409, 상태 그대로 / 500은 502", async () => {
    const { id } = await createUploadingVideo();
    const before = await getRow(id);

    mockCompleteStatus(404);
    const notDone = await callComplete(id);
    expect(notDone.status).toBe(409);
    expect(await getRow(id)).toEqual(before);

    mockCompleteStatus(500);
    const upstream = await callComplete(id);
    expect(upstream.status).toBe(502);
    expect(await getRow(id)).toEqual(before);
  });

  it("complete: 없는 id는 404, 형식이 잘못된 id는 400이고 dev-api를 부르지 않는다", async () => {
    const missing = await callComplete(fakeObject().id);
    expect(missing.status).toBe(404);
    const invalid = await callComplete("not-a-uuid");
    expect(invalid.status).toBe(400);
    expect(afFetchMock).not.toHaveBeenCalled();
  });
});
