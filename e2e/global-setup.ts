import { loadEnvConfig } from "@next/env";
import { createClient } from "@supabase/supabase-js";
import { TEST_VIDEO_ID } from "./test-video";

// 목록은 created_at desc 최신 50개만 보여 주므로, 실행 전에 테스트 행의 생성 시각을
// 지금으로 갱신해 항상 목록 맨 위에 오게 한다. created_at 외의 컬럼은 건드리지 않는다.
export default async function globalSetup() {
  // Playwright는 NODE_ENV를 test로 두어 @next/env가 .env.local을 건너뛴다.
  // 읽는 동안만 development로 바꿨다가 되돌린다. 값은 출력하지 않는다.
  const nodeEnv = process.env.NODE_ENV;
  (process.env as Record<string, string | undefined>).NODE_ENV = "development";
  loadEnvConfig(process.cwd(), true);
  (process.env as Record<string, string | undefined>).NODE_ENV = nodeEnv;

  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) {
    throw new Error("E2E: .env.local에 SUPABASE_URL, SUPABASE_SECRET_KEY가 필요합니다.");
  }

  const { data, error } = await createClient(url, key)
    .from("videos")
    .update({ created_at: new Date().toISOString() })
    .eq("id", TEST_VIDEO_ID)
    .select("id");
  if (error) {
    throw new Error(`E2E: 테스트 행 created_at 갱신 실패: ${error.message}`);
  }
  if (!data?.length) {
    throw new Error(`E2E: 테스트 행 ${TEST_VIDEO_ID}가 dev Supabase에 없습니다.`);
  }
}
