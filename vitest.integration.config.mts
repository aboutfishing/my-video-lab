import { defineConfig } from "vitest/config";

// 통합 테스트: Route Handler를 직접 호출하고 실제 dev Supabase에 읽고 쓴다.
// 같은 DB를 쓰므로 파일 병렬 실행을 끈다. 환경변수는 setup 파일이 .env.local에서 읽는다.
export default defineConfig({
  resolve: {
    alias: [
      // `server-only`는 Next.js 번들러용 가드라 vitest에서는 빈 모듈로 바꾼다
      {
        find: /^server-only$/,
        replacement: new URL("./src/integration/empty-module.ts", import.meta.url)
          .pathname,
      },
      { find: "@", replacement: new URL("./src", import.meta.url).pathname },
    ],
  },
  test: {
    include: ["src/integration/**/*.integration.test.ts"],
    setupFiles: ["src/integration/setup.ts"],
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
