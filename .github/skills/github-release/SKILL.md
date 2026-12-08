---
name: github-release
description: Build and publish the current platform's GrabPages release artifacts to the matching GitHub Release.
---

# GitHub Release

Use this skill when the user asks to create, complete, or audit a GrabPages
GitHub Release for the platform on which the agent is currently running.

The skill supports the following workflow:

1. Plan a release from the current `package.json` version.
2. Require a clean `master` checkout and a passing validation suite.
3. Require a version tag already present locally and on GitHub.
4. Build only the current operating system's Electron artifacts.
5. Generate SHA-256 checksums.
6. Create a new GitHub Release when one does not exist.
7. Add the current platform's artifacts when a release already exists.
8. Verify every uploaded asset by name and digest.

## Safety contract

- Do not create, edit, publish, or upload a GitHub Release without explicit user
  approval for the publish step.
- Do not replace release assets. On an asset-name collision, stop and report the
  collision.
- Do not create a version tag implicitly through `gh release create`. Tags must
  already exist and identify the intended commit.
- Do not release from a dirty worktree or from a branch other than `master`.
- Do not publish debug symbols, caches, manifests, source maps, blockmaps, or
  local credentials.
- Do not claim cross-platform release completeness from one machine.
- Treat signing, notarization, and external-store credentials as out-of-band.
  Report unsigned/notarized limitations accurately.

## Inputs

Optional user inputs:

- `tag`: defaults to `v<package.json version>`.
- `prerelease`: inferred from a SemVer prerelease suffix, unless explicitly
  overridden.
- `notes`: a short curated summary to prepend to GitHub-generated notes.
- `publish`: explicitly approved release mutation. Omit for plan-only mode.

## Workflow

### 1. Inspect and plan

Run:

```bash
node scripts/github-release-current.mjs --dry-run
```

For an explicit tag:

```bash
node scripts/github-release-current.mjs --dry-run --tag v1.2.3
```

Review and report:

- package version, proposed tag, platform, and architecture;
- current and default branches;
- local and remote tag commit;
- existing release state;
- build command;
- expected upload assets;
- validation commands that will run;
- whether the release will be created or augmented.

Stop if the plan is not coherent. Never continue to publishing because a dry
run looked plausible.

### 2. Obtain publish approval

Ask for explicit approval before a mutating run. The approval question must
identify:

- repository;
- tag and target commit;
- whether a new release will be created or an existing release extended;
- operating system and architecture being built;
- expected artifact names.

### 3. Publish current platform

Run exactly once after approval:

```bash
node scripts/github-release-current.mjs --publish
```

Useful explicit variants:

```bash
node scripts/github-release-current.mjs --publish --tag v1.2.3
node scripts/github-release-current.mjs --publish --prerelease
node scripts/github-release-current.mjs --publish --notes "First public preview."
```

The helper:

- confirms `master`, a clean worktree, GitHub CLI authentication, and SSH origin;
- confirms the local and remote tag both exist and point to `HEAD`;
- runs type-check, tests, and the platform production build;
- discovers only distributable files from the current platform;
- writes a platform-specific SHA-256 checksum file;
- creates a release with a concise platform-aware introduction plus
  GitHub-generated notes, or adds assets to an existing release;
- rejects existing asset-name collisions rather than overwriting them;
- verifies the remote release and uploaded asset names;
- prints the resulting release URL.

### 4. Verify

After the helper succeeds:

```bash
gh release view <tag> --json name,isDraft,isPrerelease,url,assets,tagName
```

Confirm:

- release tag and title;
- draft/prerelease/latest state;
- all current-platform assets and checksum file;
- no unexpected files;
- remote asset totals and download URLs.

Report the release URL and clearly list:

- this platform/architecture added;
- platforms still missing;
- signing/notarization state;
- checksum file name;
- any upload limitation caused by immutable releases.

## Notes policy

For a new release, prefer a short human summary followed by generated notes:

```markdown
GrabPages <version> packages the website-tree crawler and aggregated PDF
workflow for <platform> <architecture>.

Highlights:
- <1-4 user-visible changes from commits since the previous release>

Use the checksum file to verify downloaded artifacts.
```

Do not invent features. Derive highlights from commits, the design document,
and code present in the tagged tree. GitHub-generated notes provide the merged
pull requests, contributors, and full changelog.

For an existing release, preserve its title and body. Upload missing
current-platform assets and the checksum file; do not silently rewrite notes.

## Failure handling

Stop and report the exact blocker for:

- dirty worktree or wrong branch;
- missing/incorrect tag or remote tag;
- GitHub authentication failure;
- package version/tag mismatch;
- failed validation or package build;
- missing, duplicate, or unexpectedly named artifacts;
- asset collision on an existing release;
- immutable published release refusing new assets;
- checksum verification mismatch.

Do not attempt to fix a failed release by deleting and recreating the tag or
release unless the user separately and explicitly requests that destructive
action.
