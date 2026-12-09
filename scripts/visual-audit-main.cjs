/**
 * Workhome headless visual audit — Electron main script.
 *
 * Renders the REAL built renderer (`out/renderer/`) inside an invisible
 * BrowserWindow, mocks the preload bridge, drives the live DOM and saves PNGs
 * to `misc/visual-audit/`.
 *
 * Run it through `node scripts/visual-audit.mjs` (or Electron directly).
 * Zero extra dependencies: Electron + Node built-ins only.
 */
const { app, BrowserWindow, Menu, session } = require('electron')
const fs = require('fs')
const http = require('http')
const path = require('path')

const REPO_ROOT = path.resolve(__dirname, '..')
const RENDERER_DIR = path.join(REPO_ROOT, 'out', 'renderer')
const OUTPUT_DIR = path.join(REPO_ROOT, 'misc', 'visual-audit')
const WINDOW_WIDTH = 1360
const WINDOW_HEIGHT = 840
const HARD_TIMEOUT_MS = 45_000

// Keep headless capture stable on machines with no usable GPU.
app.disableHardwareAcceleration()

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.cjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm'
}

function log(message) {
  console.log(`[visual-audit] ${message}`)
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function createRendererServer(rootDir) {
  const server = http.createServer((req, res) => {
    try {
      const requestUrl = new URL(req.url || '/', 'http://127.0.0.1')
      let pathname = decodeURIComponent(requestUrl.pathname)
      if (pathname === '/' || pathname === '') pathname = '/index.html'

      const normalized = path.normalize(pathname).replace(/^([/\\])+/, '')
      const absolutePath = path.resolve(rootDir, normalized)
      if (!absolutePath.startsWith(rootDir + path.sep) && absolutePath !== rootDir) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' })
        res.end('Forbidden')
        return
      }

      let filePath = absolutePath
      if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
        filePath = path.join(filePath, 'index.html')
      }
      if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
        res.end('Not found')
        return
      }

      const ext = path.extname(filePath).toLowerCase()
      const type = MIME_TYPES[ext] || 'application/octet-stream'
      res.writeHead(200, {
        'Content-Type': type,
        'Cache-Control': 'no-store',
        'Access-Control-Allow-Origin': '*'
      })
      fs.createReadStream(filePath).pipe(res)
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' })
      res.end(String(err && err.stack ? err.stack : err))
    }
  })

  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      if (!address || typeof address === 'string') {
        reject(new Error('Failed to allocate a local HTTP port'))
        return
      }
      resolve({ server, port: address.port })
    })
  })
}

async function evaluate(win, script) {
  return win.webContents.executeJavaScript(script, true)
}

async function waitFor(win, expressionBody, label, timeoutMs = 12_000, intervalMs = 120) {
  const startedAt = Date.now()
  let lastError = null
  while (Date.now() - startedAt < timeoutMs) {
    try {
      const ok = await evaluate(
        win,
        `(() => { try { return Boolean(${expressionBody}); } catch (err) { return false; } })()`
      )
      if (ok) return true
    } catch (err) {
      lastError = err
    }
    await sleep(intervalMs)
  }
  const suffix = lastError ? ` (last error: ${lastError.message})` : ''
  throw new Error(`Timed out after ${timeoutMs}ms waiting for ${label}${suffix}`)
}

// ---------------------------------------------------------------------------
// Input driving — Chromium DevTools Protocol works even for a hidden window
// (unlike sendInputEvent, which expects the window to be focused).
// ---------------------------------------------------------------------------
function createInputDriver(win) {
  let attached = false

  try {
    win.webContents.debugger.attach('1.3')
    attached = true
  } catch (err) {
    log(`CDP attach failed, falling back to sendInputEvent: ${err.message}`)
  }

  async function send(command, params) {
    if (!attached) throw new Error('CDP debugger is not attached')
    return win.webContents.debugger.sendCommand(command, params)
  }

  async function moveMouse(x, y) {
    if (attached) {
      try {
        await send('Input.dispatchMouseEvent', {
          type: 'mouseMoved',
          x,
          y,
          button: 'none',
          buttons: 0
        })
        return
      } catch {
        // fall through to legacy input
      }
    }
    win.webContents.sendInputEvent({ type: 'mouseMove', x: Math.round(x), y: Math.round(y) })
  }

  async function pressMouse(x, y) {
    if (attached) {
      try {
        await send('Input.dispatchMouseEvent', {
          type: 'mousePressed',
          x,
          y,
          button: 'left',
          buttons: 1,
          clickCount: 1
        })
        await send('Input.dispatchMouseEvent', {
          type: 'mouseReleased',
          x,
          y,
          button: 'left',
          buttons: 0,
          clickCount: 1
        })
        return
      } catch {
        // fall through to legacy input
      }
    }
    win.webContents.sendInputEvent({ type: 'mouseDown', x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1 })
    win.webContents.sendInputEvent({ type: 'mouseUp', x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1 })
  }

  async function pressKey(key, code, virtualKeyCode) {
    if (attached) {
      try {
        await send('Input.dispatchKeyEvent', {
          type: 'keyDown',
          key,
          code,
          windowsVirtualKeyCode: virtualKeyCode,
          nativeVirtualKeyCode: virtualKeyCode
        })
        await send('Input.dispatchKeyEvent', {
          type: 'keyUp',
          key,
          code,
          windowsVirtualKeyCode: virtualKeyCode,
          nativeVirtualKeyCode: virtualKeyCode
        })
        return
      } catch {
        // fall through to legacy input
      }
    }
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode: key })
    win.webContents.sendInputEvent({ type: 'keyUp', keyCode: key })
  }

  return { moveMouse, pressMouse, pressKey, attached }
}

async function getElementRect(win, selector) {
  return evaluate(
    win,
    `(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return null;
      const rect = el.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) return null;
      return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
    })()`
  )
}

async function clickSelector(win, driver, selector, label, offset) {
  const rect = await getElementRect(win, selector)
  if (!rect) {
    throw new Error(`Cannot find element for ${label}: ${selector}`)
  }
  const dx = offset && typeof offset.dx === 'number' ? offset.dx : rect.width / 2
  const dy = offset && typeof offset.dy === 'number' ? offset.dy : rect.height / 2
  const x = Math.round(rect.left + Math.min(Math.max(dx, 1), rect.width - 1))
  const y = Math.round(rect.top + Math.min(Math.max(dy, 1), rect.height - 1))
  await driver.moveMouse(x, y)
  await sleep(30)
  await driver.pressMouse(x, y)
  log(`clicked ${label} at (${x}, ${y})`)
  return { x, y }
}

async function pumpFrames(win, count) {
  for (let i = 0; i < count; i++) {
    try {
      win.webContents.invalidate()
    } catch {
      /* ignore */
    }
    await sleep(120)
    await win.webContents.capturePage() // discard the pending frame
  }
}

async function capturePng(win, fileName) {
  // Hidden windows composite lazily: pump a few invalidation frames so the
  // captured PNG reflects the DOM state we just drove, not the previous one.
  await pumpFrames(win, 3)

  const image = await win.webContents.capturePage()
  let png = image.toPNG()
  if (!png || png.length === 0) {
    await sleep(200)
    const retry = await win.webContents.capturePage()
    png = retry.toPNG()
  }
  if (!png || png.length === 0) {
    throw new Error(`capturePage returned an empty image for ${fileName}`)
  }
  const outPath = path.join(OUTPUT_DIR, fileName)
  fs.writeFileSync(outPath, png)
  log(`saved ${fileName} (${png.length} bytes)`)
  return { fileName, bytes: png.length, outPath }
}

async function ensureTheme(win, driver, theme) {
  const current = await evaluate(win, 'document.documentElement.getAttribute("data-theme")')
  if (current === theme) return

  // Prefer the real store toggle (keeps React state and terminal themes synced).
  const icon = theme === 'graphite' ? 'lucide-moon' : 'lucide-sun'
  const clicked = await evaluate(
    win,
    `(() => {
      const svg = document.querySelector(${JSON.stringify(`svg.${icon}`)});
      const button = svg && svg.closest('button');
      if (!button) return false;
      button.click();
      return true;
    })()`
  )
  if (!clicked) {
    await evaluate(
      win,
      `(() => {
        document.documentElement.setAttribute('data-theme', ${JSON.stringify(theme)});
        try { localStorage.setItem('wb-theme', ${JSON.stringify(theme)}); } catch {}
      })()`
    )
  }
  await sleep(300)
  const next = await evaluate(win, 'document.documentElement.getAttribute("data-theme")')
  if (next !== theme) throw new Error(`Could not switch theme to ${theme} (got ${next})`)
  log(`theme = ${theme}`)
}

async function openCompilePreview(win, driver) {
  const alreadyOpen = await evaluate(win, `Boolean(document.querySelector('svg.lucide-history'))`)

  if (!alreadyOpen) {
    // 1) Click the dock tab-strip "+" button to open the New Tab launcher.
    await clickSelector(
      win,
      driver,
      'section > div:first-child button:has(svg.lucide-plus)',
      'new tab button'
    )
    await waitFor(
      win,
      `Boolean(document.querySelector('svg.lucide-file-code-2'))`,
      'new tab launcher actions',
      8_000
    )
    await sleep(150)

    // 2) Open the "Compile Preview" action card (its open pill button).
    const opened = await evaluate(
      win,
      `(() => {
        const icon = document.querySelector('svg.lucide-file-code-2');
        if (!icon) return false;
        const action = icon.closest('.group');
        const button = action && action.querySelector('button');
        if (button) { button.click(); return true; }
        if (action) { action.click(); return true; }
        return false;
      })()`
    )
    if (!opened) throw new Error('Could not open the Compile Preview action')
  }

  await waitFor(
    win,
    `Boolean(document.querySelector('svg.lucide-history'))`,
    'compile preview tab',
    8_000
  )
  await sleep(450)
}

async function main() {
  if (!fs.existsSync(path.join(RENDERER_DIR, 'index.html'))) {
    throw new Error(`Missing ${path.join(RENDERER_DIR, 'index.html')} — run \`pnpm build\` first.`)
  }
  fs.mkdirSync(OUTPUT_DIR, { recursive: true })
  Menu.setApplicationMenu(null)

  const { server, port } = await createRendererServer(RENDERER_DIR)
  log(`serving ${RENDERER_DIR} at http://127.0.0.1:${port}`)

  // In-memory, per-run partition: localStorage/sessionStorage start clean.
  const auditSession = session.fromPartition('visual-audit', { cache: false })
  await auditSession.clearStorageData()

  const win = new BrowserWindow({
    width: WINDOW_WIDTH,
    height: WINDOW_HEIGHT,
    show: false,
    backgroundColor: '#f3f0ea',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'visual-audit-preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
      partition: 'visual-audit',
      spellcheck: false
    }
  })

  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.setZoomFactor(1)

  const consoleErrors = []
  win.webContents.on('console-message', (...args) => {
    // Electron < 35: (event, level: number, message, line, sourceId)
    // Electron >= 35: (event) with event.level: 'debug'|'info'|'warning'|'error', event.message
    const first = args[0]
    let isError = false
    let message = ''
    if (first && typeof first === 'object' && typeof first.message === 'string') {
      message = first.message
      if (typeof first.level === 'string') {
        isError = first.level === 'error'
      } else if (typeof first.level === 'number') {
        isError = first.level >= 3
      }
    } else {
      const level = typeof args[1] === 'number' ? args[1] : 0
      isError = level >= 3
      message = String(args[2] || '')
    }
    if (isError) {
      consoleErrors.push(message)
      console.error(`[renderer:error] ${message}`)
    }
  })
  win.webContents.on('render-process-gone', (_event, details) => {
    console.error(`[renderer:gone] ${JSON.stringify(details)}`)
  })
  win.webContents.on('did-fail-load', (_event, code, description, url) => {
    console.error(`[renderer:fail-load] ${code} ${description} ${url}`)
  })

  const driver = createInputDriver(win)
  const results = []

  let hardTimeout = setTimeout(() => {
    console.error('[visual-audit] safety timeout reached (45s) — aborting')
    try {
      server.close()
    } catch {
      /* ignore */
    }
    app.exit(1)
  }, HARD_TIMEOUT_MS)

  try {
    await win.loadURL(`http://127.0.0.1:${port}/index.html`)
    log('renderer loaded')

    // Predictable clean state: transient storage keys never leak between runs
    // (the durable seed lives in the preload and runs before the bundle).
    await evaluate(
      win,
      `(() => {
        try { sessionStorage.clear(); } catch {}
        try { localStorage.removeItem('wb-terminal-composer-pos-v1'); } catch {}
        return document.documentElement.getAttribute('data-theme');
      })()`
    )

    await waitFor(win, `document.querySelectorAll('.react-flow__node').length >= 4`, 'canvas cards', 15_000)
    await evaluate(win, 'document.fonts && document.fonts.ready')
    // Deterministic frames: hidden windows can leave CSS entrance animations
    // mid-flight, so finish them instantly and kill the I-beam in captures.
    await evaluate(
      win,
      `(() => {
        const style = document.createElement('style');
        style.id = 'visual-audit-reset';
        style.textContent = 
          '*, *::before, *::after { animation-duration: 0s !important; animation-delay: 0s !important; transition-duration: 0s !important; transition-delay: 0s !important; caret-color: transparent !important; scroll-behavior: auto !important; }';
        document.head.appendChild(style);
      })()`
    )
    await sleep(900) // fitView settles

    // 01 — Paper theme, card A0 selected with NodeResizer corners visible.
    await ensureTheme(win, driver, 'paper')
    await clickSelector(
      win,
      driver,
      '.react-flow__node[data-id="node-a0"]',
      'card A0',
      { dx: 36, dy: 14 }
    )
    await sleep(450)
    let selected = await evaluate(
      win,
      'document.querySelector(".react-flow__node[data-id=\\"node-a0\\"]")?.classList.contains("selected") === true'
    )
    if (!selected) {
      // Last-resort fallback: dispatch a synthetic pointer gesture on the node.
      await evaluate(
        win,
        `(() => {
          const el = document.querySelector('.react-flow__node[data-id="node-a0"]');
          if (!el) return;
          const r = el.getBoundingClientRect();
          const opts = { view: window, bubbles: true, cancelable: true, clientX: r.left + 36, clientY: r.top + 14, pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0, buttons: 1 };
          el.dispatchEvent(new PointerEvent('pointerdown', opts));
          el.dispatchEvent(new PointerEvent('pointerup', { ...opts, buttons: 0 }));
          el.dispatchEvent(new MouseEvent('mousedown', opts));
          el.dispatchEvent(new MouseEvent('mouseup', { ...opts, buttons: 0 }));
          el.dispatchEvent(new MouseEvent('click', { ...opts, buttons: 0 }));
        })()`
      )
      await sleep(400)
      selected = await evaluate(
        win,
        'document.querySelector(".react-flow__node[data-id=\\"node-a0\\"]")?.classList.contains("selected") === true'
      )
    }
    log(`card A0 selected: ${selected}`)
    if (!selected) {
      throw new Error('Geometry gate failed: card A0 could not be selected')
    }
    const handleCheck = await evaluate(
      win,
      `(() => {
        const node = document.querySelector('.react-flow__node[data-id="node-a0"]');
        if (!node) return { ok: false, reason: 'node-a0 missing' };
        const nr = node.getBoundingClientRect();
        const handles = Array.from(node.querySelectorAll('.react-flow__resize-control.handle'));
        if (handles.length < 4) return { ok: false, reason: 'expected 4 corner handles, got ' + handles.length };
        const corners = [
          { sel: '.top.left', x: nr.left, y: nr.top },
          { sel: '.top.right', x: nr.right, y: nr.top },
          { sel: '.bottom.left', x: nr.left, y: nr.bottom },
          { sel: '.bottom.right', x: nr.right, y: nr.bottom }
        ];
        const drifts = [];
        for (const c of corners) {
          const h = node.querySelector('.react-flow__resize-control.handle' + c.sel);
          if (!h) return { ok: false, reason: 'missing handle ' + c.sel };
          const hr = h.getBoundingClientRect();
          const cx = hr.left + hr.width / 2;
          const cy = hr.top + hr.height / 2;
          const dx = Math.abs(cx - c.x);
          const dy = Math.abs(cy - c.y);
          drifts.push({ sel: c.sel, dx: Number(dx.toFixed(2)), dy: Number(dy.toFixed(2)) });
          if (dx > 2.5 || dy > 2.5) {
            return { ok: false, reason: 'handle ' + c.sel + ' drifted by (' + dx.toFixed(2) + ', ' + dy.toFixed(2) + ')px', drifts };
          }
        }
        return { ok: true, drifts };
      })()`
    )
    if (!handleCheck || !handleCheck.ok) {
      throw new Error(`Resize handle geometry gate failed: ${JSON.stringify(handleCheck)}`)
    }
    log(`resize handles aligned: ${JSON.stringify(handleCheck.drifts)}`)
    results.push(await capturePng(win, '01-canvas-selected-paper.png'))

    // 02 — Graphite theme, selected-card corners.
    await ensureTheme(win, driver, 'graphite')
    await sleep(250)
    results.push(await capturePng(win, '02-canvas-selected-graphite.png'))

    // 03 — Compile Preview tab back in Paper theme.
    await ensureTheme(win, driver, 'paper')
    await openCompilePreview(win, driver)
    results.push(await capturePng(win, '03-compile-preview.png'))

    // 04 — Settings dialog, Canvas tab.
    await clickSelector(win, driver, 'button:has(svg.lucide-settings)', 'settings button')
    await waitFor(win, `Boolean(document.querySelector('[role="dialog"]'))`, 'settings dialog', 8_000)
    await sleep(300)
    await evaluate(
      win,
      `(() => {
        const btn = document.querySelector('[role="dialog"] svg.lucide-layout-grid')?.closest('button');
        if (btn) btn.click();
      })()`
    )
    await sleep(300)
    results.push(await capturePng(win, '04-settings-canvas.png'))

    // 05 — Settings dialog, Terminal tab.
    await evaluate(
      win,
      `(() => {
        const btn = document.querySelector('[role="dialog"] svg.lucide-terminal')?.closest('button');
        if (btn) btn.click();
      })()`
    )
    await sleep(250)
    results.push(await capturePng(win, '05-settings-terminal.png'))

    // 06 — Close settings, focus the terminal dock tab, expand the composer.
    await driver.pressKey('Escape', 'Escape', 27)
    await waitFor(win, `!Boolean(document.querySelector('[role="dialog"]'))`, 'settings dialog to close', 6_000)
    await sleep(250)

    await evaluate(
      win,
      `(() => {
        const icon = document.querySelector('section svg.lucide-terminal');
        const tab = icon && (icon.closest('[title]') || icon.closest('button') || icon.parentElement);
        if (tab) tab.click();
      })()`
    )
    await sleep(300)

    await waitFor(
      win,
      `Boolean(document.querySelector('.wb-terminal-composer'))`,
      'terminal composer orb',
      6_000
    )
    const orbRect = await getElementRect(win, '.wb-terminal-composer')
    if (!orbRect) throw new Error('Terminal composer orb has no layout rect')
    await driver.moveMouse(orbRect.left + orbRect.width / 2, orbRect.top + orbRect.height / 2)
    await sleep(40)
    await driver.pressMouse(orbRect.left + orbRect.width / 2, orbRect.top + orbRect.height / 2)
    await waitFor(
      win,
      `Boolean(document.querySelector('.wb-terminal-composer textarea'))`,
      'expanded composer capsule',
      5_000
    )
    await sleep(300)
    results.push(await capturePng(win, '06-terminal-composer.png'))

    log('capture summary:')
    for (const result of results) {
      log(`  ${result.fileName} -> ${result.bytes} bytes`)
    }
    if (consoleErrors.length > 0) {
      log(`renderer console errors (${consoleErrors.length}):`)
      for (const message of consoleErrors) log(`  - ${message}`)
    } else {
      log('no renderer console errors')
    }
    log('all 6 screenshots captured successfully')
  } finally {
    clearTimeout(hardTimeout)
    try {
      if (driver.attached) win.webContents.debugger.detach()
    } catch {
      /* ignore */
    }
    try {
      win.destroy()
    } catch {
      /* ignore */
    }
    await new Promise((resolve) => server.close(resolve))
  }

  return { results, consoleErrors }
}

let exitCode = 1
app.whenReady().then(async () => {
  try {
    const { results, consoleErrors } = await main()
    if (consoleErrors.length > 0) {
      console.error(`[visual-audit] FAILED: ${consoleErrors.length} renderer console error(s)`)
      exitCode = 1
    } else {
      exitCode = results.length === 6 ? 0 : 1
    }
  } catch (err) {
    console.error(`[visual-audit] FAILED: ${err && err.stack ? err.stack : err}`)
    exitCode = 1
  } finally {
    app.exit(exitCode)
  }
})

// Never hang: even if app.whenReady() never resolves (broken GPU/display),
// bail out with a non-zero code.
setTimeout(() => {
  console.error('[visual-audit] startup safety timeout (45s) — exiting')
  app.exit(1)
}, HARD_TIMEOUT_MS + 5_000).unref()
