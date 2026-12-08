import { BrowserWindow, dialog, ipcMain, type SaveDialogOptions } from 'electron'
import { IPC_CHANNELS } from '../../shared/contracts/channels.js'
import { crawlOptionsSchema } from '../../shared/contracts/crawl.js'
import type { CrawlOptions } from '../../shared/contracts/crawl.js'
import { CrawlOrchestrator } from '../services/crawlOrchestrator.js'
import { ChromiumPageAdapter } from '../services/chromiumPageAdapter.js'

let activeOrchestrator: CrawlOrchestrator | undefined
let activeAdapter: ChromiumPageAdapter | undefined

export function registerIpcHandlers(getMainWindow: () => BrowserWindow | null): void {
  ipcMain.handle(IPC_CHANNELS.chooseOutputPath, async () => {
    const options: SaveDialogOptions = {
      title: 'Save aggregated PDF',
      defaultPath: 'grabpages.pdf',
      filters: [{ name: 'PDF document', extensions: ['pdf'] }],
    }
    const mainWindow = getMainWindow()
    const result = mainWindow
      ? await dialog.showSaveDialog(mainWindow, options)
      : await dialog.showSaveDialog(options)
    return result.canceled ? undefined : result.filePath
  })

  ipcMain.handle(
    IPC_CHANNELS.startCrawl,
    async (event, rawOptions: unknown, outputPath: unknown) => {
      const sender = event.sender
      if (sender !== getMainWindow()?.webContents) {
        throw new Error('IPC request came from an untrusted sender.')
      }
      const options = crawlOptionsSchema.parse(rawOptions)
      if (typeof outputPath !== 'string' || !outputPath.endsWith('.pdf')) {
        throw new Error('Choose a PDF output path.')
      }
      if (activeOrchestrator) {
        throw new Error('A crawl is already running.')
      }

      activeAdapter = new ChromiumPageAdapter()
      activeOrchestrator = new CrawlOrchestrator(activeAdapter, (crawlEvent) => {
        if (!getMainWindow()?.isDestroyed()) {
          getMainWindow()?.webContents.send(IPC_CHANNELS.crawlEvent, crawlEvent)
        }
      })
      try {
        const manifestPath = `${outputPath}.manifest.json`
        return await activeOrchestrator.run(options as CrawlOptions, outputPath, manifestPath)
      } finally {
        await activeAdapter.close()
        activeAdapter = undefined
        activeOrchestrator = undefined
      }
    },
  )

  ipcMain.handle(IPC_CHANNELS.cancelCrawl, async (event) => {
    if (event.sender !== getMainWindow()?.webContents) {
      throw new Error('IPC request came from an untrusted sender.')
    }
    activeOrchestrator?.cancel()
  })
}

export async function closeActiveCrawl(): Promise<void> {
  activeOrchestrator?.cancel()
  await activeAdapter?.close()
}
