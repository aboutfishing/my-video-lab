import { describe, expect, it } from "vitest";
import { formatDuration, formatRelativeTime } from "@/lib/player/format";
import { isPending, needsListPolling } from "@/lib/player/polling";
import { toStatusResponse } from "@/lib/player/status";
import type { PublicVideo } from "@/lib/videos";

describe("formatDuration", () => {
  it("m:ss로 만든다", () => {
    expect(formatDuration(0)).toBe("0:00");
    expect(formatDuration(42)).toBe("0:42");
    expect(formatDuration(130)).toBe("2:10");
    expect(formatDuration(59.6)).toBe("1:00");
    expect(formatDuration(4503)).toBe("75:03");
  });
  it("null이나 잘못된 값이면 null", () => {
    expect(formatDuration(null)).toBeNull();
    expect(formatDuration(-1)).toBeNull();
    expect(formatDuration(Number.NaN)).toBeNull();
  });
});

describe("formatRelativeTime", () => {
  const now = new Date("2026-12-21T03:00:00Z"); // KST 12/21 12:00
  const ago = (ms: number) => new Date(now.getTime() - ms).toISOString();
  const MIN = 60_000;
  const HOUR = 60 * MIN;
  const DAY = 24 * HOUR;

  it("1분 미만은 방금 (미래 시각 포함)", () => {
    expect(formatRelativeTime(ago(0), now)).toBe("방금");
    expect(formatRelativeTime(ago(59_999), now)).toBe("방금");
    expect(formatRelativeTime(ago(-5 * MIN), now)).toBe("방금");
  });
  it("1시간 미만은 N분 전", () => {
    expect(formatRelativeTime(ago(MIN), now)).toBe("1분 전");
    expect(formatRelativeTime(ago(59 * MIN + 59_000), now)).toBe("59분 전");
  });
  it("24시간 미만은 N시간 전", () => {
    expect(formatRelativeTime(ago(HOUR), now)).toBe("1시간 전");
    expect(formatRelativeTime(ago(23 * HOUR + 59 * MIN), now)).toBe("23시간 전");
  });
  it("24시간 이상이고 한국 달력으로 하루 전이면 어제", () => {
    expect(formatRelativeTime(ago(DAY), now)).toBe("어제");
    expect(formatRelativeTime(ago(DAY + 11 * HOUR), now)).toBe("어제"); // KST 12/20 01:00
  });
  it("2~7일 전은 N일 전", () => {
    expect(formatRelativeTime(ago(2 * DAY), now)).toBe("2일 전");
    expect(formatRelativeTime(ago(7 * DAY), now)).toBe("7일 전");
  });
  it("7일을 넘으면 한국 날짜", () => {
    expect(formatRelativeTime(ago(7 * DAY + 1), now)).toBe("2026.12.14");
    // UTC 12/10 16:00 = KST 12/11 01:00
    expect(formatRelativeTime("2026-12-10T16:00:00Z", now)).toBe("2026.12.11");
  });
  it("달력 날짜는 한국 시간 기준이다", () => {
    // KST 12/21 00:10 에 본 KST 12/20 23:50 (20분 전)은 N분 전
    const n = new Date("2026-12-20T15:10:00Z");
    expect(formatRelativeTime("2026-12-20T14:50:00Z", n)).toBe("20분 전");
    // 25시간 전: KST 12/21 00:10 기준 12/19 23:10 → 어제가 아니라 2일 전
    expect(formatRelativeTime("2026-12-19T14:10:00Z", n)).toBe("2일 전");
  });
  it("날짜를 못 읽으면 빈 문자열", () => {
    expect(formatRelativeTime("x", now)).toBe("");
  });
});

describe("polling", () => {
  it("processing, uploading만 대기 상태", () => {
    expect(isPending("processing")).toBe(true);
    expect(isPending("uploading")).toBe(true);
    expect(isPending("ready")).toBe(false);
    expect(isPending("failed")).toBe(false);
  });
  describe("목록 폴링", () => {
    const now = new Date("2026-12-21T12:00:00Z");
    const ago = (min: number) => new Date(now.getTime() - min * 60_000).toISOString();

    it("카드가 없거나 ready, failed뿐이면 폴링하지 않는다", () => {
      expect(needsListPolling([], now)).toBe(false);
      expect(
        needsListPolling(
          [
            { status: "ready", createdAt: ago(1) },
            { status: "failed", createdAt: ago(1) },
          ],
          now,
        ),
      ).toBe(false);
    });
    it("processing은 오래됐어도 폴링한다", () => {
      expect(needsListPolling([{ status: "processing", createdAt: ago(600) }], now)).toBe(true);
    });
    it("uploading은 1시간 이내만 폴링한다", () => {
      expect(needsListPolling([{ status: "uploading", createdAt: ago(59) }], now)).toBe(true);
      expect(needsListPolling([{ status: "uploading", createdAt: ago(60) }], now)).toBe(true);
      expect(needsListPolling([{ status: "uploading", createdAt: ago(61) }], now)).toBe(false);
    });
    it("오래된 uploading이 있어도 다른 pending이 있으면 폴링한다", () => {
      expect(
        needsListPolling(
          [
            { status: "uploading", createdAt: ago(61) },
            { status: "processing", createdAt: ago(5) },
          ],
          now,
        ),
      ).toBe(true);
    });
    it("날짜를 읽지 못한 uploading은 제외한다", () => {
      expect(needsListPolling([{ status: "uploading", createdAt: "x" }], now)).toBe(false);
    });
  });
});

describe("toStatusResponse", () => {
  const video: PublicVideo = {
    id: "66a3250e-7a59-41ce-93ea-f4609948dfaf",
    title: "제목",
    status: "ready",
    durationSec: 3,
    errorMessage: null,
    createdAt: "2026-12-16T00:00:00Z",
    playlistUrl: "https://h/a_hls/master.m3u8",
    thumbnailUrl: "https://h/a_thumbnail.jpg",
    previewUrl: "https://h/a_preview.mp4",
  };
  it("응답 필드만 담는다", () => {
    expect(toStatusResponse(video)).toEqual({
      id: video.id,
      status: "ready",
      errorMessage: null,
      playlistUrl: video.playlistUrl,
      thumbnailUrl: video.thumbnailUrl,
      previewUrl: video.previewUrl,
    });
  });
});
