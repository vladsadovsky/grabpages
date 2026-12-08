import {
  app,
  BrowserWindow,
  dialog,
  Menu,
  nativeImage,
  type MenuItemConstructorOptions,
} from 'electron'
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
  createApplicationMenu()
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

function createApplicationMenu(): void {
  const helpDetail = `GrabPages turns a linked website tree into one ordered PDF.

Main controls
• Depth: depth 0 captures only the start page; each followed link adds one level.
• Max pages: a safety limit for unique pages.
• Timeout: maximum load time for an individual page.
• Quiet time: extra time after load for JavaScript and late content.

Property dialogs
• Scope controls traversal order, allowed hosts and paths, home-page exclusion, and robots.txt.
• PDF controls paper size and orientation.
• Content extraction is optional. Full page is the faithful default. Auto clean uses semantic HTML and Mozilla Readability, with conservative confidence checks and full-page fallback.

Large crawls
Use start-directory path scope and Exclude home for a focused documentation or course section. GrabPages warns before high-depth or high-page-count runs and reports crawl, capture, assembly, and writing stages.

Tooltips
Hover over a control, or reach it with the keyboard, for a short explanation. This Help menu contains the complete workflow guidance.`

  const helpMenu: MenuItemConstructorOptions = {
    label: 'Help',
    submenu: [
      {
        label: 'GrabPages Help',
        accelerator: 'F1',
        click: () =>
          dialog.showMessageBox({
            type: 'info',
            title: 'GrabPages Help',
            message: 'GrabPages — Usage and policy guide',
            detail: helpDetail,
            buttons: ['OK'],
          }),
      },
    ],
  }

  const fileMenu: MenuItemConstructorOptions = {
    label: 'File',
    submenu: [
      process.platform === 'darwin'
        ? ({ role: 'close' } as MenuItemConstructorOptions)
        : ({ role: 'quit' } as MenuItemConstructorOptions),
    ],
  }
  const editMenu: MenuItemConstructorOptions = {
    label: 'Edit',
    submenu: [
      { role: 'undo' },
      { role: 'redo' },
      { type: 'separator' },
      { role: 'cut' },
      { role: 'copy' },
      { role: 'paste' },
      { role: 'selectAll' },
    ] as MenuItemConstructorOptions[],
  }
  const appMenu: MenuItemConstructorOptions = {
    label: app.name,
    submenu: [
      { role: 'about' },
      { type: 'separator' },
      { role: 'services' },
      { type: 'separator' },
      { role: 'hide' },
      { role: 'hideOthers' },
      { role: 'unhide' },
      { type: 'separator' },
      { role: 'quit' },
    ] as MenuItemConstructorOptions[],
  }
  const template: MenuItemConstructorOptions[] = [
    ...(process.platform === 'darwin'
      ? [appMenu]
      : []),
    fileMenu,
    editMenu,
    helpMenu,
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}
