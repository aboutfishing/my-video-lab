import { notFound } from "next/navigation";
import { VideoDetail } from "@/components/player/VideoDetail";
import { isUuid } from "@/lib/player/format";
import { getVideo } from "@/lib/player/queries";

// 캐시하지 않고 요청마다 새로 그린다
export const dynamic = "force-dynamic";

export default async function VideoPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  // uuid 형식이 아니면 DB를 조회하지 않고 404
  if (!isUuid(id)) notFound();

  const video = await getVideo(id);
  if (!video) notFound();

  return <VideoDetail initial={video} />;
}
