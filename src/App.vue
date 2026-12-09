<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { useCrawlSession } from './composables/useCrawlSession'
import { isSiteHomePageUrl } from '../shared/urlHelpers'
import { normalizeWebUrl } from '../shared/urlHelpers'
import type { Appearance } from '../shared/contracts/crawl'

const session = useCrawlSession()
const {
  options,
  pages,
  phase,
  outputPath,
  error,
  errorDetail,
  notice,
  progress,
  progressPercent,
  durationSeconds,
  result,
  isRunning,
  chooseOutput,
  start,
  cancel,
  unsubscribe,
} = session

const completed = computed(
  () => pages.value.filter((page) => page.status === 'complete').length,
)
const hasErrors = computed(() => pages.value.some((page) => page.status === 'failed'))
const workspace = ref<HTMLElement>()
const scopeDialog = ref<HTMLDialogElement>()
const pdfDialog = ref<HTMLDialogElement>()
const extractionDialog = ref<HTMLDialogElement>()
const initialUrlFocused = ref(false)
const excludeHomeTouched = ref(false)
const openOutputAfterSave = ref(false)
const theme = ref<Appearance>(
  (localStorage.getItem('grabpages-theme') as Appearance) || 'system',
)
const scopeDraft = reactive({
  scope: options.value.scope,
  pathScope: options.value.pathScope,
  excludeHome: options.value.excludeHome,
  excludeCommonPages: options.value.excludeCommonPages,
  order: options.value.order,
  respectRobots: options.value.respectRobots,
})
const pdfDraft = reactive({
  pageSize: options.value.pageSize,
  landscape: options.value.landscape,
  openOutputAfterSave: openOutputAfterSave.value,
})
const extractionDraft = reactive({
  contentMode: options.value.contentMode,
  extractionStrategy: options.value.extractionStrategy,
  honorPrintStyles: options.value.honorPrintStyles,
  removeRepeatedBoilerplate: options.value.removeRepeatedBoilerplate,
  preserveTables: options.value.preserveTables,
  preserveImages: options.value.preserveImages,
  preserveCode: options.value.preserveCode,
  minimumContentLength: options.value.minimumContentLength,
  confidenceThreshold: options.value.confidenceThreshold,
  fallbackToFullPage: options.value.fallbackToFullPage,
})
const phaseLabel = computed(() => ({
  idle: 'Ready',
  crawling: 'Crawling pages',
  rendering: 'Capturing PDF pages',
  assembling: 'Assembling PDF',
  writing: 'Writing PDF',
  complete: 'Complete',
  cancelled: 'Cancelled',
})[phase.value])
const elapsed = computed(() => {
  const minutes = Math.floor(durationSeconds.value / 60)
  const seconds = durationSeconds.value % 60
  return `${minutes}:${String(seconds).padStart(2, '0')}`
})

onBeforeUnmount(unsubscribe)
const unsubscribeAppearance = window.grabpages.onAppearanceChange((appearance) => {
  theme.value = appearance
})
onBeforeUnmount(unsubscribeAppearance)

watch(
  () => pages.value.length,
  async () => {
    await nextTick()
    if (workspace.value) {
      workspace.value.scrollTo({ top: workspace.value.scrollHeight, behavior: 'smooth' })
    }
  },
)

watch(
  () => options.value.url,
  (url) => {
    if (!excludeHomeTouched.value) {
      options.value.excludeHome = !isSiteHomePageUrl(url)
    }
  },
  { flush: 'sync' },
)

watch(
  theme,
  (value) => {
    document.documentElement.dataset.theme = value
    localStorage.setItem('grabpages-theme', value)
  },
  { immediate: true },
)

watch(phase, async () => {
  await nextTick()
  if (workspace.value && (phase.value === 'assembling' || phase.value === 'writing')) {
    workspace.value.scrollTo({ top: 0, behavior: 'smooth' })
  }
})

function clearExampleOnFirstFocus(): void {
  if (!initialUrlFocused.value && options.value.url === 'https://example.com') {
    options.value.url = ''
  }
  initialUrlFocused.value = true
}

function normalizeUrlInput(): void {
  options.value.url = normalizeWebUrl(options.value.url)
}

function openScopeDialog(): void {
  scopeDraft.scope = options.value.scope
  scopeDraft.pathScope = options.value.pathScope
  scopeDraft.excludeHome = options.value.excludeHome
  scopeDraft.excludeCommonPages = options.value.excludeCommonPages
  scopeDraft.order = options.value.order
  scopeDraft.respectRobots = options.value.respectRobots
  scopeDialog.value?.showModal()
}

function applyScope(): void {
  options.value.scope = scopeDraft.scope
  options.value.pathScope = scopeDraft.pathScope
  options.value.excludeHome = scopeDraft.excludeHome
  options.value.excludeCommonPages = scopeDraft.excludeCommonPages
  options.value.order = scopeDraft.order
  options.value.respectRobots = scopeDraft.respectRobots
  scopeDialog.value?.close()
}

function openPdfDialog(): void {
  pdfDraft.pageSize = options.value.pageSize
  pdfDraft.landscape = options.value.landscape
  pdfDraft.openOutputAfterSave = openOutputAfterSave.value
  pdfDialog.value?.showModal()
}

function applyPdfSettings(): void {
  options.value.pageSize = pdfDraft.pageSize
  options.value.landscape = pdfDraft.landscape
  openOutputAfterSave.value = pdfDraft.openOutputAfterSave
  pdfDialog.value?.close()
}

function openExtractionDialog(): void {
  extractionDraft.contentMode = options.value.contentMode
  extractionDraft.extractionStrategy = options.value.extractionStrategy
  extractionDraft.honorPrintStyles = options.value.honorPrintStyles
  extractionDraft.removeRepeatedBoilerplate = options.value.removeRepeatedBoilerplate
  extractionDraft.preserveTables = options.value.preserveTables
  extractionDraft.preserveImages = options.value.preserveImages
  extractionDraft.preserveCode = options.value.preserveCode
  extractionDraft.minimumContentLength = options.value.minimumContentLength
  extractionDraft.confidenceThreshold = options.value.confidenceThreshold
  extractionDraft.fallbackToFullPage = options.value.fallbackToFullPage
  extractionDialog.value?.showModal()
}

function applyExtractionSettings(): void {
  options.value.contentMode = extractionDraft.contentMode
  options.value.extractionStrategy = extractionDraft.extractionStrategy
  options.value.honorPrintStyles = extractionDraft.honorPrintStyles
  options.value.removeRepeatedBoilerplate = extractionDraft.removeRepeatedBoilerplate
  options.value.preserveTables = extractionDraft.preserveTables
  options.value.preserveImages = extractionDraft.preserveImages
  options.value.preserveCode = extractionDraft.preserveCode
  options.value.minimumContentLength = extractionDraft.minimumContentLength
  options.value.confidenceThreshold = extractionDraft.confidenceThreshold
  options.value.fallbackToFullPage = extractionDraft.fallbackToFullPage
  extractionDialog.value?.close()
}

const scopeSummary = computed(() => {
  const domain = options.value.scope === 'exact-host' ? 'Exact host' : 'Domain + subdomains'
  const path = options.value.pathScope === 'start-directory' ? 'start directory' : 'all paths'
  const order =
    options.value.order === 'breadth-first'
      ? 'breadth first'
      : options.value.order === 'depth-first'
        ? 'depth first'
        : 'DOM order'
  return `${domain} · ${path} · ${order}${options.value.excludeHome ? ' · no home' : ''}${
    options.value.excludeCommonPages ? ' · no utility pages' : ''
  }`
})

const pdfSummary = computed(
  () => `${options.value.pageSize} · ${options.value.landscape ? 'Landscape' : 'Portrait'}`,
)
const extractionSummary = computed(() => {
  if (options.value.contentMode === 'full-page') {
    return 'Full page · faithful output'
  }
  return `${options.value.contentMode === 'auto-clean' ? 'Auto clean' : 'Clean only'} · ${
    options.value.fallbackToFullPage ? 'full-page fallback' : 'no fallback'
  }`
})

const statusDetail = computed(() => {
  if (isRunning.value) {
    if (progress.value.total) {
      return `${progress.value.completed} / ${progress.value.total}`
    }
    return `${pages.value.length} discovered`
  }
  if (result.value) {
    return `${result.value.pdfPageCount} PDF pages`
  }
  return 'Waiting for a crawl'
})

async function buildPdf(): Promise<void> {
  await start()
  if (openOutputAfterSave.value && result.value?.outputPath) {
    await window.grabpages.openOutputFolder(result.value.outputPath)
  }
}
</script>

<template>
  <main class="app-shell">
    <aside class="sidebar">
      <div class="brand">
        <img class="brand-icon" src="/icon.png" alt="" />
        <div>
          <h1>GrabPages</h1>
          <p>Website tree to PDF</p>
        </div>
      </div>

      <form class="settings" @submit.prevent="buildPdf">
        <label
          v-tooltip="'The first page to load. Links discovered from the full page are crawled according to the scope and depth settings.'"
        >
          Start URL
          <input
            v-model="options.url"
            type="text"
            inputmode="url"
            autocomplete="url"
            autocapitalize="none"
            spellcheck="false"
            required
            placeholder="https://example.com/docs"
            @focus="clearExampleOnFirstFocus"
            @blur="normalizeUrlInput"
          />
        </label>

        <div class="field-row">
          <label
            v-tooltip="'Maximum number of links to follow from the start page. Depth 0 captures only the start page.'"
          >
            Depth
            <input v-model.number="options.depth" type="number" min="0" max="20" />
          </label>
          <label
            v-tooltip="'Stops the crawl after this many unique pages. Unvisited links are reported when the limit is reached.'"
          >
            Max pages
            <input v-model.number="options.maxPages" type="number" min="1" max="10000" />
          </label>
        </div>

        <div class="field-row">
          <label
            v-tooltip="'Maximum time allowed to load one page before it is marked as failed.'"
          >
            Timeout (s)
            <input
              v-model.number="options.timeoutSeconds"
              type="number"
              min="1"
              max="300"
            />
          </label>
          <label
            v-tooltip="'Extra wait after page load for JavaScript-created links and late layout changes.'"
          >
            Quiet time (ms)
            <input
              v-model.number="options.quietMilliseconds"
              type="number"
              min="0"
              max="30000"
            />
          </label>
        </div>

        <div class="settings-buttons">
          <button
            class="properties-button"
            type="button"
            :disabled="isRunning"
            v-tooltip="'Controls traversal order, permitted hosts and paths, home-page handling, and robots.txt policy.'"
            @click="openScopeDialog"
          >
            <span>
              <strong>Scope settings</strong>
              <small>{{ scopeSummary }}</small>
            </span>
            <span aria-hidden="true">›</span>
          </button>

          <button
            class="properties-button"
            type="button"
            :disabled="isRunning"
            v-tooltip="'Controls the paper size and portrait or landscape orientation of generated PDF pages.'"
            @click="openPdfDialog"
          >
            <span>
              <strong>PDF settings</strong>
              <small>{{ pdfSummary }}</small>
            </span>
            <span aria-hidden="true">›</span>
          </button>

          <button
            class="properties-button"
            type="button"
            :disabled="isRunning"
            v-tooltip="'Optionally removes repeated navigation and renders the page’s main content instead of the full page.'"
            @click="openExtractionDialog"
          >
            <span>
              <strong>Content extraction</strong>
              <small>{{ extractionSummary }}</small>
            </span>
            <span aria-hidden="true">›</span>
          </button>
        </div>

        <label
          class="confidence-control"
          v-tooltip="'Higher values require stronger main-content evidence in Auto clean and create more full-page fallbacks.'"
        >
          <span>
            Confidence level
            <output>{{ Math.round(options.confidenceThreshold * 100) }}%</output>
          </span>
          <input
            v-model.number="options.confidenceThreshold"
            type="range"
            min="0.1"
            max="1"
            step="0.05"
            :disabled="isRunning || options.contentMode === 'full-page'"
          />
        </label>

        <label
          v-tooltip="'Destination for the merged PDF. A JSON manifest is written alongside it for audit and diagnostics.'"
        >
          Output PDF
          <div class="path-control">
            <input v-model="outputPath" placeholder="Choose or enter a destination" />
            <button type="button" :disabled="isRunning" @click="chooseOutput">Browse</button>
          </div>
        </label>

        <div class="actions">
          <button
            class="primary"
            type="submit"
            :disabled="isRunning"
            v-tooltip="'Discover, render, assemble, and save pages using the current settings.'"
          >
            Build PDF
          </button>
          <button
            class="secondary"
            type="button"
            :disabled="!isRunning"
            v-tooltip="'Stops the active crawl after the current safe operation. The partial result is not written as a completed PDF.'"
            @click="cancel"
          >
            Cancel
          </button>
        </div>
      </form>
    </aside>

    <section ref="workspace" class="workspace">
      <header class="workspace-header">
        <div>
          <h2>{{ isRunning ? 'Building document' : 'Crawl manifest' }}</h2>
          <p class="header-status">{{ phaseLabel }}</p>
        </div>
        <div class="summary">
          <span>{{ completed }} complete</span>
          <span>{{ pages.length }} discovered</span>
          <span v-if="result">{{ result.pdfPageCount }} PDF pages</span>
        </div>
      </header>

      <div v-if="error" class="message error">
        {{ error }}
        <details v-if="errorDetail">
          <summary>Technical details</summary>
          <code>{{ errorDetail }}</code>
        </details>
      </div>
      <div v-if="notice" class="message warning">{{ notice }}</div>
      <div v-else-if="result" class="message success">
        Saved {{ result.outputPath }}<span v-if="hasErrors"> with page-level errors</span>.
      </div>

      <div v-if="pages.length === 0" class="empty-state">
        <div class="empty-glyph">↳</div>
        <h3>Ready to traverse a site</h3>
        <p>Choose a URL, traversal settings, and output file. Discovered pages will appear here.</p>
      </div>

      <div v-else class="page-list">
        <article
          v-for="page in pages"
          :key="page.index"
          class="page-card"
          :class="{ failed: page.status === 'failed' }"
        >
          <span class="index">{{ String(page.index).padStart(2, '0') }}</span>
          <div class="page-content">
            <div class="page-heading">
              <strong>{{ page.title || page.requestedUrl }}</strong>
              <span class="status">{{ page.status }}</span>
            </div>
            <p>{{ page.finalUrl || page.requestedUrl }}</p>
            <small>
              Depth {{ page.depth }}
              <template v-if="page.pdfPageCount"> · {{ page.pdfPageCount }} PDF pages</template>
              <template v-if="page.extractionMode && page.extractionMode !== 'full-page'">
                · {{ page.extractionMode }}
                <template v-if="page.extractionConfidence !== undefined">
                  {{ page.extractionConfidence.toFixed(2) }}
                </template>
              </template>
              <template v-if="page.skipReason"> · {{ page.skipReason }}</template>
              <template v-if="page.error"> · {{ page.error }}</template>
            </small>
          </div>
        </article>
      </div>
    </section>

    <footer class="status-bar" aria-live="polite">
      <span class="status-phase">
        <span class="status-indicator" :class="{ active: isRunning }" />
        {{ phaseLabel }}
      </span>
      <span class="status-message">{{ isRunning ? progress.message : statusDetail }}</span>
      <div
        class="progress-track"
        :class="{ indeterminate: isRunning && !progress.determinate }"
        role="progressbar"
        :aria-valuenow="progressPercent"
        aria-label="Crawl progress"
      >
        <span
          :style="{
            width: isRunning
              ? progressPercent === undefined
                ? '35%'
                : `${progressPercent}%`
              : result
                ? '100%'
                : '0%',
          }"
        />
      </div>
      <span class="status-elapsed">{{ elapsed }}</span>
      <span class="status-detail">{{ statusDetail }}</span>
    </footer>

    <dialog ref="scopeDialog" class="settings-dialog" @click.self="scopeDialog?.close()">
      <form method="dialog" @submit.prevent="applyScope">
        <header>
          <div>
            <p class="eyebrow">Crawl boundaries</p>
            <h2>Scope settings</h2>
          </div>
          <button
            class="dialog-close"
            type="button"
            aria-label="Close scope settings"
            @click="scopeDialog?.close()"
          >
            ×
          </button>
        </header>

        <div class="dialog-fields">
          <label
            v-tooltip="'Breadth first captures all pages at one depth before going deeper. Depth first follows a branch to completion.'"
          >
            Traversal order
            <select v-model="scopeDraft.order">
              <option value="breadth-first">Breadth first</option>
              <option value="depth-first">Depth first</option>
              <option value="dom-order">DOM link order</option>
            </select>
          </label>

          <label
            v-tooltip="'Exact host stays on the starting hostname. Domain scope may also follow sibling subdomains of the same registrable domain.'"
          >
            Domain scope
            <select v-model="scopeDraft.scope">
              <option value="exact-host">Exact host</option>
              <option value="domain">Registrable domain and subdomains</option>
            </select>
          </label>

          <label
            v-tooltip="'Limits links to the start URL’s directory, useful when shared site navigation points to unrelated sections.'"
          >
            Path scope
            <select v-model="scopeDraft.pathScope">
              <option value="all">Any path on selected host/domain</option>
              <option value="start-directory">Only the start URL directory</option>
            </select>
            <small>Use the start directory to keep shared navigation from expanding the crawl.</small>
          </label>

          <label
            class="checkbox"
            v-tooltip="'Skips common site-root documents such as / and /index.php while keeping other links eligible.'"
          >
            <input
              v-model="scopeDraft.excludeHome"
              type="checkbox"
              @change="excludeHomeTouched = true"
            />
            Exclude the site's home page
            <small>
              Enabled automatically for section URLs and disabled when the start URL is the home page.
            </small>
          </label>

          <label
            class="checkbox"
            v-tooltip="'Cautiously skips links whose final path segment is a high-confidence utility page such as about-us, contact, login, privacy-policy, or terms.'"
          >
            <input v-model="scopeDraft.excludeCommonPages" type="checkbox" />
            Exclude common utility pages
            <small>
              Uses only exact, high-confidence page names; documentation paths containing words like
              “about” remain eligible.
            </small>
          </label>

          <label
            class="checkbox"
            v-tooltip="'Checks robots.txt rules before loading each page. Disable only when you are authorized to crawl the target.'"
          >
            <input v-model="scopeDraft.respectRobots" type="checkbox" />
            Respect robots.txt
          </label>
        </div>

        <footer>
          <button type="button" class="dialog-secondary" @click="scopeDialog?.close()">
            Cancel
          </button>
          <button type="submit" class="dialog-primary">Apply</button>
        </footer>
      </form>
    </dialog>

    <dialog ref="pdfDialog" class="settings-dialog" @click.self="pdfDialog?.close()">
      <form method="dialog" @submit.prevent="applyPdfSettings">
        <header>
          <div>
            <p class="eyebrow">Document output</p>
            <h2>PDF settings</h2>
          </div>
          <button
            class="dialog-close"
            type="button"
            aria-label="Close PDF settings"
            @click="pdfDialog?.close()"
          >
            ×
          </button>
        </header>

        <div class="dialog-fields">
          <div class="field-row">
            <label
              v-tooltip="'Sets the physical paper dimensions used when Chromium prints each source page.'"
            >
              Page size
              <select v-model="pdfDraft.pageSize">
                <option>A4</option>
                <option>Letter</option>
                <option>Legal</option>
              </select>
            </label>
            <label
              v-tooltip="'Rotates the page layout for wide content. Individual source pages may still use their own page breaks.'"
            >
              Orientation
              <select v-model="pdfDraft.landscape">
                <option :value="false">Portrait</option>
                <option :value="true">Landscape</option>
              </select>
            </label>
          </div>
          <label
            class="checkbox"
            v-tooltip="'After the PDF and manifest are written successfully, reveal the PDF in the system file manager.'"
          >
            <input v-model="pdfDraft.openOutputAfterSave" type="checkbox" />
            Open the PDF folder after writing
          </label>
        </div>

        <footer>
          <button type="button" class="dialog-secondary" @click="pdfDialog?.close()">
            Cancel
          </button>
          <button type="submit" class="dialog-primary">Apply</button>
        </footer>
      </form>
    </dialog>

    <dialog
      ref="extractionDialog"
      class="settings-dialog extraction-dialog"
      @click.self="extractionDialog?.close()"
    >
      <form method="dialog" @submit.prevent="applyExtractionSettings">
        <header>
          <div>
            <p class="eyebrow">Reader policies</p>
            <h2>Content extraction</h2>
          </div>
          <button
            class="dialog-close"
            type="button"
            aria-label="Close content extraction settings"
            @click="extractionDialog?.close()"
          >
            ×
          </button>
        </header>

        <div class="dialog-fields">
          <label
            v-tooltip="'Full page preserves the site exactly. Auto clean uses extraction only when confident; Clean only fails uncertain pages.'"
          >
            Output mode
            <select v-model="extractionDraft.contentMode">
              <option value="full-page">Full page — faithful rendering</option>
              <option value="auto-clean">Auto clean — extract when confidence is sufficient</option>
              <option value="clean-only">Clean only — fail the page when extraction is uncertain</option>
            </select>
            <small>Auto clean removes navigation and other boilerplate when confidence is sufficient.</small>
          </label>

          <label
            v-tooltip="'Automatic tries semantic <main> or <article> content first, then Mozilla Readability. Specific modes skip the other strategy.'"
          >
            Extraction strategy
            <select v-model="extractionDraft.extractionStrategy">
              <option value="auto">Semantic first, then Readability</option>
              <option value="semantic">Semantic HTML only</option>
              <option value="readability">Mozilla Readability only</option>
            </select>
          </label>

          <label
            class="checkbox"
            v-tooltip="'Lets each site’s @media print rules hide or rearrange content before extraction and printing.'"
          >
            <input v-model="extractionDraft.honorPrintStyles" type="checkbox" />
            Honor the site's print stylesheet
          </label>

          <label
            class="checkbox"
            v-tooltip="'Removes navigation-like blocks only when the same block appears on multiple pages across the crawl.'"
          >
            <input v-model="extractionDraft.removeRepeatedBoilerplate" type="checkbox" />
            Detect and remove repeated site boilerplate
          </label>

          <fieldset class="policy-group">
            <legend>Preserve from the extracted content</legend>
            <label
              class="checkbox"
              v-tooltip="'Keeps tabular data in the extracted main-content region.'"
            >
              <input v-model="extractionDraft.preserveTables" type="checkbox" />
              Tables
            </label>
            <label
              class="checkbox"
              v-tooltip="'Keeps images, figures, video placeholders, and captions in the extracted region.'"
            >
              <input v-model="extractionDraft.preserveImages" type="checkbox" />
              Images and figures
            </label>
            <label
              class="checkbox"
              v-tooltip="'Keeps code and preformatted text in extracted documentation pages.'"
            >
              <input v-model="extractionDraft.preserveCode" type="checkbox" />
              Code and preformatted blocks
            </label>
          </fieldset>

          <div class="field-row">
            <label
              v-tooltip="'Rejects short extractions that are likely navigation, empty shells, or application screens.'"
            >
              Minimum content (characters)
              <input
                v-model.number="extractionDraft.minimumContentLength"
                type="number"
                min="80"
                max="10000"
              />
            </label>
            <label
              v-tooltip="'Higher values reduce omissions by requiring stronger structural evidence, but create more full-page fallbacks.'"
            >
              Confidence threshold
              <input
                v-model.number="extractionDraft.confidenceThreshold"
                type="number"
                min="0.1"
                max="1"
                step="0.05"
              />
            </label>
          </div>

          <label
            class="checkbox"
            v-tooltip="'In Auto clean mode, uncertain extraction uses the original full page. Clean only ignores this setting.'"
          >
            <input
              v-model="extractionDraft.fallbackToFullPage"
              type="checkbox"
              :disabled="extractionDraft.contentMode !== 'auto-clean'"
            />
            Fall back to full-page rendering when confidence is low
          </label>

          <p class="policy-note">
            Link discovery always uses the original full DOM. Auto clean also removes explicit
            navigation landmarks and narrow, link-heavy legacy table columns before extraction.
            These policies affect PDF rendering only.
          </p>
        </div>

        <footer>
          <button type="button" class="dialog-secondary" @click="extractionDialog?.close()">
            Cancel
          </button>
          <button type="submit" class="dialog-primary">Apply</button>
        </footer>
      </form>
    </dialog>
  </main>
</template>
