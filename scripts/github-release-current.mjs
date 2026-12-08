#!/usr/bin/env node

import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const cliArgs = process.argv.slice(2)
const args = new Set(cliArgs)
const valueAfter = (flag) => {
  const index = process.argv.indexOf(flag)
  return index >= 0 ? process.argv[index + 1] : undefined
}
const publish = args.has('--publish')
const dryRun = args.has('--dry-run') || !publish
const explicitTag = valueAfter('--tag')
const explicitNotes = valueAfter('--notes')
const forcePrerelease = args.has('--prerelease')
if (args.has('--tag') && !explicitTag) fail('The --tag option requires a value.')
if (args.has('--notes') && !explicitNotes) fail('The --notes option requires a value.')
if (publish && dryRun) fail('Choose either --publish or --dry-run, not both.')

function run(command, commandArgs, options = {}) {
  const result = spawnSync(command, commandArgs, {
    cwd: root,
    encoding: options.binary ? undefined : 'utf8',
    stdio: options.capture ? 'pipe' : 'inherit',
    shell: false,
  })
  if (result.error) throw result.error
  if (result.status !== 0 && !options.allowFailure) {
    const stderr = options.binary ? '' : result.stderr?.trim()
    throw new Error(`${command} ${commandArgs.join(' ')} failed${stderr ? `: ${stderr}` : ''}`)
  }
  return result
}

function output(command, commandArgs, options = {}) {
  const result = run(command, commandArgs, { ...options, capture: true })
  return result.status === 0 ? result.stdout.trim() : ''
}

function fail(message) {
  console.error(`release: ${message}`)
  process.exit(1)
}

function parseRepo(url) {
  const match = url.match(/github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?$/)
  if (!match) fail(`Unsupported origin URL: ${url}`)
  return match[1]
}

function currentPlatform(version) {
  if (process.platform === 'darwin') {
    return {
      id: 'mac',
      label: 'macOS',
      arch: process.arch,
      buildCommand: 'electron:build:mac',
      expectedAssets: [
        `GrabPages-${version}-${process.arch === 'arm64' ? 'arm64' : 'x64'}.dmg`,
        `GrabPages-${version}-${process.arch === 'arm64' ? 'arm64' : 'x64'}-mac.zip`,
      ],
      artifactPattern: (name, version) =>
        name === `GrabPages-${version}-${process.arch === 'arm64' ? 'arm64' : 'x64'}.dmg` ||
        name === `GrabPages-${version}-${process.arch === 'arm64' ? 'arm64' : 'x64'}-mac.zip`,
    }
  }
  if (process.platform === 'win32') {
    const expectedAssets = [
      `GrabPages-${version}-win-${process.arch}-setup.exe`,
      `GrabPages-${version}-win-${process.arch}-portable.exe`,
    ]
    return {
      id: 'win',
      label: 'Windows',
      arch: process.arch,
      buildCommand: 'electron:build:win',
      expectedAssets,
      artifactPattern: (name) => expectedAssets.includes(name),
    }
  }
  if (process.platform === 'linux') {
    return {
      id: 'linux',
      label: 'Linux',
      arch: process.arch,
      buildCommand: 'electron:build:linux',
      expectedAssets: [`GrabPages*${version}*.AppImage`, `grabpages*${version}*.deb`],
      artifactPattern: (name, version) =>
        (name.endsWith('.AppImage') || name.endsWith('.deb') || name.endsWith('.rpm')) &&
        name.includes(version),
    }
  }
  fail(`Unsupported platform: ${process.platform}`)
}

function sha256(path) {
  return createHash('sha256').update(readFileSync(path)).digest('hex')
}

function releaseView(repo, tag) {
  const result = run(
    'gh',
    ['release', 'view', tag, '--repo', repo, '--json', 'tagName,name,isDraft,isPrerelease,url,assets'],
    { capture: true, allowFailure: true },
  )
  if (result.status !== 0) return undefined
  return JSON.parse(result.stdout)
}

function releaseAssetDigests(repo, tag) {
  const result = run(
    'gh',
    ['api', `repos/${repo}/releases/tags/${tag}`, '--jq', '.assets | map({name, digest})'],
    { capture: true, allowFailure: true },
  )
  if (result.status !== 0) return []
  return JSON.parse(result.stdout)
}

function printPlan(plan) {
  console.log(JSON.stringify(plan, null, 2))
}

async function main() {
  const packageJson = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  const version = packageJson.version
  const tag = explicitTag ?? `v${version}`
  if (tag !== `v${version}`) {
    fail(`Tag ${tag} does not match package version ${version} (expected v${version}).`)
  }

  const branch = output('git', ['branch', '--show-current'])
  const status = output('git', ['status', '--porcelain'])
  const origin = output('git', ['remote', 'get-url', 'origin'])
  if (!origin.startsWith('git@github.com:')) {
    fail(`origin must use SSH access: ${origin}`)
  }
  const repo = parseRepo(origin)
  const head = output('git', ['rev-parse', 'HEAD'])
  const localTag = output(
    'git',
    ['rev-parse', `${tag}^{commit}`],
    { allowFailure: true },
  )
  const remoteTag = output('git', ['ls-remote', '--tags', 'origin', tag, `${tag}^{}`])
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .at(-1)
    ?.split('\t')[0]
  const platform = currentPlatform(version)
  const prerelease = forcePrerelease || /-/.test(version)
  const existingRelease = releaseView(repo, tag)

  const unknownArgs = cliArgs.filter((argument, index) =>
    argument.startsWith('--') &&
    !['--dry-run', '--publish', '--tag', '--notes', '--prerelease'].includes(argument) &&
    cliArgs[index - 1] !== '--tag' &&
    cliArgs[index - 1] !== '--notes',
  )
  const problems = []
  if (unknownArgs.length > 0) problems.push(`Unknown option(s): ${unknownArgs.join(', ')}`)
  if (branch !== 'master') problems.push(`Current branch is ${branch}; expected master.`)
  if (status) problems.push('Working tree is not clean.')
  if (!localTag) problems.push(`Local tag ${tag} does not exist.`)
  if (!remoteTag) problems.push(`Remote tag ${tag} does not exist.`)
  if (localTag && localTag !== head) problems.push(`Local tag ${tag} does not point to HEAD.`)
  if (remoteTag && remoteTag !== head) problems.push(`Remote tag ${tag} does not point to HEAD.`)
  if (run('gh', ['auth', 'status'], { capture: true, allowFailure: true }).status !== 0) {
    problems.push('GitHub CLI is not authenticated.')
  }

  const plan = {
    mode: publish ? 'publish' : 'dry-run',
    repository: repo,
    tag,
    version,
    commit: head,
    branch,
    platform: platform.label,
    architecture: platform.arch,
    prerelease,
    action: existingRelease ? 'add-current-platform-assets' : 'create-release',
    existingReleaseUrl: existingRelease?.url,
    buildCommand: `npm run ${platform.buildCommand}`,
    expectedUploadAssets: [
      ...platform.expectedAssets,
      `GrabPages-${version}-${platform.id}-${platform.arch}.sha256`,
    ],
    validations: ['npm run typecheck', 'npm test', 'npm run build'],
    problems,
  }

  if (dryRun) {
    printPlan(plan)
    if (problems.length > 0) process.exitCode = 1
    return
  }

  if (problems.length > 0) {
    fail(problems.join('\nrelease: '))
  }

  run('npm', ['run', 'typecheck'])
  run('npm', ['test'])
  run('npm', ['run', platform.buildCommand])

  const releaseDirectory = join(root, 'release')
  const artifactNames = existsSync(releaseDirectory)
    ? readdirSync(releaseDirectory).filter((name) => platform.artifactPattern(name, version))
    : []
  const artifacts = artifactNames
    .map((name) => join(releaseDirectory, name))
    .filter((path) => statSync(path).size > 0)

  if (artifacts.length === 0) {
    fail(`No ${platform.label} artifacts found in ${releaseDirectory}.`)
  }
  if (platform.id === 'win') {
    const builtNames = new Set(artifacts.map((path) => basename(path)))
    const missing = platform.expectedAssets.filter((name) => !builtNames.has(name))
    if (missing.length > 0) {
      fail(`Missing Windows artifact(s): ${missing.join(', ')}`)
    }
  }

  const checksumName = `GrabPages-${version}-${platform.id}-${platform.arch}.sha256`
  const checksumPath = join(releaseDirectory, checksumName)
  const checksumLines = artifacts
    .map((path) => `${sha256(path)}  ${basename(path)}`)
    .join('\n')
  writeFileSync(checksumPath, `${checksumLines}\n`, 'utf8')
  const uploads = [...artifacts, checksumPath]

  const existingNames = new Set(existingRelease?.assets?.map((asset) => asset.name) ?? [])
  const collisions = uploads.filter((path) => existingNames.has(basename(path)))
  if (collisions.length > 0) {
    fail(`Release already contains asset(s): ${collisions.map((path) => basename(path)).join(', ')}`)
  }

  if (existingRelease) {
    run('gh', ['release', 'upload', tag, ...uploads, '--repo', repo])
  } else {
    const intro = explicitNotes || [
      `GrabPages ${version} for ${platform.label} ${platform.arch}.`,
      '',
      'This release includes the website-tree crawler, ordered Chromium PDF output,',
      'optional conservative content extraction, GUI progress, and silent CLI mode.',
      '',
      'Verify downloaded files with the included SHA-256 checksum file.',
    ].join('\n')
    const createArgs = [
      'release', 'create', tag, ...uploads,
      '--repo', repo,
      '--verify-tag',
      '--target', head,
      '--title', `GrabPages ${version}`,
      '--notes', intro,
      '--generate-notes',
    ]
    if (prerelease) createArgs.push('--prerelease')
    run('gh', createArgs)
  }

  const verified = releaseView(repo, tag)
  const verifiedNames = new Set(verified?.assets?.map((asset) => asset.name) ?? [])
  const missing = uploads
    .map((path) => basename(path))
    .filter((name) => !verifiedNames.has(name))
  if (missing.length > 0) {
    fail(`Release verification is missing: ${missing.join(', ')}`)
  }
  const remoteDigests = new Map(
    releaseAssetDigests(repo, tag).map((asset) => [asset.name, asset.digest]),
  )
  const digestErrors = uploads.flatMap((path) => {
    const name = basename(path)
    const expected = `sha256:${sha256(path)}`
    const actual = remoteDigests.get(name)
    if (!actual) return [`${name}: GitHub did not return a digest`]
    return actual === expected ? [] : [`${name}: expected ${expected}, received ${actual}`]
  })
  if (digestErrors.length > 0) {
    fail(`Release digest verification failed:\n${digestErrors.join('\n')}`)
  }

  console.log(
    JSON.stringify(
      {
        releaseUrl: verified?.url,
        uploaded: uploads.map((path) => ({
          name: basename(path),
          bytes: statSync(path).size,
          sha256: sha256(path),
        })),
      },
      null,
      2,
    ),
  )
}

main().catch((error) => {
  fail(error instanceof Error ? error.message : String(error))
})
