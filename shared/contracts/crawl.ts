import { z } from 'zod'
import { normalizeWebUrl } from '../urlHelpers.js'

export const traversalOrderSchema = z.enum(['breadth-first', 'depth-first', 'dom-order'])
export const scopeModeSchema = z.enum(['exact-host', 'domain'])
export const pathScopeSchema = z.enum(['all', 'start-directory'])
export const pageSizeSchema = z.enum(['A4', 'Letter', 'Legal'])
export const contentModeSchema = z.enum(['full-page', 'auto-clean', 'clean-only'])
export const extractionStrategySchema = z.enum(['auto', 'semantic', 'readability'])

export const crawlOptionsSchema = z.object({
  url: z.preprocess(
    (value) => (typeof value === 'string' ? normalizeWebUrl(value) : value),
    z.url(),
  ),
  depth: z.number().int().min(0).max(20),
  order: traversalOrderSchema,
  scope: scopeModeSchema,
  pathScope: pathScopeSchema,
  excludeHome: z.boolean(),
  excludeCommonPages: z.boolean(),
  maxPages: z.number().int().min(1).max(10_000),
  timeoutSeconds: z.number().min(1).max(300),
  quietMilliseconds: z.number().int().min(0).max(30_000),
  respectRobots: z.boolean(),
  pageSize: pageSizeSchema,
  landscape: z.boolean(),
  contentMode: contentModeSchema,
  extractionStrategy: extractionStrategySchema,
  honorPrintStyles: z.boolean(),
  removeRepeatedBoilerplate: z.boolean(),
  preserveTables: z.boolean(),
  preserveImages: z.boolean(),
  preserveCode: z.boolean(),
  minimumContentLength: z.number().int().min(80).max(10_000),
  confidenceThreshold: z.number().min(0.1).max(1),
  fallbackToFullPage: z.boolean(),
})

export const defaultCrawlOptions = {
  url: '',
  depth: 2,
  order: 'breadth-first',
  scope: 'exact-host',
  pathScope: 'start-directory',
  excludeHome: true,
  excludeCommonPages: true,
  maxPages: 100,
  timeoutSeconds: 30,
  quietMilliseconds: 250,
  respectRobots: true,
  pageSize: 'A4',
  landscape: false,
  contentMode: 'auto-clean',
  extractionStrategy: 'auto',
  honorPrintStyles: true,
  removeRepeatedBoilerplate: true,
  preserveTables: true,
  preserveImages: true,
  preserveCode: true,
  minimumContentLength: 300,
  confidenceThreshold: 0.6,
  fallbackToFullPage: true,
} as const

export type TraversalOrder = z.infer<typeof traversalOrderSchema>
export type ScopeMode = z.infer<typeof scopeModeSchema>
export type PathScope = z.infer<typeof pathScopeSchema>
export type PageSize = z.infer<typeof pageSizeSchema>
export type ContentMode = z.infer<typeof contentModeSchema>
export type ExtractionStrategy = z.infer<typeof extractionStrategySchema>
export type CrawlOptions = z.infer<typeof crawlOptionsSchema>

export const pageStatusSchema = z.enum([
  'queued',
  'loading',
  'complete',
  'rendering',
  'skipped',
  'failed',
])

export type PageStatus = z.infer<typeof pageStatusSchema>

export interface CrawlPage {
  index: number
  requestedUrl: string
  finalUrl?: string
  title?: string
  depth: number
  parentUrl?: string
  status: PageStatus
  skipReason?: string
  error?: string
  errorDetail?: string
  pdfPageCount?: number
  extractionMode?: 'full-page' | 'clean' | 'fallback'
  extractionConfidence?: number
  extractionReason?: string
}

export interface CrawlManifest {
  schemaVersion: 1
  startedAt: string
  finishedAt?: string
  options: CrawlOptions
  pages: CrawlPage[]
  cancelled: boolean
}

export type CrawlEvent =
  | { type: 'page'; page: CrawlPage }
  | {
      type: 'phase'
      phase: 'crawling' | 'rendering' | 'assembling' | 'writing' | 'complete' | 'cancelled'
      message?: string
    }
  | {
      type: 'progress'
      phase: 'crawling' | 'rendering' | 'assembling' | 'writing'
      completed: number
      total: number
      message: string
      determinate: boolean
    }
  | { type: 'message'; message: string }

export interface CrawlResult {
  manifest: CrawlManifest
  outputPath?: string
  manifestPath?: string
  pdfPageCount: number
}

export type Appearance = 'system' | 'light' | 'dark' | 'sepia'

export interface GuiApi {
  chooseOutputPath: (url?: string) => Promise<string | undefined>
  openOutputFolder: (path: string) => Promise<void>
  startCrawl: (options: CrawlOptions, outputPath: string) => Promise<CrawlResult>
  cancelCrawl: () => Promise<void>
  onCrawlEvent: (listener: (event: CrawlEvent) => void) => () => void
  onAppearanceChange: (listener: (appearance: Appearance) => void) => () => void
}
