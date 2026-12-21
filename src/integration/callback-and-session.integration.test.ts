import { describe, expect, it } from "vitest";
import {
  afFetchMock,
  callCallback,
  callSession,
  callStatus,
  countByPrefix,
  createProcessingVideo,
  fakeObject,
  getRow,
  hasIntegrationEnv,
  jsonResponse,
  mockSessionOk,
  setupIntegrationTest,
  successBody,
  validSessionBody,
} from "./helpers";

describe.skipIf(!hasIntegrationEnv)("8. callback 무시·거절", () => {
  setupIntegrationTest();

  it("모르는 source는 200 ignored", async () => {
    const stranger = fakeObject();
    const cb = await callCallback(successBody(stranger));
    expect(cb.status).toBe(200);
    expect(cb.json).toEqual({ ok: true, ignored: true });
    expect(await countByPrefix()).toBe(0);
  });

  it("원본 주소가 아닌 source(빈 문자열 등)도 200 ignored", async () => {
    const stranger = fakeObject();
    for (const source of ["", "uploads/direct/2099/01/01/x.mp4"]) {
      const cb = await callCallback({ ...successBody(stranger), source });
      expect(cb.status).toBe(200);
      expect(cb.json).toEqual({ ok: true, ignored: true });
    }
  });

  it("결과 주소가 원본 디렉토리 밖이면 400이고 행은 그대로다", async () => {
    const { obj, id } = await createProcessingVideo();
    const before = await getRow(id);

    const outsides = [
      { playback: "https://image.aboutfishing.kr/uploads/direct/2099/01/01/a_hls/master.m3u8" },
      { thumbnail: "https://dev-image.aboutfishing.kr/uploads/direct/2099/01/02/a.jpg" },
      { preview: "https://storage.googleapis.com/other/a_preview.mp4" },
    ];
    for (const override of outsides) {
      const cb = await callCallback({ ...successBody(obj), ...override });
      expect(cb.status).toBe(400);
      expect(await getRow(id)).toEqual(before);
    }
  });

  it("필드 형식이 틀리면 400이고 행은 그대로다", async () => {
    const { obj, id } = await createProcessingVideo();
    const before = await getRow(id);
    const ok = successBody(obj);

    const bad: unknown[] = [
      { ...ok, source: undefined },
      { ...ok, source: 1 },
      { ...ok, status: "done" },
      { ...ok, playback: null },
      { ...ok, thumbnail: 1 },
      { ...ok, error: "x" },
      { ...ok, status: "failed" }, // failed인데 주소가 null이 아님
      { ...ok, status: "failed", playback: null, thumbnail: null, preview: null, error: null },
      [],
      "text",
      null,
    ];
    for (const body of bad) {
      const cb = await callCallback(body);
      expect(cb.status, JSON.stringify(body)).toBe(400);
    }
    expect(await getRow(id)).toEqual(before);
  });
});

describe.skipIf(!hasIntegrationEnv)("9. session 검사", () => {
  setupIntegrationTest();

  it("확장자 m4v는 400이고 dev-api를 부르지 않는다", async () => {
    const res = await callSession({ ...validSessionBody, fileName: "clip.m4v" });
    expect(res.status).toBe(400);
    expect(afFetchMock).not.toHaveBeenCalled();
  });

  it("fileSize 1,000,000,001은 400이고 dev-api를 부르지 않는다", async () => {
    const res = await callSession({ ...validSessionBody, fileSize: 1_000_000_001 });
    expect(res.status).toBe(400);
    expect(afFetchMock).not.toHaveBeenCalled();
  });

  it("durationSec 182는 400이고 dev-api를 부르지 않는다", async () => {
    const res = await callSession({ ...validSessionBody, durationSec: 182 });
    expect(res.status).toBe(400);
    expect(afFetchMock).not.toHaveBeenCalled();
  });

  it("경계값(1,000,000,000바이트, 181초, .MOV)은 통과한다", async () => {
    const obj = fakeObject("mov");
    mockSessionOk(obj);
    const res = await callSession({
      ...validSessionBody,
      fileName: "CLIP.MOV",
      fileSize: 1_000_000_000,
      durationSec: 181,
    });
    expect(res.status).toBe(200);
    expect(res.json.id).toBe(obj.id);
  });

  it("dev-api가 400이면 400, 행은 만들지 않는다", async () => {
    afFetchMock.mockResolvedValueOnce(jsonResponse(400));
    const res = await callSession();
    expect(res.status).toBe(400);
    expect(afFetchMock).toHaveBeenCalledTimes(1);
    expect(await countByPrefix()).toBe(0);
  });

  it("dev-api가 500이면 502", async () => {
    afFetchMock.mockResolvedValueOnce(jsonResponse(500));
    const res = await callSession();
    expect(res.status).toBe(502);
    expect(await countByPrefix()).toBe(0);
  });

  it("dev-api 호출이 예외로 실패하면 502", async () => {
    afFetchMock.mockRejectedValueOnce(new Error("network down"));
    const res = await callSession();
    expect(res.status).toBe(502);
  });
});

describe.skipIf(!hasIntegrationEnv)("10. 상태 API 오류", () => {
  setupIntegrationTest();

  it("없는 uuid는 404", async () => {
    const res = await callStatus(fakeObject().id);
    expect(res.status).toBe(404);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it("uuid 형식이 아니면 404", async () => {
    const res = await callStatus("not-a-uuid");
    expect(res.status).toBe(404);
  });
});
