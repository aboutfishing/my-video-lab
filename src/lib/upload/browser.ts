// 브라우저 전용 도우미: 영상 길이 읽기, XMLHttpRequest 전송. 서버에서 import하지 않는다.
import {
  contentRangeHeader,
  statusCheckRangeHeader,
  type ChunkRange,
  type TransportResult,
} from "@/lib/upload/chunks";
import { normalizeDuration } from "@/lib/upload/rules";

export const DURATION_TIMEOUT_MS = 5000;

// 영상 길이(초). 5초 안에 읽지 못하거나 유한한 양수가 아니면 null (막지 않고 올린다).
export function readVideoDuration(
  file: File,
  timeoutMs: number = DURATION_TIMEOUT_MS,
): Promise<number | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    let finished = false;

    const finish = (value: number | null) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      video.removeAttribute("src");
      video.load();
      URL.revokeObjectURL(url);
      resolve(value);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);

    video.preload = "metadata";
    video.onloadedmetadata = () => finish(normalizeDuration(video.duration));
    video.onerror = () => finish(null);
    video.src = url;
  });
}

function xhrResult(xhr: XMLHttpRequest): TransportResult {
  return {
    kind: "response",
    status: xhr.status,
    range: xhr.getResponseHeader("Range"),
  };
}

// 조각 하나를 PUT. XHR이라 조각 안의 진행률을 받을 수 있다.
export function putChunk(
  file: Blob,
  uploadUrl: string,
  contentType: string,
  chunk: ChunkRange,
  total: number,
  onBytes: (sentInChunk: number) => void,
  signal?: AbortSignal,
): Promise<TransportResult> {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve({ kind: "network" });
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", uploadUrl);
    xhr.setRequestHeader("Content-Type", contentType);
    xhr.setRequestHeader("Content-Range", contentRangeHeader(chunk, total));
    xhr.upload.onprogress = (e) => onBytes(e.loaded);
    const finish = (result: TransportResult) => {
      signal?.removeEventListener("abort", onAbort);
      resolve(result);
    };
    const onAbort = () => xhr.abort();
    signal?.addEventListener("abort", onAbort);
    xhr.onload = () => finish(xhrResult(xhr));
    xhr.onerror = () => finish({ kind: "network" });
    xhr.ontimeout = () => finish({ kind: "network" });
    xhr.onabort = () => finish({ kind: "network" });
    xhr.send(file.slice(chunk.start, chunk.end + 1));
  });
}

// 받은 범위 확인: 빈 PUT
export function queryStatus(
  uploadUrl: string,
  total: number,
  signal?: AbortSignal,
): Promise<TransportResult> {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve({ kind: "network" });
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", uploadUrl);
    xhr.setRequestHeader("Content-Range", statusCheckRangeHeader(total));
    const finish = (result: TransportResult) => {
      signal?.removeEventListener("abort", onAbort);
      resolve(result);
    };
    const onAbort = () => xhr.abort();
    signal?.addEventListener("abort", onAbort);
    xhr.onload = () => finish(xhrResult(xhr));
    xhr.onerror = () => finish({ kind: "network" });
    xhr.ontimeout = () => finish({ kind: "network" });
    xhr.onabort = () => finish({ kind: "network" });
    xhr.send();
  });
}
