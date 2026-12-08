import { contextBridge, ipcRenderer } from 'electron'
import { IPC_CHANNELS } from '../shared/contracts/channels.js'
import type {
  Appearance,
  CrawlEvent,
  CrawlOptions,
  GuiApi,
} from '../shared/contracts/crawl.js'

const api: GuiApi = {
  chooseOutputPath: (url?: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.chooseOutputPath, url),
  openOutputFolder: (path: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.openOutputFolder, path),
  startCrawl: (options: CrawlOptions, outputPath: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.startCrawl, options, outputPath),
  cancelCrawl: () => ipcRenderer.invoke(IPC_CHANNELS.cancelCrawl),
  onCrawlEvent: (listener: (event: CrawlEvent) => void) => {
    const wrapped = (_event: Electron.IpcRendererEvent, payload: CrawlEvent) => listener(payload)
    ipcRenderer.on(IPC_CHANNELS.crawlEvent, wrapped)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.crawlEvent, wrapped)
  },
  onAppearanceChange: (listener: (appearance: Appearance) => void) => {
    const wrapped = (_event: Electron.IpcRendererEvent, appearance: Appearance) =>
      listener(appearance)
    ipcRenderer.on(IPC_CHANNELS.appearanceChange, wrapped)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.appearanceChange, wrapped)
  },
}

contextBridge.exposeInMainWorld('grabpages', api)
