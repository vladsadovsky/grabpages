import { describe, expect, it } from 'vitest'
import { parseRobots } from '../../electron/services/robotsPolicy.js'

describe('robots policy', () => {
  it('prefers product-specific groups and preserves rule order', () => {
    const rules = parseRobots(`
User-agent: *
Disallow: /

User-agent: GrabPages
Disallow: /private
Allow: /private/public
`)
    expect(rules).toEqual([
      { allow: false, path: '/private' },
      { allow: true, path: '/private/public' },
    ])
  })
})
