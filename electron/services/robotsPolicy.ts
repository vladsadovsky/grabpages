import { net } from 'electron'

const ROBOTS_CACHE = new Map<string, Promise<RobotsRule[]>>()

interface RobotsRule {
  allow: boolean
  path: string
}

export async function isAllowedByRobots(url: string, userAgent = 'GrabPages'): Promise<boolean> {
  const target = new URL(url)
  const robotsUrl = new URL('/robots.txt', target.origin).href
  let rulesPromise = ROBOTS_CACHE.get(robotsUrl)
  if (!rulesPromise) {
    rulesPromise = loadRules(robotsUrl, userAgent)
    ROBOTS_CACHE.set(robotsUrl, rulesPromise)
  }
  const rules = await rulesPromise
  const pathname = `${target.pathname}${target.search}`
  let best: RobotsRule | undefined
  for (const rule of rules) {
    if (!robotsPathMatches(rule.path, pathname)) {
      continue
    }
    if (!best || rule.path.length > best.path.length) {
      best = rule
    }
  }
  return best?.allow ?? true
}

async function loadRules(robotsUrl: string, userAgent: string): Promise<RobotsRule[]> {
  try {
    const response = await net.fetch(robotsUrl, {
      headers: { 'User-Agent': `${userAgent}/0.1` },
    })
    if (!response.ok) {
      return []
    }
    return parseRobots(await response.text(), userAgent)
  } catch {
    return []
  }
}

export function parseRobots(source: string, userAgent = 'GrabPages'): RobotsRule[] {
  const groups: Array<{ agents: string[]; rules: RobotsRule[] }> = []
  let current: { agents: string[]; rules: RobotsRule[] } | undefined
  for (const rawLine of source.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim()
    if (!line) {
      continue
    }
    const colon = line.indexOf(':')
    if (colon < 0) {
      continue
    }
    const key = line.slice(0, colon).trim().toLowerCase()
    const value = line.slice(colon + 1).trim()
    if (key === 'user-agent') {
      if (!current || current.rules.length > 0) {
        current = { agents: [], rules: [] }
        groups.push(current)
      }
      current.agents.push(value.toLowerCase())
      continue
    }
    if (!current || !value || (key !== 'allow' && key !== 'disallow')) {
      continue
    }
    current.rules.push({ allow: key === 'allow', path: value })
  }

  const normalizedAgent = userAgent.toLowerCase()
  const exact = groups.filter((group) =>
    group.agents.some((agent) => agent === normalizedAgent),
  )
  const wildcard = groups.filter((group) => group.agents.includes('*'))
  return (exact.length > 0 ? exact : wildcard).flatMap((group) => group.rules)
}

function robotsPathMatches(rulePath: string, pathname: string): boolean {
  const anchored = rulePath.endsWith('$')
  const pattern = anchored ? rulePath.slice(0, -1) : rulePath
  if (!pattern) {
    return false
  }
  const escaped = pattern
    .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*')
  const regex = new RegExp(`^${escaped}${anchored ? '$' : ''}`)
  return regex.test(pathname)
}
