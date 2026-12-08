import type { GuiApi } from '../shared/contracts/crawl'

declare global {
  interface Window {
    grabpages: GuiApi
  }
}
