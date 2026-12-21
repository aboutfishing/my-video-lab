import Link from "next/link";
import { AutoRefresh } from "@/components/player/AutoRefresh";
import { VideoCard } from "@/components/player/VideoCard";
import { needsListPolling } from "@/lib/player/polling";
import { listVideos } from "@/lib/player/queries";

// 캐시하지 않고 요청마다 새로 그린다 (폴링해도 이전 상태가 보이지 않게)
export const dynamic = "force-dynamic";

const uploadButton =
  "rounded-md bg-black px-3 py-1.5 text-sm font-medium text-white hover:bg-gray-800";

export default async function Home() {
  const videos = await listVideos();

  return (
    <main className="mx-auto w-full max-w-7xl p-4 sm:p-6">
      <AutoRefresh active={needsListPolling(videos, new Date())} />
      <header className="mb-6 flex items-center justify-between">
        <h1 className="text-xl font-bold">동영상 목록</h1>
        <Link href="/upload" className={uploadButton}>
          + 업로드
        </Link>
      </header>

      {videos.length === 0 ? (
        <div className="flex flex-col items-center gap-4 py-24 text-gray-600">
          <p>아직 올린 영상이 없습니다</p>
          <Link href="/upload" className={uploadButton}>
            + 업로드
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
          {videos.map((video) => (
            <VideoCard key={video.id} video={video} />
          ))}
        </div>
      )}
    </main>
  );
}
