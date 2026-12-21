// 조각 계산과 GCS resumable 응답 해석 (upload.md 4장). 순수 함수.

export const CHUNK_SIZE = 8 * 1024 * 1024; // 8 MB (256 KB의 배수)
export const RETRY_DELAYS_MS = [1000, 2000, 4000] as const;

export type ChunkRange = {
  start: number;
  // 마지막 바이트 위치 (포함)
  end: number;
};

// offset부터 올릴 다음 조각. 더 올릴 게 없으면 null.
export function nextChunk(
  offset: number,
  total: number,
  chunkSize: number = CHUNK_SIZE,
): ChunkRange | null {
  if (offset < 0 || offset >= total) return null;
  return { start: offset, end: Math.min(offset + chunkSize, total) - 1 };
}

export function contentRangeHeader(chunk: ChunkRange, total: number): string {
  return `bytes ${chunk.start}-${chunk.end}/${total}`;
}

export function statusCheckRangeHeader(total: number): string {
  return `bytes */${total}`;
}

// 308 응답의 `Range: bytes=0-{n}`에서 다음 시작 위치(n + 1). 헤더가 없거나 해석할 수 없으면 0.
export function nextOffsetFromRange(range: string | null): number {
  if (!range) return 0;
  const match = /^bytes=0-(\d+)$/.exec(range.trim());
  return match ? Number(match[1]) + 1 : 0;
}

// 서버(GCS) 응답. 네트워크 오류는 kind: "network".
export type TransportResult =
  | { kind: "network" }
  | { kind: "response"; status: number; range: string | null };

export type Step =
  | { kind: "done" }
  | { kind: "resume"; offset: number }
  | { kind: "retry" }
  | { kind: "fatal"; status: number };

// 조각 PUT과 상태 확인(빈 PUT)의 응답 처리는 같은 표를 쓴다 (upload.md 4장).
// 200/201 완료, 308 이어 올리기(Range 없으면 0부터), 네트워크 오류/5xx 재시도, 그 밖의 4xx 실패.
export function classifyResponse(result: TransportResult): Step {
  if (result.kind === "network") return { kind: "retry" };
  const { status, range } = result;
  if (status === 200 || status === 201) return { kind: "done" };
  if (status === 308) return { kind: "resume", offset: nextOffsetFromRange(range) };
  if (status >= 500) return { kind: "retry" };
  return { kind: "fatal", status };
}
