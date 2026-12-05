# NexaFilm — Creator Video Platform

NexaFilm is a creator-driven video sharing platform inspired by the broad product patterns of YouTube-like creator communities. People create channels, publish videos, discover creators, subscribe to channels, and participate through likes, comments, and playlists.

## Current rebuild status

- Product branch: `rebuild/youtube-style-video-platform`
- Current phase: **Phase 0 — new product foundation**
- Home screen: responsive discovery feed with clearly labelled sample cards; samples do not represent real creators or playable uploads.
- Upload, processing, public playback, comments, channel subscriptions, notifications, moderation decisions, and monetization are planned but not enabled yet.
- Authentication/security foundation is retained; the new product requires its own dedicated database.

## Product principles

- Creator-owned channels and user-generated videos are the core content model.
- New uploads remain private/quarantined until validation, moderation, and processing gates pass.
- Private object keys and provider references stay server-side; never expose storage credentials or raw private media URLs.
- Copyright complaints, safety reports, appeals, privacy controls, and admin auditability are product requirements—not post-launch add-ons.
- Monetization and live streaming are later phases, not prerequisites for the first usable release.
- Demo content must be unmistakably labelled and must never be presented as real user content.

## Technology

- Next.js App Router, React, TypeScript
- PostgreSQL and Prisma
- NextAuth credentials authentication
- bcrypt password hashing
- Resend transactional email
- Private object storage and video processing provider: **not selected yet**

## Local setup

1. Use Node.js 20.10 or newer.
2. Create a **new, empty database dedicated to the video platform**. Do not reuse an existing application database.
3. Copy `.env.example` to `.env.local` and set the new database URLs and a strong `NEXTAUTH_SECRET`.
4. Run `npm install`.
5. Run `npx prisma validate` and `npx prisma generate`.
6. Apply only the new video-platform migration chain after the migration baseline is reviewed.
7. Run `npm run dev`.

## Validation

- `npm run prisma:validate`
- `npm run typecheck`
- `npm test`
- `npm run build`

Never point CI, development migrations, or test scripts at Preview or Production data. Do not enable media uploads or public playback until the relevant security, privacy, copyright, moderation, and operational checkpoints pass.
