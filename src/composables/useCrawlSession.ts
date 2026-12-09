import { computed, ref } from 'vue'
import type { CrawlOptions, CrawlPage, CrawlResult } from '../../shared/contracts/crawl'
import { defaultCrawlOptions } from '../../shared/contracts/crawl'
import { normalizeWebUrl } from '../../shared/urlHelpers'
import { describeError, formatUserError } from '../../shared/userErrors'

export function useCrawlSession() {
  const options = ref<CrawlOptions>({
    ...defaultCrawlOptions,
    url: 'https://example.com',
  })
  const pages = ref<CrawlPage[]>([])
  const phase = ref<
    'idle' | 'crawling' | 'rendering' | 'assembling' | 'writing' | 'complete' | 'cancelled'
  >('idle')
  const outputPath = ref('')
  const error = ref('')
  const errorDetail = ref('')
  const notice = ref('')
  const result = ref<CrawlResult>()
  const isRunning = ref(false)
  const progress = ref({
    completed: 0,
    total: 0,
    message: '',
    determinate: false,
  })
  const durationSeconds = ref(0)
  let startedAt = 0
  let durationTimer: ReturnType<typeof setInterval> | undefined

  const unsubscribe = window.grabpages.onCrawlEvent((event) => {
    if (event.type === 'phase') {
      phase.value = event.phase
      if (event.phase === 'complete' || event.phase === 'cancelled') {
        stopTimer()
      }
    } else if (event.type === 'progress') {
      phase.value = event.phase
      progress.value = {
        completed: event.completed,
        total: event.total,
        message: event.message,
        determinate: event.determinate,
      }
    } else if (event.type === 'message') {
      notice.value = event.message
    } else if (event.type === 'page') {
      const index = pages.value.findIndex((page) => page.index === event.page.index)
      if (index >= 0) {
        pages.value.splice(index, 1, event.page)
      } else {
        pages.value.push(event.page)
      }
    }
  })

  async function chooseOutput(): Promise<void> {
    const selected = await window.grabpages.chooseOutputPath(options.value.url)
    if (selected) {
      outputPath.value = selected
    }
  }

  async function start(): Promise<void> {
    options.value.url = normalizeWebUrl(options.value.url)
    if (
      (options.value.depth >= 4 || options.value.maxPages >= 200) &&
      !window.confirm(
        `This crawl may visit many pages and take several minutes.\n\nDepth: ${options.value.depth}\nMaximum pages: ${options.value.maxPages}\n\nContinue?`,
      )
    ) {
      return
    }
    if (!outputPath.value) {
      await chooseOutput()
      if (!outputPath.value) {
        return
      }
    }
    error.value = ''
    errorDetail.value = ''
    notice.value = ''
    pages.value = []
    result.value = undefined
    isRunning.value = true
    phase.value = 'crawling'
    progress.value = {
      completed: 0,
      total: options.value.maxPages,
      message: 'Starting crawler…',
      determinate: false,
    }
    startTimer()
    try {
      result.value = await window.grabpages.startCrawl(
        { ...options.value },
        outputPath.value,
      )
      pages.value = result.value.manifest.pages
      phase.value = 'complete'
    } catch (cause) {
      const described = describeError(cause)
      error.value = formatUserError(described)
      errorDetail.value = described.technical ?? ''
      if (described.technical?.includes('cancel') || error.value.toLowerCase().includes('cancel')) {
        phase.value = 'cancelled'
      }
    } finally {
      isRunning.value = false
      stopTimer()
    }
  }

  async function cancel(): Promise<void> {
    await window.grabpages.cancelCrawl()
    phase.value = 'cancelled'
  }

  function startTimer(): void {
    stopTimer()
    startedAt = Date.now()
    durationSeconds.value = 0
    durationTimer = setInterval(() => {
      durationSeconds.value = Math.floor((Date.now() - startedAt) / 1000)
    }, 1000)
  }

  function stopTimer(): void {
    if (durationTimer) {
      clearInterval(durationTimer)
      durationTimer = undefined
    }
  }

  const progressPercent = computed(() => {
    if (!progress.value.determinate || progress.value.total <= 0) {
      return undefined
    }
    return Math.min(100, Math.round((progress.value.completed / progress.value.total) * 100))
  })

  return {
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
  }
}
