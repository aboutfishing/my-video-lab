import { expect, test, type Page, type TestInfo } from "@playwright/test";

// dev Supabase에 남겨 둔 ready 상태의 테스트 행 (지우거나 바꾸지 않는다)
const ID = "a6b63599-bd2a-4a52-97aa-962e21fdbdc4";
const TITLE = "변환 테스트 영상";
const BASE = "https://dev-image.aboutfishing.kr/uploads/direct/2026/12/21";
const PLAYLIST = `${BASE}/${ID}_hls/master.m3u8`;
const THUMBNAIL = `${BASE}/${ID}_thumbnail.jpg`;
const PREVIEW = `${BASE}/${ID}_preview.mp4`;

const card = (page: Page) => page.locator(`a[href="/videos/${ID}"]`);

// 재생 페이지를 열고 poster, 재생 경로, currentTime 증가, 오류 문구 없음을 확인한다.
// 재생 경로: 네이티브 HLS면 src가 m3u8 주소, hls.js면 blob: (MediaSource)
async function openAndPlay(
  page: Page,
  testInfo: TestInfo,
): Promise<"hls.js" | "native"> {
  await page.goto(`/videos/${ID}`);
  const video = page.locator("video");
  await expect(video).toHaveCount(1);
  await expect(video).toHaveAttribute("poster", THUMBNAIL);

  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentSrc || v.src))
    .not.toBe("");
  const src = await video.evaluate(
    (v: HTMLVideoElement) => v.currentSrc || v.src,
  );
  const path = src.startsWith("blob:") ? "hls.js" : "native";
  if (path === "native") expect(src).toBe(PLAYLIST);
  testInfo.annotations.push({ type: "playback-path", description: path });
  console.log(`[${testInfo.project.name}] ${testInfo.title} -> ${path}`);

  // 자동재생이 없으므로 muted로 play()를 호출한다 (attach 직후 실패할 수 있어 재시도)
  await expect
    .poll(
      async () => {
        await video.evaluate(async (v: HTMLVideoElement) => {
          v.muted = true;
          if (v.paused) await v.play().catch(() => {});
        });
        return video.evaluate((v: HTMLVideoElement) => v.currentTime);
      },
      { timeout: 30_000, intervals: [500, 1_000] },
    )
    .toBeGreaterThanOrEqual(1);

  await expect(page.getByText("재생 중 오류가 발생했습니다")).toHaveCount(0);
  await expect(page.getByText("재생할 수 없음")).toHaveCount(0);
  return path;
}

test.describe("목록 /", () => {
  test("머리글, 업로드 링크, 테스트 영상 카드", async ({ page }) => {
    await page.goto("/");
    await expect(
      page.getByRole("heading", { name: "동영상 목록" }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "+ 업로드" }).first(),
    ).toHaveAttribute("href", "/upload");

    const c = card(page);
    await expect(c).toHaveCount(1);
    await expect(c).toContainText(TITLE);

    const img = c.locator("img");
    await expect(img).toHaveAttribute("src", THUMBNAIL);
    await expect
      .poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth))
      .toBeGreaterThan(0);
  });

  test("hover 하면 미리보기가 재생되고 떼면 썸네일로 돌아간다", async ({
    page,
    hasTouch,
  }) => {
    test.skip(hasTouch, "hover 없는 기기에서는 미리보기를 재생하지 않는다");
    await page.goto("/");
    const c = card(page);
    await expect(c.locator("img")).toBeVisible();
    await expect(c.locator("video")).toHaveCount(0);

    await c.hover();
    const video = c.locator("video");
    await expect(video).toHaveAttribute("src", PREVIEW);
    await expect(video).toHaveJSProperty("muted", true);
    await expect
      .poll(
        () =>
          video.evaluate(
            (v: HTMLVideoElement) => !v.paused && v.currentTime > 0,
          ),
        { timeout: 20_000 },
      )
      .toBe(true);

    await page.mouse.move(0, 0);
    await expect(c.locator("video")).toHaveCount(0);
    await expect(c.locator("img")).toBeVisible();
  });

  test("hover 없는 기기에서는 미리보기를 재생하지 않는다", async ({
    page,
    hasTouch,
  }) => {
    test.skip(!hasTouch, "hover 있는 기기 전용 케이스는 위 테스트에서 확인");
    await page.goto("/");
    const c = card(page);
    await expect(c.locator("img")).toBeVisible();
    await c.hover();
    await page.waitForTimeout(1_000);
    await expect(c.locator("video")).toHaveCount(0);
    await expect(c.locator("img")).toBeVisible();
  });
});

test.describe("재생 /videos/[id]", () => {
  test("poster와 HLS 재생 (브라우저 기본 경로)", async ({ page }, testInfo) => {
    await openAndPlay(page, testInfo);
  });

  // 최신 Chromium은 HLS를 직접 재생해 hls.js 경로를 타지 않는다.
  // canPlayType을 막아 hls.js(MediaSource) 경로도 따로 확인한다.
  test("poster와 HLS 재생 (hls.js 경로 강제)", async ({
    page,
    browserName,
  }, testInfo) => {
    test.skip(browserName !== "chromium", "hls.js는 MediaSource가 있는 chromium에서 확인");
    await page.addInitScript(() => {
      HTMLMediaElement.prototype.canPlayType = () => "";
    });
    const path = await openAndPlay(page, testInfo);
    expect(path).toBe("hls.js");
  });

  test("없는 uuid는 404", async ({ page }) => {
    const res = await page.goto("/videos/00000000-0000-4000-8000-000000000000");
    expect(res?.status()).toBe(404);
  });
});

test.describe("상태 API", () => {
  test("GET /api/videos/[id]/status", async ({ request }) => {
    const res = await request.get(`/api/videos/${ID}/status`);
    expect(res.status()).toBe(200);
    expect(res.headers()["cache-control"]).toContain("no-store");

    const body = await res.json();
    expect(body).toMatchObject({
      id: ID,
      status: "ready",
      playlistUrl: PLAYLIST,
      thumbnailUrl: THUMBNAIL,
      previewUrl: PREVIEW,
    });
    for (const key of [
      "original_path",
      "original_url",
      "originalPath",
      "originalUrl",
    ]) {
      expect(body).not.toHaveProperty(key);
    }
  });
});
