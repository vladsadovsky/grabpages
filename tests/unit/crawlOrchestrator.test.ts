import { describe, expect, it } from 'vitest'
import { CrawlOrchestrator } from '../../electron/services/crawlOrchestrator.js'
import type { LoadedPage, PageAdapter } from '../../electron/services/pageAdapter.js'
import type { CrawlOptions } from '../../shared/contracts/crawl.js'
import { PDFDocument } from 'pdf-lib'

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
})
