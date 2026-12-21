import { describe, expect, it } from "vitest";
import {
  callCallback,
  callStatus,
  createProcessingVideo,
  getRow,
  hasIntegrationEnv,
  minutesAgo,
  setupIntegrationTest,
  successBody,
  updateRow,
} from "./helpers";

describe.skipIf(!hasIntegrationEnv)("7. 70분 시간 초과", () => {
  setupIntegrationTest();

  it("71분이 지난 processing은 상태 조회 시 failed/callback timeout이 된다", async () => {
    const { id } = await createProcessingVideo();
    await updateRow(id, { uploaded_at: minutesAgo(71) });

    const status = await callStatus(id);
    expect(status.status).toBe(200);
    expect(status.json).toMatchObject({
      id,
      status: "failed",
      errorMessage: "callback timeout",
      playlistUrl: null,
      thumbnailUrl: null,
      previewUrl: null,
    });
    expect(await getRow(id)).toMatchObject({
      status: "failed",
      error_message: "callback timeout",
    });
  });

  it("69분이 지난 processing은 그대로다", async () => {
    const { id } = await createProcessingVideo();
    await updateRow(id, { uploaded_at: minutesAgo(69) });

    const status = await callStatus(id);
    expect(status.json).toMatchObject({ id, status: "processing", errorMessage: null });
    expect((await getRow(id)).status).toBe("processing");
  });

  it("시간 초과로 failed가 된 뒤 성공 callback이 오면 ready로 복구된다", async () => {
    const { obj, id } = await createProcessingVideo();
    await updateRow(id, { uploaded_at: minutesAgo(71) });
    expect((await callStatus(id)).json.status).toBe("failed");

    const body = successBody(obj);
    const cb = await callCallback(body);
    expect(cb.json).toEqual({ ok: true });

    expect(await getRow(id)).toMatchObject({
      status: "ready",
      error_message: null,
      playlist_url: body.playback,
      thumbnail_url: body.thumbnail,
      preview_url: body.preview,
    });
    expect((await callStatus(id)).json).toMatchObject({
      status: "ready",
      playlistUrl: body.playback,
    });
  });
});
