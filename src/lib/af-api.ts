import "server-only";
import { requireEnv } from "@/lib/env";

// dev-api(aboutfishing-api) 호출. base URL과 X-AF-API-KEY 헤더만 붙인다.
// path 예: "/upload-direct-session". 나머지 헤더(Content-Type, Origin 등)와 body는 호출하는 쪽이 넣는다.
export async function afFetch(
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  const baseUrl = requireEnv("AF_API_BASE_URL").replace(/\/+$/, "");
  const headers = new Headers(init.headers);
  headers.set("X-AF-API-KEY", requireEnv("AF_API_KEY"));
  return fetch(`${baseUrl}${path}`, { ...init, headers, cache: "no-store" });
}
