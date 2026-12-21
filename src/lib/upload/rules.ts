// 업로드 검사 규칙 (upload.md 2장, 3장). 브라우저와 서버가 같이 쓰는 순수 모듈.

export const ALLOWED_EXTENSIONS = ["mp4", "mov"] as const;
export const MAX_FILE_BYTES = 1_000_000_000; // 변환 잡의 MAX_SOURCE_BYTES
export const MAX_DURATION_SEC = 181; // 3분 + 컨테이너 오차 1초
export const MAX_TITLE_LENGTH = 100;

// 파일명의 마지막 `.` 뒤를 소문자로. `.`이 없으면 빈 문자열.
export function getExtension(fileName: string): string {
  const dot = fileName.lastIndexOf(".");
  return dot < 0 ? "" : fileName.slice(dot + 1).toLowerCase();
}

export function isAllowedExtension(fileName: string): boolean {
  return (ALLOWED_EXTENSIONS as readonly string[]).includes(
    getExtension(fileName),
  );
}

export function isValidFileSize(size: unknown): size is number {
  return (
    typeof size === "number" &&
    Number.isInteger(size) &&
    size >= 1 &&
    size <= MAX_FILE_BYTES
  );
}

// `duration`이 유한한 양수면 그대로, 아니면 null (길이를 읽지 못한 것으로 본다).
export function normalizeDuration(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : null;
}

export function isDurationTooLong(durationSec: number): boolean {
  return durationSec > MAX_DURATION_SEC;
}

// 브라우저가 file.type을 비워 줄 때(.mov 등)를 위한 대체값.
export function contentTypeFor(fileName: string, fileType: string): string {
  if (fileType) return fileType;
  return getExtension(fileName) === "mov" ? "video/quicktime" : "video/mp4";
}

// 브라우저 검사: 확장자, 크기. 걸리면 안내 문구를, 통과하면 null.
export function checkFileBasics(file: {
  name: string;
  size: number;
}): string | null {
  if (!isAllowedExtension(file.name)) {
    return "mp4 또는 mov 파일만 올릴 수 있습니다.";
  }
  if (file.size < 1) {
    return "빈 파일은 올릴 수 없습니다.";
  }
  if (file.size > MAX_FILE_BYTES) {
    return "파일 크기는 1,000,000,000바이트 이하여야 합니다.";
  }
  return null;
}

export function checkDuration(durationSec: number | null): string | null {
  if (durationSec !== null && isDurationTooLong(durationSec)) {
    return "영상 길이는 3분 이하여야 합니다.";
  }
  return null;
}

// 글자 수는 문자 단위 (Array.from)
export function charLength(value: string): number {
  return Array.from(value).length;
}

// 제목 규칙: 앞뒤 공백 제거, 사용자가 넣은 제목이 100자 초과면 null(오류),
// 비면 파일명을 앞 100자까지 쓴다.
export function resolveTitle(
  rawTitle: string | undefined,
  fileName: string,
): string | null {
  const trimmed = (rawTitle ?? "").trim();
  if (trimmed) {
    return charLength(trimmed) > MAX_TITLE_LENGTH ? null : trimmed;
  }
  return Array.from(fileName).slice(0, MAX_TITLE_LENGTH).join("");
}

// objectPath(`uploads/direct/2026/12/16/{uuid}.mov`)의 파일명 UUID. 없으면 null.
const OBJECT_PATH_UUID =
  /\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.[^/.]+$/i;

export function extractVideoId(objectPath: string): string | null {
  const match = OBJECT_PATH_UUID.exec(objectPath);
  return match ? match[1].toLowerCase() : null;
}

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}
