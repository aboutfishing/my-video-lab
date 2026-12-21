import { describe, expect, it } from "vitest";
import {
  VIDEO_PUBLIC_COLUMNS,
  isCallbackTimedOut,
  toPublicVideo,
  type VideoPublicRow,
} from "@/lib/videos";

const base: VideoPublicRow = {
  id: "66a3250e-7a59-41ce-93ea-f4609948dfaf",
  title: "테스트",
  status: "ready",
  duration_sec: 12.5,
  error_message: null,
  created_at: "2026-12-16T00:00:00Z",
  uploaded_at: "2026-12-16T00:01:00Z",
  playlist_url: "https://h/a_hls/master.m3u8",
  thumbnail_url: "https://h/a_thumbnail.jpg",
  preview_url: "https://h/a_preview.mp4",
};

describe("toPublicVideo", () => {
  it("ready면 세 주소를 그대로 담는다", () => {
    expect(toPublicVideo(base)).toEqual({
      id: base.id,
      title: "테스트",
      status: "ready",
      durationSec: 12.5,
      errorMessage: null,
      createdAt: base.created_at,
      playlistUrl: base.playlist_url,
      thumbnailUrl: base.thumbnail_url,
      previewUrl: base.preview_url,
    });
  });

  it("ready가 아니면 세 주소는 null이다", () => {
    for (const status of ["uploading", "processing", "failed"] as const) {
      const v = toPublicVideo({ ...base, status });
      expect(v.playlistUrl).toBeNull();
      expect(v.thumbnailUrl).toBeNull();
      expect(v.previewUrl).toBeNull();
    }
  });

  it("숨김 필드와 uploaded_at은 포함하지 않는다", () => {
    const v = toPublicVideo({
      ...base,
      original_path: "uploads/direct/x.mov",
      original_url: "https://h/x.mov",
    } as VideoPublicRow);
    expect(Object.keys(v)).not.toContain("original_path");
    expect(JSON.stringify(v)).not.toContain("original");
    expect(Object.keys(v)).not.toContain("uploadedAt");
  });

  it("select 컬럼에 숨김 필드가 없다", () => {
    expect(VIDEO_PUBLIC_COLUMNS).not.toContain("original");
    expect(VIDEO_PUBLIC_COLUMNS).not.toContain("*");
  });
});

describe("isCallbackTimedOut", () => {
  const uploadedAt = "2026-12-16T00:00:00Z";
  const at = (min: number) =>
    new Date(Date.parse(uploadedAt) + min * 60 * 1000);

  it("processing이고 70분이 지났으면 true", () => {
    const row = { status: "processing", uploaded_at: uploadedAt } as const;
    expect(isCallbackTimedOut(row, at(70.5))).toBe(true);
    expect(isCallbackTimedOut(row, at(70))).toBe(false);
    expect(isCallbackTimedOut(row, at(69))).toBe(false);
  });

  it("processing이 아니거나 uploaded_at이 없으면 false", () => {
    for (const status of ["uploading", "ready", "failed"] as const) {
      expect(isCallbackTimedOut({ status, uploaded_at: uploadedAt }, at(200))).toBe(false);
    }
    expect(isCallbackTimedOut({ status: "processing", uploaded_at: null }, at(200))).toBe(false);
  });
});
