import { describe, expect, it } from 'vitest'
import {
  getCommonPageConfidence,
  isSiteHomePageUrl,
  normalizeWebUrl,
  suggestPdfFilename,
} from '../../shared/urlHelpers.js'

describe('URL helpers', () => {
  it('normalizes web addresses without requiring a visible protocol', () => {
    expect(normalizeWebUrl(' example.com/docs ')).toBe('https://example.com/docs')
    expect(normalizeWebUrl('//example.com/docs')).toBe('https://example.com/docs')
    expect(normalizeWebUrl('http://example.com/docs')).toBe('http://example.com/docs')
    expect(normalizeWebUrl('example.com:8443/docs')).toBe('https://example.com:8443/docs')
    expect(normalizeWebUrl('localhost:3000/docs')).toBe('https://localhost:3000/docs')
  })

  it('recognizes home documents with URL semantics', () => {
    expect(isSiteHomePageUrl('example.com/')).toBe(true)
    expect(isSiteHomePageUrl('https://example.com/')).toBe(true)
    expect(isSiteHomePageUrl('https://example.com/index.php?from=nav')).toBe(true)
    expect(isSiteHomePageUrl('https://example.com/guide')).toBe(false)
  })

  it('cautiously scores common utility pages', () => {
    expect(getCommonPageConfidence('https://example.com/company/contact-us')).toBeGreaterThanOrEqual(
      0.8,
    )
    expect(getCommonPageConfidence('https://example.com/about')).toBeGreaterThanOrEqual(0.8)
    expect(getCommonPageConfidence('https://example.com/docs/about-api')).toBe(0)
    expect(getCommonPageConfidence('https://example.com/docs/about')).toBe(0)
  })

  it('builds compact URL-derived PDF filenames', () => {
    for (const url of [
      'https://example.com/',
      'https://docs.example.com/guides/getting-started',
      'https://very-long-domain.example.com/products/integration-documentation/',
    ]) {
      const filename = suggestPdfFilename(url)
      const stemLength = filename.length - '.pdf'.length
      expect(filename).toMatch(/^[a-z0-9-]+\.pdf$/)
      expect(stemLength).toBeGreaterThanOrEqual(15)
      expect(stemLength).toBeLessThanOrEqual(20)
    }
  })
})
