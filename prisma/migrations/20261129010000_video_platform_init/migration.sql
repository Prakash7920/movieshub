-- Fresh baseline for the NexaFilm creator video platform.
-- Apply only to a newly provisioned, empty video-platform database.
CREATE TYPE "Role" AS ENUM ('USER', 'ADMIN', 'SUPERADMIN');
CREATE TYPE "AuthProvider" AS ENUM ('CREDENTIALS', 'GOOGLE');
CREATE TYPE "ChannelStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'CLOSED');
CREATE TYPE "VideoVisibility" AS ENUM ('PRIVATE', 'UNLISTED', 'PUBLIC');
CREATE TYPE "VideoStatus" AS ENUM ('DRAFT', 'PROCESSING', 'READY', 'FAILED', 'BLOCKED', 'REMOVED');
CREATE TYPE "VideoFormat" AS ENUM ('STANDARD', 'SHORT');
CREATE TYPE "AssetStatus" AS ENUM ('QUARANTINED', 'SCANNING', 'TRANSCODING', 'READY', 'FAILED', 'REMOVED');
CREATE TYPE "CommentStatus" AS ENUM ('VISIBLE', 'HELD', 'REMOVED');
CREATE TYPE "PlaylistVisibility" AS ENUM ('PRIVATE', 'UNLISTED', 'PUBLIC');
CREATE TYPE "PlaylistSystemType" AS ENUM ('NONE', 'WATCH_LATER', 'LIKED_VIDEOS');
CREATE TYPE "VideoReportReason" AS ENUM ('SPAM', 'HARASSMENT', 'COPYRIGHT', 'HATE', 'VIOLENCE', 'SEXUAL_CONTENT', 'MISINFORMATION', 'OTHER');
CREATE TYPE "ReportStatus" AS ENUM ('OPEN', 'UNDER_REVIEW', 'ACTIONED', 'DISMISSED');
CREATE TYPE "ModerationCaseStatus" AS ENUM ('OPEN', 'REVIEWING', 'ACTIONED', 'DISMISSED');
CREATE TYPE "CopyrightClaimStatus" AS ENUM ('OPEN', 'NEEDS_INFORMATION', 'REVIEWING', 'RESOLVED', 'DISMISSED');

CREATE TABLE "User" (
  "id" TEXT NOT NULL, "email" TEXT NOT NULL, "username" TEXT, "name" TEXT, "avatarUrl" TEXT,
  "passwordHash" TEXT, "passwordChangedAt" TIMESTAMP(3), "role" "Role" NOT NULL DEFAULT 'USER',
  "provider" "AuthProvider" NOT NULL DEFAULT 'CREDENTIALS', "isEmailVerified" BOOLEAN NOT NULL DEFAULT false,
  "isBanned" BOOLEAN NOT NULL DEFAULT false, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL, CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");
CREATE UNIQUE INDEX "User_username_key" ON "User"("username");
CREATE INDEX "User_role_idx" ON "User"("role");
CREATE INDEX "User_createdAt_idx" ON "User"("createdAt");

CREATE TABLE "Profile" (
  "id" TEXT NOT NULL, "userId" TEXT NOT NULL, "displayName" TEXT, "languagePreference" TEXT NOT NULL DEFAULT 'en',
  "avatarUrl" TEXT, "themePreference" TEXT DEFAULT 'dark', "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL, CONSTRAINT "Profile_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "Profile_userId_idx" ON "Profile"("userId");

CREATE TABLE "PasswordResetToken" (
  "id" TEXT NOT NULL, "userId" TEXT NOT NULL, "tokenHash" TEXT NOT NULL, "expiresAt" TIMESTAMP(3) NOT NULL,
  "usedAt" TIMESTAMP(3), "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PasswordResetToken_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PasswordResetToken_tokenHash_key" ON "PasswordResetToken"("tokenHash");
CREATE INDEX "PasswordResetToken_userId_createdAt_idx" ON "PasswordResetToken"("userId", "createdAt");
CREATE INDEX "PasswordResetToken_expiresAt_idx" ON "PasswordResetToken"("expiresAt");

CREATE TABLE "EmailVerificationToken" (
  "id" TEXT NOT NULL, "userId" TEXT NOT NULL, "tokenHash" TEXT NOT NULL, "expiresAt" TIMESTAMP(3) NOT NULL,
  "usedAt" TIMESTAMP(3), "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "EmailVerificationToken_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "EmailVerificationToken_tokenHash_key" ON "EmailVerificationToken"("tokenHash");
CREATE INDEX "EmailVerificationToken_userId_createdAt_idx" ON "EmailVerificationToken"("userId", "createdAt");
CREATE INDEX "EmailVerificationToken_expiresAt_idx" ON "EmailVerificationToken"("expiresAt");

CREATE TABLE "RateLimitBucket" (
  "id" TEXT NOT NULL, "key" TEXT NOT NULL, "count" INTEGER NOT NULL DEFAULT 0,
  "expiresAt" TIMESTAMP(3) NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL, CONSTRAINT "RateLimitBucket_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "RateLimitBucket_key_key" ON "RateLimitBucket"("key");
CREATE INDEX "RateLimitBucket_expiresAt_idx" ON "RateLimitBucket"("expiresAt");

CREATE TABLE "RevokedSessionToken" (
  "id" TEXT NOT NULL, "tokenId" TEXT NOT NULL, "userId" TEXT NOT NULL, "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "RevokedSessionToken_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "RevokedSessionToken_tokenId_key" ON "RevokedSessionToken"("tokenId");
CREATE INDEX "RevokedSessionToken_userId_idx" ON "RevokedSessionToken"("userId");
CREATE INDEX "RevokedSessionToken_expiresAt_idx" ON "RevokedSessionToken"("expiresAt");

CREATE TABLE "Channel" (
  "id" TEXT NOT NULL, "ownerUserId" TEXT NOT NULL, "handle" VARCHAR(48) NOT NULL, "name" VARCHAR(100) NOT NULL,
  "description" VARCHAR(2000), "avatarStorageKey" VARCHAR(512), "bannerStorageKey" VARCHAR(512),
  "status" "ChannelStatus" NOT NULL DEFAULT 'ACTIVE', "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL, CONSTRAINT "Channel_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Channel_ownerUserId_key" ON "Channel"("ownerUserId");
CREATE UNIQUE INDEX "Channel_handle_key" ON "Channel"("handle");
CREATE INDEX "Channel_status_createdAt_idx" ON "Channel"("status", "createdAt");

CREATE TABLE "Video" (
  "id" TEXT NOT NULL, "channelId" TEXT NOT NULL, "title" VARCHAR(120) NOT NULL, "description" VARCHAR(5000) NOT NULL,
  "visibility" "VideoVisibility" NOT NULL DEFAULT 'PRIVATE', "status" "VideoStatus" NOT NULL DEFAULT 'DRAFT',
  "format" "VideoFormat" NOT NULL DEFAULT 'STANDARD', "originalLanguage" VARCHAR(12) NOT NULL DEFAULT 'ta',
  "category" VARCHAR(48), "tags" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[], "thumbnailStorageKey" VARCHAR(512),
  "durationSeconds" INTEGER, "commentsEnabled" BOOLEAN NOT NULL DEFAULT true, "publishedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Video_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "Video_channelId_status_publishedAt_idx" ON "Video"("channelId", "status", "publishedAt");
CREATE INDEX "Video_visibility_status_publishedAt_idx" ON "Video"("visibility", "status", "publishedAt");
CREATE INDEX "Video_format_publishedAt_idx" ON "Video"("format", "publishedAt");
CREATE INDEX "Video_category_publishedAt_idx" ON "Video"("category", "publishedAt");

CREATE TABLE "VideoAsset" (
  "id" TEXT NOT NULL, "videoId" TEXT NOT NULL, "storageObjectKey" VARCHAR(512) NOT NULL,
  "providerAssetRef" VARCHAR(512), "playbackManifestRef" VARCHAR(512), "sourceSha256" CHAR(64) NOT NULL,
  "fileSizeBytes" BIGINT NOT NULL, "mimeType" VARCHAR(127) NOT NULL, "durationSeconds" INTEGER,
  "widthPixels" INTEGER, "heightPixels" INTEGER, "status" "AssetStatus" NOT NULL DEFAULT 'QUARANTINED',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "VideoAsset_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "VideoAsset_videoId_key" ON "VideoAsset"("videoId");
CREATE INDEX "VideoAsset_status_createdAt_idx" ON "VideoAsset"("status", "createdAt");

CREATE TABLE "ChannelSubscription" (
  "id" TEXT NOT NULL, "userId" TEXT NOT NULL, "channelId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "ChannelSubscription_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ChannelSubscription_userId_channelId_key" ON "ChannelSubscription"("userId", "channelId");
CREATE INDEX "ChannelSubscription_channelId_createdAt_idx" ON "ChannelSubscription"("channelId", "createdAt");

CREATE TABLE "VideoLike" (
  "id" TEXT NOT NULL, "userId" TEXT NOT NULL, "videoId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "VideoLike_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "VideoLike_userId_videoId_key" ON "VideoLike"("userId", "videoId");
CREATE INDEX "VideoLike_videoId_createdAt_idx" ON "VideoLike"("videoId", "createdAt");

CREATE TABLE "Comment" (
  "id" TEXT NOT NULL, "userId" TEXT NOT NULL, "videoId" TEXT NOT NULL, "parentId" TEXT,
  "body" VARCHAR(3000) NOT NULL, "status" "CommentStatus" NOT NULL DEFAULT 'VISIBLE',
  "editedAt" TIMESTAMP(3), "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL, CONSTRAINT "Comment_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "Comment_videoId_status_createdAt_idx" ON "Comment"("videoId", "status", "createdAt");
CREATE INDEX "Comment_userId_createdAt_idx" ON "Comment"("userId", "createdAt");
CREATE INDEX "Comment_parentId_createdAt_idx" ON "Comment"("parentId", "createdAt");

CREATE TABLE "Playlist" (
  "id" TEXT NOT NULL, "userId" TEXT NOT NULL, "channelId" TEXT, "title" VARCHAR(120) NOT NULL,
  "description" VARCHAR(1000), "visibility" "PlaylistVisibility" NOT NULL DEFAULT 'PRIVATE',
  "systemType" "PlaylistSystemType" NOT NULL DEFAULT 'NONE',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Playlist_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "Playlist_userId_updatedAt_idx" ON "Playlist"("userId", "updatedAt");
CREATE INDEX "Playlist_channelId_visibility_idx" ON "Playlist"("channelId", "visibility");

CREATE TABLE "PlaylistItem" (
  "id" TEXT NOT NULL, "playlistId" TEXT NOT NULL, "videoId" TEXT NOT NULL,
  "position" INTEGER NOT NULL, "addedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PlaylistItem_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PlaylistItem_playlistId_videoId_key" ON "PlaylistItem"("playlistId", "videoId");
CREATE UNIQUE INDEX "PlaylistItem_playlistId_position_key" ON "PlaylistItem"("playlistId", "position");
CREATE INDEX "PlaylistItem_videoId_idx" ON "PlaylistItem"("videoId");

CREATE TABLE "VideoView" (
  "id" TEXT NOT NULL, "videoId" TEXT NOT NULL, "userId" TEXT, "viewSessionKey" VARCHAR(128),
  "watchSeconds" INTEGER NOT NULL DEFAULT 0, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "VideoView_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "VideoView_videoId_createdAt_idx" ON "VideoView"("videoId", "createdAt");
CREATE INDEX "VideoView_userId_createdAt_idx" ON "VideoView"("userId", "createdAt");

CREATE TABLE "ModerationCase" (
  "id" TEXT NOT NULL, "videoId" TEXT NOT NULL, "status" "ModerationCaseStatus" NOT NULL DEFAULT 'OPEN',
  "assignedToUserId" TEXT, "decidedByUserId" TEXT, "decisionReason" VARCHAR(2000),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
  "resolvedAt" TIMESTAMP(3), CONSTRAINT "ModerationCase_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ModerationCase_status_createdAt_idx" ON "ModerationCase"("status", "createdAt");
CREATE INDEX "ModerationCase_assignedToUserId_status_idx" ON "ModerationCase"("assignedToUserId", "status");
CREATE INDEX "ModerationCase_videoId_idx" ON "ModerationCase"("videoId");

CREATE TABLE "VideoReport" (
  "id" TEXT NOT NULL, "videoId" TEXT NOT NULL, "reporterUserId" TEXT NOT NULL,
  "reason" "VideoReportReason" NOT NULL, "details" VARCHAR(2000),
  "status" "ReportStatus" NOT NULL DEFAULT 'OPEN', "moderationCaseId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "VideoReport_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "VideoReport_videoId_status_createdAt_idx" ON "VideoReport"("videoId", "status", "createdAt");
CREATE INDEX "VideoReport_reporterUserId_createdAt_idx" ON "VideoReport"("reporterUserId", "createdAt");
CREATE INDEX "VideoReport_moderationCaseId_idx" ON "VideoReport"("moderationCaseId");

CREATE TABLE "CopyrightClaim" (
  "id" TEXT NOT NULL, "videoId" TEXT NOT NULL, "claimantName" VARCHAR(160) NOT NULL,
  "claimantEmail" VARCHAR(254) NOT NULL, "evidenceReference" VARCHAR(512), "evidenceSha256" CHAR(64),
  "status" "CopyrightClaimStatus" NOT NULL DEFAULT 'OPEN', "responseReason" VARCHAR(2000),
  "reviewedByUserId" TEXT, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL, "resolvedAt" TIMESTAMP(3),
  CONSTRAINT "CopyrightClaim_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CopyrightClaim_status_createdAt_idx" ON "CopyrightClaim"("status", "createdAt");
CREATE INDEX "CopyrightClaim_videoId_createdAt_idx" ON "CopyrightClaim"("videoId", "createdAt");

CREATE TABLE "AdminAuditLog" (
  "id" TEXT NOT NULL, "actorUserId" TEXT, "actorEmail" TEXT NOT NULL, "action" TEXT NOT NULL,
  "resourceType" TEXT NOT NULL, "resourceId" TEXT, "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AdminAuditLog_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "AdminAuditLog_actorUserId_createdAt_idx" ON "AdminAuditLog"("actorUserId", "createdAt");
CREATE INDEX "AdminAuditLog_resourceType_resourceId_createdAt_idx" ON "AdminAuditLog"("resourceType", "resourceId", "createdAt");
CREATE INDEX "AdminAuditLog_action_createdAt_idx" ON "AdminAuditLog"("action", "createdAt");

ALTER TABLE "Profile" ADD CONSTRAINT "Profile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PasswordResetToken" ADD CONSTRAINT "PasswordResetToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EmailVerificationToken" ADD CONSTRAINT "EmailVerificationToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RevokedSessionToken" ADD CONSTRAINT "RevokedSessionToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Channel" ADD CONSTRAINT "Channel_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Video" ADD CONSTRAINT "Video_channelId_fkey" FOREIGN KEY ("channelId") REFERENCES "Channel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "VideoAsset" ADD CONSTRAINT "VideoAsset_videoId_fkey" FOREIGN KEY ("videoId") REFERENCES "Video"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ChannelSubscription" ADD CONSTRAINT "ChannelSubscription_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ChannelSubscription" ADD CONSTRAINT "ChannelSubscription_channelId_fkey" FOREIGN KEY ("channelId") REFERENCES "Channel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "VideoLike" ADD CONSTRAINT "VideoLike_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "VideoLike" ADD CONSTRAINT "VideoLike_videoId_fkey" FOREIGN KEY ("videoId") REFERENCES "Video"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Comment" ADD CONSTRAINT "Comment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Comment" ADD CONSTRAINT "Comment_videoId_fkey" FOREIGN KEY ("videoId") REFERENCES "Video"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Comment" ADD CONSTRAINT "Comment_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "Comment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Playlist" ADD CONSTRAINT "Playlist_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Playlist" ADD CONSTRAINT "Playlist_channelId_fkey" FOREIGN KEY ("channelId") REFERENCES "Channel"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "PlaylistItem" ADD CONSTRAINT "PlaylistItem_playlistId_fkey" FOREIGN KEY ("playlistId") REFERENCES "Playlist"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PlaylistItem" ADD CONSTRAINT "PlaylistItem_videoId_fkey" FOREIGN KEY ("videoId") REFERENCES "Video"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "VideoView" ADD CONSTRAINT "VideoView_videoId_fkey" FOREIGN KEY ("videoId") REFERENCES "Video"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "VideoView" ADD CONSTRAINT "VideoView_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ModerationCase" ADD CONSTRAINT "ModerationCase_videoId_fkey" FOREIGN KEY ("videoId") REFERENCES "Video"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ModerationCase" ADD CONSTRAINT "ModerationCase_assignedToUserId_fkey" FOREIGN KEY ("assignedToUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ModerationCase" ADD CONSTRAINT "ModerationCase_decidedByUserId_fkey" FOREIGN KEY ("decidedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "VideoReport" ADD CONSTRAINT "VideoReport_videoId_fkey" FOREIGN KEY ("videoId") REFERENCES "Video"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "VideoReport" ADD CONSTRAINT "VideoReport_reporterUserId_fkey" FOREIGN KEY ("reporterUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "VideoReport" ADD CONSTRAINT "VideoReport_moderationCaseId_fkey" FOREIGN KEY ("moderationCaseId") REFERENCES "ModerationCase"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "CopyrightClaim" ADD CONSTRAINT "CopyrightClaim_videoId_fkey" FOREIGN KEY ("videoId") REFERENCES "Video"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CopyrightClaim" ADD CONSTRAINT "CopyrightClaim_reviewedByUserId_fkey" FOREIGN KEY ("reviewedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
