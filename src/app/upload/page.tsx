import Link from "next/link";
import { UploadForm } from "./upload-form";

export const metadata = { title: "업로드 - my-video-lab" };

export default function UploadPage() {
  return (
    <main className="mx-auto w-full max-w-xl p-6">
      <Link href="/" className="text-sm text-blue-600 hover:underline">
        ← 목록으로
      </Link>
      <h1 className="mt-4 mb-6 text-xl font-semibold">동영상 업로드</h1>
      <UploadForm />
    </main>
  );
}
