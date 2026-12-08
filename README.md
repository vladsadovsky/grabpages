# GrabPages

GrabPages is an Electron/Vue desktop application and command-line tool that
crawls same-domain HTML pages, orders them by a selected traversal strategy,
and renders them into one PDF.

The requirements and architecture are documented in [DESIGN.md](./DESIGN.md).

## Development

```bash
npm install
npm run electron:dev
```

## Validation

```bash
npm run typecheck
npm test
npm run build
```

## Command line

Run the current development build with:

```bash
npx electron . \
  --url https://example.com/docs \
  --depth 2 \
  --order breadth-first \
  --path-scope start-directory \
  --exclude-home \
  --exclude-common \
  --output ./example.pdf \
  --silent
```

Use `npx electron . --help` for the complete option list.

## Overview of features

- Isolated Chromium crawl browser
- Exact-host and registrable-domain scope
- Breadth-first, depth-first, and DOM-order traversal
- JavaScript-rendered link discovery
- robots.txt policy
- Deterministic manifest
- Per-page PDF generation and ordered PDF merge
- GUI progress/cancellation
- Silent CLI mode
- URL-aware exclude-home and cautious common-page filtering
- URL-derived default PDF names and optional folder reveal
- Light, dark, sepia, and system color themes
- Independent scrolling and crawl activity reporting
- Large-crawl confirmation and page-limit warnings
- Single-navigation page capture
- Optional conservative main-content extraction

## Content extraction

Full-page rendering is the default. **Content extraction** settings provide:

- Full page, automatic clean content, or clean-only modes
- Semantic HTML first or Mozilla Readability extraction
- Print or screen CSS emulation
- Repeated site-boilerplate detection
- Table, image, and code preservation policies
- Minimum content and confidence thresholds
- Explicit full-page fallback

Link discovery always uses the original full DOM.

## Packaging

```bash
npm run electron:build:mac
npm run electron:build:win
npm run electron:build:linux
```

Cross-platform artifacts generally need to be built and signed on their target
operating system. The repository provides macOS DMG/ZIP, Windows NSIS/portable,
and Linux AppImage/DEB targets.
Windows artifacts use distinct, space-free names for the installer and portable
executable so GitHub preserves their names and checksum entries.

## Agent-assisted GitHub releases

Repository-owned agent instructions live at
`.github/skills/github-release/SKILL.md`. The skill plans a current-platform
release by default and requires explicit approval before creating or updating a
GitHub Release.

### Prerequisites

- Run from the repository root on a clean `master` branch.
- Install GitHub CLI and authenticate with `gh auth login`.
- Configure `origin` as the SSH repository URL
  (`git@github.com:vladsadovsky/grabpages.git`).
- Install signing/notarization prerequisites for the current operating system
  when producing a distributable signed build.
- Update `package.json` to the intended semantic version and commit that change.
- Create and push an annotated version tag pointing at the exact release commit:

```bash
git tag -a v0.1.0 -m "GrabPages v0.1.0"
git push origin v0.1.0
```

The tag must match the package version. For example, package version `0.1.0`
requires tag `v0.1.0`. The helper refuses to create a release tag implicitly.

### Plan the release

The default operation is a non-mutating plan:

```bash
node scripts/github-release-current.mjs --dry-run
```

For another explicitly matching tag:

```bash
node scripts/github-release-current.mjs --dry-run --tag v0.1.0
```

The plan reports the repository, version, tag, target commit, current platform,
architecture, build command, expected artifact names, existing-release state,
and all blocking problems. A nonzero exit means the release is not ready.

### Publish after approval

Publishing must be a separate, explicitly approved step:

```bash
node scripts/github-release-current.mjs --publish
```

Optional inputs:

```bash
node scripts/github-release-current.mjs \
  --publish \
  --tag v0.1.0 \
  --notes "First public preview."

node scripts/github-release-current.mjs --publish --prerelease
```

The helper runs type-checking, tests, and the current-platform package build.
It creates `release/*.sha256`, then either:

- creates a GitHub Release with a concise summary plus generated release notes,
  attaching current-platform distributables and the checksum file; or
- adds missing current-platform distributables and checksums to an existing
  release while preserving its title and notes.

It refuses to overwrite an existing asset name. A published immutable release
may therefore need to be handled manually or through a new version/tag; do not
delete or recreate a release/tag as a workaround without separate approval.

### Verification

After publishing:

```bash
gh release view v0.1.0 \
  --json name,isDraft,isPrerelease,url,assets,tagName
```

Confirm:

- the tag points at the intended commit;
- the title and notes are accurate;
- only expected current-platform distributables and checksum files are attached;
- the SHA-256 values match the downloaded files;
- the release is marked prerelease only when intended.

One run represents only the host platform and architecture. A macOS run does
not complete Windows or Linux assets; run the same workflow on each target OS
for a complete multi-platform release.

No release, tag, package build, or upload occurs merely by planning or by
adding the skill to the repository.

GUI and application architecture use local Vue state and focused composables.
Pinia is intentionally deferred; the adoption conditions are listed in the
design document.
