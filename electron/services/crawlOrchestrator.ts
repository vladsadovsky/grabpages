import type {
  CrawlEvent,
  CrawlManifest,
  CrawlOptions,
  CrawlPage,
  CrawlResult,
} from '../../shared/contracts/crawl.js'
import { crawlOptionsSchema } from '../../shared/contracts/crawl.js'
import { getCommonPageConfidence } from '../../shared/urlHelpers.js'
import { describeError, formatUserError } from '../../shared/userErrors.js'
import type { PageAdapter, BoilerplateSignature, RenderedPage } from './pageAdapter.js'
import {
  canonicalizeUrl,
  isLikelyCrawlablePageUrl,
  isTextPageContentType,
  isUrlAllowedByPathPolicy,
  isUrlInScope,
} from './urlPolicy.js'
import {
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFRef,
  PDFString,
  StandardFonts,
  rgb,
} from 'pdf-lib'
import { writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { mkdir } from 'node:fs/promises'
import { NoPagesRenderedError, OutputWriteError, PdfAssemblyError } from './errors.js'

interface FrontierPage {
  requestedUrl: string
  depth: number
  parentUrl?: string
}

export class CrawlCancelledError extends Error {
  constructor() {
    super('Crawl cancelled')
    this.name = 'CrawlCancelledError'
  }
}

export class CrawlOrchestrator {
  private abortController?: AbortController
  private onEvent: (event: CrawlEvent) => void
  private readonly adapter: PageAdapter

  constructor(
    adapter: PageAdapter,
    onEvent: (event: CrawlEvent) => void = () => undefined,
  ) {
    this.adapter = adapter
    this.onEvent = onEvent
  }

  cancel(): void {
    this.abortController?.abort(new CrawlCancelledError())
  }

  async run(options: CrawlOptions, outputPath?: string, manifestPath?: string): Promise<CrawlResult> {
    const parsed = crawlOptionsSchema.safeParse(options)
    if (!parsed.success) {
      throw parsed.error
    }

    const canonicalStart = canonicalizeUrl(parsed.data.url)
    if (!canonicalStart) {
      throw new Error('The start URL must be an absolute HTTP or HTTPS URL, such as https://example.com.')
    }

    this.abortController = new AbortController()
    const signal = this.abortController.signal
    const manifest: CrawlManifest = {
      schemaVersion: 1,
      startedAt: new Date().toISOString(),
      options: parsed.data,
      pages: [],
      cancelled: false,
    }
    const frontier: FrontierPage[] = [{ requestedUrl: canonicalStart, depth: 0 }]
    const queued = new Set([canonicalStart])
    const finalPages = new Set<string>()
    const renderedPdfs = new Map<string, RenderedPage>()
    const pageBoilerplate = new Map<string, BoilerplateSignature[]>()
    let scopeRoot: string | undefined

    this.onEvent({
      type: 'phase',
      phase: 'crawling',
      message: 'Discovering linked pages',
    })
    while (frontier.length > 0 && manifest.pages.length < parsed.data.maxPages) {
      this.throwIfCancelled(signal)
      const current = frontier.shift()
      if (!current) {
        break
      }

      const page: CrawlPage = {
        index: manifest.pages.length + 1,
        requestedUrl: current.requestedUrl,
        depth: current.depth,
        parentUrl: current.parentUrl,
        status: 'loading',
      }
      manifest.pages.push(page)
      this.emitPage(page)
      this.emitProgress(
        'crawling',
        manifest.pages.length,
        parsed.data.maxPages,
        `Crawling page ${manifest.pages.length} of up to ${parsed.data.maxPages}`,
        false,
      )

      try {
        const loaded = await this.adapter.inspect(current.requestedUrl, parsed.data, signal)
        page.finalUrl = canonicalizeUrl(loaded.finalUrl) ?? loaded.finalUrl
        page.title = loaded.title
        pageBoilerplate.set(page.finalUrl, loaded.boilerplateSignatures)

        if (!scopeRoot) {
          scopeRoot = page.finalUrl
        }

        if (finalPages.has(page.finalUrl)) {
          page.status = 'skipped'
          page.skipReason = 'redirect-duplicate'
          this.emitPage(page)
          continue
        }
        finalPages.add(page.finalUrl)

        if (!isTextPageContentType(loaded.contentType)) {
          page.status = 'skipped'
          page.skipReason = 'not-html'
          this.emitPage(page)
          continue
        }

        if (parsed.data.contentMode === 'full-page') {
          await this.capturePage(
            page,
            parsed.data,
            renderedPdfs,
            signal,
            parsed.data.maxPages,
          )
        } else {
          page.status = 'complete'
          this.emitPage(page)
        }

        if (current.depth >= parsed.data.depth) {
          continue
        }

        const children: FrontierPage[] = []
        for (const rawLink of loaded.links) {
          const link = canonicalizeUrl(rawLink, page.finalUrl)
          if (
            !link ||
            queued.has(link) ||
            finalPages.has(link) ||
            !isLikelyCrawlablePageUrl(link) ||
            !isUrlInScope(link, scopeRoot, parsed.data.scope) ||
            !isUrlAllowedByPathPolicy(
              link,
              scopeRoot,
              parsed.data.pathScope,
              parsed.data.excludeHome,
            ) ||
            (parsed.data.excludeCommonPages && getCommonPageConfidence(link) >= 0.8)
          ) {
            continue
          }
          queued.add(link)
          children.push({
            requestedUrl: link,
            depth: current.depth + 1,
            parentUrl: page.finalUrl,
          })
          if (manifest.pages.length + frontier.length + children.length >= parsed.data.maxPages) {
            break
          }
        }

        if (parsed.data.order === 'breadth-first') {
          frontier.push(...children)
        } else {
          frontier.unshift(...children)
        }
      } catch (error) {
        if (signal.aborted) {
          throw new CrawlCancelledError()
        }
        page.status = 'failed'
        this.recordPageError(page, error)
        this.emitPage(page)
      }
    }

    let successful = manifest.pages.filter((page) => page.status === 'complete')
    if (successful.length === 0) {
      manifest.finishedAt = new Date().toISOString()
      throw new Error(this.noPagesMessage(manifest.pages))
    }

    if (parsed.data.contentMode !== 'full-page') {
      const repeatedSelectors = this.findRepeatedBoilerplateSelectors(
        pageBoilerplate,
        successful,
      )
      if (parsed.data.removeRepeatedBoilerplate) {
        this.onEvent({
          type: 'message',
          message: `Detected ${repeatedSelectors.length} repeated site elements for clean-content extraction.`,
        })
      }
      for (const [position, page] of successful.entries()) {
        await this.capturePage(
          page,
          parsed.data,
          renderedPdfs,
          signal,
          successful.length,
          repeatedSelectors,
          position + 1,
        )
      }
      successful = manifest.pages.filter((page) => page.status === 'complete')
    }

    const outputDocument = await PDFDocument.create()
    const capturedDestinations = new Map<string, PDFRef>()
    this.onEvent({
      type: 'phase',
      phase: 'assembling',
      message: 'Assembling captured pages',
    })
    let renderedPages = 0
    const documentTitle =
      successful.find((page) => page.title?.trim())?.title?.trim() ||
      this.titleFromUrl(manifest.options.url)
    outputDocument.setTitle(documentTitle)
    outputDocument.setCreator('GrabPages')

    for (const [position, page] of successful.entries()) {
      this.throwIfCancelled(signal)
      this.emitProgress(
        'assembling',
        position + 1,
        successful.length,
        `Adding ${page.title || page.finalUrl} to the PDF`,
        true,
      )
      try {
        const rendered = renderedPdfs.get(page.finalUrl ?? '')
        if (!rendered) {
          throw new Error('Captured PDF is missing.')
        }
        const source = await PDFDocument.load(rendered.pdf)
        const copiedPages = await outputDocument.copyPages(source, source.getPageIndices())
        copiedPages.forEach((copied) => outputDocument.addPage(copied))
        page.pdfPageCount = copiedPages.length
        renderedPages += copiedPages.length
        if (copiedPages[0]) {
          const destination = copiedPages[0].ref
          const finalUrl = canonicalizeUrl(page.finalUrl ?? '')
          const requestedUrl = canonicalizeUrl(page.requestedUrl)
          if (finalUrl) {
            capturedDestinations.set(finalUrl, destination)
          }
          if (requestedUrl) {
            capturedDestinations.set(requestedUrl, destination)
          }
        }
      } catch (error) {
        if (signal.aborted) {
          throw new CrawlCancelledError()
        }
        page.status = 'failed'
        this.recordPageError(page, error)
      }
      this.emitPage(page)
    }

    if (renderedPages === 0) {
      throw new NoPagesRenderedError()
    }
    this.rewriteInternalLinks(outputDocument, capturedDestinations)
    await this.addCreditPage(outputDocument, manifest, documentTitle, renderedPages)

    let outputBytes: Uint8Array
    this.onEvent({
      type: 'phase',
      phase: 'writing',
      message: 'Writing the aggregated PDF',
    })
    this.emitProgress('writing', 0, 1, 'Saving PDF structure…', false)
    try {
      outputBytes = await outputDocument.save()
    } catch (error) {
      throw new PdfAssemblyError(
        'Could not assemble the final PDF. Try again, or crawl fewer pages.',
        { cause: error },
      )
    }
    if (outputPath) {
      try {
        await this.writeOutput(outputPath, outputBytes)
        this.emitProgress('writing', 1, 1, 'PDF written to disk', true)
      } catch (error) {
        throw new OutputWriteError(`Could not write ${outputPath}.`, { cause: error })
      }
    }
    manifest.finishedAt = new Date().toISOString()
    if (manifestPath) {
      try {
        await this.writeOutput(manifestPath, Buffer.from(JSON.stringify(manifest, null, 2)))
      } catch (error) {
        throw new OutputWriteError(`Could not write ${manifestPath}.`, { cause: error })
      }
    }

    if (manifest.pages.length >= parsed.data.maxPages && frontier.length > 0) {
      this.onEvent({
        type: 'message',
        message: `Page limit reached at ${parsed.data.maxPages}. Unvisited links were not crawled.`,
      })
    }
    this.onEvent({ type: 'phase', phase: 'complete' })
    return {
      manifest,
      outputPath,
      manifestPath,
      pdfPageCount: outputDocument.getPageCount(),
    }
  }

  private async addCreditPage(
    document: PDFDocument,
    manifest: CrawlManifest,
    title: string,
    renderedPageCount: number,
  ): Promise<void> {
    const size: [number, number] =
      manifest.options.pageSize === 'A4'
        ? [595.28, 841.89]
        : manifest.options.pageSize === 'Letter'
          ? [612, 792]
          : [612, 1008]
    const page = document.addPage(manifest.options.landscape ? [size[1], size[0]] : size)
    const bold = await document.embedFont(StandardFonts.HelveticaBold)
    const regular = await document.embedFont(StandardFonts.Helvetica)
    const { height } = page.getSize()
    const width = page.getSize().width
    page.drawText(title, {
      x: 48,
      y: height - 70,
      size: 24,
      font: bold,
      color: rgb(0.08, 0.2, 0.36),
      maxWidth: width - 96,
    })
    page.drawText('Generated by GrabPages', {
      x: 48,
      y: height - 98,
      size: 10,
      font: regular,
    })
    page.drawText(
      manifest.options.url,
      { x: 48, y: height - 124, size: 10, font: regular, maxWidth: width - 96 },
    )
    page.drawText(
      `${renderedPageCount} source PDF pages | ${manifest.options.order} | depth ${manifest.options.depth}`,
      { x: 48, y: height - 150, size: 9, font: regular },
    )
    page.drawText(
      `Generated ${new Date().toLocaleString()} from ${manifest.pages.filter((entry) => entry.status === 'complete').length} crawled pages.`,
      {
        x: 48,
        y: height - 174,
        size: 9,
        font: regular,
        color: rgb(0.35, 0.42, 0.47),
        maxWidth: width - 96,
      },
    )
  }

  private titleFromUrl(rawUrl: string): string {
    const url = new URL(rawUrl)
    const path = url.pathname
      .split('/')
      .filter(Boolean)
      .at(-1)
      ?.replace(/\.(?:html?|php|aspx)$/i, '')
    return (path || url.hostname.replace(/^www\./i, ''))
      .replace(/[-_]+/g, ' ')
      .replace(/\b\w/g, (letter) => letter.toUpperCase())
  }

  private rewriteInternalLinks(
    document: PDFDocument,
    destinations: Map<string, PDFRef>,
  ): void {
    const actionKey = PDFName.of('A')
    const subtypeKey = PDFName.of('Subtype')
    const linkName = PDFName.of('Link')
    const uriKey = PDFName.of('URI')
    const actionTypeKey = PDFName.of('S')
    const destinationKey = PDFName.of('D')

    for (const page of document.getPages()) {
      const annotations = page.node.Annots()
      if (!annotations) {
        continue
      }
      for (const annotationRef of annotations.asArray()) {
        const annotation = document.context.lookupMaybe(annotationRef, PDFDict)
        if (
          !annotation ||
          annotation.lookupMaybe(subtypeKey, PDFName)?.decodeText() !== linkName.decodeText()
        ) {
          continue
        }
        const action = annotation.lookupMaybe(actionKey, PDFDict)
        if (action?.lookupMaybe(actionTypeKey, PDFName)?.decodeText() !== 'URI') {
          continue
        }
        const uri = action.lookupMaybe(uriKey, PDFString, PDFHexString)
        if (!uri) {
          continue
        }
        const target = destinations.get(canonicalizeUrl(uri.decodeText()) ?? '')
        if (!target) {
          continue
        }
        action.set(actionTypeKey, PDFName.of('GoTo'))
        action.delete(uriKey)
        action.set(
          destinationKey,
          document.context.obj([target, 'XYZ', null, null, null]),
        )
      }
    }
  }

  private emitPage(page: CrawlPage): void {
    this.onEvent({ type: 'page', page: { ...page } })
  }

  private async capturePage(
    page: CrawlPage,
    options: CrawlOptions,
    renderedPdfs: Map<string, RenderedPage>,
    signal: AbortSignal,
    total: number,
    repeatedSelectors: string[] = [],
    completed = page.index,
  ): Promise<void> {
    page.status = 'rendering'
    this.emitPage(page)
    this.emitProgress(
      'rendering',
      completed,
      total,
      `Capturing ${page.title || page.finalUrl || page.requestedUrl}`,
      false,
    )
    try {
      const rendered = await this.adapter.renderPdf(
        page.finalUrl ?? page.requestedUrl,
        options,
        signal,
        repeatedSelectors,
      )
      renderedPdfs.set(page.finalUrl ?? page.requestedUrl, rendered)
      page.extractionMode = rendered.mode
      page.extractionConfidence = rendered.confidence
      page.extractionReason = rendered.reason
      page.status = 'complete'
    } catch (error) {
      if (signal.aborted) {
        throw new CrawlCancelledError()
      }
      page.status = 'failed'
      this.recordPageError(page, error)
    }
    this.emitPage(page)
  }

  private findRepeatedBoilerplateSelectors(
    signaturesByPage: Map<string, BoilerplateSignature[]>,
    pages: CrawlPage[],
  ): string[] {
    const occurrences = new Map<string, { selector: string; pages: Set<string> }>()
    for (const page of pages) {
      const url = page.finalUrl ?? ''
      for (const signature of signaturesByPage.get(url) ?? []) {
        const occurrence = occurrences.get(signature.key) ?? {
          selector: signature.selector,
          pages: new Set<string>(),
        }
        occurrence.pages.add(url)
        occurrences.set(signature.key, occurrence)
      }
    }
    const minimumOccurrences = pages.length <= 2 ? 2 : 3
    return [...occurrences.values()]
      .filter((entry) => entry.pages.size >= minimumOccurrences)
      .map((entry) => entry.selector)
      .filter((selector, index, all) => all.indexOf(selector) === index)
      .slice(0, 50)
  }

  private emitProgress(
    phase: 'crawling' | 'rendering' | 'assembling' | 'writing',
    completed: number,
    total: number,
    message: string,
    determinate: boolean,
  ): void {
    this.onEvent({ type: 'progress', phase, completed, total, message, determinate })
  }

  private throwIfCancelled(signal: AbortSignal): void {
    if (signal.aborted) {
      throw new CrawlCancelledError()
    }
  }

  private recordPageError(page: CrawlPage, error: unknown): void {
    const described = describeError(error)
    page.error = formatUserError(described)
    page.errorDetail = described.technical
  }

  private noPagesMessage(pages: CrawlPage[]): string {
    const failed = pages.find((page) => page.status === 'failed' && page.error)
    if (failed?.error) {
      return `GrabPages could not crawl any pages. ${failed.error}`
    }
    if (pages.length > 0 && pages.every((page) => page.skipReason === 'not-html')) {
      return 'The start URL did not return a web page or text document, so there is nothing to convert. Check that the URL opens as readable content in a browser.'
    }
    return 'GrabPages did not find any pages to convert. Check the start URL and the crawl options.'
  }

  private async writeOutput(path: string, data: Uint8Array): Promise<void> {
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, data)
  }
}
