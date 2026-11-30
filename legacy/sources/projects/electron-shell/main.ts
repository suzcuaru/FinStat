import { app, BrowserWindow, shell } from 'electron'
import * as path from 'path'
import { spawn, ChildProcess } from 'child_process'

let mainWindow: BrowserWindow | null = null
let serverProcess: ChildProcess | null = null

function startServer(): Promise<number> {
  return new Promise((resolve, reject) => {
    const serverPath = path.join(__dirname, '../.next/standalone/server.js')
    const dbPath = path.join(__dirname, '../db')

    serverProcess = spawn(process.execPath, [serverPath], {
      env: {
        ...process.env,
        PORT: '3000',
        DATABASE_URL: `file:${dbPath}/custom.db`,
        HOSTNAME: '0.0.0.0',
      },
      stdio: ['pipe', 'pipe', 'pipe'],
    })

    serverProcess.stdout?.on('data', (data: Buffer) => {
      const msg = data.toString()
      console.log('[Next.js]', msg)
      if (msg.includes('Ready') || msg.includes('started')) {
        resolve(3000)
      }
    })

    serverProcess.stderr?.on('data', (data: Buffer) => {
      console.error('[Next.js Error]', data.toString())
    })

    serverProcess.on('error', (err) => {
      console.error('Failed to start server:', err)
      reject(err)
    })

    // Timeout after 15 seconds
    setTimeout(() => resolve(3000), 15000)
  })
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 800,
    minHeight: 600,
    title: 'FinFlow — Финансовый дашборд',
    icon: path.join(__dirname, '../public/logo.svg'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
    },
    frame: true,
    titleBarStyle: 'default',
    backgroundColor: '#0f172a',
    show: false,
  })

  // Open external links in the default browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url)
    return { action: 'deny' }
  })

  // In development, load from Next.js dev server
  const isDev = process.env.NODE_ENV === 'development' || !app.isPackaged

  if (isDev) {
    mainWindow.loadURL('http://localhost:3000')
  } else {
    // In production, the standalone server should already be running
    mainWindow.loadURL('http://localhost:3000')
  }

  // Show window when content is loaded
  mainWindow.once('ready-to-show', () => {
    mainWindow?.show()
    mainWindow?.focus()
  })

  mainWindow.on('closed', () => {
    mainWindow = null
  })
}

app.whenReady().then(async () => {
  const isDev = process.env.NODE_ENV === 'development' || !app.isPackaged

  if (!isDev) {
    try {
      await startServer()
    } catch (err) {
      console.error('Failed to start production server:', err)
    }
  }

  createWindow()
})

app.on('window-all-closed', () => {
  if (serverProcess) {
    serverProcess.kill()
    serverProcess = null
  }
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

app.on('before-quit', () => {
  if (serverProcess) {
    serverProcess.kill()
    serverProcess = null
  }
})

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow()
  }
})
