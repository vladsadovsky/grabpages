import { app, BrowserWindow, nativeImage } from 'electron'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { existsSync } from 'node:fs'
import { isCliInvocation, runCli } from './cli.js'
import { closeActiveCrawl, registerIpcHandlers } from './ipc/registerIpcHandlers.js'

const currentDir = dirname(fileURLToPath(import.meta.url))
let mainWindow: BrowserWindow | null = null

const args = app.isPackaged
  ? process.argv.slice(1)
  : process.argv.slice(2)

app.whenReady().then(async () => {
  if (process.platform === 'darwin' && app.dock) {
    const iconPath = join(app.getAppPath(), 'public', 'icon.png')
    const icon = nativeImage.createFromPath(iconPath)
    if (!icon.isEmpty()) {
      app.dock.setIcon(icon)
    }
  }

  if (isCliInvocation(args)) {
    const code = await runCli(args)
    app.exit(code)
    return
  }

  registerIpcHandlers(() => mainWindow)
  await createWindow()
})

app.on('before-quit', () => {
  void closeActiveCrawl()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

app.on('activate', () => {
  if (mainWindow === null) {
    void createWindow()
  }
})

async function createWindow(): Promise<void> {
  const preloadPath = ['preload.js', 'preload.cjs', 'preload.mjs']
    .map((name) => join(currentDir, name))
    .find((candidate) => existsSync(candidate))

  mainWindow = new BrowserWindow({
    width: 1180,
    height: 780,
    minWidth: 900,
    minHeight: 620,
    show: false,
    title: 'GrabPages',
    icon: join(app.getAppPath(), 'public', 'icon.png'),
    webPreferences: {
      preload: preloadPath,
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  })

  mainWindow.on('ready-to-show', () => mainWindow?.show())
  mainWindow.on('closed', () => {
    mainWindow = null
  })
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(process.env.VITE_DEV_SERVER_URL ?? 'file:')) {
      event.preventDefault()
    }
  })

  if (process.env.VITE_DEV_SERVER_URL) {
    await mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL)
  } else {
    await mainWindow.loadFile(join(currentDir, '../dist/index.html'))
  }
}
