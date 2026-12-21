import { describe, expect, it } from "vitest";
import {
  CHUNK_SIZE,
  classifyResponse,
  contentRangeHeader,
  nextChunk,
  nextOffsetFromRange,
  statusCheckRangeHeader,
  type TransportResult,
} from "@/lib/upload/chunks";
import {
  checkDuration,
  checkFileBasics,
  contentTypeFor,
  extractVideoId,
  getExtension,
  isAllowedExtension,
  isValidFileSize,
  normalizeDuration,
  resolveTitle,
} from "@/lib/upload/rules";
import {
  parseDevApiSession,
  parseSessionBody,
} from "@/lib/upload/session-request";
import { completeWithRetry } from "@/lib/upload/complete-flow";
import { runResumableUpload, type UploadDeps } from "@/lib/upload/resumable";
import { formatBytes } from "@/lib/upload/format";

const ID = "66a3250e-7a59-41ce-93ea-f4609948dfaf";

describe("확장자와 크기", () => {
  it("확장자는 마지막 . 뒤를 소문자로 본다", () => {
    expect(getExtension("a.b.MP4")).toBe("mp4");
    expect(getExtension("noext")).toBe("");
    expect(isAllowedExtension("clip.MOV")).toBe(true);
    expect(isAllowedExtension("clip.m4v")).toBe(false);
    expect(isAllowedExtension("mp4")).toBe(false);
  });

  it("크기 경계", () => {
    expect(isValidFileSize(0)).toBe(false);
    expect(isValidFileSize(1)).toBe(true);
    expect(isValidFileSize(1_000_000_000)).toBe(true);
    expect(isValidFileSize(1_000_000_001)).toBe(false);
    expect(isValidFileSize(1.5)).toBe(false);
    expect(isValidFileSize("10")).toBe(false);
  });

  it("브라우저 검사 안내", () => {
    expect(checkFileBasics({ name: "a.mp4", size: 10 })).toBeNull();
    expect(checkFileBasics({ name: "a.avi", size: 10 })).not.toBeNull();
    expect(checkFileBasics({ name: "a.mp4", size: 0 })).not.toBeNull();
    expect(checkFileBasics({ name: "a.mp4", size: 1_000_000_001 })).not.toBeNull();
  });

  it("content type 대체값", () => {
    expect(contentTypeFor("a.mov", "")).toBe("video/quicktime");
    expect(contentTypeFor("a.mp4", "")).toBe("video/mp4");
    expect(contentTypeFor("a.mp4", "video/mp4")).toBe("video/mp4");
  });
});

describe("길이", () => {
  it("유한한 양수가 아니면 null", () => {
    expect(normalizeDuration(12.5)).toBe(12.5);
    for (const v of [0, -1, NaN, Infinity, "3", null, undefined]) {
      expect(normalizeDuration(v)).toBeNull();
    }
  });

  it("181초 초과만 막는다", () => {
    expect(checkDuration(null)).toBeNull();
    expect(checkDuration(181)).toBeNull();
    expect(checkDuration(181.01)).not.toBeNull();
  });
});

describe("제목", () => {
  it("공백을 지우고, 비면 파일명을 쓴다", () => {
    expect(resolveTitle("  안녕  ", "a.mp4")).toBe("안녕");
    expect(resolveTitle("   ", "a.mp4")).toBe("a.mp4");
    expect(resolveTitle(undefined, "a.mp4")).toBe("a.mp4");
  });

  it("사용자 제목이 100자를 넘으면 오류, 파일명은 100자로 자른다", () => {
    expect(resolveTitle("가".repeat(100), "a.mp4")).toBe("가".repeat(100));
    expect(resolveTitle("가".repeat(101), "a.mp4")).toBeNull();
    const longName = "나".repeat(150) + ".mp4";
    expect(resolveTitle("", longName)).toBe("나".repeat(100));
  });

  it("글자 수는 문자 단위로 센다 (이모지 하나는 1자)", () => {
    expect(resolveTitle("😀".repeat(100), "a.mp4")).toBe("😀".repeat(100));
    expect(resolveTitle("😀".repeat(101), "a.mp4")).toBeNull();
    const cut = resolveTitle("", "😀".repeat(120) + ".mp4");
    expect(Array.from(cut ?? "").length).toBe(100);
  });
});

describe("objectPath", () => {
  it("파일명의 UUID를 꺼낸다", () => {
    expect(extractVideoId(`uploads/direct/2026/12/16/${ID}.mov`)).toBe(ID);
    expect(
      extractVideoId(`uploads/direct/2026/12/16/${ID.toUpperCase()}.MP4`),
    ).toBe(ID);
  });

  it("UUID가 아니면 null", () => {
    expect(extractVideoId("uploads/direct/2026/12/16/abc.mp4")).toBeNull();
    expect(extractVideoId(`uploads/direct/${ID}`)).toBeNull();
    expect(extractVideoId("")).toBeNull();
  });
});

describe("세션 요청 본문", () => {
  const ok = { fileName: "a.mp4", contentType: "video/mp4", fileSize: 10 };

  it("정상 요청", () => {
    const r = parseSessionBody({ ...ok, durationSec: 12.5, title: " 제목 " });
    expect(r).toEqual({
      ok: true,
      value: { ...ok, durationSec: 12.5, title: "제목" },
    });
  });

  it("durationSec가 없으면 null, title이 없으면 파일명", () => {
    const r = parseSessionBody(ok);
    expect(r.ok && r.value.durationSec).toBeNull();
    expect(r.ok && r.value.title).toBe("a.mp4");
  });

  it.each([
    ["확장자", { ...ok, fileName: "a.avi" }],
    ["크기 0", { ...ok, fileSize: 0 }],
    ["크기 초과", { ...ok, fileSize: 1_000_000_001 }],
    ["크기 소수", { ...ok, fileSize: 1.5 }],
    ["길이 0", { ...ok, durationSec: 0 }],
    ["길이 181 초과", { ...ok, durationSec: 182 }],
    ["길이 문자열", { ...ok, durationSec: "5" }],
    ["제목 101자", { ...ok, title: "가".repeat(101) }],
    ["제목 숫자", { ...ok, title: 1 }],
    ["contentType 없음", { ...ok, contentType: "" }],
  ])("400: %s", (_name, body) => {
    expect(parseSessionBody(body).ok).toBe(false);
  });

  it("본문이 객체가 아니면 실패", () => {
    expect(parseSessionBody(null).ok).toBe(false);
    expect(parseSessionBody("x").ok).toBe(false);
  });

  it("dev-api 응답 검사", () => {
    const data = { uploadUrl: "https://u", objectPath: "p", url: "https://x" };
    expect(parseDevApiSession(data)).toEqual(data);
    expect(parseDevApiSession({ ...data, url: undefined })).toBeNull();
    expect(parseDevApiSession(null)).toBeNull();
  });
});

describe("조각 계산", () => {
  it("8 MB는 256 KB의 배수", () => {
    expect(CHUNK_SIZE % (256 * 1024)).toBe(0);
  });

  it("end는 마지막 바이트 위치(포함)", () => {
    expect(nextChunk(0, 100, 40)).toEqual({ start: 0, end: 39 });
    expect(nextChunk(80, 100, 40)).toEqual({ start: 80, end: 99 });
    expect(nextChunk(100, 100, 40)).toBeNull();
    expect(nextChunk(0, 10)).toEqual({ start: 0, end: 9 });
  });

  it("헤더 문자열", () => {
    expect(contentRangeHeader({ start: 0, end: 39 }, 100)).toBe("bytes 0-39/100");
    expect(statusCheckRangeHeader(100)).toBe("bytes */100");
  });

  it("Range 헤더 해석: n + 1, 없으면 0", () => {
    expect(nextOffsetFromRange("bytes=0-8388607")).toBe(8388608);
    expect(nextOffsetFromRange(null)).toBe(0);
    expect(nextOffsetFromRange("garbage")).toBe(0);
  });
});

describe("응답 분류", () => {
  const res = (status: number, range: string | null = null): TransportResult => ({
    kind: "response",
    status,
    range,
  });

  it("상태 확인 응답표", () => {
    expect(classifyResponse(res(200))).toEqual({ kind: "done" });
    expect(classifyResponse(res(201))).toEqual({ kind: "done" });
    expect(classifyResponse(res(308, "bytes=0-9"))).toEqual({ kind: "resume", offset: 10 });
    expect(classifyResponse(res(308))).toEqual({ kind: "resume", offset: 0 });
    expect(classifyResponse(res(503))).toEqual({ kind: "retry" });
    expect(classifyResponse({ kind: "network" })).toEqual({ kind: "retry" });
    expect(classifyResponse(res(404))).toEqual({ kind: "fatal", status: 404 });
    expect(classifyResponse(res(400))).toEqual({ kind: "fatal", status: 400 });
  });
});

describe("조각 업로드 루프", () => {
  const res = (status: number, range: string | null = null): TransportResult => ({
    kind: "response",
    status,
    range,
  });
  const NET: TransportResult = { kind: "network" };

  function makeDeps(puts: TransportResult[], queries: TransportResult[]) {
    const sleeps: number[] = [];
    const sent: [number, number][] = [];
    const progress: number[] = [];
    const deps: UploadDeps = {
      putChunk: async (chunk) => {
        sent.push([chunk.start, chunk.end]);
        const next = puts.shift();
        if (!next) throw new Error("예상 밖의 putChunk");
        return next;
      },
      queryStatus: async () => {
        const next = queries.shift();
        if (!next) throw new Error("예상 밖의 queryStatus");
        return next;
      },
      sleep: async (ms) => {
        sleeps.push(ms);
      },
      onProgress: (n) => progress.push(n),
    };
    return { deps, sleeps, sent, progress };
  }

  // 조각 크기는 8 MB 고정이라 테스트는 8 MB 단위로 만든다
  const MB8 = CHUNK_SIZE;

  it("조각마다 308을 받고 마지막은 200으로 끝난다", async () => {
    const t = makeDeps(
      [res(308, `bytes=0-${MB8 - 1}`), res(200)],
      [],
    );
    const out = await runResumableUpload(MB8 + 5, t.deps);
    expect(out).toEqual({ ok: true });
    expect(t.sent).toEqual([
      [0, MB8 - 1],
      [MB8, MB8 + 4],
    ]);
    expect(t.progress.at(-1)).toBe(MB8 + 5);
  });

  it("네트워크 오류면 1초 뒤 상태를 확인하고 받은 위치부터 이어 올린다", async () => {
    const t = makeDeps([NET, res(200)], [res(308, "bytes=0-99")]);
    const out = await runResumableUpload(MB8, t.deps);
    expect(out).toEqual({ ok: true });
    expect(t.sleeps).toEqual([1000]);
    expect(t.sent).toEqual([
      [0, MB8 - 1],
      [100, MB8 - 1],
    ]);
  });

  it("상태 확인이 200이면 마지막 조각 응답만 잃은 것이므로 완료", async () => {
    const t = makeDeps([NET], [res(200)]);
    expect(await runResumableUpload(10, t.deps)).toEqual({ ok: true });
  });

  it("상태 확인 308에 Range가 없으면 0부터 다시", async () => {
    const t = makeDeps([res(503), res(200)], [res(308)]);
    await runResumableUpload(10, t.deps);
    expect(t.sent).toEqual([
      [0, 9],
      [0, 9],
    ]);
  });

  it("상태 확인이 3번 모두 실패하면 1, 2, 4초 대기 후 실패", async () => {
    const t = makeDeps([NET], [NET, res(502), NET]);
    const out = await runResumableUpload(10, t.deps);
    expect(out).toMatchObject({ ok: false, resumable: true });
    expect(t.sleeps).toEqual([1000, 2000, 4000]);
  });

  it("상태 확인이 그 밖의 4xx면 바로 실패", async () => {
    const t = makeDeps([NET], [res(404)]);
    const out = await runResumableUpload(10, t.deps);
    expect(out).toMatchObject({ ok: false, resumable: false });
    expect(t.sleeps).toEqual([1000]);
  });

  it("조각 PUT 응답이 계속 유실돼도 상태 확인으로 위치가 앞으로 가면 끝까지 성공한다", async () => {
    const t = makeDeps(
      [NET, NET, NET, NET, NET, res(200)],
      [
        res(308, "bytes=0-0"),
        res(308, "bytes=0-1"),
        res(308, "bytes=0-2"),
        res(308, "bytes=0-3"),
        res(308, "bytes=0-4"),
      ],
    );
    expect(await runResumableUpload(10, t.deps)).toEqual({ ok: true });
    expect(t.sent.map(([start]) => start)).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it("조각 PUT이 계속 실패하고 상태 확인이 같은 위치만 주면 결국 실패한다", async () => {
    const puts = Array.from({ length: 10 }, () => NET);
    const queries = Array.from({ length: 10 }, () => res(308, "bytes=0-99"));
    const t = makeDeps(puts, queries);
    const out = await runResumableUpload(10_000, t.deps);
    expect(out).toMatchObject({ ok: false, resumable: true });
    // 첫 PUT 뒤 100 바이트로 한 번 앞으로 간 다음부터는 횟수가 쌓여 3번에 멈춘다
    expect(t.sent.length).toBeLessThan(10);
  });

  it("조각 PUT이 4xx면 실패", async () => {
    const t = makeDeps([res(400)], []);
    expect(await runResumableUpload(10, t.deps)).toMatchObject({
      ok: false,
      resumable: false,
    });
  });

  it("resume의 첫 상태 확인이 4xx면 이어 올릴 수 없다", async () => {
    const t = makeDeps([], [res(410)]);
    const out = await runResumableUpload(10, t.deps, { resume: true });
    expect(out).toMatchObject({ ok: false, resumable: false });
  });

  it("조각 뒤 5xx가 계속되면 이어 올릴 수 있다", async () => {
    const t = makeDeps([res(503)], [res(503), res(503), res(503)]);
    const out = await runResumableUpload(10, t.deps);
    expect(out).toMatchObject({ ok: false, resumable: true });
  });

  it("signal이 abort되면 다음 요청 없이 aborted로 끝난다", async () => {
    const ctrl = new AbortController();
    const t = makeDeps([NET], []);
    const deps: UploadDeps = {
      ...t.deps,
      sleep: async (ms) => {
        await t.deps.sleep(ms);
        ctrl.abort(); // 대기 중 화면을 떠났다
      },
    };
    const out = await runResumableUpload(10, deps, { signal: ctrl.signal });
    expect(out).toEqual({ ok: false, aborted: true });
    expect(t.sent).toHaveLength(1);
  });

  it("조각 성공 뒤에는 재시도 횟수가 다시 3번", async () => {
    const t = makeDeps(
      [NET, res(308, "bytes=0-99"), NET, res(200)],
      [res(308, "bytes=0-9"), NET, res(308, "bytes=0-199")],
    );
    // total 이 작아 nextChunk가 offset 100, 200을 주는지만 본다
    const out = await runResumableUpload(300, t.deps);
    expect(out).toEqual({ ok: true });
  });

  it("308이 앞으로 가지 않으면 무한 반복하지 않고 실패", async () => {
    const t = makeDeps([res(308), res(308), res(308), res(308)], []);
    const out = await runResumableUpload(10, t.deps);
    expect(out).toMatchObject({ ok: false, resumable: false });
  });

  it("resume이면 시작할 때 받은 범위부터 확인한다", async () => {
    const t = makeDeps([res(200)], [res(308, "bytes=0-4")]);
    const out = await runResumableUpload(10, t.deps, { resume: true });
    expect(out).toEqual({ ok: true });
    expect(t.sent).toEqual([[5, 9]]);
    expect(t.sleeps).toEqual([]);
  });
});

describe("complete 결과 처리", () => {
  const sleeps: number[] = [];
  const sleep = async (ms: number) => {
    sleeps.push(ms);
  };
  const seq = (...codes: (number | Error)[]) => {
    const rest = [...codes];
    return async () => {
      const next = rest.shift();
      if (next instanceof Error) throw next;
      return next ?? 500;
    };
  };

  it("200 성공", async () => {
    expect(await completeWithRetry(seq(200), sleep)).toBe("ok");
  });
  it("400은 rejected", async () => {
    expect(await completeWithRetry(seq(400), sleep)).toBe("rejected");
  });
  it("409면 2초 뒤 한 번 더", async () => {
    sleeps.length = 0;
    expect(await completeWithRetry(seq(409, 200), sleep)).toBe("ok");
    expect(sleeps).toEqual([2000]);
  });
  it("409가 두 번이면 incomplete", async () => {
    expect(await completeWithRetry(seq(409, 409), sleep)).toBe("incomplete");
  });
  it("502와 네트워크 오류는 unavailable", async () => {
    expect(await completeWithRetry(seq(502), sleep)).toBe("unavailable");
    expect(await completeWithRetry(seq(new Error("x")), sleep)).toBe("unavailable");
  });
});

describe("formatBytes", () => {
  it("단위를 붙인다", () => {
    expect(formatBytes(500)).toBe("500 B");
    expect(formatBytes(1536)).toBe("1.5 KB");
    expect(formatBytes(8 * 1024 * 1024)).toBe("8.0 MB");
  });
});
