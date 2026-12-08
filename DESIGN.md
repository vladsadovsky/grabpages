# GrabPages Design Specification

## 1. Problem

Given a starting URL, GrabPages must discover linked HTML pages, constrain
discovery to a user-selected interpretation of the same domain, stop at a
configured link depth, render the discovered pages in a deterministic order,
and create one aggregated PDF.

The application must provide:

1. A desktop GUI for macOS, Windows, and Linux.
2. A command-line interface suitable for unattended automation.
3. The same crawl engine and ordering semantics in both interfaces.
4. Chromium-based rendering so JavaScript-generated pages and links are
   represented.
5. Clear progress, cancellation, and per-page diagnostics.

## 2. Goals

- Crawl a static or JavaScript-rendered website from a single URL.
- Support exact-host and registrable-domain scope policies.
- Support breadth-first, depth-first, and DOM-link-order traversal.
- Render only `text/html` pages.
- Produce a single valid PDF in the order shown in the crawl manifest.
- Keep data local and expose no privileged Node API to crawled pages.
- Provide a silent/headless command-line mode whose only normal success output
  is the requested file.

## 3. Non-goals for the first release

- Crawling sites that require an interactive login.
- Defeating access controls, CAPTCHAs, or anti-bot measures.
- Running arbitrary user-provided scripts during crawling.
- Full-fidelity browser extensions, service-worker emulation, or downloads.
- Optical text extraction from images or canvas content.
- PDF/A certification.
- Editing page order after crawling in the M0-M3 prototype.

## 4. Vocabulary

- **Depth 0** is the start page.
- A **page** is the HTML document at a canonical URL after redirects.
- **Traversal order** is the deterministic order in which pages enter the
  manifest.
- **Exact-host scope** accepts only URLs whose hostname matches the final
  starting-page host.
- **Registrable-domain scope** accepts sibling subdomains only when they share
  the same registrable domain.
- **Silent mode** suppresses progress output and emits only warnings/errors.

## 5. Functional requirements

### 5.1 Input

The GUI and CLI accept:

| Setting | Default | Constraint |
| --- | ---: | --- |
| Start URL | Required | HTTP or HTTPS |
| Maximum depth | 2 | 0-20 |
| Traversal | Breadth-first | BFS, DFS, or DOM order |
| Scope | Exact host | Exact host or registrable domain |
| Path scope | Any path | Any path or start URL directory |
| Exclude home page | Auto (off for a home-page start URL) | Boolean |
| Exclude common utility pages | No | Boolean |
| Maximum pages | 100 | 1-10,000 |
| Page timeout | 30 seconds | 1-300 seconds |
| Quiet/network wait | 250 ms | 0-30,000 ms |
| PDF page size | A4 | A4, Letter, or Legal |
| Orientation | Portrait | Portrait or landscape |
| Respect robots.txt | Yes | Boolean |

The prototype supports public pages and site data available without
authentication. A CLI output path is required.

### 5.2 Link discovery

For every rendered HTML document:

1. Resolve every `a[href]` in DOM order.
2. Wait for the configured loading condition and quiet interval.
3. Ignore `mailto:`, `tel:`, `javascript:`, `file:`, data, and other
   non-network URLs.
4. Remove URL fragments.
5. Keep query strings because they can identify distinct documents.
6. Compare normalized URLs to prevent trivial duplicates.
7. Apply scheme, content-type, scope, depth, and page-count policies.

Links introduced by normal JavaScript after page load are eligible for
discovery. The product does not guarantee discovery of links hidden behind
intentional user interaction, lazy infinite scrolling, or a script that runs
indefinitely.

To avoid a site's shared navigation causing unrelated branches to be crawled,
the user may restrict links to the start URL directory and/or exclude the
site's root page. For example, a start URL at
`/education/first-aid-room/index.php` has the directory prefix
`/education/first-aid-room/`. These controls are independent: domain scope
decides which hosts are permitted, while path scope decides which paths below
those hosts are permitted.

### 5.3 Redirects and duplicates

- A redirect is followed as part of loading a queued URL.
- The final response URL is the page identity.
- If another queued URL redirects to an already visited page, the duplicate is
  marked `skipped` with reason `redirect-duplicate`.
- URL fragments never create a distinct page.
- A URL is enqueued at most once.

### 5.4 Traversal

Children retain DOM discovery order.

- **Breadth-first** uses a FIFO frontier. All pages at depth N are processed
  before pages at depth N+1.
- **Depth-first** uses a LIFO frontier. DOM discovery order is preserved by
  pushing children in reverse order.
- **DOM order** behaves like depth-first traversal for this tree and is an
  explicit UI/CLI option to avoid implying a pre-existing site hierarchy.

The manifest is the authoritative traversal order and is never reordered by
parallel PDF rendering.

### 5.5 Rendering and PDF

Each manifest page is loaded sequentially in an isolated hidden Chromium
window, discovered, and printed while the page is still loaded. This avoids a
second navigation solely for PDF capture. Captured PDFs are then copied in
manifest order into the output document.

The prototype defaults to print CSS and starts each source page on a new PDF
page. Original navigation controls, scripts, and external requests are not
copied as executable content into the PDF.

The generated PDF contains:

- A cover/index page for successful multi-page runs.
- Every successfully printed source page.
- A final diagnostic section only if one or more pages failed.

### 5.6 Content extraction policy

Rendering modes:

1. **Full page** — faithful page rendering.
2. **Auto clean** (default) — render the extracted main content when the configured
   confidence threshold is met; otherwise obey the fallback policy.
3. **Clean only** — require a qualifying extraction and mark the page failed
   when it is uncertain. This mode never falls back.

Extraction order:

1. Honor the site's print CSS unless screen CSS is explicitly selected.
2. Prefer a visible `<main>` or `[role="main"]`, then `<article>`.
3. Apply Mozilla Readability when the selected strategy permits it.
4. Remove explicit navigation landmarks and narrow, link-heavy legacy layout
   columns, plus boilerplate signatures repeated across multiple crawled pages.
5. Preserve or remove tables, images/figures, and code according to policy.
6. Require minimum extracted text and confidence thresholds.
7. Fall back to the original full page only in Auto clean mode when enabled.

Discovery always reads the untouched full DOM. Extraction affects PDF rendering
only. Each manifest entry records extraction mode, confidence, and the reason
for fallback when applicable.

The output manifest records source URL, final URL, title, depth, parent,
status, page count, and error.

### 5.7 Cancellation and failures

Cancellation:

- Stops frontier work and PDF rendering as soon as the current operation can
  safely terminate.
- Preserves the latest manifest.
- Never writes an output file with a success-shaped partial result unless the
  user explicitly requests partial export.

Per-page errors are visible and do not crash the application. Fatal
configuration, browser, manifest, or output errors are propagated.

### 5.8 CLI

The CLI is a headless application entry point and does not automate a visible
GUI.

```bash
grabpages \
  --url "https://example.com/docs" \
  --depth 3 \
  --order breadth-first \
  --scope exact-host \
  --output "./example-docs.pdf" \
  --silent
```

Supported M0-M3 options:

```text
--url <url>
--depth <number>
--order breadth-first|depth-first|dom-order
--scope exact-host|domain
--max-pages <number>
--timeout <seconds>
--quiet-ms <milliseconds>
--respect-robots
--no-respect-robots
--page-size A4|Letter|Legal
--landscape
--output <path>
--manifest <path>
--silent
--json
--help
--version
```

Exit codes:

| Code | Meaning |
| ---: | --- |
| 0 | Complete success |
| 1 | Invalid arguments or configuration |
| 2 | Crawl/browser failure |
| 3 | PDF rendering/assembly failure |
| 4 | Filesystem/output failure |
| 5 | No pages rendered |
| 130 | Cancelled |

With `--silent`, successful runs write nothing to stdout or stderr. With
`--json`, machine-readable final status is written to stdout.

## 6. Security and safety requirements

- The application shell enables context isolation and disables Node integration.
- Only a narrow typed preload API is exposed to the Vue renderer.
- The crawl browser is separate from the application browser window.
- Crawled pages cannot open new windows, initiate downloads, or receive
  privileged IPC access.
- Permission prompts from crawled pages are denied.
- Private-network targets produce an explicit confirmation requirement in a
  future release; the M0-M3 prototype defaults to rejecting loopback, link-local,
  and private IP literals while allowing ordinary domain fixtures.
- Requests must have page, redirect, timeout, memory, and output limits.
- Cookies and authentication secrets are never written to a project manifest.

## 7. Architecture

```text
Vue renderer
  Crawler view
  local refs + focused composables
              |
       typed preload/IPC
              |
Electron main process
  CrawlOrchestrator
  ChromiumPageAdapter
  PdfAssembler
  CrawlManifestStore
```

The main process is the authoritative owner of crawl lifecycle and state. The
Vue layer holds only a disposable view model.

The core has interfaces so crawler behavior can be tested without a GUI:

```text
PageAdapter
  inspect(url, options): LoadedPage
  renderPdf(url, options): PDF bytes

CrawlOrchestrator
  start(request): manifest
  cancel(): void
  progress events
```

### 7.1 State management decision

GrabPages intentionally starts without Pinia.

Local Vue state and focused composables are sufficient while there is one
crawl workspace and the main process remains authoritative.

Reconsider Pinia when one or more of these conditions becomes true:

- Multiple views share and mutate the same crawl state.
- More than one concurrent crawl can be active.
- Saved projects are browsed and edited across the application.
- Multiple application windows share state.
- Undo/redo or a substantial client-side state history is required.
- Composables have grown into a duplicated or hard-to-test state graph.

Pinia should solve demonstrated coordination complexity, not be added
preemptively.

### 7.2 Main-pane organization

The crawl pane contains only the fields needed to understand and start a run:
URL, depth, maximum pages, traversal order, timeout/quiet controls, robots
policy, destination, and build/cancel actions.

Scope and PDF formatting are property groups:

- **Scope settings:** traversal order, domain scope, path scope, home-page
  exclusion, and robots policy.
- **PDF settings:** page size and orientation.

Each group opens as a modal dialog. Dialog values are drafted until Apply is
chosen; Cancel, Escape, the close button, or clicking the backdrop discards
unapplied changes. A one-line summary remains visible on the main pane so users
can review active settings without opening each dialog.

### 7.3 Contextual help

Controls use short delayed tooltips on pointer hover and immediate tooltips on
keyboard focus. Tooltips are limited to one or two sentences and do not add
question-mark icons or permanent helper text. They are linked with
`aria-describedby` and `aria-description` for assistive technology.

The native Help menu provides detailed workflow and policy guidance. This keeps
the main form scannable while preserving explanations for controls whose effect
is not obvious from the label alone.

## 8. Project layout

```text
electron/
  main.ts
  preload.ts
  cli.ts
  ipc/
  services/
shared/
  contracts/
src/
  components/
  composables/
  App.vue
tests/
  fixtures/
  unit/
```

## 9. Milestone plan

### M0 — Feasibility

- Validate hidden Chromium loading, link discovery, and PDF generation.
- Establish project and test scaffolding.
- Add a local fixture site.

### M1 — Core application

- Implement URL normalization and domain scope.
- Implement BFS/DFS/DOM traversal.
- Add typed contracts, page limits, errors, cancellation, and manifest.

### M2 — Electron integration

- Add isolated hidden renderer.
- Add typed GUI IPC and progress events.
- Add headless CLI parsing and output policy.

### M3 — PDF aggregation and reviewable UI

- Render pages in manifest order.
- Merge individual PDFs.
- Add minimal setup, progress, page list, and export UI.
- Add automated unit/integration checks and production build.

### M4 — Large-crawl UX and performance

- Separate scrolling for crawl controls and the live manifest.
- Follow newly discovered pages in the manifest automatically.
- Report crawl, page capture, assembly, and disk-write phases.
- Show elapsed time and determinate or explicitly indeterminate progress.
- Warn before depth-4 or 200-page GUI crawls.
- Expose start-directory scope and root-page exclusion.
- Capture each PDF during discovery to avoid reloading every page.
- Warn visibly when the page limit is reached.

### M5 — Release

- Provide repeatable Windows, macOS, and Linux packaging commands.
- Package the generated application icon and runtime dependencies.
- Validate the host-platform package and application launch.
- Validate GUI and CLI entry points from the packaged application.
- Keep code-signing and notarization credentials external to the repository.
- Document target-specific signing as the release-owner operation.

## 10. Acceptance criteria for M0-M3

1. Fixture graph `A -> B, C` and `B -> D` yields `A, B, C, D` for BFS.
2. The same graph yields `A, B, D, C` for DFS.
3. Depth zero yields only the start page.
4. Duplicate links, cycles, and redirect duplicates are represented only once.
5. Exact-host scope rejects a sibling subdomain.
6. Registrable-domain scope accepts a sibling subdomain.
7. JavaScript-created links are discovered after page load.
8. The output PDF page order follows the manifest.
9. A failed page is reported in the manifest and not silently omitted.
10. The renderer has no access to Node or privileged IPC.
11. `--silent` is quiet on a successful run.
12. GUI and CLI use the same crawl orchestration path.
13. The project type-checks, tests, and builds from a clean install.

14. Left and right panes scroll independently.
15. New crawl rows remain visible while a crawl is running.
16. Large crawls visibly report capture, assembly, and final-write phases.
17. Start-directory scope excludes sibling branches and exclude-home rejects the
    root page.
18. A depth-four or 200-page GUI crawl requests confirmation.
