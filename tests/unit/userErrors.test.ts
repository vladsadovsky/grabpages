import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { describeError, formatUserError } from '../../shared/userErrors.js'

describe('describeError', () => {
  it('translates a Chromium name-resolution failure and strips the IPC prefix', () => {
    const described = describeError(
      new Error(
        "Error invoking remote method 'grabpages:start-crawl': Error: ERR_NAME_NOT_RESOLVED (-105) loading 'http://www.example.test/'",
      ),
    )

    expect(described.message).toBe('The site address could not be found.')
    expect(described.technical).toBe('ERR_NAME_NOT_RESOLVED (-105)')
  })

  it('uses a generic browser message for unmapped Chromium codes', () => {
    const described = describeError(new Error('ERR_SOMETHING_NEW (-999) loading x'))

    expect(described.message).toBe('The browser could not load this page.')
    expect(described.technical).toBe('ERR_SOMETHING_NEW (-999)')
  })

  it('explains file-permission failures from the Node error code', () => {
    const cause = Object.assign(new Error('EACCES: permission denied, open /x.pdf'), {
      code: 'EACCES',
    })
    const described = describeError(new Error('Could not write /x.pdf.', { cause }))

    expect(described.message).toContain('does not have permission')
    expect(described.suggestion).toContain('Choose a different folder')
  })

  it('reports the robots.txt block with a suggestion', () => {
    const described = describeError(new Error('Blocked by robots.txt'))

    expect(described.message).toContain('robots.txt')
    expect(described.suggestion).toContain('Respect robots.txt')
  })

  it('turns a Zod validation failure into a message naming the field', () => {
    const parsed = z.object({ depth: z.number().int().min(0) }).safeParse({ depth: -1 })
    if (parsed.success) {
      throw new Error('expected validation to fail')
    }

    const described = describeError(parsed.error)

    expect(described.message).toContain('“depth”')
  })

  it('falls back to a neutral message for non-Error values', () => {
    expect(describeError({ unexpected: true }).message).toBe('Something unexpected went wrong.')
  })
})

describe('formatUserError', () => {
  it('joins the message and suggestion into one line', () => {
    expect(formatUserError({ message: 'Failed.', suggestion: 'Retry.' })).toBe('Failed. Retry.')
  })
})
