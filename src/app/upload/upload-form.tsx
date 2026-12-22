"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { completeWithRetry } from "@/lib/upload/complete-flow";
import {
  checkDuration,
  checkFileBasics,
  charLength,
  contentTypeFor,
  MAX_TITLE_LENGTH,
} from "@/lib/upload/rules";
import { formatBytes } from "@/lib/upload/format";
import { runResumableUpload } from "@/lib/upload/resumable";
import { isUuid } from "@/lib/uuid";
import { putChunk, queryStatus, readVideoDuration } from "@/lib/upload/browser";

type Picked = { file: File; durationSec: number | null };

// 업로드가 시작된 뒤의 상태. 실패해도 이어 올리거나 complete만 다시 부를 수 있게 남겨 둔다.
type Session = { id: string; uploadUrl: string; contentType: string };

type Phase =
  | { kind: "idle" }
  | { kind: "checking" } // 영상 길이 확인 중
  | { kind: "ready" }
  | { kind: "creating" } // 세션 발급 중
  | { kind: "uploading" }
  | { kind: "completing" }
  | { kind: "done" };

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

// signal이 abort되면 기다리지 않고 바로 끝낸다
const sleepUnless = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal.aborted) return resolve();
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", done);
  });

export function UploadForm() {
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [picked, setPicked] = useState<Picked | null>(null);
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [uploaded, setUploaded] = useState(0);
  // 실패 뒤 다시 시도할 수 있는 단계
  const [retry, setRetry] = useState<"upload" | "complete" | null>(null);
  const sessionRef = useRef<Session | null>(null);
  const pickTokenRef = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);
  // 화면을 떠나면 abort. 조각 업로드(진행 중인 XHR과 재시도 루프)는 멈춘다.
  // complete 요청과 409 재시도는 끝까지 보내되(멈추면 업로드는 끝났는데 행이 uploading에 남을 수 있다),
  // 그 결과로 setState와 이동을 하지 않는다.
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    abortRef.current = controller;
    return () => controller.abort();
  }, []);

  const gone = () => abortRef.current?.signal.aborted ?? true;

  const total = picked?.file.size ?? 0;
  const busy =
    phase.kind === "checking" ||
    phase.kind === "creating" ||
    phase.kind === "uploading" ||
    phase.kind === "completing" ||
    phase.kind === "done";
  const titleTooLong = charLength(title.trim()) > MAX_TITLE_LENGTH;

  function clearInput() {
    if (inputRef.current) inputRef.current.value = "";
  }

  async function onPick(file: File | undefined) {
    const token = ++pickTokenRef.current;
    sessionRef.current = null;
    setPicked(null);
    setRetry(null);
    setUploaded(0);
    setMessage(null);
    if (!file) {
      setPhase({ kind: "idle" });
      return;
    }

    const basicsError = checkFileBasics(file);
    if (basicsError) {
      setMessage(basicsError);
      setPhase({ kind: "idle" });
      clearInput(); // 같은 파일을 다시 골라도 onChange가 오게
      return;
    }

    setPhase({ kind: "checking" });
    const durationSec = await readVideoDuration(file);
    if (token !== pickTokenRef.current || gone()) return; // 그사이 다른 파일을 골랐거나 화면을 떠났다

    const durationError = checkDuration(durationSec);
    if (durationError) {
      setMessage(durationError);
      setPhase({ kind: "idle" });
      clearInput();
      return;
    }
    setPicked({ file, durationSec });
    setPhase({ kind: "ready" });
  }

  async function createSession(current: Picked): Promise<Session | null> {
    const { file, durationSec } = current;
    const contentType = contentTypeFor(file.name, file.type);
    let res: Response;
    let data: unknown;
    try {
      res = await fetch("/api/uploads/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fileName: file.name,
          contentType,
          fileSize: file.size,
          ...(durationSec !== null ? { durationSec } : {}),
          ...(title.trim() ? { title } : {}),
        }),
      });
      if (res.ok) data = await res.json();
    } catch {
      if (gone()) return null;
      setMessage("서버에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.");
      return null;
    }
    if (gone()) return null;
    if (!res.ok) {
      setMessage(
        res.status === 400
          ? "이 파일은 올릴 수 없습니다. 형식, 크기, 길이, 제목을 확인해 주세요."
          : "잠시 후 다시 시도해 주세요.",
      );
      return null;
    }
    const body = data as { id?: unknown; uploadUrl?: unknown } | null;
    if (!body || !isUuid(body.id) || typeof body.uploadUrl !== "string") {
      setMessage("잠시 후 다시 시도해 주세요.");
      return null;
    }
    return { id: body.id, uploadUrl: body.uploadUrl, contentType };
  }

  async function runComplete(session: Session) {
    setPhase({ kind: "completing" });
    const outcome = await completeWithRetry(async () => {
      const res = await fetch("/api/uploads/complete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: session.id }),
      });
      return res.status;
    }, sleep);

    if (gone()) return; // 화면을 떠났다. complete 요청은 끝까지 보냈으니 화면만 건드리지 않는다
    if (outcome === "ok") {
      setPhase({ kind: "done" });
      router.push(`/videos/${session.id}`);
      return;
    }
    if (outcome === "rejected") {
      setMessage(
        "올린 파일이 형식이나 크기 검사를 통과하지 못했습니다. 다른 파일을 골라 주세요.",
      );
      resetSelection();
      return;
    }
    setMessage(
      outcome === "incomplete"
        ? "업로드가 아직 끝나지 않았습니다. 다시 시도해 주세요."
        : "잠시 후 다시 시도해 주세요.",
    );
    setRetry("complete");
    setPhase({ kind: "ready" });
  }

  function resetSelection() {
    sessionRef.current = null;
    setPicked(null);
    setRetry(null);
    setUploaded(0);
    setPhase({ kind: "idle" });
    clearInput();
  }

  async function runUpload(session: Session, current: Picked, resume: boolean) {
    const { file } = current;
    const signal = abortRef.current?.signal;
    if (!signal || signal.aborted) return;
    setPhase({ kind: "uploading" });
    const outcome = await runResumableUpload(
      file.size,
      {
        putChunk: (chunk, onBytes) =>
          putChunk(
            file,
            session.uploadUrl,
            session.contentType,
            chunk,
            file.size,
            onBytes,
            signal,
          ),
        queryStatus: () => queryStatus(session.uploadUrl, file.size, signal),
        sleep: (ms) => sleepUnless(ms, signal),
        onProgress: (n) => {
          if (!signal.aborted) setUploaded(n);
        },
      },
      { resume, signal },
    );
    if (!outcome.ok) {
      if (outcome.aborted || gone()) return; // 화면을 떠나 멈춘 것. 보여줄 것이 없다
      setPhase({ kind: "ready" });
      if (outcome.resumable) {
        setMessage(`${outcome.message} "이어서 올리기"로 다시 시도할 수 있습니다.`);
        setRetry("upload");
      } else {
        // 세션을 이어갈 수 없다. 다음 제출은 새 세션으로 처음부터 올린다
        sessionRef.current = null;
        setUploaded(0);
        setMessage("업로드 세션을 이어갈 수 없습니다. 다시 올려 주세요.");
      }
      return;
    }
    await runComplete(session);
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!picked || busy || titleTooLong) return;
    setMessage(null);

    if (retry === "complete" && sessionRef.current) {
      setRetry(null);
      await runComplete(sessionRef.current);
      return;
    }
    if (retry === "upload" && sessionRef.current) {
      setRetry(null);
      await runUpload(sessionRef.current, picked, true);
      return;
    }

    setPhase({ kind: "creating" });
    const session = await createSession(picked);
    if (gone()) return;
    if (!session) {
      setPhase({ kind: "ready" });
      return;
    }
    sessionRef.current = session;
    await runUpload(session, picked, false);
  }

  const percent = total > 0 ? Math.min(100, Math.floor((uploaded / total) * 100)) : 0;
  const submitLabel =
    retry === "upload"
      ? "이어서 올리기"
      : retry === "complete"
        ? "완료 확인 다시 시도"
        : "업로드";

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <div>
        <label htmlFor="file" className="mb-1 block text-sm font-medium">
          파일 (mp4, mov, 3분 이하, 1,000,000,000바이트 이하)
        </label>
        <input
          id="file"
          ref={inputRef}
          type="file"
          accept="video/mp4,video/quicktime"
          disabled={busy && phase.kind !== "checking"}
          onChange={(e) => void onPick(e.target.files?.[0])}
          className="block w-full text-sm text-gray-700 file:mr-3 file:cursor-pointer file:rounded file:border-0 file:bg-blue-600 file:px-4 file:py-2 file:text-sm file:font-medium file:text-white hover:file:bg-blue-700 disabled:file:cursor-not-allowed disabled:file:bg-gray-300"
        />
      </div>

      {phase.kind === "checking" && (
        <p className="text-sm text-gray-600">영상 확인 중</p>
      )}
      {picked && (
        <p className="text-sm text-gray-700">
          {picked.file.name} · {formatBytes(picked.file.size)}
          {picked.durationSec !== null && ` · ${Math.round(picked.durationSec)}초`}
        </p>
      )}

      <div>
        <label htmlFor="title" className="mb-1 block text-sm font-medium">
          제목 (선택, 최대 {MAX_TITLE_LENGTH}자. 비우면 파일명)
        </label>
        <input
          id="title"
          type="text"
          value={title}
          disabled={busy || retry !== null}
          onChange={(e) => setTitle(e.target.value)}
          className="w-full rounded border border-gray-300 px-3 py-2 text-sm"
        />
        {titleTooLong && (
          <p className="mt-1 text-sm text-red-600">
            제목은 {MAX_TITLE_LENGTH}자 이하여야 합니다.
          </p>
        )}
      </div>

      {(phase.kind === "uploading" || phase.kind === "completing") && (
        <div className="text-sm">
          <div className="h-2 w-full overflow-hidden rounded bg-gray-200">
            <div className="h-full bg-blue-600" style={{ width: `${percent}%` }} />
          </div>
          <p className="mt-1 text-gray-700">
            {phase.kind === "completing"
              ? "업로드 완료, 확인 중"
              : `${percent}% · 남은 용량 ${formatBytes(Math.max(0, total - uploaded))}`}
          </p>
        </div>
      )}

      {message && (
        <p role="alert" className="text-sm text-red-600">
          {message}
        </p>
      )}

      <button
        type="submit"
        disabled={!picked || busy || titleTooLong}
        className="rounded bg-blue-600 px-4 py-2 text-sm font-medium text-white disabled:cursor-not-allowed disabled:bg-gray-300"
      >
        {submitLabel}
      </button>
    </form>
  );
}
