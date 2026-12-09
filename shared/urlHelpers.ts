const HOME_DOCUMENTS = new Set([
  '/',
  '/index.html',
  '/index.htm',
  '/index.php',
  '/default.html',
  '/default.htm',
  '/default.php',
  '/default.aspx',
])

const COMMON_PAGE_NAMES = new Map([
  ['about', 0.92],
  ['about-us', 0.96],
  ['contact', 0.94],
  ['contact-us', 0.98],
  ['careers', 0.86],
  ['jobs', 0.86],
  ['privacy', 0.9],
  ['privacy-policy', 0.98],
  ['terms', 0.88],
  ['terms-of-service', 0.98],
  ['terms-and-conditions', 0.98],
  ['legal', 0.84],
  ['signin', 0.9],
  ['sign-in', 0.9],
  ['login', 0.9],
  ['signup', 0.88],
  ['sign-up', 0.88],
  ['register', 0.88],
  ['sitemap', 0.84],
])

const INDEX_FILE_PATTERN = /^(?:index|default)\.(?:html?|php|aspx)$/i

export function normalizeWebUrl(rawUrl: string): string {
  const value = rawUrl.trim()
  if (!value) {
    return ''
  }
  if (value.startsWith('//')) {
    return `https:${value}`
  }
  if (/^[a-z][a-z0-9+.-]*:(?!\d)/i.test(value)) {
    return value
  }
  return `https://${value}`
}

export function isSiteHomePageUrl(rawUrl: string): boolean {
  try {
    const url = new URL(normalizeWebUrl(rawUrl))
    return HOME_DOCUMENTS.has(url.pathname.toLowerCase())
  } catch {
    return false
  }
}

export function getCommonPageConfidence(rawUrl: string): number {
  try {
    const url = new URL(rawUrl)
    const segments = url.pathname
      .split('/')
      .filter(Boolean)
      .map((segment) => normalizeSlug(decodeURIComponent(segment)))
      .filter((segment) => !INDEX_FILE_PATTERN.test(segment))
    const finalSegment = segments.at(-1)
    if (!finalSegment) {
      return 0
    }
    const confidence = COMMON_PAGE_NAMES.get(finalSegment) ?? 0
    if (confidence === 0 || segments.some((segment) => isContentContainer(segment))) {
      return 0
    }
    return confidence
  } catch {
    return 0
  }
}

export function suggestPdfFilename(rawUrl: string): string {
  let stem = 'grabpages-site'
  try {
    const url = new URL(normalizeWebUrl(rawUrl))
    const host = url.hostname
      .replace(/^www\./i, '')
      .split('.')
      .at(0)
    const pathParts = url.pathname
      .split('/')
      .filter((part) => part && !INDEX_FILE_PATTERN.test(part))
      .slice(-2)
    const words = [host, ...pathParts]
      .filter((part): part is string => Boolean(part))
      .map((part) => normalizeSlug(decodeURIComponent(part)))
      .join('-')
      .replace(
        /\b(documentation|knowledge-base)\b/g,
        (word) => (word === 'documentation' ? 'docs' : 'kb'),
      )
    stem = words || stem
  } catch {
    // The caller may invoke the file picker before the URL field is valid.
  }

  stem = stem
    .replace(/[^a-z0-9-]+/gi, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 20)
    .replace(/-$/g, '')
  if (stem.length < 15) {
    stem = `${stem}${stem.includes('page') ? '-site' : '-site-pages'}`
      .slice(0, 20)
      .replace(/-$/g, '')
  }
  return `${stem || 'grabpages-site'}.pdf`
}

function normalizeSlug(value: string): string {
  return value
    .toLowerCase()
    .replace(/\.(?:html?|php|aspx)$/i, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
}

function isContentContainer(segment: string): boolean {
  return new Set(['docs', 'documentation', 'guide', 'guides', 'help', 'manual', 'support']).has(
    segment,
  )
}
