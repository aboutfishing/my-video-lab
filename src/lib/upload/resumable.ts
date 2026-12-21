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

// 실패: resumable이 true면 같은 세션으로 이어 올릴 수 있다 (네트워크 오류, 5xx 재시도 소진).
// false면 세션을 버리고 처음부터 다시 올려야 한다 (그 밖의 4xx, 위치가 앞으로 가지 않음).
// aborted는 signal로 중단된 경우로, 사용자에게 보여줄 내용이 없다.
export type UploadOutcome =
  | { ok: true }
  | { ok: false; aborted: true }
  | { ok: false; aborted?: false; message: string; resumable: boolean };

const MAX_RETRIES = RETRY_DELAYS_MS.length;

// resume이 true면 시작할 때 먼저 받은 범위를 확인한다 (실패 후 "이어 올리기").
export async function runResumableUpload(
  total: number,
  deps: UploadDeps,
  options: { resume?: boolean; signal?: AbortSignal } = {},
): Promise<UploadOutcome> {
  const { signal } = options;
  const aborted = (): UploadOutcome => ({ ok: false, aborted: true });
  // 연속 실패 중 쓴 상태 확인 횟수. 조각이 성공하거나 상태 확인으로 위치가 앞으로 가면 0으로
  let retries = 0;
  let stalls = 0; // 308인데 위치가 앞으로 가지 못한 횟수
  let offset = 0;

  type Next = ReturnType<typeof classifyResponse>;
  let step: Next = { kind: "resume", offset: 0 };
  if (options.resume) {
    step = classifyResponse(await deps.queryStatus());
    if (signal?.aborted) return aborted();
  }

  for (;;) {
    if (step.kind === "retry") {
      // 1초, 2초, 4초 간격으로 최대 3번 상태 확인
      for (;;) {
        if (retries >= MAX_RETRIES) {
          return {
            ok: false,
            message: "네트워크 오류가 계속되어 업로드에 실패했습니다.",
            resumable: true,
          };
        }
        await deps.sleep(RETRY_DELAYS_MS[retries]);
        if (signal?.aborted) return aborted();
        retries += 1;
        step = classifyResponse(await deps.queryStatus());
        if (signal?.aborted) return aborted();
        // 조각 응답만 잃었고 실제로는 저장돼 위치가 앞으로 갔다면 업로드는 진행 중이다.
        // 위치가 그대로이거나 줄면 계속 센다 (PUT은 실패하고 상태 확인만 되는 경우의 무한 반복 방지)
        if (step.kind === "resume" && step.offset > offset) retries = 0;
        if (step.kind !== "retry") break;
      }
    }

    if (step.kind === "done") {
      deps.onProgress(total);
      return { ok: true };
    }
    if (step.kind === "fatal") {
      return {
        ok: false,
        message: `업로드할 수 없습니다 (응답 ${step.status}).`,
        resumable: false,
      };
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
    if (signal?.aborted) return aborted();
    step = classifyResponse(result);
    if (step.kind === "done" || step.kind === "resume") retries = 0;
    if (step.kind === "resume") {
      // 조각을 보냈는데 308의 위치가 앞으로 가지 않으면 같은 조각을 무한히 다시 올리게 된다
      stalls = step.offset <= chunk.start ? stalls + 1 : 0;
      if (stalls > MAX_RETRIES) {
        return {
          ok: false,
          message: "업로드가 진행되지 않아 실패했습니다.",
          resumable: false,
        };
      }
    }
  }
}
