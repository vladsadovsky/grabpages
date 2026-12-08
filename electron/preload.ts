import { contextBridge, ipcRenderer } from 'electron'
import { IPC_CHANNELS } from '../shared/contracts/channels.js'
import type { CrawlEvent, CrawlOptions, GuiApi } from '../shared/contracts/crawl.js'

const api: GuiApi = {
  chooseOutputPath: () => ipcRenderer.invoke(IPC_CHANNELS.chooseOutputPath),
  startCrawl: (options: CrawlOptions, outputPath: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.startCrawl, options, outputPath),
  cancelCrawl: () => ipcRenderer.invoke(IPC_CHANNELS.cancelCrawl),
  onCrawlEvent: (listener: (event: CrawlEvent) => void) => {
    const wrapped = (_event: Electron.IpcRendererEvent, payload: CrawlEvent) => listener(payload)
    ipcRenderer.on(IPC_CHANNELS.crawlEvent, wrapped)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.crawlEvent, wrapped)
  },
}

contextBridge.exposeInMainWorld('grabpages', api)
