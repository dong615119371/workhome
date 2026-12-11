'use strict'
/**
 * Headless real-main-process smoke runner.
 *
 * Loads the REAL production `out/main/index.js`, `out/preload/index.js`, and
 * `out/renderer/index.html` inside Electron without mocks, preventing the
 * window from showing so it never steals focus, and isolating `userData` and
 * `documents` to a temporary directory.
 */
const path = require('node:path')
const { app } = require('electron')

const tempUserData = process.env.WORKHOME_SMOKE_USER_DATA
const tempDocuments = process.env.WORKHOME_SMOKE_DOCUMENTS

if (!tempUserData || !tempDocuments) {
  console.error('[smoke-main] Missing WORKHOME_SMOKE_USER_DATA / WORKHOME_SMOKE_DOCUMENTS')
  process.exit(1)
}

app.setPath('userData', tempUserData)
app.setPath('documents', tempDocuments)

const errors = []
let finished = false

function finish(code, summary) {
  if (finished) return
  finished = true
  if (summary) {
    console.log(JSON.stringify(summary))
  }
  if (errors.length > 0) {
    for (const err of errors) {
      console.error(`[smoke-main] ERROR: ${err}`)
    }
  }
  // Exit cleanly after brief flush
  setTimeout(() => {
    app.exit(code)
  }, 150)
}

process.on('uncaughtException', (err) => {
  errors.push(`uncaughtException: ${err && err.stack ? err.stack : String(err)}`)
  finish(1)
})

process.on('unhandledRejection', (reason) => {
  errors.push(`unhandledRejection: ${reason && reason.stack ? reason.stack : String(reason)}`)
  finish(1)
})

const globalTimeout = setTimeout(() => {
  errors.push('Timed out after 25s waiting for main window + IPC smoke checks')
  finish(1)
}, 25000)

app.on('browser-window-created', (_event, win) => {
  // Never steal screen focus during headless verification
  win.show = () => {}
  win.showInactive = () => {}

  const wc = win.webContents

  wc.on('console-message', (_e, level, message, line, sourceId) => {
    if (level >= 2) {
      errors.push(`renderer console error (${sourceId}:${line}): ${message}`)
    }
  })

  wc.on('did-fail-load', (_e, errorCode, errorDescription, validatedURL) => {
    errors.push(`did-fail-load (${errorCode}): ${errorDescription} @ ${validatedURL}`)
  })

  wc.on('render-process-gone', (_e, details) => {
    errors.push(`render-process-gone: ${JSON.stringify(details)}`)
    finish(1)
  })

  wc.once('did-finish-load', async () => {
    try {
      // Wait for React mount + default workspace init IPC to settle
      const result = await wc.executeJavaScript(`
        (async () => {
          const waitFor = async (predicate, timeoutMs = 12000) => {
            const start = Date.now()
            while (Date.now() - start < timeoutMs) {
              const value = predicate()
              if (value) return value
              await new Promise((r) => setTimeout(r, 100))
            }
            return null
          }

          if (!window.workbench || typeof window.workbench.getAppMeta !== 'function') {
            return { ok: false, reason: 'window.workbench preload API missing' }
          }

          const meta = await window.workbench.getAppMeta()
          const canvasEl = await waitFor(() => document.querySelector('.react-flow'))
          const nodeCount = await waitFor(() => {
            const n = document.querySelectorAll('.react-flow__node').length
            return n > 0 ? n : null
          })

          // Verify real PTY spawn + kill passes IPC sender check
          let ptyOk = false
          let ptyError = null
          try {
            const session = await window.workbench.ptySpawn({ cols: 80, rows: 24 })
            ptyOk = Boolean(session && session.sessionId)
            if (session && session.sessionId) {
              await window.workbench.ptyKill(session.sessionId)
            }
          } catch (e) {
            ptyError = String(e)
          }

          const rootTextLen = (document.getElementById('root')?.innerText || '').trim().length

          return {
            ok: Boolean(canvasEl && nodeCount && meta && meta.version && ptyOk),
            version: meta && meta.version,
            hasCanvas: Boolean(canvasEl),
            nodeCount: nodeCount || 0,
            rootTextLen,
            ptyOk,
            ptyError
          }
        })()
      `)

      clearTimeout(globalTimeout)

      if (!result || !result.ok) {
        errors.push(`Smoke assertion failed: ${JSON.stringify(result)}`)
        finish(1, result)
        return
      }

      if (errors.length > 0) {
        finish(1, result)
        return
      }

      finish(0, result)
    } catch (err) {
      clearTimeout(globalTimeout)
      errors.push(`executeJavaScript failed: ${err && err.stack ? err.stack : String(err)}`)
      finish(1)
    }
  })
})

// Load the REAL production main entrypoint
require(path.resolve(__dirname, '../out/main/index.js'))
