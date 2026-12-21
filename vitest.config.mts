import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": new URL("./src", import.meta.url).pathname } },
  test: {
    include: ["src/**/*.test.ts"],
    // 실제 dev Supabase를 쓰는 통합 테스트는 `pnpm test:integration`으로만 돌린다
    exclude: [...configDefaults.exclude, "src/integration/**"],
  },
});
