import { describe, expect, it } from 'vitest'
import {
  canonicalizeUrl,
  isUrlAllowedByPathPolicy,
  isUrlInScope,
} from '../../electron/services/urlPolicy.js'

describe('URL policy', () => {
  it('normalizes relative links and removes fragments', () => {
    expect(canonicalizeUrl('../guide#intro', 'https://Example.com/docs/start')).toBe(
      'https://example.com/guide',
    )
  })

  it('rejects unsafe and unsupported protocols', () => {
    expect(canonicalizeUrl('javascript:alert(1)')).toBeUndefined()
    expect(canonicalizeUrl('file:///tmp/example.html')).toBeUndefined()
  })

  it('distinguishes exact host and registrable-domain scope', () => {
    expect(
      isUrlInScope('https://help.example.com/page', 'https://docs.example.com', 'exact-host'),
    ).toBe(false)
    expect(
      isUrlInScope('https://help.example.com/page', 'https://docs.example.com', 'domain'),
    ).toBe(true)
    expect(isUrlInScope('https://example.net/page', 'https://docs.example.com', 'domain')).toBe(
      false,
    )
  })

  it('can constrain links to the start directory and omit the home page', () => {
    const root = 'https://example.com/education/first-aid-room/index.php'
    expect(
      isUrlAllowedByPathPolicy(
        'https://example.com/education/first-aid-room/burns.php',
        root,
        'start-directory',
        false,
      ),
    ).toBe(true)
    expect(
      isUrlAllowedByPathPolicy(
        'https://example.com/education/other/index.php',
        root,
        'start-directory',
        false,
      ),
    ).toBe(false)
    expect(
      isUrlAllowedByPathPolicy('https://example.com/', root, 'all', true),
    ).toBe(false)
    expect(
      isUrlAllowedByPathPolicy('https://example.com/index.php', root, 'all', true),
    ).toBe(false)
  })
})
