import "server-only";

// 환경변수는 요청 시점에 읽는다 (빌드 때 값이 없어도 실패하지 않게).
export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`환경변수 ${name}이(가) 없습니다`);
  }
  return value;
}
