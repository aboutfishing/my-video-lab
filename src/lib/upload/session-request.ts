import {
  isAllowedExtension,
  isDurationTooLong,
  isValidFileSize,
  normalizeDuration,
  resolveTitle,
} from "@/lib/upload/rules";

// POST /api/uploads/session 요청 본문 검사 (upload.md 3장)
export type SessionInput = {
  fileName: string;
  contentType: string;
  fileSize: number;
  durationSec: number | null;
  title: string;
};

export type ParsedSession =
  | { ok: true; value: SessionInput }
  | { ok: false; message: string };

const fail = (message: string): ParsedSession => ({ ok: false, message });

export function parseSessionBody(body: unknown): ParsedSession {
  if (typeof body !== "object" || body === null) return fail("invalid body");
  const b = body as Record<string, unknown>;

  const { fileName, contentType, fileSize, durationSec, title } = b;
  if (typeof fileName !== "string" || !fileName || fileName.length > 255) {
    return fail("invalid fileName");
  }
  if (!isAllowedExtension(fileName)) {
    return fail("only mp4, mov are allowed");
  }
  if (typeof contentType !== "string" || !contentType) {
    return fail("invalid contentType");
  }
  if (!isValidFileSize(fileSize)) {
    return fail("fileSize must be an integer between 1 and 1000000000");
  }

  let duration: number | null = null;
  if (durationSec !== undefined && durationSec !== null) {
    duration = normalizeDuration(durationSec);
    if (duration === null || isDurationTooLong(duration)) {
      return fail("invalid durationSec");
    }
  }

  if (title !== undefined && title !== null && typeof title !== "string") {
    return fail("invalid title");
  }
  const resolved = resolveTitle(title ?? undefined, fileName);
  if (resolved === null) return fail("title is too long");

  return {
    ok: true,
    value: {
      fileName,
      contentType,
      fileSize,
      durationSec: duration,
      title: resolved,
    },
  };
}

// dev-api /upload-direct-session 응답 검사
export type DevApiSession = {
  uploadUrl: string;
  objectPath: string;
  url: string;
};

export function parseDevApiSession(data: unknown): DevApiSession | null {
  if (typeof data !== "object" || data === null) return null;
  const { uploadUrl, objectPath, url } = data as Record<string, unknown>;
  if (
    typeof uploadUrl !== "string" ||
    typeof objectPath !== "string" ||
    typeof url !== "string" ||
    !uploadUrl ||
    !objectPath ||
    !url
  ) {
    return null;
  }
  return { uploadUrl, objectPath, url };
}
