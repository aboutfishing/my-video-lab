// UUID 형식인지 (DB 조회 전에 잘못된 id를 거른다). 서버·브라우저 어디서나 쓴다.
const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}
