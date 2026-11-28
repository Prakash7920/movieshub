# NexaFilm Video Platform — Initial Architecture

## Architectural boundaries

- **Web application:** Next.js App Router for public discovery, authenticated viewer journeys, channel pages, and creator tools.
- **Identity:** NextAuth credentials flow, verified email, hashed passwords, session revocation, and rate limiting.
- **Database:** PostgreSQL via Prisma. The new schema models users, channels, videos, private asset references, engagement, playlists, reports, moderation cases, copyright claims, and audit events.
- **Media plane:** private object storage plus a separately selected processing/delivery provider. No provider is configured in this reset.
- **Moderation plane:** report intake, copyright claims, review queues, policy decisions, appeals, and append-only audit events.
- **Operations:** isolated migrations, CI, observability, backup/restore, abuse response, and staged release controls.

## Data safety

- The video schema stores opaque storage object keys and provider references, not raw public source URLs or signed upload/playback URLs.
- Video and asset states are separate. A video is not public merely because an upload completed.
- Public availability requires an approved state transition after media validation, processing, moderation, visibility and account checks.
- User deletion, content deletion, legal holds, and audit retention require explicit data-lifecycle policies before production.

## Database migration boundary

The previous OTT migration history is removed from this rebuild branch. It remains in Git history for historical traceability only. The old OTT Neon database is not reused, reset, migrated, or deleted by this code cleanup. A new empty video-platform database and a fresh migration baseline must be provisioned and validated in a separate checkpoint before any database deployment.

## Provider selection

Do not create a paid account, storage bucket, transcoding job, CDN resource, payment configuration, or upload capability during the repository reset. Compare provider cost, regional availability, privacy controls, access-token support, upload resumability, transcoding, captions, deletion, and audit evidence first.
