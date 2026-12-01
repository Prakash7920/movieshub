import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, CircleUserRound } from "lucide-react";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/auth-options";
import { prisma } from "@/lib/prisma";
import { LocalizedText } from "@/components/i18n/localized-text";
import { ChannelProfileSettingsForm } from "@/components/studio/channel-profile-settings-form";
import { CreateChannelForm } from "@/components/studio/create-channel-form";
import { StudioDraftVideos, type StudioDraftVideo } from "@/components/studio/studio-draft-videos";
import type { StudioUploadIntentSummary } from "@/components/studio/studio-upload-intent-panel";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export default async function StudioPage() {
  const session = await getServerSession(authOptions);
  const sessionUser = session?.user as { id?: string } | undefined;
  if (!sessionUser?.id) redirect("/auth/login?callbackUrl=%2Fstudio");

  // Resolve only the channel owned by the authenticated session identity.
  const channel = await prisma.channel.findUnique({
    where: { ownerUserId: sessionUser.id },
    select: { id: true, handle: true, name: true, description: true },
  });

  const draftRows = channel
    ? await prisma.video.findMany({
        where: {
          channelId: channel.id,
          status: "DRAFT",
          visibility: "PRIVATE",
          publishedAt: null,
        },
        orderBy: { updatedAt: "desc" },
        take: 12,
        select: {
          id: true,
          title: true,
          description: true,
          format: true,
          originalLanguage: true,
          category: true,
          tags: true,
          createdAt: true,
          uploadIntents: {
            where: {
              ownerUserId: sessionUser.id,
              state: { in: ["RESERVED", "ISSUED", "RECEIVED", "VERIFYING", "QUEUED"] },
            },
            orderBy: { createdAt: "desc" },
            take: 1,
            select: {
              id: true,
              state: true,
              declaredBytes: true,
              declaredMimeType: true,
              displayFilename: true,
              expiresAt: true,
              createdAt: true,
              updatedAt: true,
              cancelledAt: true,
            },
          },
        },
      })
    : [];

  const initialDrafts: StudioDraftVideo[] = draftRows.map((video) => ({
    id: video.id,
    title: video.title,
    description: video.description,
    visibility: "PRIVATE",
    status: "DRAFT",
    format: video.format,
    originalLanguage: video.originalLanguage,
    category: video.category,
    tags: video.tags,
    createdAt: video.createdAt.toISOString(),
    uploadIntent: video.uploadIntents[0]
      ? ({
          id: video.uploadIntents[0].id,
          state: video.uploadIntents[0].state,
          declaredBytes: video.uploadIntents[0].declaredBytes.toString(),
          declaredMimeType: video.uploadIntents[0].declaredMimeType,
          displayFilename: video.uploadIntents[0].displayFilename,
          expiresAt: video.uploadIntents[0].expiresAt.toISOString(),
          createdAt: video.uploadIntents[0].createdAt.toISOString(),
          updatedAt: video.uploadIntents[0].updatedAt.toISOString(),
          cancelledAt: video.uploadIntents[0].cancelledAt?.toISOString() ?? null,
        } satisfies StudioUploadIntentSummary)
      : null,
  }));

  return (
    <main className="page-shell pb-16 pt-8">
      <div className="mb-7 flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-sm uppercase tracking-[0.2em] text-lime-200">
            <LocalizedText k="creatorStudioLabel" />
          </p>
          <h1 className="mt-2 flex items-center gap-3 text-3xl font-bold text-white md:text-4xl">
            <CircleUserRound className="h-7 w-7 text-lime-300" />
            <LocalizedText k="creatorStudioTitle" />
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-gray-400">
            <LocalizedText k="creatorStudioPageDescription" />
          </p>
        </div>
        <Link href="/" className="inline-flex items-center gap-2 text-sm text-gray-300 hover:text-white">
          <ArrowLeft className="h-4 w-4" />
          <LocalizedText k="backToHome" />
        </Link>
      </div>
      {channel ? (
        <div className="mx-auto grid max-w-3xl gap-6">
          <section className="rounded-3xl border border-white/10 bg-white/5 p-5 sm:p-7" aria-labelledby="studio-channel-heading">
            <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
              <div>
                <h2 id="studio-channel-heading" className="text-xl font-semibold text-white">
                  <LocalizedText k="yourChannel" />
                </h2>
                <p className="mt-2 text-sm text-gray-400">@{channel.handle}</p>
              </div>
              <span className="rounded-full border border-lime-300/20 bg-lime-300/10 px-3 py-1 text-xs font-medium text-lime-200">
                <LocalizedText k="channelProfileReady" />
              </span>
            </div>
            <ChannelProfileSettingsForm
              handle={channel.handle}
              initialName={channel.name}
              initialDescription={channel.description ?? ""}
            />
          </section>
          <StudioDraftVideos initialDrafts={initialDrafts} />
          <section className="rounded-2xl border border-white/10 bg-black/20 p-5">
            <h2 className="text-sm font-semibold text-white">
              <LocalizedText k="studioNextStepsTitle" />
            </h2>
            <p className="mt-2 text-sm leading-6 text-gray-400">
              <LocalizedText k="studioNextStepsDescription" />
            </p>
            <p className="mt-3 text-xs text-gray-500">
              <LocalizedText k="studioUploadsNotEnabled" />
            </p>
          </section>
        </div>
      ) : (
        <section className="mx-auto max-w-3xl rounded-3xl border border-white/10 bg-white/5 p-6 sm:p-8" aria-labelledby="studio-no-channel-heading">
          <h2 id="studio-no-channel-heading" className="text-xl font-semibold text-white">
            <LocalizedText k="studioNoChannelTitle" />
          </h2>
          <p className="mt-3 text-sm leading-6 text-gray-400">
            <LocalizedText k="studioNoChannelDescription" />
          </p>
          <CreateChannelForm />
        </section>
      )}
    </main>
  );
}
