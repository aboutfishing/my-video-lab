// complete 호출 결과별 처리 (upload.md 2장). status는 /api/uploads/complete의 HTTP 상태.
export type CompleteOutcome =
  | "ok" // 성공 -> 재생 페이지로
  | "rejected" // 400: 형식·크기 검사 실패, 다른 파일을 고르게 한다
  | "incomplete" // 409가 2번 연속: 업로드 미완료
  | "unavailable"; // 502 등 그 밖의 오류

export const COMPLETE_RETRY_DELAY_MS = 2000;

export async function completeWithRetry(
  post: () => Promise<number>,
  sleep: (ms: number) => Promise<void>,
): Promise<CompleteOutcome> {
  let status = await safePost(post);
  if (status === 409) {
    await sleep(COMPLETE_RETRY_DELAY_MS);
    status = await safePost(post);
  }
  if (status === 200) return "ok";
  if (status === 400) return "rejected";
  if (status === 409) return "incomplete";
  return "unavailable";
}

async function safePost(post: () => Promise<number>): Promise<number> {
  try {
    return await post();
  } catch {
    return 0; // 네트워크 오류
  }
}
