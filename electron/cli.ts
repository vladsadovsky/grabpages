import { app } from 'electron'
import { resolve } from 'node:path'
import type { CrawlOptions, CrawlResult, CrawlEvent } from '../shared/contracts/crawl.js'
import { crawlOptionsSchema, defaultCrawlOptions } from '../shared/contracts/crawl.js'
import { isSiteHomePageUrl } from '../shared/urlHelpers.js'
import { describeError, formatUserError } from '../shared/userErrors.js'
import { CrawlCancelledError, CrawlOrchestrator } from './services/crawlOrchestrator.js'
import { ChromiumPageAdapter } from './services/chromiumPageAdapter.js'

const HELP = `GrabPages ${app.getVersion()}

Usage:
  grabpages --url <URL> --output <PDF> [options]

Options:
  --depth <0-20>                       Maximum link depth (default: 2)
  --order breadth-first|depth-first|dom-order
  --scope exact-host|domain
  --path-scope all|start-directory
  --exclude-home                       Always exclude site-root documents
  --include-home                       Always include site-root documents
  --exclude-common                     Exclude high-confidence utility pages
  --include-common                     Include common utility pages
  --max-pages <number>
  --timeout <seconds>
  --quiet-ms <milliseconds>
  --respect-robots
  --no-respect-robots
  --page-size A4|Letter|Legal
  --landscape
  --content-mode full-page|auto-clean|clean-only
  --extraction-strategy auto|semantic|readability
  --screen-css                         Do not emulate print CSS
  --no-boilerplate-removal
  --no-preserve-tables
  --no-preserve-images
  --no-preserve-code
  --min-content <characters>
  --confidence <0.1-1>
  --no-fallback
  --manifest <path>                    Write crawl manifest JSON
  --silent                             Suppress non-error progress
  --json                               Print final result as JSON
  --help
  --version
`

interface CliInvocation {
  options: CrawlOptions
  outputPath: string
  manifestPath?: string
  silent: boolean
  json: boolean
}

export function isCliInvocation(argv: string[]): boolean {
  return argv.includes('--url') || argv.includes('--help') || argv.includes('--version')
}

export async function runCli(argv: string[]): Promise<number> {
  if (argv.includes('--help')) {
    process.stdout.write(`${HELP}\n`)
    return 0
  }
  if (argv.includes('--version')) {
    process.stdout.write(`${app.getVersion()}\n`)
    return 0
  }

  let invocation: CliInvocation
  try {
    invocation = parseArguments(argv)
  } catch (error) {
    process.stderr.write(`grabpages: ${errorMessage(error)}\nTry --help for usage.\n`)
    return 1
  }

  let adapter: ChromiumPageAdapter | undefined
  try {
    adapter = new ChromiumPageAdapter()
    const orchestrator = new CrawlOrchestrator(adapter, (event) =>
      emitProgress(event, invocation),
    )
    process.once('SIGINT', () => orchestrator.cancel())
    const result = await orchestrator.run(
      invocation.options,
      invocation.outputPath,
      invocation.manifestPath,
    )
    emitResult(result, invocation)
    return 0
  } catch (error) {
    if (error instanceof CrawlCancelledError) {
      return 130
    }
    if (!invocation.silent || invocation.json) {
      process.stderr.write(`grabpages: ${errorMessage(error)}\n`)
    } else {
      process.stderr.write(`grabpages: ${errorMessage(error)}\n`)
    }
    return typeof (error as { exitCode?: unknown }).exitCode === 'number'
      ? (error as { exitCode: number }).exitCode
      : 2
  } finally {
    await adapter?.close()
  }
}

function parseArguments(argv: string[]): CliInvocation {
  const values = new Map<string, string>()
  let silent = false
  let json = false
  let landscape: boolean = defaultCrawlOptions.landscape
  let respectRobots: boolean = defaultCrawlOptions.respectRobots
  let excludeHome: boolean | undefined
  let excludeCommonPages: boolean = defaultCrawlOptions.excludeCommonPages
  let honorPrintStyles: boolean = defaultCrawlOptions.honorPrintStyles
  let removeRepeatedBoilerplate: boolean = defaultCrawlOptions.removeRepeatedBoilerplate
  let preserveTables: boolean = defaultCrawlOptions.preserveTables
  let preserveImages: boolean = defaultCrawlOptions.preserveImages
  let preserveCode: boolean = defaultCrawlOptions.preserveCode
  let fallbackToFullPage: boolean = defaultCrawlOptions.fallbackToFullPage

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index]
    if (argument === '--silent') {
      silent = true
      continue
    }
    if (argument === '--json') {
      json = true
      continue
    }
    if (argument === '--landscape') {
      landscape = true
      continue
    }
    if (argument === '--respect-robots') {
      respectRobots = true
      continue
    }
    if (argument === '--no-respect-robots') {
      respectRobots = false
      continue
    }
    if (argument === '--exclude-home') {
      excludeHome = true
      continue
    }
    if (argument === '--include-home') {
      excludeHome = false
      continue
    }
    if (argument === '--exclude-common') {
      excludeCommonPages = true
      continue
    }
    if (argument === '--include-common') {
      excludeCommonPages = false
      continue
    }
    if (argument === '--screen-css') {
      honorPrintStyles = false
      continue
    }
    if (argument === '--no-boilerplate-removal') {
      removeRepeatedBoilerplate = false
      continue
    }
    if (argument === '--no-preserve-tables') {
      preserveTables = false
      continue
    }
    if (argument === '--no-preserve-images') {
      preserveImages = false
      continue
    }
    if (argument === '--no-preserve-code') {
      preserveCode = false
      continue
    }
    if (argument === '--no-fallback') {
      fallbackToFullPage = false
      continue
    }
    if (!argument.startsWith('--')) {
      continue
    }
    const next = argv[index + 1]
    if (!next || next.startsWith('--')) {
      throw new Error(`Missing value for ${argument}`)
    }
    values.set(argument, next)
    index += 1
  }

  const output = values.get('--output')
  const url = values.get('--url')
  if (!url) {
    throw new Error('--url is required')
  }
  if (!output) {
    throw new Error('--output is required')
  }

  const rawOptions = {
    url,
    depth: numberOption(values, '--depth', defaultCrawlOptions.depth),
    order: values.get('--order') ?? defaultCrawlOptions.order,
    scope: values.get('--scope') ?? defaultCrawlOptions.scope,
    pathScope: values.get('--path-scope') ?? defaultCrawlOptions.pathScope,
    excludeHome: excludeHome ?? !isSiteHomePageUrl(url),
    excludeCommonPages,
    maxPages: numberOption(values, '--max-pages', defaultCrawlOptions.maxPages),
    timeoutSeconds: numberOption(
      values,
      '--timeout',
      defaultCrawlOptions.timeoutSeconds,
    ),
    quietMilliseconds: numberOption(
      values,
      '--quiet-ms',
      defaultCrawlOptions.quietMilliseconds,
    ),
    respectRobots,
    pageSize: values.get('--page-size') ?? defaultCrawlOptions.pageSize,
    landscape,
    contentMode: values.get('--content-mode') ?? defaultCrawlOptions.contentMode,
    extractionStrategy:
      values.get('--extraction-strategy') ?? defaultCrawlOptions.extractionStrategy,
    honorPrintStyles,
    removeRepeatedBoilerplate,
    preserveTables,
    preserveImages,
    preserveCode,
    minimumContentLength: numberOption(
      values,
      '--min-content',
      defaultCrawlOptions.minimumContentLength,
    ),
    confidenceThreshold: numberOption(
      values,
      '--confidence',
      defaultCrawlOptions.confidenceThreshold,
    ),
    fallbackToFullPage,
  }
  const parsed = crawlOptionsSchema.safeParse(rawOptions)
  if (!parsed.success) {
    throw new Error(parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; '))
  }

  return {
    options: parsed.data,
    outputPath: resolve(output),
    manifestPath: values.get('--manifest') ? resolve(values.get('--manifest')!) : undefined,
    silent: silent || json,
    json,
  }
}

function emitProgress(event: CrawlEvent, invocation: CliInvocation): void {
  if (invocation.silent) {
    return
  }
  if (event.type === 'phase') {
    process.stdout.write(`${event.phase}\n`)
  } else if (event.type === 'page') {
    process.stdout.write(
      `[${event.page.index}] ${event.page.status} ${event.page.title ?? event.page.requestedUrl}\n`,
    )
  } else if (event.type === 'progress') {
    const progress = event.determinate
      ? `${event.completed}/${event.total}`
      : `${event.completed}`
    process.stdout.write(`${event.phase} ${progress} ${event.message}\n`)
  }
}

function emitResult(result: CrawlResult, invocation: CliInvocation): void {
  if (invocation.json) {
    process.stdout.write(
      `${JSON.stringify({
        success: true,
        outputPath: result.outputPath,
        manifestPath: result.manifestPath,
        pageCount: result.manifest.pages.length,
        pdfPageCount: result.pdfPageCount,
      })}\n`,
    )
  } else if (!invocation.silent) {
    process.stdout.write(
      `Created ${result.outputPath} (${result.pdfPageCount} PDF pages)\n`,
    )
  }
}

function numberOption(values: Map<string, string>, key: string, fallback: number): number {
  const value = values.get(key)
  if (value === undefined) {
    return fallback
  }
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) {
    throw new Error(`${key} must be a number`)
  }
  return parsed
}

function errorMessage(error: unknown): string {
  return formatUserError(describeError(error))
}

