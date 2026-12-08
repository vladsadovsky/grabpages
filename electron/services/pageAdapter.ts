import type { CrawlOptions } from '../../shared/contracts/crawl.js'

export interface LoadedPage {
  requestedUrl: string
  finalUrl: string
  title: string
  links: string[]
  contentType: string
  boilerplateSignatures: BoilerplateSignature[]
}

export interface BoilerplateSignature {
  key: string
  selector: string
}

export interface RenderedPage {
  pdf: Uint8Array
  mode: 'full-page' | 'clean' | 'fallback'
  confidence?: number
  reason?: string
}

export interface PageAdapter {
  inspect(url: string, options: CrawlOptions, signal: AbortSignal): Promise<LoadedPage>
  renderPdf(
    url: string,
    options: CrawlOptions,
    signal: AbortSignal,
    repeatedSelectors?: string[],
  ): Promise<RenderedPage>
  close(): Promise<void>
}
