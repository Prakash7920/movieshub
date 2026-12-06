# NexaFilm Phase 3 — Cloudflare Remote Proof Approval & Cost/Decommission Plan

**Prepared:** 2026-12-05 (Asia/Kolkata)  
**Checkpoint:** Documentation and approval planning only  
**Status:** PLAN PREPARED — NOT APPROVED FOR EXECUTION  
**Related evidence:** Local Worker + Miniflare R2 simulation PASS (21 checks) on source commit `c25ad4824e4cdffe1a8bc94d4258c11b0ccb474a`  
**Production decision:** Creator uploads, remote media transfer and public playback remain NO-GO.

## Current status update — 2026-12-06 (Asia/Kolkata)

The owner has since activated the **R2 Paid** subscription. Dashboard evidence shows the R2 Overview page, zero current R2 usage for the displayed period, and the Subscriptions row **R2 Paid — renews 2027-01-06**. A read-only R2 bucket inventory request returned `total_count: 0`; no bucket exists. **Workers Free remains Active.** The Subscriptions page still presents Workers Paid as an optional upgrade at $5/month plus usage.

The user has now explicitly deferred **all remaining purchases**, including Workers Paid, until the final consolidated cost review. Do not recommend or trigger another purchase during intermediate checkpoints. No additional paid add-ons are approved. The previously recorded USD $15 pre-tax budget remains a planning target, not a guaranteed invoice cap.

This update does not approve remote proof execution. No bucket creation, remote binding, Worker deployment, route/domain change, NexaFilm database integration, creator upload capability or byte transfer is authorized. The next no-purchase checkpoint is the local-only Workers Free CPU feasibility benchmark in `docs/PHASE_3_WORKERS_FREE_CPU_FEASIBILITY.md`.


## 1. Purpose and strict boundary

This plan defines one small, isolated proof of the Cloudflare Worker ingress + real R2 multipart behavior that the local Miniflare test cannot establish.

The proof is limited to a single synthetic 8 MiB part and two boundary-failure attempts. It is not a production deployment, a NexaFilm upload feature, a creator pilot or permission to transfer user media.

**Nothing in this plan authorizes account activation or resource creation.** Before separate explicit approval, do not:

- Complete Cloudflare R2 checkout or activate an R2 subscription.
- Add a payment method, upgrade a plan or change billing settings.
- Create an R2 bucket, configure a remote R2 binding or deploy a Worker.
- Configure a custom domain, DNS record, zone route or public NexaFilm endpoint.
- Create or issue a real creator UploadIntent capability, connect the NexaFilm database, or transfer creator/user media.
- Create AWS resources or change AWS/IAM/Organizations settings.

The current local fixture remains local-only. A future remote proof must use a separately reviewed remote-only configuration and must not silently change the local fixture's default.

## 2. Exact target and account prerequisites

| Item | Proposed target | Current state / approval blocker |
|---|---|---|
| Cloudflare account | Existing user-owned account shown in screenshot; full Account ID was supplied by the owner and is intentionally not duplicated in this repository | **Account ID identified from user screenshot (2026-12-05); not yet confirmed as an isolated proof-only account.** |
| Workers account state | Screenshot shows one Workers application, `movieshub`, marked **No active routes**; account subdomain is configured; Usage panel showed 0 / 100,000 requests today and 0 / 200,000 Observability events today | Snapshot only. It does not establish R2 subscription, bucket inventory, R2 usage, billing state or whether there are other account-level services. |
| Account isolation | Existing account already contains a `movieshub` Worker; it is not a pristine proof-only account by default | Account owner must confirm that all existing resources are NexaFilm-related and accept account-wide plan/limit impact. Verify R2 Overview, subscriptions, buckets and billable usage read-only before execution. Use a separate account if unrelated resources or R2 usage are present. |
| Cloudflare zone | **None / N/A** | Use a temporary `workers.dev` subdomain only. No owned domain, DNS change, custom domain or zone route is required by this plan. |
| Worker | `nexafilm-r2-remote-proof` | Not created |
| Worker URL | Account's `workers.dev` subdomain | Subdomain availability/activation must be verified; stop if Cloudflare requires adding a real zone |
| R2 bucket | `nexafilm-r2-proof-20261205-<8-char-random>` | Not created; unique suffix to be generated only after approval |
| Bucket storage class | **Standard** | Do not use Infrequent Access |
| R2 location hint | `apac` | Best-effort performance hint only; not a guaranteed region or India data-residency commitment |
| R2 jurisdiction | Default | Synthetic, non-personal bytes only. Do not use this plan for regulated or residency-sensitive data. |

Cloudflare documents that `workers.dev` can expose a Worker without onboarding a custom domain; it is treated as a Free website. The route is therefore the smallest candidate for this isolated proof. If the account does not already permit a `workers.dev` route, do not attach a NexaFilm domain as a workaround. See [Workers routes and domains](https://developers.cloudflare.com/workers/configuration/routing/) and [workers.dev](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/).

Cloudflare R2 must be enabled by completing the dashboard checkout flow for an R2 subscription. The included R2 free monthly allowance does not remove this activation step. The account owner must review the checkout page and billing terms before approving it. See [R2 — Get started](https://developers.cloudflare.com/r2/get-started/).

### Screenshot evidence received (2026-12-05)

The user supplied a Cloudflare dashboard screenshot showing:
- Account ID and the account's `workers.dev` subdomain in Account details. The exact identifier is intentionally kept out of tracked repository documentation.
- Workers application list: **1–1 of 1**, with the existing Worker named `movieshub`, marked **No active routes**.
- Usage panel at the time of capture: **0 / 100,000 Requests today** and **0 / 200,000 Observability events today**.
- The page showed an **Upgrade** control.

This is evidence that the account ID and a `workers.dev` subdomain have been identified, and that the visible Workers list contained one inactive-route application at capture time. It is **not** evidence that R2 is already subscribed, that no R2 buckets or billable use exist, that all other account products are empty, or that the account is dedicated to this proof. The counters are a "Today" snapshot, not a cost cap or a monthly R2 meter.

The account owner must next inspect **Storage & databases → R2 → Overview** without clicking checkout, and inspect Billing → Subscriptions / Billable Usage read-only. Confirm whether R2 is activated, whether any buckets/objects or billable R2 usage exist, and whether the Workers plan is Free or Paid. Also confirm that the existing `movieshub` Worker is NexaFilm-related and that the account has no unrelated workloads. Workers Paid and Workers spending limits are account-wide; a spending limit can affect every Worker on the account and does not cover R2. See [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/) and [Cloudflare spending limits](https://developers.cloudflare.com/billing/manage/spend-management/).

### R2 checkout price screenshot received (2026-12-05)

The user supplied the R2 subscription checkout/pricing screen. It displayed:

- Standard storage: **10 GB-month included per month**, then **$0.015 per additional GB-month**.
- Class A operations: **1 million included per month**, then **$4.50 per additional million**.
- Class B operations: **10 million included per month**, then **$0.36 per additional million**.
- The page explicitly says the displayed pricing applies to Standard storage only; other storage classes are billed separately.
- **Total Due Now: $0.00**.
- **Due Monthly: $0.00 + additional usage**, with applicable taxes/fees noted.
- The page displays the button **"Add R2 subscription to my account"**.

Interpretation: this is the subscription checkout offer, and the account owner has not confirmed pressing the add-subscription button. Record R2 as **not yet activated / checkout still pending**. The $0.00 amounts are the quote shown at screenshot time, not a guarantee that future usage, taxes or fees will be zero. The free-tier allowances are monthly and apply to Standard storage only. The screenshot does not show existing bucket/object inventory, R2 usage-to-date, other storage classes, account billing history, or subscription list. Those remain unverified.

**Safety decision:** do not press **Add R2 subscription to my account** until the account owner separately approves subscription activation after seeing the current account's billing and R2 inventory. Next, return to R2 Overview without completing checkout and inspect the account's existing bucket/usage state if the dashboard allows read-only access. Then inspect Billing → Subscriptions / Billable Usage without changing anything.

Official current Cloudflare documentation reviewed on 2026-12-05 confirms the R2 subscription checkout prerequisite and monthly Standard free-tier allowances/rates: [R2 Get started](https://developers.cloudflare.com/r2/get-started/), [R2 pricing](https://developers.cloudflare.com/r2/pricing/). Cloudflare's spending limits do not include R2 and do not guarantee a maximum invoice: [Spending limits and alerts](https://developers.cloudflare.com/billing/manage/spend-management/).

### Dashboard navigation clarification (2026-12-05)

The user supplied a second screenshot of the Cloudflare mobile navigation. Under **Storage & databases**, the visible product entry is **R2 Object Storage**; there is no separately listed **Overview** item in the navigation drawer. The prior checkout screenshot is the page reached from this R2 Object Storage entry and shows the `Add R2 subscription to my account` action.

This is consistent with Cloudflare's current getting-started instructions: select Storage & databases → R2 → Overview, then complete checkout to add an R2 subscription if one is not present. In the mobile UI shown, **R2 Object Storage** is the user-visible entry corresponding to that R2 product page; the first-time checkout screen is currently displayed. Do not treat the missing "Overview" label as a navigation error, and do not press the subscription button to make the Overview/bucket dashboard appear. [Cloudflare R2 Get started](https://developers.cloudflare.com/r2/get-started/).

Because the R2 product page is currently gating access behind subscription checkout, the R2 bucket inventory and R2 usage meter cannot be established from the supplied screenshots. The next read-only check is to open **Manage Account → Billing → Subscriptions** (scroll the left navigation drawer down if needed, or use dashboard Quick search for Billing) and inspect existing subscriptions / billable usage without editing anything. This does not activate R2.

### Billing → Subscriptions screenshot received (2026-12-05)

The user supplied the Cloudflare mobile **Billing → Subscriptions** screen. The visible evidence shows:

- The **Subscribed** tab is selected.
- Under Product → Compute, **Workers Free** is listed with status **Active**.
- A separate card offers **Upgrade to Workers Paid** for **$5/month plus usage**; the Upgrade action is visible but has not been selected.
- The screen's visible portion does not show an R2 subscription row. Do not infer from this cropped viewport alone that no R2 subscription exists; the complete product list may continue below the fold.
- The screenshot does not establish monthly billable usage, R2 operations/storage consumed, payment method details or invoice history.

Interpretation: current visible subscription evidence supports **Workers Free Active**. Workers Paid upgrade is not shown as active and must not be activated during this checkpoint. R2 subscription status remains **unverified** until the full subscribed-products list is inspected or R2 status is otherwise confirmed.

**Next read-only step:** inspect the **Billable usage** tab and the lower portion of the Subscriptions list (scroll below the visible Workers Free row) to check for an R2 product/subscription entry. Do not tap Upgrade, activate R2, add a payment method or change spend limits. Capture the current billing-period usage only; avoid sharing full payment-card details or sensitive billing identifiers.

### Billing → Billable usage screenshot received (2026-12-05)

The user supplied the Cloudflare **Billing → Billable usage** screen. The visible evidence shows:

- The **Billable usage** tab is selected.
- Period selector: **Current Month**.
- Granularity: **Daily** selected; **Month to date** is available but not selected.
- The page warns that data is refreshed daily and is for estimation only; monthly calendar views may not align with the actual billing period; the display includes only product activity that would be reflected on the bill.
- The visible **Spectrum** product panel says **No data**.
- A billable-usage notification configuration prompt is displayed; no notification rule is shown as configured in this screenshot.
- No Workers or R2 product usage chart/row is visible in the captured portion.

Interpretation: this screenshot proves only that the visible Spectrum panel has no data for the selected Current Month/Daily view. It does **not** prove that Workers or R2 usage is zero, that no billable charges exist elsewhere on the page, or that R2 is subscribed/unsubscribed. The page itself states that figures refresh daily and are estimates. Workers/R2 usage and billable amounts remain unverified until their own product panels/rows are visible and the relevant date range is confirmed.

**Next read-only step:** scroll further down on the same Billable usage page and capture the Workers and R2 product sections (or any indication that no further product sections exist). Do not configure notifications, change spend limits, download billing data, upgrade Workers, activate R2 or alter payment settings. After the billable-usage product list is reviewed, inspect the remaining Subscriptions list to the bottom for any R2 row.

### Billing → Billable usage Month-to-date screenshot received (2026-12-05)

The user supplied a follow-up screenshot with the period still set to **Current Month** and **Month to date** selected (Daily is unselected). The visible Spectrum card still displays **No data**. The screenshot shows the bottom of the Spectrum card with "Learn more" and "View analytics" links.

No Workers or R2 billable-usage panel/row is visible in this screenshot. The capture does not establish whether additional product cards exist farther down, and no conclusion is made that Workers/R2 usage or charges are zero. The only supported finding is: **Spectrum Month-to-date panel = No data**. This billing page's earlier notice says usage data is refreshed daily and is for estimation purposes only.

**Next read-only step:** inspect the Subscriptions tab by scrolling below the already-visible Workers Free entry and capture the rest of the subscribed-products list to determine whether an R2 subscription row exists. Do not click Upgrade, Add R2 subscription or any billing action.

### Billing → Subscriptions lower-page screenshot received (2026-12-05)

The user supplied a further screenshot of **Billing → Subscriptions → Subscribed** after scrolling below the Workers Paid offer. The visible lower-page state shows:

- The subscribed-products table contains **Compute → Workers Free — Active** as the only visible subscribed product row.
- No R2 subscription row appears in the displayed subscribed-products list.
- The Payment method section states **No payment method on file** and offers an **Add** action.
- The Workers Paid offer remains a separate **$5/month plus usage** upgrade card; the screenshot does not show Workers Paid as subscribed.
- No payment method has been added and no subscription/upgrade button has been pressed.

**Conclusion from the combined screenshots:** Workers Free is active; R2 is not listed as an active subscription in the visible subscribed-products list; Workers Paid is not shown as active; and no payment method is on file. This is strong account-dashboard evidence that R2 remote proof is not currently enabled. It does not establish the full historical invoices, account-level non-Workers products or R2 usage from an earlier period.

**Execution gate:** adding a payment method and activating an R2 subscription are billable account changes. Workers Paid would be a recurring $5/month subscription plus any applicable usage. The previously proposed USD $15 pre-tax operational budget remains a stop/go budget, not a guaranteed invoice cap because R2 is outside Workers spending limits. The account owner must separately and explicitly approve (a) adding a payment method, (b) one R2 subscription activation, and (c) one month of Workers Paid up to the stated budget before any of those actions. Do not infer approval from the user sharing screenshots or saying "start" to the read-only verification task.

### Explicit spending approval received from account owner (2026-12-05)

The user explicitly approved the exact four-item spending scope requested in the conversation:

1. Add one primary payment method to the Cloudflare billing profile.
2. Activate one R2 subscription for the remote proof account.
3. Activate Workers Paid for one month at the displayed **$5/month plus usage** price.
4. Accept a **USD $15 pre-tax operational budget**, understanding it is **not a guaranteed invoice cap** because R2 usage is not covered by Workers spending limits.

This records approval in principle for those billing actions only. It does **not** mean any of them has been executed. The Cloudflare dashboard still showed no payment method on file, Workers Free Active, no R2 subscription row in the visible subscribed-products list, and a Workers Paid upgrade offer. No billing/account action has been performed by the assistant.

The user has **not** separately approved creation of the remote R2 bucket, deployment of the proof Worker, enabling a remote R2 binding, creating public routes, transferring synthetic bytes or running the 8 MiB provider proof. Those remain separately gated. Do not conflate billing approval with infrastructure/deployment approval.

**Execution responsibility:** payment credentials and any 3-D Secure confirmation must be entered by the account owner directly in Cloudflare's secure dashboard. Do not ask the user to post card number, expiry, CVV, bank OTP, PayPal password or other payment credentials in chat. The assistant has no connected Cloudflare billing-control action in this session and must not claim to have added a payment method or activated subscriptions.

Official Cloudflare instructions require a primary payment method to purchase Cloudflare products: Billing → Subscriptions → Payment methods → Add Payment Method → enter details / complete issuer 3-D Secure if required → review details → Confirm. See [Create billing profile](https://developers.cloudflare.com/billing/get-started/create-billing-profile/). Cloudflare's R2 setup requires an R2 subscription, and subscription activation requires an existing billing profile/payment method. See [R2 Get started](https://developers.cloudflare.com/r2/get-started/).

### Cloudflare connector scope check (2026-12-06)

The Cloudflare connector session was tested again after the ChatGPT UI displayed an intermittent "Your Cloudflare connection has expired" card.

**Successful calls:**
- `whoami` returned the connected Cloudflare profile.
- `GET /accounts` returned the user's one Cloudflare account.
- `GET /accounts/{account_id}/workers/scripts` succeeded and returned the existing `movieshub` Worker.
- `GET /accounts/{account_id}/workers/subdomain` succeeded and returned the configured subdomain.

**Blocked read calls:**
- `GET /accounts/{account_id}/subscriptions` returned HTTP 403, Cloudflare error 10000: Authentication error. The connector explicitly stated this connection was not granted a scope accepted by the endpoint and requested **Billing Read** (`billing:read`) or Billing Write. Only **Billing Read** is needed for this project; do not grant Billing Write.
- `GET /accounts/{account_id}/billing/usage` returned HTTP 403, error 10000: Authentication error, requesting **Billing Read** (`billing:read`). Only this read scope is needed.
- `GET /accounts/{account_id}/billing/spend-policies` returned HTTP 403, error 10000: Authentication error, requesting Billing Read or Billing Write. Only Billing Read is needed for inspection; no write scope is requested.
- `GET /accounts/{account_id}/r2/buckets` and `GET /accounts/{account_id}/r2/metrics` returned HTTP 403, Cloudflare error **10042: "Please enable R2 through the Cloudflare Dashboard."** The R2 product is not yet enabled for this account. OpenAPI metadata for List Buckets lists **Workers R2 Storage Metadata Read** as an accepted read-only API token permission. This is the least-privilege permission required for the bucket inventory read after R2 is enabled. Do not grant R2 Storage Write or R2 Object Read/Write for the metadata inventory step.
- The ChatGPT UI continued to show a "Reconnect Cloudflare" card even while the connector's basic identity/account-list and Workers read requests succeeded. Treat this as a partial authorization/UI state, not proof that every Cloudflare API permission is available.

**Least-privilege reauthorization request:** when the user taps the Reconnect card in ChatGPT, authorize only:
1. **Billing Read** (`billing:read`).
2. **Workers R2 Storage Metadata Read** (the R2 bucket metadata/list permission).

Do not request Billing Write, Workers R2 Storage Write, Workers R2 Storage Read, account-wide administrator permissions, or any unrelated scopes. If the OAuth consent screen does not expose these scopes individually, stop and capture the actual options rather than accepting a broad permission bundle by default.

This reauthorization is for read-only visibility only. It does not activate R2, add a payment method, upgrade Workers, create a bucket, deploy a Worker, or authorize byte transfer.

## 3. Plan and request-size constraints

### Worker ingress

- Route: `workers.dev`; no custom zone.
- Cloudflare documents a **100 MB** maximum incoming Worker request body for Free and Pro websites. The documented maximum depends on the website/zone plan, not the Workers compute plan. The `workers.dev` route is treated as a Free website.
- The test's largest body is **8 MiB + 1 byte = 8,388,609 bytes**, comfortably below 100 MB. This test does not validate the proposed 64 MiB production part size or any 4 GiB source policy.
- Workers Free has 100,000 requests/day and a **10 ms CPU limit per request**. Workers Paid starts at **$5/month**, includes 10 million requests and 30 million CPU milliseconds per month, and allows a longer CPU limit (default 30 seconds, configurable up to 5 minutes). The 8 MiB streaming-hash operation may exceed Free's 10 ms CPU allowance.
- **Plan selection for an approved run:** use Workers Paid for no more than one billing period, starting at $5/month, so the proof is not invalidated by an avoidable 10 ms CPU ceiling. Keep the default 30-second per-request CPU limit; do not raise it. If the $5 recurring subscription is not explicitly approved, do not upgrade and do not run the remote proof. See [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) and [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/).

The Workers Paid compute plan does not raise the `workers.dev` request-body limit; the 100 MB route limit remains the relevant ingress constraint. A single 8 MiB request is within that limit.

### R2 multipart

Cloudflare documents multipart uploads with part sizes from 5 MiB to 5 GiB, with the final part allowed to be smaller. One 8 MiB final part is therefore inside the documented range. The proof must use a known-length stream when calling `uploadPart`; the local fixture already uses `FixedLengthStream` for this purpose. See [R2 upload objects](https://developers.cloudflare.com/r2/objects/upload-objects/) and [R2 Workers API](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/).

## 4. Exact test design and allowed operations

### Synthetic test data

- Three independent deterministic synthetic byte streams, each generated at test time; no real video, image, document or personal data.
- Exact-success stream: **8,388,608 bytes**.
- Overflow stream: **8,388,609 bytes** (one byte above the reserved limit).
- Underrun stream: **8,388,607 bytes** (one byte below the reserved limit).
- Maximum client-to-Worker request payload across the three attempts: **25,165,824 bytes (24 MiB)**.
- One test-only object prefix: `proof/phase-3/<random-run-id>/`.
- No use of any production NexaFilm owner, channel, draft, UploadIntent, database row or authentication secret.

### Maximum test operations

One exact-size attempt and two negative boundary attempts only. No retries, parallel sessions or repeated runs within this approval.

| Operation | Maximum |
|---|---:|
| Create multipart upload | 3 |
| UploadPart attempts | 3 |
| Complete multipart upload | 1 (exact-size case only) |
| Abort multipart upload | 2 (overflow and underrun) |
| HeadObject / size verification | 2 |
| ListParts / narrow multipart-state verification | 3 |
| DeleteObject | 1 |
| Worker HTTP invocations | 20 |
| R2 Class A operations budget | 20 |
| R2 Class B operations budget | 10 |
| Test bucket | 1 |
| Worker script | 1 |

List only the specific test multipart upload/part state required to verify cleanup. Do not list arbitrary account buckets or unrelated objects. Do not perform `GetObject`, public reads, object copies, batch operations, inventory jobs, media transforms or downloads.

### Execution sequence after separate approval

1. Recheck the account ID, account isolation, billing state, R2 free-tier headroom, Workers subscription price and the selected `workers.dev` URL. Stop if any value differs from this plan.
2. Create the one private Standard R2 bucket with the `apac` location hint and default jurisdiction. No public bucket/domain access and no public access tokens.
3. Deploy the dedicated proof Worker with only the R2 binding and test-only configuration. Do not change the app's runtime environment, database, Vercel environment or existing local fixture.
4. Run the exact 8,388,608-byte case. Require the Worker to count actual streamed bytes, complete the one-part multipart upload, and verify provider `HEAD.size = 8,388,608`. Record the provider ETag as opaque and independently compare the streaming SHA-256 with the synthetic payload's independently computed SHA-256.
5. Run the 8,388,609-byte overflow attempt once. It must fail, abort once, leave no completed object and prove that no over-limit part/object remains accepted in R2.
6. Run the 8,388,607-byte underrun attempt once. It must fail, abort once and leave no completed object.
7. Verify the exact provider-side object/part state, capture sanitized evidence and immediately delete the one successful synthetic object.
8. Stop immediately on unexpected storage state, unplanned extra requests, repeated failure, billing deviation or any requirement to widen permissions, CPU limits, request sizes or test scope.

### Acceptance criteria

- Exact 8 MiB body succeeds and the completed R2 object has exactly 8,388,608 bytes.
- The provider ETag is stored and treated as opaque; integrity uses independently verified SHA-256 rather than an assumed ETag encoding.
- The +1 byte case is rejected and aborted without an over-limit accepted part or completed object.
- The −1 byte case is rejected and aborted without a completed object.
- The test cannot access arbitrary bucket keys, list the account, read objects, or choose arbitrary keys/upload IDs/part numbers.
- Every failure aborts at most once. No public object access or creator upload capability exists.
- All created objects and incomplete multipart uploads are removed before sign-off.

Any provider-side acceptance of an oversized part, inability to prove actual bytes accepted, residual partial object, unexpected permission or billing requirement is an automatic **FAIL**. A failed proof does not authorize a production workaround.

## 5. Cost estimate and spend controls

All prices below are USD, before applicable taxes, currency conversion or payment-provider fees. Cloudflare's published pricing and the account's actual billing cycle must be checked again immediately before approval because pricing and account usage can change.

### Published pricing relevant to this one test

| Cost component | Published terms | Planned use |
|---|---|---|
| Workers Paid subscription | Starts at **$5/month**; includes 10M requests/month and 30M CPU milliseconds/month | One monthly subscription, only after separate approval |
| Workers additional usage | $0.30 per additional million requests; $0.02 per additional million CPU milliseconds | Expected $0; set Workers usage spending limit to $1 |
| R2 Standard storage | 10 GB-month included/month; then $0.015/GB-month | One 8 MiB object held only long enough to verify and delete |
| R2 Class A | 1M operations included/month; then $4.50 per million | Budget at most 20 operations |
| R2 Class B | 10M operations included/month; then $0.36 per million | Budget at most 10 operations |
| R2 egress | Free | No object download; no egress planned |
| R2 delete / abort multipart | Free operations | Use for immediate cleanup |

Sources: [R2 pricing](https://developers.cloudflare.com/r2/pricing/), [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/), and [R2 operation classes](https://developers.cloudflare.com/r2/pricing/).

### Approval ceiling

- **Target expected provider usage charge: $0 for R2**, provided the dedicated account has its unused included R2 allowance and the operation counts stay within this plan.
- **Proposed one-month all-in operational budget: USD $15 before taxes and conversion**, including the $5 Workers Paid subscription and a buffer for unexpected small usage charges.
- The Workers usage spend limit must be set to **USD $1** before the test. This limit applies across the Cloudflare account and excludes the $5 subscription and R2 charges.
- Configure an account-wide budget email alert at **USD $10** where available; it is a notification, not a blocker.
- Check the R2 free-tier headroom and billable usage before creating the bucket and immediately after teardown. If the isolated account is not new/unused or its free allowance is already consumed, stop and recalculate before approval.

**Critical cost limitation:** Cloudflare's current spending-limit feature covers Workers and Durable Objects, not R2. Workers limits exclude the subscription fee, and Cloudflare says usage metering/enforcement may lag and a spending limit does not guarantee a maximum invoice. Therefore **USD $15 is a project stop/go budget, not a guaranteed hard invoice cap**. The R2 test must not proceed if a hard invoice ceiling is required. No unapproved overage, plan extension or repeat run is permitted. See [Cloudflare spending limits and alerts](https://developers.cloudflare.com/billing/manage/spend-management/) and [billing FAQ](https://developers.cloudflare.com/billing/understand/faq/).

Workers Paid and R2 are recurring/usage-billed subscriptions, not a permanent one-off purchase. Cloudflare states cancellations take effect at the end of the current billing period and advises making downgrades at least 24 hours before the billing date (UTC); unused subscription fees are not refunded. Schedule the downgrade/cancellation during the same billing period, before the next renewal. See [Cancel Cloudflare subscriptions](https://developers.cloudflare.com/billing/manage/cancel-subscription/).

## 6. Data location and privacy

- Bucket location hint: `apac`, selected only as a best-effort proximity hint for expected Asia-Pacific access.
- Cloudflare states location hints are best-effort and are not a guarantee of where data is stored. Do not describe this as India residency or as a compliance guarantee.
- Jurisdiction: default; do not put personal, regulated, confidential or creator content in this bucket.
- The test uses only synthetic, non-identifying bytes and one opaque test run ID.
- No NexaFilm app database, AWS account, existing R2 bucket, Vercel secret, user credential, real UploadIntent or creator-upload flow is involved.

See [R2 data location](https://developers.cloudflare.com/r2/reference/data-location/).

## 7. Logs and evidence retention

- Explicitly disable persistent Workers Observability/Workers Logs for this proof Worker (`observability.enabled = false`); do not enable Workers Traces, R2 Data Access Logs, Logpush, analytics exports or third-party telemetry.
- Use only a live, temporary `wrangler tail` session if request diagnostics are essential. Do not emit body bytes, bearer/capability tokens, signatures, account secrets, full object keys, personal IDs or source-media metadata.
- Capture only sanitized facts needed for the test: timestamp, test case, request/response status, byte count, abort count, object size, opaque ETag, SHA-256, and a redacted Cloudflare Ray/request reference.
- Keep the sanitized project evidence locally for **30 days** after PASS/FAIL, then delete temporary raw logs and payload files. Do not store the synthetic payload in Git or a project database.
- Cloudflare's account Audit Logs are provider-managed and retained for **18 months**; that retention cannot be shortened in this test plan. Administrative create/delete events may remain in the account audit trail. No audit-log export to another service is planned.

See [Workers Logs](https://developers.cloudflare.com/workers/observability/logs/workers-logs/), [Observability datasets and retention](https://developers.cloudflare.com/observability/logs/datasets/) and [Audit Logs v2](https://developers.cloudflare.com/fundamentals/account/account-security/audit-logs/).

## 8. Decommission and billing close-out

Complete every step immediately after the test, whether it passes or fails:

1. Stop sending requests. Abort every remaining multipart upload. Verify that the bucket has **zero incomplete multipart uploads**.
2. Verify that the one successful test object is deleted and that no completed object remains. Delete the test bucket.
3. Delete the proof Worker and its `workers.dev` route. Confirm the endpoint no longer serves the proof.
4. Revoke the temporary Cloudflare API token, remove temporary Worker secrets and environment variables, and delete local credential files and temporary payload/state files.
5. Confirm persistent Workers Logs, Traces, R2 Data Access Logs and Logpush were never enabled; remove any accidentally created observability configuration.
6. Review Billing → Billable Usage and the invoice estimate for Workers, R2 and Observability. Record the final amounts and compare them to the USD $15 operational budget.
7. Cancel/downgrade the Workers Paid subscription to Free before the next monthly renewal (at least 24 hours before the UTC billing date). Cancel the R2 subscription if the billing page provides that option and the account owner confirms the billing consequences. Cloudflare may continue to process usage charges after cancellation; keep the payment method until final usage is settled.
8. Verify the subscription status and renewal date in Billing → Subscriptions. A deleted bucket or Worker alone does **not** cancel a paid subscription.
9. Retain only the sanitized 30-day PASS/FAIL evidence. Do not leave a test bucket, route, Worker, token, secret, completed object or multipart session behind.

Cloudflare cancellation guidance: [Cancel subscriptions](https://developers.cloudflare.com/billing/manage/cancel-subscription/) and [billing FAQ](https://developers.cloudflare.com/billing/understand/faq/).

## 9. Approval record — deliberately incomplete

Execution remains **NO-GO** until the account owner explicitly approves this exact scope.

- [x] Account ID and configured `workers.dev` subdomain identified from owner-provided dashboard screenshot; full Account ID intentionally not copied into this repository.
- [ ] Account owner confirms the existing `movieshub` Worker belongs to NexaFilm and confirms no unrelated Workers or account workloads.
- [x] R2 checkout screenshot recorded: subscription button still pending; page shows $0.00 due now and $0.00 + additional usage monthly, with Standard free-tier allowances/rates. No subscription activation inferred or performed.
- [x] Billing → Subscriptions screenshots show Workers Free Active; Workers Paid is an unselected $5/month + usage offer; the lower-page subscribed-products list shows no R2 subscription row; Payment method says `No payment method on file`.
- [x] Billable Usage screenshots captured for Current Month / Daily and Current Month / Month to date; visible Spectrum panel says `No data` in both views. Data refreshes daily and is estimated. No Workers/R2 billable panel is visible in the captures; this is not proof of zero Workers/R2 usage or charges.
- [x] Lower-page Subscribed-products screenshot captured; no R2 subscription row is displayed. Payment method is absent. R2 bucket/object inventory and R2 free-tier headroom remain unverified because R2 is not activated.
- [ ] `workers.dev` subdomain/route availability confirmed for the proof Worker; zone remains **N/A**.
- [x] Account owner explicitly approved adding one primary payment method and activating one R2 subscription (2026-12-05); actions remain unexecuted pending secure dashboard entry.
- [x] Account owner explicitly approved one month of Workers Paid at $5/month plus usage (2026-12-05); activation remains unexecuted pending payment method and user-side billing workflow.
- [x] Account owner accepted the USD $15 pre-tax operational budget (2026-12-05), understanding it is not a guaranteed invoice cap.
- [ ] APAC location hint/default jurisdiction and synthetic-only data use accepted.
- [ ] 8 MiB exact / +1 / −1 test scope, 20 Class A / 10 Class B operation ceiling, log retention and decommission steps accepted.
- [ ] Explicit approval to create the one bucket and deploy the one temporary Worker received.

**Until every required approval item is complete:** no Cloudflare account action, billing change, bucket, Worker, remote binding, DNS/zone change, upload or byte transfer is permitted.

## 10. Official references reviewed on 2026-12-05

- [R2 — Get started and R2 subscription checkout](https://developers.cloudflare.com/r2/get-started/)
- [R2 pricing and free monthly allowance](https://developers.cloudflare.com/r2/pricing/)
- [R2 multipart upload and part-size rules](https://developers.cloudflare.com/r2/objects/upload-objects/)
- [R2 Workers API and known-length streams](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/)
- [R2 data location and location hints](https://developers.cloudflare.com/r2/reference/data-location/)
- [Workers limits and incoming request-body limits](https://developers.cloudflare.com/workers/platform/limits/)
- [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/)
- [Workers spending limits and exclusions](https://developers.cloudflare.com/billing/manage/spend-management/)
- [Workers routes and domains](https://developers.cloudflare.com/workers/configuration/routing/)
- [workers.dev subdomains](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/)
- [Workers Logs and retention](https://developers.cloudflare.com/workers/observability/logs/workers-logs/)
- [Observability dataset retention](https://developers.cloudflare.com/observability/logs/datasets/)
- [Audit Logs v2 retention](https://developers.cloudflare.com/fundamentals/account/account-security/audit-logs/)
- [Cloudflare subscription cancellation](https://developers.cloudflare.com/billing/manage/cancel-subscription/)
- [Cloudflare billing FAQ](https://developers.cloudflare.com/billing/understand/faq/)

## 11. Read-only connector inventory follow-up — 2026-12-06

The Cloudflare connector was used for read-only account inventory after the local ingress benchmark. These results supersede earlier screenshots in this document that predate R2 subscription activation.

- The account-list request returned one account. The account identifier is deliberately omitted from this document.
- The Worker scripts inventory returned the existing `movieshub` Worker. Its API response had `routes: null`; no active route was reported. This is an inventory result only; no Worker was created, modified or deployed.
- The Workers subdomain read endpoint succeeded and confirmed that a subdomain is configured. The subdomain value is intentionally not reproduced here.
- The R2 List Buckets endpoint succeeded with `buckets: []` and `total_count: 0`. The inventory therefore confirms that no R2 bucket currently exists in this account.
- The subscriptions endpoint returned HTTP 403 / Cloudflare error 10000 because the connector does not have the accepted **Billing Read** (`billing:read`) scope. The ChatGPT reconnect screen separately displayed **“Requested scopes are not allowed for connector”**. Billing subscription state could not be independently verified through the API. Do not request Billing Write as a workaround.
- Owner-supplied Cloudflare dashboard evidence dated 2026-12-06 records **R2 Paid — renews 2027-01-06** and **Workers Free — Active**. Treat this as screenshot evidence; the API subscription endpoint remains blocked. The user has deferred any remaining purchases, including Workers Paid, pending a consolidated cost review.

**Checkpoint result:** Workers inventory, configured subdomain and empty R2 bucket inventory are **READ-ONLY PASS**. Billing subscription API verification is **BLOCKED** by the connector scope allow-list. Cloudflare feedback was submitted for the reconnect-scope failure (submission ID `4ae30087-6766-46e3-aa2e-ae38a0d8fd8b`).

**Strict boundary:** no Billing Write scope, subscription change, spend-policy change, bucket creation, Worker deployment, route/domain change, secret, remote binding, object, upload, creator capability, database, or Production resource was created or modified. The remote 8 MiB provider proof remains **NOT APPROVED / NO-GO** until the separately required owner approvals and least-privilege prerequisites are satisfied.
