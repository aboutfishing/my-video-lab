import { describe, expect, it } from "vitest";
import {
  buildCallbackUpdate,
  originalDirectory,
  parseCallbackBody,
  resultUrlsInOriginalDirectory,
  type CallbackPayload,
} from "@/lib/transcode-callback";

const dir = "https://dev-image.aboutfishing.kr/uploads/direct/2026/12/16/";
const source = `${dir}66a3.mov`;
const success = {
  source,
  playback: `${dir}66a3_hls/master.m3u8`,
  thumbnail: `${dir}66a3_thumbnail.jpg`,
  preview: `${dir}66a3_preview.mp4`,
  status: "success",
  error: null,
};
const failed = {
  source,
  playback: null,
  thumbnail: null,
  preview: null,
  status: "failed",
  error: "duration 190.2s exceeds limit 181s",
};

describe("parseCallbackBody", () => {
  it("성공·실패 요청을 받아들인다", () => {
    expect(parseCallbackBody(success)).toEqual({ ok: true, payload: success });
    expect(parseCallbackBody(failed)).toEqual({ ok: true, payload: failed });
  });

  it("객체가 아니면 거부한다", () => {
    for (const body of [null, "x", 1, [], undefined]) {
      expect(parseCallbackBody(body).ok).toBe(false);
    }
  });

  it("source가 문자열이 아니면 거부한다", () => {
    expect(parseCallbackBody({ ...success, source: null }).ok).toBe(false);
    expect(parseCallbackBody({ ...failed, source: 1 }).ok).toBe(false);
    expect(parseCallbackBody({ ...failed, source: undefined }).ok).toBe(false);
  });

  it("status가 그 외 값이면 거부한다", () => {
    expect(parseCallbackBody({ ...success, status: "ok" }).ok).toBe(false);
    expect(parseCallbackBody({ ...success, status: undefined }).ok).toBe(false);
  });

  it("success: 세 주소는 문자열, error는 null이어야 한다", () => {
    expect(parseCallbackBody({ ...success, playback: null }).ok).toBe(false);
    expect(parseCallbackBody({ ...success, thumbnail: 1 }).ok).toBe(false);
    expect(parseCallbackBody({ ...success, preview: undefined }).ok).toBe(false);
    expect(parseCallbackBody({ ...success, error: "x" }).ok).toBe(false);
    expect(parseCallbackBody({ ...success, error: undefined }).ok).toBe(false);
  });

  it("failed: 세 주소는 null, error는 문자열이어야 한다", () => {
    expect(parseCallbackBody({ ...failed, playback: success.playback }).ok).toBe(false);
    expect(parseCallbackBody({ ...failed, preview: "x" }).ok).toBe(false);
    expect(parseCallbackBody({ ...failed, thumbnail: undefined }).ok).toBe(false);
    expect(parseCallbackBody({ ...failed, error: null }).ok).toBe(false);
  });
});

describe("원본 디렉토리 검사", () => {
  it("source에서 마지막 /까지를 돌려준다", () => {
    expect(originalDirectory(source)).toBe(dir);
  });

  it("하위 폴더의 주소도 허용한다", () => {
    expect(resultUrlsInOriginalDirectory(success as CallbackPayload)).toBe(true);
  });

  it("하나라도 디렉토리 밖이면 거부한다", () => {
    const outside = (k: "playback" | "thumbnail" | "preview") =>
      ({ ...success, [k]: "https://image.aboutfishing.kr/uploads/direct/2026/12/16/a.jpg" }) as CallbackPayload;
    expect(resultUrlsInOriginalDirectory(outside("playback"))).toBe(false);
    expect(resultUrlsInOriginalDirectory(outside("thumbnail"))).toBe(false);
    expect(resultUrlsInOriginalDirectory(outside("preview"))).toBe(false);
    expect(
      resultUrlsInOriginalDirectory({
        ...success,
        preview: "https://dev-image.aboutfishing.kr/uploads/direct/2026/12/17/a.mp4",
      } as CallbackPayload),
    ).toBe(false);
  });

  it("실패 payload는 검사하지 않는다", () => {
    expect(resultUrlsInOriginalDirectory(failed as CallbackPayload)).toBe(true);
  });
});

describe("buildCallbackUpdate", () => {
  const now = new Date("2026-12-16T01:00:00Z");

  it("성공이면 ready와 세 주소, error_message null", () => {
    expect(buildCallbackUpdate(success as CallbackPayload, now)).toEqual({
      status: "ready",
      playlist_url: success.playback,
      thumbnail_url: success.thumbnail,
      preview_url: success.preview,
      error_message: null,
      finished_at: "2026-12-16T01:00:00.000Z",
    });
  });

  it("실패이면 failed, 세 주소 null, error_message에 사유", () => {
    expect(buildCallbackUpdate(failed as CallbackPayload, now)).toEqual({
      status: "failed",
      playlist_url: null,
      thumbnail_url: null,
      preview_url: null,
      error_message: failed.error,
      finished_at: "2026-12-16T01:00:00.000Z",
    });
  });
});
