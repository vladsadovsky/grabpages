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
import { IPC_CHANNELS } from '../shared/contracts/channels.js'
import type { Appearance } from '../shared/contracts/crawl.js'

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

  Main workflow
  Enter the first page to inspect, choose a crawl depth and page limit, then choose a PDF destination. GrabPages first discovers links from the untouched DOM. It later renders eligible pages and assembles them in discovery order. A JSON manifest with the same base name as the PDF records decisions, errors, extraction confidence, and page counts.

  Crawl controls
  • Start URL: the root of this crawl. It is always included, even when a scope filter would exclude another URL with the same pattern.
  • Depth: number of links from the start page to follow. Depth 0 includes only the start page; depth 1 adds pages linked directly from it.
  • Max pages: hard safety limit on queued and visited unique URLs. Reached limits are reported; unvisited links are not silently claimed as captured.
  • Timeout: maximum time spent loading one page. A timed-out page is marked failed and does not stop other pages.
  • Quiet time: delay after normal load completion for client-rendered links, scripts, and layout. Increase for slow JavaScript sites, but longer values apply to every page.

  Scope settings
  • Breadth first visits the entire current depth before going deeper. Depth first follows a branch. DOM order preserves link-discovery order while using depth-first processing.
  • Exact host allows links only on the starting hostname. Domain scope also permits sibling subdomains of the same registrable domain, but never unrelated domains.
  • Start-directory scope rejects links outside the directory containing the start path. It is useful when global navigation links to unrelated products or courses.
  • Exclude home skips exact root documents such as /, /index.html, /index.php, and common default documents. It is enabled automatically for a section URL and disabled when the start URL itself is the home page.
  • Exclude common utility pages uses a conservative path heuristic. Exact final slugs such as about-us, contact, login, privacy-policy, and terms score highly and can be skipped; words appearing inside documentation paths are retained.
  • Respect robots.txt asks the policy service whether each URL may be crawled. Disable this only when you have permission to ignore the site's automation policy.

  PDF settings
  • Page size sets A4, Letter, or Legal output dimensions for Chromium printing.
  • Orientation rotates pages for wide content. Websites may still add their own print page breaks.
  • Open the PDF folder asks the operating system to reveal the completed file after both PDF and manifest writing succeed.
  The PDF uses the title of the first captured page as document metadata. It does not prepend a synthetic GrabPages cover or table of contents. A small credit and crawl summary are added at the end.

  Content extraction semantics
  • Full page faithfully prints the loaded site without replacing its DOM.
  • Auto clean is the default. It tries main-content extraction, verifies a confidence threshold and minimum text length, and otherwise renders the page according to the fallback policy.
  • Clean only rejects a page when extraction is uncertain; it never substitutes the full page.
  • Automatic strategy tries explicit main/article HTML first, then Mozilla Readability. Semantic or Readability can be forced when one site's markup is better handled by a specific strategy.
  • Link discovery always sees the original page. Extraction changes only the separate document used for PDF capture, so removed navigation does not hide discovered links.
  • Confidence is a 0–1 structural heuristic, not a guarantee of semantic correctness. The default is 0.60. Semantic main/article evidence and the extracted-to-full-text ratio contribute to the score. Readability has a more conservative base score.
  • Minimum content rejects likely shells, menus, or empty application screens. Raising it favors substantial articles. Raising confidence favors completeness over smaller reader documents.
  • Fallback prints the loaded full page only after extraction fails in Auto clean. Clean-only ignores fallback. Clearly identified authentication dialogs are removed before fallback so login prompts are less likely to appear in reader output.
  • Print stylesheet controls whether Chromium emulates print media. Sites without print rules are usually unchanged.
  • Boilerplate cleanup removes explicit navigation landmarks plus narrow, link-heavy legacy table columns. Repeated structural signatures are also removed across crawled pages, including occurrences nested inside an otherwise valid main/article region.
  • Preserve controls keep or remove tables, images/figures/media, and code/preformatted blocks from extracted content.

  Practical guidance
  Start with a shallow crawl and Full page when auditing an unfamiliar site. For documentation, use start-directory scope, exclusion of the home and utility pages, and Auto clean. Raise timeout or quiet time for dynamic sites. Treat page-level failures and low-confidence extraction as review items, not as successful content capture.

  Status and safety
  Progress moves through crawl, render, assembly, and writing in the bottom status bar. Cancellation is cooperative and allowed at safe points; a cancelled or failed assembly does not create a success-shaped completed PDF. High depth or page limits require confirmation.

  Tooltips
  Hover a control, or focus it with the keyboard, for a short reminder. This Help entry is the complete policy and semantics guide.`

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
      { type: 'separator' },
      {
        label: 'Preferences',
        submenu: [
          {
            label: 'Appearance',
            submenu: [
              appearanceMenuItem('System', 'system'),
              appearanceMenuItem('Light', 'light'),
              appearanceMenuItem('Dark', 'dark'),
              appearanceMenuItem('Sepia', 'sepia'),
            ],
          },
        ],
      },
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

function appearanceMenuItem(
  label: string,
  appearance: Appearance,
): MenuItemConstructorOptions {
  return {
    label,
    click: () =>
      mainWindow?.webContents.send(IPC_CHANNELS.appearanceChange, appearance),
  }
}
