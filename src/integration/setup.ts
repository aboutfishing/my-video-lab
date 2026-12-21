import nextEnv from "@next/env";
import { vi } from "vitest";

// Next.js와 같은 방식으로 .env.local을 읽는다. vitest는 NODE_ENV=test라 @next/env가
// .env.local을 건너뛰므로, 읽는 동안만 development로 바꿨다가 되돌린다. 값은 출력하지 않는다.
const { loadEnvConfig } = nextEnv;
const nodeEnv = process.env.NODE_ENV;
(process.env as Record<string, string | undefined>).NODE_ENV = "development";
loadEnvConfig(process.cwd(), true);
(process.env as Record<string, string | undefined>).NODE_ENV = nodeEnv;

// dev-api는 절대 호출하지 않는다. 테스트마다 응답을 정한다 (helpers.ts의 afFetchMock).
vi.mock("@/lib/af-api", () => ({ afFetch: vi.fn() }));
