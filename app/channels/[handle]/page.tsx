import { notFound } from "next/navigation";
import { ChannelPage } from "@/components/home/channel-page";
import { getDemoChannelByHandle } from "@/lib/demo-discovery";

export default async function CreatorChannelRoute({
  params,
}: {
  params: Promise<{ handle: string }>;
}) {
  const { handle } = await params;
  const channel = getDemoChannelByHandle(handle);

  if (!channel) notFound();

  return <ChannelPage channel={channel} />;
}
