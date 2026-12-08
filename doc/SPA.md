# GrabPages Web Application Design and Implementation Specification

## Status

Target: post-1.0 work, nominally release 2.

This document describes the hosted web product. It is not part of the v0.9.0
or initial locally executed desktop release. Desktop Windows, macOS, and Linux
builds remain the supported release-1 execution model.

## 1. Recommendation

Keep the web application and desktop application in this repository. Share the
Vue user interface, option schemas, crawl policies, progress events, and
orchestration logic. Do not combine the runtime implementations into one
bundle.

The web version requires a server-side Chromium service. A static Vue
deployment by itself cannot provide the requested behavior because browser
cross-origin policy prevents it from loading and inspecting arbitrary sites
from the GrabPages origin. The server-side service is also responsible for
secrets, quotas, URL safety, PDF generation, cancellation, and cleanup.

Do not rewrite the crawler as a first step. Evolve the existing
`PageAdapter` boundary and extract environment-specific output and transport
adapters.

## 2. User experience

The user visits `https://grabpages.countinglight.com`, authenticates through
Cloudflare Access, configures the same crawl settings as the desktop
application, and starts a crawl.

The browser shows the crawl as a server-owned job:

1. The user submits a validated crawl request.
2. The service creates a job and returns its identifier.
3. The browser receives progress over Server-Sent Events or short polling.
4. The user may cancel the active job.
5. When complete, the user downloads a single PDF to the user's local
   Downloads folder.
6. Temporary server output expires and is deleted.

The hosted application must not promise that arbitrary sites are accessible.
Authentication-protected sites, CAPTCHAs, anti-bot challenges, geofenced sites,
and pages that prohibit crawling may fail with a visible per-page diagnostic.

## 3. Release-2 goals

- Reuse the desktop crawl configuration and visual language.
- Produce the same ordering, scope, extraction, and manifest semantics.
- Stream progress and cancellation to the SPA.
- Download completed PDFs locally without requiring a desktop installation.
- Restrict access through Cloudflare Access at launch.
- Apply per-user concurrency, crawl-size, duration, and bandwidth limits.
- Keep generated site content and PDFs temporary.
- Prevent the crawler from accessing internal, local, metadata, or reserved
  network destinations.
- Deploy from `master` only after validation passes.

## 4. Non-goals

- Browser-only arbitrary-site crawling.
- Defeating authentication, paywalls, CAPTCHAs, or anti-bot controls.
- Reusing the user's browser cookies or session.
- Long-term storage of source pages or completed PDFs.
- Guaranteeing public availability without an identity gate.
- Exposing unrestricted shell, proxy, fetch, or browser-debug capabilities.
- Supporting a large anonymous workload at launch.

## 5. Repository layout

Retain a monorepo and introduce the following logical areas:

```text
shared/
  contracts/                 Crawl options, events, jobs, errors
  policies/                  URL, scope, and crawl policy logic
  crawl/                     Environment-independent orchestration

src/
  components/                Shared Vue UI
  composables/
    useDesktopCrawlSession.ts
    useWebCrawlSession.ts

electron/
  ...                        Desktop transport and local filesystem adapters

web/
  worker/                    Cloudflare API and access-verification edge
  crawler/                   Hosted Chromium adapter/worker
  migrations/                D1 schema, if D1 is selected
  wrangler.grabpages.jsonc

doc/
  SPA.md
```

Use a transport interface behind the Vue composable rather than adding
environment conditionals throughout components:

```ts
interface CrawlTransport {
  start(options: CrawlOptions): Promise<JobId>
  subscribe(jobId: JobId, onEvent: (event: CrawlEvent) => void): () => void
  cancel(jobId: JobId): Promise<void>
  download(jobId: JobId): Promise<Blob>
}
```

The Electron transport continues to use IPC. The web transport calls the
authenticated API.

## 6. Runtime architecture

```mermaid
flowchart LR
    U[Authenticated user] --> A[Cloudflare Access]
    A --> S[Cloudflare static assets / SPA]
    A --> W[API Worker]
    W --> Q[Job queue]
    Q --> C[Hosted Chromium crawl worker]
    C --> N[Public target websites]
    W --> D[(Job metadata)]
    C --> R[(Temporary R2 PDF storage)]
    S -->|SSE or polling| W
    S -->|authorized download| W
    W --> R
```

### 6.1 Edge and static SPA

- Serve built Vue assets from Cloudflare.
- Protect both the SPA and API with the same Access application/policy.
- Send security headers, including a restrictive Content Security Policy.
- Keep all API calls same-origin.
- Do not put Cloudflare or browser-service secrets in client code.

### 6.2 API Worker

The API validates identity and requests, creates jobs, returns status/events,
accepts cancellation, and issues authorized download responses.

The initial API surface is:

| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/api/jobs` | Validate options and create a job |
| `GET` | `/api/jobs/:id` | Read job status and manifest |
| `GET` | `/api/jobs/:id/events` | SSE progress stream |
| `POST` | `/api/jobs/:id/cancel` | Request cancellation |
| `GET` | `/api/jobs/:id/download` | Download completed PDF |
| `DELETE` | `/api/jobs/:id` | Delete temporary job output |

Every operation authorizes the job owner. A job identifier is not an
authorization credential.

### 6.3 Crawl execution

Long browser work must not run inside a normal request handler. Queue jobs or
hand them to a dedicated browser execution service. A Durable Object or
equivalent job coordinator may own one active job, event ordering, and
cancellation state.

The crawler reuses:

- `CrawlOptions` and Zod validation.
- `CrawlOrchestrator`.
- traversal and URL scope policy.
- robots policy.
- content extraction and confidence policy.
- PDF assembly.

Desktop-specific concerns are removed from the orchestrator:

- filesystem writing;
- Electron `BrowserWindow`;
- local dialogs and IPC;
- permanent output paths.

Introduce an output store abstraction:

```ts
interface PdfOutputStore {
  write(jobId: JobId, pdf: Uint8Array, manifest: CrawlManifest): Promise<void>
}
```

The desktop implementation writes a chosen local path. The web implementation
writes an expiring private R2 object.

## 7. Network and crawler security

Cloudflare Access is the launch authorization layer, not the complete
security model.

Any user-supplied URL is treated as attacker-controlled network input. The
backend must defend against server-side request forgery (SSRF) and abuse even
when all users are authenticated.

### 7.1 URL policy

The crawler accepts only absolute `http:` and `https:` URLs. Before navigation,
and again before each redirect and subresource fetch:

1. Reject URL credentials.
2. Resolve all DNS records.
3. Reject loopback, private, link-local, multicast, reserved, and cloud
   metadata destinations.
4. Pin or revalidate the resolved destination for the browser request.
5. Reject unsupported or privileged ports.
6. Restrict redirects to destinations that pass the same policy.
7. Apply host and path scope policy from the final start-page URL.

The browser must not be able to reach internal Cloudflare services, the
deployment control plane, worker APIs, local files, or metadata endpoints.
Tests must cover DNS rebinding, alternative IP representations, redirect
chains, and subresource escape attempts.

### 7.2 Browser isolation

- Use a dedicated headless Chromium worker with minimum privileges.
- Disable file access and extension installation.
- Disable remote debugging outside the controlled service.
- Separate untrusted page JavaScript from API credentials.
- Do not forward the user's access token to target websites.
- Prevent the target page from receiving service or cloud credentials.
- Terminate the browser session at the end of each job.

### 7.3 Resource limits

Defaults should be substantially lower than the desktop limits:

| Resource | Initial web limit |
| --- | ---: |
| Active jobs per user | 1 |
| Pages per job | 50 |
| Maximum duration | 10 minutes |
| Navigation timeout | 30 seconds |
| Quiet wait | 1,000 ms |
| Output PDF size | 100 MB |
| Downloads per job | 3 or short retry window |
| Jobs per user per hour | 3-5 |

Enforce global concurrency and cost budgets in addition to per-user limits.
Abort jobs that exceed CPU, memory, elapsed-time, network-response-size, or
rendered-page-count limits.

### 7.4 Temporary storage

- Store completed PDFs in private object storage.
- Use short retention, initially one hour.
- Return downloads through the authenticated API; do not publish public URLs.
- Delete the PDF after download retention expires.
- Store only the minimum job metadata required for progress and recovery.
- Do not retain crawled page bodies or rendered page PDFs after assembly.

Saving the final PDF on the user's computer does not require the server to keep
a permanent copy.

## 8. Identity and authorization

### 8.1 Launch policy

Reuse the proven Cloudflare Access policy from the separate application after
auditing it for GrabPages:

- Protect `/` and `/api/*`.
- Use an explicit user/group allowlist for the private preview.
- Verify the Cloudflare Access JWT at the application boundary.
- Derive the user identifier from trusted identity claims.
- Reject missing, expired, wrong-audience, or wrong-team JWTs.
- Do not rely on the existence of a Cloudflare cookie alone.

The API and background job consumer use the authenticated internal user
identifier. A client-provided user ID is never trusted.

### 8.2 Later public policy

Moving to public access requires a deliberate security review and usually
adds:

- stronger registration/abuse controls;
- account-level quotas and audit records;
- billing or hard daily cost caps;
- CAPTCHA or equivalent proof-of-human controls when abuse warrants it;
- explicit terms governing authorized crawling.

## 9. Job model

Suggested persisted state:

```ts
interface CrawlJob {
  id: string
  ownerId: string
  state: 'queued' | 'running' | 'cancelling' | 'complete' | 'failed' | 'cancelled'
  options: CrawlOptions
  manifest: CrawlManifest
  progress: {
    phase: CrawlPhase
    completed: number
    total: number
    message: string
  }
  createdAt: string
  startedAt?: string
  finishedAt?: string
  expiresAt: string
  errorCode?: string
  outputObjectKey?: string
}
```

Do not persist access tokens, browser cookies, target response bodies, or
download contents in the job record.

Cancellation is cooperative and enforced at navigation, page rendering, PDF
assembly, and queue-dispatch boundaries. Cancelling a running job should not
create a success-shaped partial PDF.

## 10. Error contract

Return structured, non-secret errors:

- `INVALID_REQUEST`
- `ACCESS_DENIED`
- `JOB_NOT_FOUND`
- `JOB_LIMIT_REACHED`
- `CONCURRENT_JOB_LIMIT_REACHED`
- `UNSAFE_DESTINATION`
- `ROBOTS_BLOCKED`
- `PAGE_TIMEOUT`
- `JOB_TIMEOUT`
- `OUTPUT_TOO_LARGE`
- `CRAWLER_UNAVAILABLE`
- `JOB_FAILED`
- `JOB_CANCELLED`
- `OUTPUT_EXPIRED`

Do not return stack traces, DNS internals, cloud identifiers, filesystem
paths, or browser service URLs to the client.

## 11. Shared UI behavior

Preserve the Vue property dialogs, tooltips, progress view, cancellation, and
manifest summary.

Replace the desktop output-path picker with a download-ready completion
panel. The SPA must clearly state:

- a server performs the crawl;
- only public, authorized pages should be submitted;
- the generated PDF is temporary and downloaded to the local device;
- authentication and quotas apply;
- failure or cancellation may leave no downloadable result.

## 12. Testing

### Unit tests

- shared option validation;
- canonical URL and scope policy;
- redirect and duplicate behavior;
- IPv4/IPv6 private-address classification;
- alternative IP notation and DNS rebinding defense;
- extraction and PDF assembly;
- job authorization and owner isolation.

### Integration tests

- Access-protected SPA and API;
- queue-to-crawler job lifecycle;
- progress, cancellation, failure, retry, and expiration;
- private-network denial through redirects and subresources;
- PDF download authorization;
- cleanup after success, failure, cancellation, and expiry.

### Security tests

- localhost and metadata targets;
- internal hostnames and CNAME rebinding;
- redirect-to-private targets;
- iframe/image/subresource SSRF;
- oversized pages and slow responses;
- concurrent-job and quota bypass attempts;
- cross-user job enumeration;
- malformed or replayed access tokens.

### Acceptance test

An authenticated user enters a public test-site URL, crawls a bounded set of
pages, observes progress, cancels one run, completes another, and downloads a
valid PDF to the local device. The temporary object is removed when retention
expires.

## 13. Deployment

Create a GitHub Actions workflow that:

1. Runs `npm run typecheck`.
2. Runs `npm test`.
3. Runs the web production build.
4. Verifies the Cloudflare configuration without exposing secrets.
5. Deploys only after `master` validation succeeds.
6. Publishes a deployment summary and health-check result.

Store account, token, Access audience, and service bindings in GitHub
environment secrets or Cloudflare-managed configuration. Never commit local
Wrangler state, credentials, cookies, or `.dev.vars`.

Initially use a protected GitHub environment with manual approval for
production deployment. Add an automated health endpoint that confirms:

- Worker availability;
- configuration readiness;
- queue/browser-service connectivity;
- storage readiness without exposing infrastructure identifiers.

## 14. Incremental implementation plan

### Phase A: Refactoring without web deployment

1. Extract shared transport types from `GuiApi`.
2. Decouple `CrawlOrchestrator` from `node:fs` output.
3. Introduce browser and output-store interfaces.
4. Keep Electron as the reference implementation.
5. Add compatibility tests proving identical crawl manifests and PDFs.

### Phase B: Authenticated private web preview

1. Add a Cloudflare Pages/Workers SPA shell.
2. Configure Cloudflare Access.
3. Add job API, queue, durable coordinator, and hosted Chromium adapter.
4. Add strict SSRF and resource-limit policies.
5. Add temporary R2 output and authorized downloads.
6. Deploy only to an allowlisted test group.

### Phase C: Operational hardening

1. Add cost and abuse dashboards.
2. Load-test target concurrency and browser failure recovery.
3. Verify cleanup and retention automatically.
4. Conduct a dedicated security review and SSRF validation.
5. Perform a release rehearsal and recovery drill.

### Phase D: Broader release

Consider broader access only after limits, support, cost, legal/robots policy,
and incident handling are accepted.

## 15. Open decisions

These decisions should be made before Phase B implementation:

1. Cloudflare Browser Rendering service versus a dedicated isolated container
   browser service.
2. Durable Object, D1, or another durable source of truth for jobs.
3. Queue semantics and retry ownership.
4. Whether canceled/failed jobs may offer partial manifest downloads.
5. Exact per-user quotas and paid-tier behavior.
6. PDF retention period.
7. Whether `robots.txt` may be disabled for authenticated users; the
   recommended default remains mandatory respect with no launch-time override.
8. Which Cloudflare Access claims from the existing application are stable
   enough to reuse.

## 16. Release-1 impact

None of the SPA work should block v0.9.0 or the release-1 desktop polish
process. The only release-1 changes recommended for future compatibility are:

- preserve the shared crawl contracts;
- retain the `PageAdapter` boundary;
- avoid Electron-specific types in shared policies;
- avoid baking filesystem paths into the crawl result model;
- add tests before moving orchestration code.

The current Electron releases remain the path for locally executing GrabPages
and storing PDFs directly on the user's computer.
