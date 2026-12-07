# NexaFilm Phase 3 — Workers Free CPU Feasibility

**Prepared:** 2026-12-06 (Asia/Kolkata)  
**Checkpoint:** No-cost local feasibility benchmark  
**Status:** controlled 5 MiB non-final part + native DigestStream chunk-size screen PASS locally (p95 5.00–6.55 ms); actual HTTP ingress chunk coalescing and remote Cloudflare CPU remain UNVERIFIED / AT RISK  
**Scope:** Existing test-only Worker + local Miniflare R2 simulation only  
**Purchase policy:** All additional purchases, including Workers Paid, are deferred until the final consolidated cost review.

## 1. Purpose

Determine whether the current Cloudflare Worker byte-counting and streaming-hash path is plausibly compatible with the Workers Free CPU budget before considering any further subscription. The existing local Worker + Miniflare proof passed 21 correctness checks, but it did not measure CPU time against the account plan limit.

Cloudflare's official Workers limits page (last updated 2026-11-25) lists Workers Free at 100,000 requests/day and **10 ms CPU per HTTP request**. Workers Paid permits up to **5 minutes CPU per HTTP request** (default 30 seconds). CPU time measures execution of Worker code; waiting for network I/O does not count. The page also states the incoming request-body limit depends on the Cloudflare zone plan, not the Workers plan; Free and Pro zones list 100 MB. Therefore the Worker plan's CPU limit and the zone's request-body limit must be evaluated independently.

Reference: https://developers.cloudflare.com/workers/platform/limits/

## 2. Strict no-purchase / no-remote boundary

- Do not activate Workers Paid or any other paid add-on. The user explicitly deferred all remaining purchases until the final cost review.
- Do not create an R2 bucket, deploy or modify a remote Worker, enable a remote binding, add a route/domain, or transfer any bytes to Cloudflare.
- Do not connect the NexaFilm database, issue upload capabilities, or use creator/user content.
- Do not create API tokens or ask the user for credentials.
- Use only synthetic bytes and the existing fixture at `tests/fixtures/cloudflare-r2-local/`, with its local-only configuration and Miniflare R2 state.
- Keep the current Cloudflare R2 Paid subscription unchanged; it is already active. Workers Free remains the account's currently shown Workers plan.

## 3. Benchmark scope

Instrument and measure the existing hot path without changing its security behavior:

1. Part capability HMAC verification and claim validation.
2. Streaming byte counting and SHA-256 digest updates.
3. `FixedLengthStream` enforcement and local multipart `uploadPart` path.
4. Completion-manifest verification and final local object-size check.

Implemented in the test-only Worker and fixture test runner on the rebuild branch. Use synthetic payload sizes of **1 MiB, 8 MiB and 64 MiB**. The 8 MiB size matches the previously proposed remote synthetic proof; 64 MiB represents the proposed production part size. The runner performs two warm-ups followed by ten measured exact-length uploads per size, verifies every response's actual bytes and SHA-256, and deletes the local multipart/object state after each iteration. The existing overflow/underflow/disconnect/replay and manifest checks still run first. No real upload feature or remote binding is introduced.

For each success-path size, run at least two warm-up iterations followed by ten measured iterations. Record median (p50), p95 and maximum for:
- synchronous CPU-heavy sections (hash updates and token/signature verification);
- total handler wall time;
- byte count and checksum result.

Separate CPU-section timing from elapsed stream/wall time. The emitted `localScreeningEstimateMs` sums token-verification promise elapsed time, digest initialization/finalization, and active synchronous meter-transform section time. Token verification elapsed time may include async scheduling, so the sum is a conservative proxy rather than true CPU accounting; it may overstate active CPU and still omits Workerd/platform internals. `meterActiveMs` and `hashUpdateMs` are nested diagnostics and must not be added together. Stream and client wall time are reported separately. Do not count waiting on local I/O as Worker CPU.

## 4. Measurement interpretation

Local `performance.now()`/Workerd timing is a **screening estimate only**. It is not Cloudflare's authoritative billed CPU metric and cannot establish that a deployed invocation meets the Workers Free limit.

Use **8 ms** as an internal screening target (20% headroom against the documented 10 ms Free limit), not as proof of remote plan compatibility:
- Local p95 above 8 ms: mark Free-plan compatibility as **AT RISK** and investigate lower CPU work per request, digest strategy or part sizing before any remote test.
- Local p95 at or below 8 ms: mark only **LOCAL SCREENING PASS**; remote CPU remains unverified.
- Correctness, exact byte limits, no-buffering and abort behavior must continue to pass independently of timing.

A future remote CPU confirmation would require a separately approved isolated deployment and inspection of Cloudflare invocation CPU-time telemetry. That remote action is outside this no-cost checkpoint and must not be performed implicitly.

## 5. Acceptance criteria

- [x] Instrumentation is confined to the explicitly local-only test fixture and is absent from NexaFilm production routes.
- [x] No account, subscription, bucket, Worker deployment, binding, route, secret or database change was made.
- [x] Branch-scoped GitHub Actions workflow completed fixture typecheck, all 21 existing local proof checks and the CPU benchmark successfully (run #3, commit `822c54b65aef880519dedc1f2d8052534c3eb132`).
- [x] Measurements cover 1 MiB, 8 MiB and 64 MiB synthetic cases with two warm-ups and ten measured runs each (runs #3/#4 and native comparisons).
- [x] p50/p95/max CPU-section estimates and wall times are recorded separately.
- [x] Existing local proof checks pass; TypeScript and source checks pass.
- [x] No whole-request buffering is introduced.
- [x] Overflow, underflow, disconnect and replay protections remain intact.
- [x] Report labels local measurements as screening estimates, not Cloudflare platform CPU telemetry.

## 6. Measured result — AT RISK (2026-12-06)

GitHub Actions run [#3 — NexaFilm Local Workers CPU Feasibility](https://github.com/Prakash7920/movieshub/actions/runs/47661933786), source commit `822c54b65aef880519dedc1f2d8052534c3eb132`:

- Fixture dependency installation: PASS.
- Fixture TypeScript validation: PASS.
- All 21 existing local proof checks: PASS.
- Benchmark: 2 warm-ups and 10 measured exact-size uploads for each of 1 MiB, 8 MiB and 64 MiB: PASS.
- No whole-body buffering or remote R2 binding was introduced; existing overflow, underflow, disconnect, owner, replay and manifest checks passed.

| Synthetic part | Local screening estimate p50 | p95 | Max | Meter-active p95 |
|---|---:|---:|---:|---:|
| 1 MiB | 15.00 ms | 18.55 ms | 19.00 ms | 18.55 ms |
| 8 MiB | 118.50 ms | 124.55 ms | 125.00 ms | 124.10 ms |
| 64 MiB | 921.50 ms | 943.65 ms | 945.00 ms | 943.20 ms |

Separate stream wall-time p95: 35.55 ms, 317.15 ms and 2,154.65 ms respectively. Client wall-time p95: 38.96 ms, 321.34 ms and 2,183.47 ms respectively.

**Independent replication — run #4** (commit `b409a192e3b646cd0157cf923f0d47efc13d4a24`, workflow [#4](https://github.com/Prakash7920/movieshub/actions/runs/47662197348)) also passed TypeScript and all 21 existing checks, then repeated the two-warm-up/ten-measurement benchmark. Meter-active p95 was **20.55 ms (1 MiB), 146.65 ms (8 MiB), 1,099.2 ms (64 MiB)**; local screening-estimate p95 was 20.55 ms, 146.65 ms and 1,099.2 ms respectively. The exact timings varied from run #3, but every size again exceeded the 8 ms target. This reinforces **AT RISK** without turning the local benchmark into a Cloudflare CPU measurement.

**Decision: AT RISK.** Every size exceeded the internal 8 ms screening target, including 1 MiB. This is a warning that the current per-request streaming SHA-256/byte-meter path may not fit a 10 ms CPU budget. These are local Workerd `performance.now()` measurements on a GitHub-hosted runner, not Cloudflare's authoritative per-invocation CPU telemetry. Token verification is async elapsed time (which may include scheduling); the local estimate is not a pure CPU counter. The results cannot prove that a deployed Worker would exceed Cloudflare's limit, but they are sufficient to block any claim of Workers Free compatibility pending redesign and a later, separately approved remote measurement.

No Workers Paid purchase is recommended or triggered by this result. The user deferred all additional purchases until final consolidated cost review. Keep Workers Free unchanged and keep remote deployment/creator uploads blocked.

**Native optimization follow-up:** the local crypto.DigestStream prototype and baseline comparison are complete; see Section 8. It reduces local digest-path elapsed time by about 4–5×, but standard 8 MiB and 64 MiB parts remain above the internal 8 ms screen. Continue with the minimum valid 5 MiB non-final part and bounded chunk-size comparison before making any Workers Free compatibility claim.

## 7. Exit decision

The result must be one of:
- **LOCAL SCREENING PASS** — measured p95 is at or below 8 ms, with no claim of remote compatibility;
- **AT RISK** — local p95 exceeds 8 ms or the measurements are unstable;
- **BLOCKED** — local Workerd timing cannot provide an adequate CPU estimate.

Workers Paid purchase and remote proof remain deferred until the final consolidated cost review. Creator uploads and public playback remain NO-GO.


## 8. Native streaming digest comparison — local optimization PASS, plan status still AT RISK (2026-12-06)

The follow-on local-only prototype and comparison are recorded in `docs/PHASE_3_WORKERS_CPU_OPTIMIZATION_EVALUATION.md`. Workflow [#11](https://github.com/Prakash7920/movieshub/actions/runs/47664065976) passed fixture TypeScript and all 28 listed local proof/benchmark checks. Full application CI [#437](https://github.com/Prakash7920/movieshub/actions/runs/47664065974) also passed.

Native `crypto.DigestStream("SHA-256")` versus existing `@noble/hashes` baseline (p95, local Workerd elapsed-time proxies):

| Part size | JS baseline hash update | Native DigestStream write | Native screening estimate |
|---|---:|---:|---:|
| 1 MiB | 19.10 ms | 4.65 ms | 4.65 ms |
| 8 MiB | 148.10 ms | 33.55 ms | 34.00 ms |
| 64 MiB | 979.55 ms | 184.15 ms | 185.70 ms |

Native digest writes are serialized with maximum one in-flight writer operation, and the transform awaits each write. The known `abc` vector and independent 8 MiB Node SHA-256 match; all original byte-cap, ownership, replay, manifest, overflow, underflow, disconnect and abort checks remain PASS.

**Decision:** native DigestStream is a successful local optimization (about 4–5× lower digest-path elapsed time), but ordinary non-final R2 parts must be at least 5 MiB and the 8 MiB and 64 MiB local results remain above the internal 8 ms target. Workers Free compatibility therefore remains **AT RISK / UNVERIFIED**, not PASS or a proven remote failure. The local timings include writer scheduling/backpressure and cannot be treated as Cloudflare CPU telemetry. No purchase, remote deployment or creator upload is authorized.

**Next local investigation:** measure the minimum valid 5 MiB non-final part and compare bounded input chunk sizes (64 KiB, 256 KiB and 1 MiB) using native DigestStream. Preserve exact byte counting, a single in-flight digest write, independent SHA-256, FixedLengthStream, cancellation/abort, and no whole-body buffering. Keep all purchases deferred until the final consolidated cost review.


## 9. Minimum 5 MiB non-final part and chunk-size screen — PASS (controlled local stream only)

Local workflow [#19](https://github.com/Prakash7920/movieshub/actions/runs/47665589549) completed successfully: fixture TypeScript PASS; 30 named correctness/benchmark checks PASS. Full NexaFilm CI [#457](https://github.com/Prakash7920/movieshub/actions/runs/47665589577) also completed successfully.

Each benchmark iteration completed a true local two-part multipart object: first part 5 MiB (non-final), second part 1 MiB (final), final object exactly 6 MiB. Four configurations ran two warm-ups + ten measured completions each: JS baseline 256 KiB, native DigestStream 64 KiB, 256 KiB and 1 MiB. Chunk boundaries were generated by an internal test-only Worker ReadableStream with highWaterMark 0; exact chunk sizes/counts were asserted.

| Configuration | Observed chunks | Native digest / JS hash p95 | Local screening p95 | Stream wall p95 |
|---|---:|---:|---:|---:|
| JS baseline / 256 KiB | 20 × 256 KiB | 87.00 ms | 97.10 ms | 157.20 ms |
| Native / 64 KiB | 80 × 64 KiB | 6.55 ms | 6.55 ms | 71.75 ms |
| Native / 256 KiB | 20 × 256 KiB | 5.00 ms | 5.00 ms | 74.55 ms |
| Native / 1 MiB | 5 × 1 MiB | 4.55 ms | 5.55 ms | 123.75 ms |

256 KiB is the best balanced local candidate in this test: 5.00 ms local screening p95, 74.55 ms stream wall p95, and only 20 digest writes. 1 MiB has slightly lower digest p95 but higher end-to-end wall time; 64 KiB causes more digest writes and the highest native digest p95.

**Critical limitation:** The initial loopback HTTP sender wrote each requested block size but the local Workerd HTTP bridge surfaced all three sizes to the Worker as 4 KiB input chunks. Those HTTP-sender measurements were discarded. The successful benchmark therefore isolates the Worker streaming-hash pipeline using exact synthetic chunks; it does not prove real HTTP ingress will preserve 64 KiB–1 MiB chunks.

**Current plan decision:** controlled local stream-path PASS; actual HTTP ingress/coalescing and Cloudflare platform CPU remain **AT RISK / UNVERIFIED**. Do not infer Workers Free production compatibility, activate Workers Paid, deploy remote resources or enable creator uploads from this test.

**Next local task:** evaluate a bounded chunk-coalescing TransformStream on the actual local HTTP Request.body path, with 64 KiB/256 KiB/1 MiB target buffers. Record maximum retained bytes, input/output chunk counts, p50/p95/max digest timings, stream wall time and backpressure. Preserve one active DigestStream write, exact byte counting, FixedLengthStream, exact SHA-256, cancellation and exactly-once abort. Keep the whole request unbuffered and no remote resource/purchase.
