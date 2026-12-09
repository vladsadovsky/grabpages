import { BrowserWindow, session } from 'electron'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import type { CrawlOptions } from '../../shared/contracts/crawl.js'
import type { PageAdapter, LoadedPage, RenderedPage } from './pageAdapter.js'
import { isAllowedByRobots } from './robotsPolicy.js'
import { isNavigationLikeName, isNarrowLinkColumn } from './extractionPolicy.js'

const require = createRequire(import.meta.url)
const READABILITY_SOURCE = readFileSync(
  require.resolve('@mozilla/readability/Readability.js'),
  'utf8',
)

export class ChromiumPageAdapter implements PageAdapter {
  private window?: BrowserWindow
  private currentUrl = ''

  async inspect(url: string, options: CrawlOptions, signal: AbortSignal): Promise<LoadedPage> {
    if (options.respectRobots && !(await isAllowedByRobots(url))) {
      throw new Error('Blocked by robots.txt')
    }

    const browser = this.getWindow()
    const response = await this.load(browser, url, options, signal)
    const details = await browser.webContents.executeJavaScript(
      `(() => {
        const selectorFor = node => {
          if (node.id) return '#' + CSS.escape(node.id)
          const classes = Array.from(node.classList).slice(0, 3).filter(Boolean)
          return node.tagName.toLowerCase() + classes.map(name => '.' + CSS.escape(name)).join('')
        }
        const hash = value => {
          let result = 2166136261
          for (let index = 0; index < value.length; index += 1) {
            result ^= value.charCodeAt(index)
            result = Math.imul(result, 16777619)
          }
          return (result >>> 0).toString(36)
        }
        const boilerplateSignatures = Array.from(document.querySelectorAll(
          'body header, body nav, body aside, body footer, [role="navigation"], [role="complementary"], [class*="nav"], [id*="nav"], [class*="menu"], [id*="menu"], [class*="sidebar"], [id*="sidebar"], [class*="leftside"], [id*="leftside"]'
        )).map(node => {
          const selector = selectorFor(node)
          const normalized = (node.innerText || '').replace(/\\\\s+/g, ' ').trim().slice(0, 500)
          return { key: hash(selector + ':' + normalized), selector }
        })
        return {
          finalUrl: window.location.href,
          title: document.title || window.location.href,
          contentType: document.contentType,
          links: Array.from(document.querySelectorAll('a[href]'), node => node.href),
          boilerplateSignatures
        }
      })()`,
      true,
    ) as Omit<LoadedPage, 'requestedUrl'> & { contentType: string }
    this.currentUrl = browser.webContents.getURL()

    return {
      ...details,
      requestedUrl: url,
      contentType: response.contentType || details.contentType || 'text/html',
    }
  }

  async renderPdf(
    url: string,
    options: CrawlOptions,
    signal: AbortSignal,
    repeatedSelectors: string[] = [],
  ): Promise<RenderedPage> {
    if (options.respectRobots && !(await isAllowedByRobots(url))) {
      throw new Error('Blocked by robots.txt')
    }
    const browser = this.getWindow()
    if (browser.webContents.getURL() !== this.currentUrl || this.currentUrl !== url) {
      await this.load(browser, url, options, signal)
      this.currentUrl = browser.webContents.getURL()
    }
    this.throwIfCancelled(signal)

    let extraction:
      | { mode: 'clean'; confidence: number; reason: string }
      | { mode: 'full-page' | 'fallback'; confidence?: number; reason: string }
    if (options.contentMode === 'full-page') {
      extraction = { mode: 'full-page', reason: 'Full-page rendering selected' }
    } else {
      extraction = await this.prepareExtractedDocument(
        browser,
        options,
        repeatedSelectors,
        signal,
      )
    }

    if (!browser.webContents.debugger.isAttached()) {
      browser.webContents.debugger.attach('1.3')
    }
    await browser.webContents.debugger.sendCommand('Emulation.setEmulatedMedia', {
      media: options.honorPrintStyles ? 'print' : 'screen',
    })
    const pdf = await browser.webContents.printToPDF({
      printBackground: true,
      pageSize: options.pageSize,
      landscape: options.landscape,
      preferCSSPageSize: false,
      margins: {
        top: 0.35,
        bottom: 0.35,
        left: 0.35,
        right: 0.35,
      },
    })
    return {
      pdf,
      mode: extraction.mode,
      confidence: extraction.confidence,
      reason: extraction.reason,
    }
  }

  async close(): Promise<void> {
    this.window?.destroy()
    this.window = undefined
    this.currentUrl = ''
  }

  private getWindow(): BrowserWindow {
    if (this.window && !this.window.isDestroyed()) {
      return this.window
    }

    const crawlSession = session.fromPartition('persist:grabpages-crawl')
    crawlSession.setPermissionRequestHandler((_webContents, _permission, callback) => callback(false))
    this.window = new BrowserWindow({
      show: false,
      width: 1280,
      height: 900,
      webPreferences: {
        session: crawlSession,
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
        webSecurity: true,
        backgroundThrottling: false,
      },
    })
    this.window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    this.window.webContents.on('will-attach-webview', (event) => event.preventDefault())
    crawlSession.on('will-download', (event) => event.preventDefault())
    this.window.on('closed', () => {
      this.window = undefined
    })
    return this.window
  }

  private async load(
    browser: BrowserWindow,
    url: string,
    options: CrawlOptions,
    signal: AbortSignal,
  ): Promise<{ contentType: string | undefined }> {
    const responsePromise = browser.webContents.loadURL(url, {
      userAgent: 'GrabPages/0.1 (+local desktop crawler)',
    })
    await this.withAbort(
      Promise.race([
        responsePromise,
        new Promise<never>((_resolve, reject) => {
          setTimeout(
            () => reject(new Error(`Timed out after ${options.timeoutSeconds} seconds`)),
            options.timeoutSeconds * 1000,
          )
        }),
      ]),
      signal,
    )
    await this.waitForQuiet(options.quietMilliseconds, signal)
    const contentType = await browser.webContents.executeJavaScript(
      'document.contentType || ""',
      true,
    ) as string
    return { contentType }
  }

  private async waitForQuiet(milliseconds: number, signal: AbortSignal): Promise<void> {
    if (milliseconds <= 0) {
      return
    }
    await this.withAbort(
      new Promise<void>((resolve) => setTimeout(resolve, milliseconds)),
      signal,
    )
  }

  private withAbort<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
    if (signal.aborted) {
      return Promise.reject(signal.reason ?? new Error('Cancelled'))
    }
    return new Promise<T>((resolve, reject) => {
      const cancel = () => reject(signal.reason ?? new Error('Cancelled'))
      signal.addEventListener('abort', cancel, { once: true })
      promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', cancel))
    })
  }

  private throwIfCancelled(signal: AbortSignal): void {
    if (signal.aborted) {
      throw signal.reason ?? new Error('Cancelled')
    }
  }

  private async prepareExtractedDocument(
    browser: BrowserWindow,
    options: CrawlOptions,
    repeatedSelectors: string[],
    signal: AbortSignal,
  ): Promise<
    | { mode: 'clean'; confidence: number; reason: string }
    | { mode: 'fallback'; reason: string }
  > {
    this.throwIfCancelled(signal)
    const selectors = options.removeRepeatedBoilerplate ? repeatedSelectors : []
    const result = await browser.webContents.executeJavaScript(
      `(() => {
        ${READABILITY_SOURCE}
        const options = ${JSON.stringify(options)}
        const repeatedSelectors = ${JSON.stringify(selectors)}
        const isNavigationLikeName = ${isNavigationLikeName.toString()}
        const isNarrowLinkColumn = ${isNarrowLinkColumn.toString()}
        const originalTitle = document.title
        const visible = node => {
          const style = getComputedStyle(node)
          const rect = node.getBoundingClientRect()
          return style.display !== 'none' &&
            style.visibility !== 'hidden' &&
            Number(style.opacity) > 0 &&
            (rect.width > 0 || rect.height > 0)
        }
        const authenticationTerms = /\\b(log[ -]?in|sign[ -]?in|username|password|authentication|member[ -]?login)\\b/i
        const authenticationRoots = new Map()
        for (const password of document.querySelectorAll('input[type="password"]')) {
          if (!visible(password)) continue
          let candidate = password.closest(
            '[role="dialog"], dialog, [aria-modal="true"], [class*="modal"], [class*="login"], [id*="login"]'
          )
          if (!candidate) {
            candidate = password.parentElement
            for (let depth = 0; candidate && depth < 5; depth += 1) {
              const text = (candidate.innerText || '').trim()
              const style = getComputedStyle(candidate)
              if (text.length <= 2400 &&
                  authenticationTerms.test(text) &&
                  (['fixed', 'absolute'].includes(style.position) ||
                   /\\b(card|panel|dialog|modal|login|auth)\\b/i.test(candidate.className + ' ' + candidate.id) ||
                   depth >= 3)) {
                break
              }
              candidate = candidate.parentElement
            }
          }
          if (candidate && candidate !== document.body && candidate !== document.documentElement) {
            authenticationRoots.set(candidate, true)
          }
        }
        let authenticationRemoved = 0
        for (const root of authenticationRoots.keys()) {
          const text = (root.innerText || '').trim()
          if (text.length <= 3000 && authenticationTerms.test(text) && /password/i.test(text)) {
            root.remove()
            authenticationRemoved += 1
          }
        }
        if (authenticationRemoved) {
          document.querySelectorAll(
            '[class*="backdrop"], [id*="backdrop"], [class*="overlay"], [id*="overlay"]'
          ).forEach(node => {
            if (visible(node) && ['fixed', 'absolute'].includes(getComputedStyle(node).position)) {
              node.remove()
            }
          })
          document.body.style.removeProperty('overflow')
        }
        const structuralNoise = new Set()
        document.querySelectorAll(
          'header, nav, aside, footer, [role="navigation"], [role="complementary"], [role="banner"], [role="contentinfo"]'
        ).forEach(node => structuralNoise.add(node))
        document.querySelectorAll('[class], [id]').forEach(node => {
          if (isNavigationLikeName((node.id + ' ' + node.className).trim())) {
            structuralNoise.add(node)
          }
        })
        for (const selector of repeatedSelectors) {
          try {
            document.querySelectorAll(selector).forEach(node => structuralNoise.add(node))
          } catch {}
        }
        for (const row of document.querySelectorAll('tr')) {
          const cells = Array.from(row.children).filter(node =>
            node.matches('td, th') && visible(node)
          )
          if (cells.length < 2) continue
          const rowWidth = row.getBoundingClientRect().width
          const metrics = cells.map(cell => ({
            cell,
            width: cell.getBoundingClientRect().width,
            linkCount: cell.querySelectorAll('a[href]').length,
            textLength: (cell.innerText || '').replace(/\\\\s+/g, ' ').trim().length
          }))
          for (const metric of metrics) {
            const siblingWidths = metrics
              .filter(other => other.cell !== metric.cell)
              .map(other => other.width)
            if (isNarrowLinkColumn(metric, siblingWidths, rowWidth)) {
              structuralNoise.add(metric.cell)
            }
          }
        }
        const noiseNodes = Array.from(structuralNoise)
        for (const node of noiseNodes) {
          if (!noiseNodes.some(other => other !== node && other.contains(node))) {
            node.remove()
          }
        }

        const semanticAttribute = 'data-grabpages-semantic'
        const semanticCandidates = Array.from(
          document.querySelectorAll('main, [role="main"], article')
        ).filter(visible)
          .sort((left, right) => (right.innerText || '').length - (left.innerText || '').length)
        const originalSemantic = semanticCandidates[0] || null
        originalSemantic?.setAttribute(semanticAttribute, '')

        const totalText = (document.body.innerText || '').replace(/\\\\s+/g, ' ').trim().length
        const working = document.cloneNode(true)
        originalSemantic?.removeAttribute(semanticAttribute)

        if (!options.preserveTables) working.querySelectorAll('table').forEach(node => node.remove())
        if (!options.preserveImages) {
          working.querySelectorAll('img, picture, svg, canvas, video').forEach(node => node.remove())
        }
        if (!options.preserveCode) {
          working.querySelectorAll('pre, code').forEach(node => node.remove())
        }

        const semantic = working.querySelector('[' + semanticAttribute + ']')
        let html = ''
        let text = ''
        let strategy = ''
        let confidence = 0

        if (semantic && options.extractionStrategy !== 'readability') {
          semantic.removeAttribute(semanticAttribute)
          html = semantic.outerHTML
          text = (semantic.innerText || '').replace(/\\\\s+/g, ' ').trim()
          strategy = semantic.matches('main, [role="main"]')
            ? 'semantic-main'
            : 'semantic-article'
          const ratio = totalText ? Math.min(1, text.length / totalText) : 0
          confidence = Math.min(
            0.98,
            (semantic.matches('main, [role="main"]') ? 0.72 : 0.66) + ratio * 0.26
          )
        }

        if ((!html || options.extractionStrategy === 'readability') &&
            options.extractionStrategy !== 'semantic') {
          const parsed = new Readability(working, {
            charThreshold: options.minimumContentLength,
            keepClasses: true
          }).parse()
          if (parsed && parsed.content) {
            html = parsed.content
            text = (parsed.textContent || '').replace(/\\\\s+/g, ' ').trim()
            strategy = 'readability'
            const ratio = totalText ? Math.min(1, text.length / totalText) : 0
            confidence = Math.min(0.92, 0.52 + ratio * 0.4)
          }
        }

        const qualifies = text.length >= options.minimumContentLength &&
          confidence >= options.confidenceThreshold
        if (!qualifies) {
          return {
            applied: false,
            confidence,
            authenticationRemoved: authenticationRemoved > 0,
            reason: text.length < options.minimumContentLength
              ? 'Extracted content is too short (' + text.length + ' characters)'
              : 'Extraction confidence ' + confidence.toFixed(2) + ' is below ' + options.confidenceThreshold.toFixed(2)
          }
        }

        const style = document.createElement('style')
        style.textContent = \`
          body.grabpages-reader { margin: 0; color: #172033; background: #fff; }
          .grabpages-reader-shell { max-width: 860px; margin: 0 auto; padding: 28px 34px; font: 12pt/1.55 system-ui, sans-serif; }
          .grabpages-reader-source { margin: 0 0 22px; color: #607582; font-size: 9pt; overflow-wrap: anywhere; }
          .grabpages-reader-shell img, .grabpages-reader-shell video, .grabpages-reader-shell canvas { max-width: 100%; height: auto; }
          .grabpages-reader-shell table { max-width: 100%; border-collapse: collapse; }
          .grabpages-reader-shell pre { white-space: pre-wrap; overflow-wrap: anywhere; }
          nav, aside, footer, header { display: none !important; }
          h1, h2, h3 { break-after: avoid; }
          table, figure, pre, blockquote { break-inside: avoid; }
        \`
        const shell = document.createElement('article')
        shell.className = 'grabpages-reader-shell'
        const heading = document.createElement('h1')
        heading.textContent = originalTitle
        const source = document.createElement('p')
        source.className = 'grabpages-reader-source'
        source.textContent = location.href
        const content = document.createElement('div')
        content.innerHTML = html
        shell.append(heading, source, content)
        document.body.className = 'grabpages-reader'
        document.body.replaceChildren(style, shell)
        return {
          applied: true,
          confidence,
          authenticationRemoved: authenticationRemoved > 0,
          reason: strategy + ': ' + text.length + ' characters' +
            (authenticationRemoved ? '; removed authentication overlay' : '')
        }
      })()`,
      true,
    ) as {
      applied: boolean
      confidence: number
      reason: string
      authenticationRemoved?: boolean
    }

    if (result.applied) {
      return { mode: 'clean', confidence: result.confidence, reason: result.reason }
    }
    if (
      options.contentMode !== 'clean-only' &&
      (options.fallbackToFullPage || result.authenticationRemoved)
    ) {
      if (result.authenticationRemoved) {
        return {
          mode: 'fallback',
          reason: `Authentication overlay removed; ${result.reason}`,
        }
      }
      return { mode: 'fallback', reason: result.reason }
    }
    throw new Error(
      `Clean-content extraction did not find enough readable text (${result.reason}). Turn on “Fall back to full-page rendering” in the extraction settings to keep the full page.`,
    )
  }
}
