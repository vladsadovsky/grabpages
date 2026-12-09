import { describe, expect, it } from 'vitest'
import { CrawlOrchestrator } from '../../electron/services/crawlOrchestrator.js'
import type { LoadedPage, PageAdapter } from '../../electron/services/pageAdapter.js'
import {
  defaultCrawlOptions,
  type CrawlOptions,
} from '../../shared/contracts/crawl.js'
import {
  isNavigationLikeName,
  isNarrowLinkColumn,
} from '../../electron/services/extractionPolicy.js'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFString,
} from 'pdf-lib'

const graph: Record<string, LoadedPage> = {
  'https://example.com/a': {
    requestedUrl: 'https://example.com/a',
    finalUrl: 'https://example.com/a',
    title: 'A',
    contentType: 'text/html',
    links: ['/b', '/c', '/b#duplicate'],
    boilerplateSignatures: [],
  },
  'https://example.com/b': {
    requestedUrl: 'https://example.com/b',
    finalUrl: 'https://example.com/b',
    title: 'B',
    contentType: 'text/html',
    links: ['/d', '/a'],
    boilerplateSignatures: [],
  },
  'https://example.com/c': {
    requestedUrl: 'https://example.com/c',
    finalUrl: 'https://example.com/c',
    title: 'C',
    contentType: 'text/html',
    links: [],
    boilerplateSignatures: [],
  },
  'https://example.com/d': {
    requestedUrl: 'https://example.com/d',
    finalUrl: 'https://example.com/d',
    title: 'D',
    contentType: 'text/html',
    links: [],
    boilerplateSignatures: [],
  },
}

class FixtureAdapter implements PageAdapter {
  async inspect(url: string): Promise<LoadedPage> {
    const page = graph[url]
    if (!page) {
      throw new Error(`Missing fixture ${url}`)
    }
    return page
  }

  async renderPdf() {
    const document = await PDFDocument.create()
    document.addPage()
    return {
      pdf: await document.save(),
      mode: 'full-page' as const,
      reason: 'Full-page mode',
    }
  }

  async close(): Promise<void> {
    return undefined
  }
}

const baseOptions: CrawlOptions = {
  url: 'https://example.com/a',
  depth: 3,
  order: 'breadth-first',
  scope: 'exact-host',
  maxPages: 100,
  timeoutSeconds: 5,
  quietMilliseconds: 0,
  respectRobots: false,
  pathScope: 'all',
  excludeHome: false,
  excludeCommonPages: false,
  pageSize: 'A4',
  landscape: false,
  contentMode: 'full-page',
  extractionStrategy: 'auto',
  honorPrintStyles: true,
  removeRepeatedBoilerplate: true,
  preserveTables: true,
  preserveImages: true,
  preserveCode: true,
  minimumContentLength: 300,
  confidenceThreshold: 0.55,
  fallbackToFullPage: true,
}

describe('CrawlOrchestrator', () => {
  it('uses conservative default crawl scope and 60% extraction confidence', () => {
    expect(defaultCrawlOptions).toMatchObject({
      order: 'breadth-first',
      scope: 'exact-host',
      pathScope: 'start-directory',
      excludeHome: true,
      excludeCommonPages: true,
      respectRobots: true,
      contentMode: 'auto-clean',
      confidenceThreshold: 0.6,
    })
  })

  it('recognizes legacy navigation names and narrow linked columns', () => {
    expect(isNavigationLikeName('table_cell_leftside')).toBe(true)
    expect(isNavigationLikeName('primary-sidebar navigation-menu')).toBe(true)
    expect(isNavigationLikeName('body_normal')).toBe(false)
    expect(
      isNarrowLinkColumn(
        { width: 212, linkCount: 10, textLength: 427 },
        [548],
        760,
      ),
    ).toBe(true)
    expect(
      isNarrowLinkColumn(
        { width: 526, linkCount: 35, textLength: 641 },
        [212],
        760,
      ),
    ).toBe(false)
  })

  it.each([
    ['breadth-first', ['A', 'B', 'C', 'D']],
    ['depth-first', ['A', 'B', 'D', 'C']],
    ['dom-order', ['A', 'B', 'D', 'C']],
  ] as const)('produces deterministic %s order', async (order, expected) => {
    const orchestrator = new CrawlOrchestrator(new FixtureAdapter())
    const result = await orchestrator.run({ ...baseOptions, order })
    expect(
      result.manifest.pages.filter((page) => page.status === 'complete').map((page) => page.title),
    ).toEqual(expected)
  })

  it('limits traversal at depth zero', async () => {
    const orchestrator = new CrawlOrchestrator(new FixtureAdapter())
    const result = await orchestrator.run({ ...baseOptions, depth: 0 })
    expect(result.manifest.pages.map((page) => page.title)).toEqual(['A'])
  })

  it('accepts a start URL without a protocol', async () => {
    class SchemeLessAdapter extends FixtureAdapter {
      async inspect(url: string): Promise<LoadedPage> {
        expect(url).toBe('https://example.com/a')
        return graph['https://example.com/a']!
      }
    }

    const orchestrator = new CrawlOrchestrator(new SchemeLessAdapter())
    const result = await orchestrator.run({ ...baseOptions, url: 'example.com/a', depth: 0 })
    expect(result.manifest.options.url).toBe('https://example.com/a')
  })

  it('does not inspect linked media files and keeps text documents', async () => {
    class TextAndMediaAdapter extends FixtureAdapter {
      async inspect(url: string): Promise<LoadedPage> {
        if (url === 'https://example.com/a') {
          return {
            ...graph[url],
            links: ['/audio.mp3', '/notes.txt'],
          }
        }
        if (url === 'https://example.com/notes.txt') {
          return {
            requestedUrl: url,
            finalUrl: url,
            title: 'Notes',
            contentType: 'text/plain; charset=utf-8',
            links: [],
            boilerplateSignatures: [],
          }
        }
        throw new Error(`Unexpected media inspection: ${url}`)
      }
    }

    const orchestrator = new CrawlOrchestrator(new TextAndMediaAdapter())
    const result = await orchestrator.run({ ...baseOptions, depth: 1 })
    expect(result.manifest.pages.map((page) => page.requestedUrl)).toEqual([
      'https://example.com/a',
      'https://example.com/notes.txt',
    ])
  })

  it('can exclude high-confidence common utility pages', async () => {
    class UtilityAdapter extends FixtureAdapter {
      async inspect(url: string): Promise<LoadedPage> {
        if (url === 'https://example.com/a') {
          return {
            ...graph[url],
            links: ['/contact-us', '/b'],
          }
        }
        return graph[url] ?? {
          requestedUrl: url,
          finalUrl: url,
          title: 'Contact',
          contentType: 'text/html',
          links: [],
          boilerplateSignatures: [],
        }
      }
    }
    const orchestrator = new CrawlOrchestrator(new UtilityAdapter())
    const result = await orchestrator.run({
      ...baseOptions,
      depth: 1,
      excludeCommonPages: true,
    })
    expect(result.manifest.pages.map((page) => page.requestedUrl)).toEqual([
      'https://example.com/a',
      'https://example.com/b',
    ])
  })

  it('rewrites captured hyperlinks as internal PDF destinations', async () => {
    class LinkedAdapter extends FixtureAdapter {
      async renderPdf(url = '') {
        const document = await PDFDocument.create()
        const page = document.addPage()
        const internalAction = document.context.obj({
          S: 'URI',
          URI: PDFString.of('https://example.com/b#section'),
        })
        const externalAction = document.context.obj({
          S: 'URI',
          URI: PDFString.of('https://outside.example/resource'),
        })
        const addLink = (action: PDFDict) => {
          const annotation = document.context.register(
            document.context.obj({
              Type: 'Annot',
              Subtype: 'Link',
              Rect: [0, 0, 20, 20],
              Border: [0, 0, 0],
              A: action,
            }),
          )
          page.node.addAnnot(annotation)
        }
        addLink(internalAction)
        addLink(externalAction)
        return {
          pdf: await document.save(),
          mode: 'full-page' as const,
          reason: `Rendered ${url}`,
        }
      }
    }

    const directory = await mkdtemp(join(tmpdir(), 'grabpages-links-'))
    const outputPath = join(directory, 'result.pdf')
    try {
      const orchestrator = new CrawlOrchestrator(new LinkedAdapter())
      await orchestrator.run({ ...baseOptions, depth: 1 }, outputPath)
      const output = await PDFDocument.load(await readFile(outputPath))
      const firstPageAnnotations = output.getPages()[0]?.node.Annots()
      expect(firstPageAnnotations?.size()).toBe(2)
      if (!firstPageAnnotations) {
        throw new Error('Expected annotations on the first captured page.')
      }

      const internalAnnotation = output.context.lookup(firstPageAnnotations.get(0), PDFDict)
      const internalAction = internalAnnotation.lookup(PDFName.of('A'), PDFDict)
      expect(internalAction.lookup(PDFName.of('S'), PDFName).decodeText()).toBe('GoTo')
      const internalDestination = internalAction.lookup(PDFName.of('D'), PDFArray)
      expect(internalAction.has(PDFName.of('URI'))).toBe(false)
      expect(internalDestination.get(0)).toEqual(output.getPages()[1]?.ref)

      const externalAnnotation = output.context.lookup(firstPageAnnotations.get(1), PDFDict)
      const externalAction = externalAnnotation.lookup(PDFName.of('A'), PDFDict)
      expect(externalAction.lookup(PDFName.of('S'), PDFName).decodeText()).toBe('URI')
      expect(externalAction.lookup(PDFName.of('URI'), PDFString).decodeText()).toBe(
        'https://outside.example/resource',
      )
    } finally {
      await rm(directory, { recursive: true })
    }
  })
})
