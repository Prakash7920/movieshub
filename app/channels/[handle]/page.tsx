import { notFound } from "next/navigation";
import { ChannelPage } from "@/components/home/channel-page";
import { DatabaseChannelPage } from "@/components/home/database-channel-page";
import { getPublicChannelProfile } from "@/lib/channels/channel-profile";
import { getDemoChannelByHandle } from "@/lib/demo-discovery";
import { logSafeError } from "@/lib/security/safe-log";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export default async function CreatorChannelRoute({
  params,
}: {
  params: Promise<{ handle: string }>;
}) {
  const { handle } = await params;

  let databaseLookupFailed = false;
  try {
    const channel = await getPublicChannelProfile(handle);
    if (channel) return <DatabaseChannelPage channel={channel} />;
  } catch (error) {
    databaseLookupFailed = true;
    logSafeError("Database channel page lookup failed", error);
  }

  const demoChannel = getDemoChannelByHandle(handle.toLowerCase());
  if (demoChannel) return <ChannelPage channel={demoChannel} />;
  if (databaseLookupFailed) throw new Error("Channel data is temporarily unavailable.");

  notFound();
}
