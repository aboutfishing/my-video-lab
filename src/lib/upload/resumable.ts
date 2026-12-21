import {
  RETRY_DELAYS_MS,
  classifyResponse,
  nextChunk,
  type ChunkRange,
  type TransportResult,
} from "@/lib/upload/chunks";

// 조각 업로드 루프 (upload.md 4장). 전송은 deps로 주입받아 단위 테스트할 수 있다.
export type UploadDeps = {
  // chunk 바이트를 PUT. onBytes는 이 조각 안에서 보낸 바이트 수.
  putChunk(
    chunk: ChunkRange,
    onBytes: (sentInChunk: number) => void,
  ): Promise<TransportResult>;
  // `Content-Range: bytes */total` 빈 PUT
  queryStatus(): Promise<TransportResult>;
  sleep(ms: number): Promise<void>;
  // 지금까지 올린 바이트
  onProgress(uploaded: number): void;
};

export type UploadOutcome = { ok: true } | { ok: false; message: string };

const MAX_RETRIES = RETRY_DELAYS_MS.length;

// resume이 true면 시작할 때 먼저 받은 범위를 확인한다 (실패 후 "이어 올리기").
export async function runResumableUpload(
  total: number,
  deps: UploadDeps,
  options: { resume?: boolean } = {},
): Promise<UploadOutcome> {
  let retries = 0; // 연속 실패 중 쓴 상태 확인 횟수. 조각이 성공하면 0으로
  let stalls = 0; // 308인데 위치가 앞으로 가지 못한 횟수
  let offset = 0;

  type Next = ReturnType<typeof classifyResponse>;
  let step: Next = options.resume
    ? classifyResponse(await deps.queryStatus())
    : { kind: "resume", offset: 0 };

  for (;;) {
    if (step.kind === "retry") {
      // 1초, 2초, 4초 간격으로 최대 3번 상태 확인
      for (;;) {
        if (retries >= MAX_RETRIES) {
          return { ok: false, message: "네트워크 오류가 계속되어 업로드에 실패했습니다." };
        }
        await deps.sleep(RETRY_DELAYS_MS[retries]);
        retries += 1;
        step = classifyResponse(await deps.queryStatus());
        if (step.kind !== "retry") break;
      }
    }

    if (step.kind === "done") {
      deps.onProgress(total);
      return { ok: true };
    }
    if (step.kind === "fatal") {
      return { ok: false, message: `업로드할 수 없습니다 (응답 ${step.status}).` };
    }
    if (step.kind !== "resume") continue;

    offset = step.offset;
    deps.onProgress(offset);

    const chunk = nextChunk(offset, total);
    if (!chunk) {
      // 모두 보냈다고 하는데 200/201이 아님: 상태를 한 번 더 확인한다
      step = { kind: "retry" };
      continue;
    }
    const result = await deps.putChunk(chunk, (sent) =>
      deps.onProgress(Math.min(chunk.start + sent, total)),
    );
    step = classifyResponse(result);
    if (step.kind === "done" || step.kind === "resume") retries = 0;
    if (step.kind === "resume") {
      // 조각을 보냈는데 308의 위치가 앞으로 가지 않으면 같은 조각을 무한히 다시 올리게 된다
      stalls = step.offset <= chunk.start ? stalls + 1 : 0;
      if (stalls > MAX_RETRIES) {
        return { ok: false, message: "업로드가 진행되지 않아 실패했습니다." };
      }
    }
  }
}
