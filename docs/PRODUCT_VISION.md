# NexaFilm Product Vision

## Product definition

NexaFilm is a creator-driven video sharing community. Viewers discover videos and channels; creators own channels and manage their work; the platform provides safe upload, processing, distribution, community interaction, and transparent creator tools.

The product is **not** a film catalogue, licensed OTT library, premium movie subscription service, or movie-rental platform.

## Core user journeys

### Viewer
1. Discover a personalized video feed.
2. Search videos and channels.
3. Open a video, view its channel, and see related content.
4. Subscribe to channels.
5. Like and comment where the creator permits it.
6. Save videos to Watch Later and curated playlists.
7. Review viewing history and manage privacy controls.
8. Report harmful content or submit a copyright concern.

### Creator
1. Create a user account.
2. Create and customize one channel.
3. Upload a video with title, description, thumbnail, language, tags, and visibility.
4. Track upload, scanning, transcoding, moderation, and publication states.
5. Publish only after all release gates pass.
6. Review analytics and respond to community activity.
7. Manage comments, remove content, and handle claims/appeals.

### Moderator / operator
1. Review safety reports, copyright claims, and policy signals.
2. Inspect evidence through restricted tooling.
3. Apply documented decisions with reason codes and immutable audit events.
4. Support appeals, privacy requests, and account enforcement.
5. Monitor upload pipeline health, abuse, availability, and service integrity.

## Product scope

### First release
- Account and profile
- Creator channel
- Upload lifecycle
- Private media storage
- Safe transcoding and playback delivery
- Public/private/unlisted visibility
- Search and discovery
- Channel subscriptions
- Likes, comments, playlists, and Watch Later
- Content reports and basic moderator console
- English/Tamil-first UI and responsive mobile web

### Later releases
- Shorts feed and richer recommendations
- Notifications and creator analytics
- Monetization eligibility, advertising/sponsorship, revenue reporting and payouts
- Live streaming
- Native mobile apps
- Advanced community posts and creator collaboration

## Non-negotiable safeguards

- Never trust file extensions or browser-supplied media facts; validate file signatures, size, duration, codecs, and checksums server-side.
- Upload into a private quarantine area. No direct public bucket access.
- Use short-lived playback authorization; check video status, visibility, channel state, account state, and moderation decisions on every grant.
- Enforce creator ownership and authorization server-side.
- Provide reporting, copyright complaint, counter-notice/appeal, and takedown procedures before public upload is enabled.
- Apply age-appropriate restrictions and content policies with qualified legal review.
- Collect only the analytics data required; avoid retaining raw IP addresses or unnecessary viewer identifiers.
- Use human review for high-impact content enforcement and maintain appeal paths.
- Keep payments, ad delivery, and payouts disabled until a separate monetization design and owner approval.

## UX quality bar

- A recognizable product identity without copying another service's visual assets or exact UI.
- Fast, predictable discovery with clear information hierarchy.
- A mobile-first layout with excellent touch targets and keyboard support.
- Useful empty, loading, retry, denied, processing, and success states.
- Tamil and English copy must both feel designed—not machine-fitted.
- Accessible contrast, semantic landmarks, screen-reader labels, visible focus, and reduced-motion support.
