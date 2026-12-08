export interface ColumnMetrics {
  width: number
  linkCount: number
  textLength: number
}

export function isNavigationLikeName(value: string): boolean {
  const navigationNames = new Set([
    'nav',
    'navigation',
    'menu',
    'sidebar',
    'leftside',
    'rightside',
    'sidenav',
    'sidepanel',
    'sitewide',
  ])
  const tokens = value
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
  return tokens.some((token) => navigationNames.has(token))
}

export function isNarrowLinkColumn(
  candidate: ColumnMetrics,
  siblingWidths: number[],
  rowWidth: number,
): boolean {
  return (
    candidate.width > 0 &&
    candidate.width <= rowWidth * 0.4 &&
    candidate.linkCount >= 4 &&
    candidate.textLength <= 800 &&
    siblingWidths.some((width) => width >= candidate.width * 1.6)
  )
}
