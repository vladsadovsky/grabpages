import { getDomain } from 'tldts'
import type { PathScope, ScopeMode } from '../../shared/contracts/crawl.js'

const DISALLOWED_PROTOCOLS = new Set(['file:', 'data:', 'mailto:', 'tel:', 'javascript:'])

export function canonicalizeUrl(rawUrl: string, baseUrl?: string): string | undefined {
  try {
    const url = baseUrl ? new URL(rawUrl, baseUrl) : new URL(rawUrl)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return undefined
    }
    if (url.username || url.password) {
      return undefined
    }
    if (!url.hostname || DISALLOWED_PROTOCOLS.has(url.protocol)) {
      return undefined
    }
    url.hash = ''
    if (url.pathname === '') {
      url.pathname = '/'
    }
    return url.href
  } catch {
    return undefined
  }
}

export function isUrlInScope(candidate: string, root: string, mode: ScopeMode): boolean {
  const candidateUrl = new URL(candidate)
  const rootUrl = new URL(root)

  if (candidateUrl.hostname === rootUrl.hostname) {
    return true
  }

  if (mode === 'exact-host') {
    return false
  }

  const candidateDomain = getDomain(candidateUrl.hostname, { allowPrivateDomains: true })
  const rootDomain = getDomain(rootUrl.hostname, { allowPrivateDomains: true })
  return Boolean(candidateDomain && rootDomain && candidateDomain === rootDomain)
}

export function describeUrlError(rawUrl: string): string | undefined {
  let parsed: URL
  try {
    parsed = new URL(rawUrl)
  } catch {
    return 'Enter a valid absolute URL, including http:// or https://.'
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return 'Only HTTP and HTTPS URLs are supported.'
  }
  if (parsed.username || parsed.password) {
    return 'Credentials embedded in URLs are not supported.'
  }
  return undefined
}

export function isUrlAllowedByPathPolicy(
  candidate: string,
  root: string,
  pathScope: PathScope,
  excludeHome: boolean,
): boolean {
  const candidateUrl = new URL(candidate)
  const normalizedPath = candidateUrl.pathname.toLowerCase()
  const homeDocuments = new Set([
    '/',
    '/index.html',
    '/index.htm',
    '/index.php',
    '/default.html',
    '/default.htm',
    '/default.php',
    '/default.aspx',
  ])
  if (excludeHome && homeDocuments.has(normalizedPath)) {
    return false
  }
  if (pathScope === 'all') {
    return true
  }
  const rootUrl = new URL(root)
  const prefix = rootUrl.pathname.endsWith('/')
    ? rootUrl.pathname
    : rootUrl.pathname.slice(0, rootUrl.pathname.lastIndexOf('/') + 1)
  return candidateUrl.pathname.startsWith(prefix)
}
