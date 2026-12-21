// 변환 callback 처리의 순수 로직 (overview 5장). Supabase 호출은 route.ts에 있다.

export type CallbackPayload =
  | {
      source: string;
      status: "success";
      playback: string;
      thumbnail: string;
      preview: string;
      error: null;
    }
  | {
      source: string;
      status: "failed";
      playback: null;
      thumbnail: null;
      preview: null;
      error: string;
    };

export type ParseResult =
  | { ok: true; payload: CallbackPayload }
  | { ok: false; message: string };

// 수신 처리 1단계: 여섯 필드 검증
export function parseCallbackBody(body: unknown): ParseResult {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return { ok: false, message: "body must be a JSON object" };
  }
  const b = body as Record<string, unknown>;
  if (typeof b.source !== "string") {
    return { ok: false, message: "source must be a string" };
  }

  if (b.status === "success") {
    if (
      typeof b.playback !== "string" ||
      typeof b.thumbnail !== "string" ||
      typeof b.preview !== "string"
    ) {
      return {
        ok: false,
        message: "playback, thumbnail, preview must be strings on success",
      };
    }
    if (b.error !== null) {
      return { ok: false, message: "error must be null on success" };
    }
    return {
      ok: true,
      payload: {
        source: b.source,
        status: "success",
        playback: b.playback,
        thumbnail: b.thumbnail,
        preview: b.preview,
        error: null,
      },
    };
  }

  if (b.status === "failed") {
    if (b.playback !== null || b.thumbnail !== null || b.preview !== null) {
      return {
        ok: false,
        message: "playback, thumbnail, preview must be null on failure",
      };
    }
    if (typeof b.error !== "string") {
      return { ok: false, message: "error must be a string on failure" };
    }
    return {
      ok: true,
      payload: {
        source: b.source,
        status: "failed",
        playback: null,
        thumbnail: null,
        preview: null,
        error: b.error,
      },
    };
  }

  return { ok: false, message: 'status must be "success" or "failed"' };
}

// source에서 마지막 `/`까지 (원본 디렉토리 주소)
export function originalDirectory(source: string): string {
  return source.slice(0, source.lastIndexOf("/") + 1);
}

// 수신 처리 3단계: 성공이면 세 주소가 원본 디렉토리 주소로 시작해야 한다. 실패 payload는 검사 대상이 없다.
export function resultUrlsInOriginalDirectory(payload: CallbackPayload): boolean {
  if (payload.status !== "success") return true;
  const dir = originalDirectory(payload.source);
  if (dir === "") return false;
  return [payload.playback, payload.thumbnail, payload.preview].every((url) =>
    url.startsWith(dir),
  );
}

// 수신 처리 5단계: UPDATE에 쓸 값
export function buildCallbackUpdate(payload: CallbackPayload, now: Date) {
  const finished_at = now.toISOString();
  if (payload.status === "success") {
    return {
      status: "ready" as const,
      playlist_url: payload.playback,
      thumbnail_url: payload.thumbnail,
      preview_url: payload.preview,
      error_message: null,
      finished_at,
    };
  }
  return {
    status: "failed" as const,
    playlist_url: null,
    thumbnail_url: null,
    preview_url: null,
    error_message: payload.error,
    finished_at,
  };
}
