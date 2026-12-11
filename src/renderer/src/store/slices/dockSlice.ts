import type { DockSlice, RightTab, WorkbenchSliceCreator } from '../types'
import { allocateUniqueTabTitle } from '@/lib/terminalTabTitle'
import { tIn } from '../i18n'

export function makeTabId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`
}

export const createDockSlice: WorkbenchSliceCreator<DockSlice> = (set, get) => ({
  // Title is resolved from `titleKey` at render time; avoid calling the store
  // translator here because this slice is created during store initialization.
  rightTabs: [
    {
      id: 'term-default',
      type: 'terminal',
      title: '',
      titleKey: 'tab.terminal'
    }
  ],
  activeRightTabId: 'term-default',
  lastActiveTerminalTabId: 'term-default',
  feedTargetTerminalTabId: null,

  setActiveRightTab: (tabId) =>
    set((s) => {
      const target = s.rightTabs.find((t) => t.id === tabId)
      if (!target) return {}
      return {
        rightDockOpen: true,
        activeRightTabId: tabId,
        lastActiveTerminalTabId:
          target.type === 'terminal' ? target.id : s.lastActiveTerminalTabId
      }
    }),

  setFeedTargetTerminalTabId: (tabId) =>
    set((s) => {
      if (!tabId) return { feedTargetTerminalTabId: null }
      const exists = s.rightTabs.some((t) => t.id === tabId && t.type === 'terminal')
      return { feedTargetTerminalTabId: exists ? tabId : null }
    }),

  renameRightTab: (tabId, newTitle) =>
    set((s) => {
      const trimmed = newTitle.trim()
      if (!trimmed) return {}
      return {
        rightTabs: s.rightTabs.map((t) =>
          t.id === tabId
            ? ({
                ...t,
                title: trimmed,
                titleKey: undefined,
                titleParams: undefined,
                ...(t.type === 'terminal' ? { customTitle: true } : {})
              } as RightTab)
            : t
        )
      }
    }),

  setTerminalAutoTitle: (tabId, baseTitle, markCommandNamed = false) =>
    set((s) => {
      const target = s.rightTabs.find((t) => t.id === tabId)
      if (!target || target.type !== 'terminal') return {}
      if (target.customTitle) return {}
      if (!markCommandNamed && target.autoCommandNamed) return {}
      const trimmed = baseTitle.trim()
      if (!trimmed) return {}
      const locale = get().settings.locale
      const otherTitles = s.rightTabs
        .filter((t) => t.type === 'terminal' && t.id !== tabId)
        .map((t) => (t.titleKey ? tIn(locale, t.titleKey, t.titleParams) : t.title))
        .filter(Boolean)
      const uniqueTitle = allocateUniqueTabTitle(trimmed, otherTitles)
      return {
        rightTabs: s.rightTabs.map((t) =>
          t.id === tabId && t.type === 'terminal'
            ? {
                ...t,
                title: uniqueTitle,
                titleKey: undefined,
                titleParams: undefined,
                ...(markCommandNamed ? { autoCommandNamed: true } : {})
              }
            : t
        )
      }
    }),

  openNewRightTab: () =>
    set((s) => {
      // Reuse existing newtab if it's already active
      const active = s.rightTabs.find((t) => t.id === s.activeRightTabId)
      if (active?.type === 'newtab') {
        return { rightDockOpen: true }
      }
      const id = makeTabId('newtab')
      const tab: RightTab = {
        id,
        type: 'newtab',
        title: tIn(get().settings.locale, 'dock.newTabTitle'),
        titleKey: 'dock.newTabTitle'
      }
      return {
        rightDockOpen: true,
        rightTabs: [...s.rightTabs, tab],
        activeRightTabId: id
      }
    }),

  openRightFeatureTab: (kind, replaceTabId, url) => {
    const s = get()
    // Reuse singleton-ish tabs when not explicitly replacing a newtab (except terminal & browser which allow multiples)
    if (!replaceTabId && (kind === 'files' || kind === 'compile' || kind === 'review')) {
      const existing = s.rightTabs.find((t) => t.type === kind)
      if (existing) {
        set({ rightDockOpen: true, activeRightTabId: existing.id })
        return existing.id
      }
    }

    const id = replaceTabId ?? makeTabId(kind)
    let nextTab: RightTab
    if (kind === 'terminal') {
      const locale = get().settings.locale
      const existingTermTitles = s.rightTabs
        .filter((t) => t.type === 'terminal' && t.id !== replaceTabId)
        .map((t) => (t.titleKey ? tIn(locale, t.titleKey, t.titleParams) : t.title))
        .filter(Boolean)
      const base = tIn(locale, 'tab.terminal')
      const uniqueTitle = allocateUniqueTabTitle(base, existingTermTitles)
      nextTab =
        uniqueTitle === base
          ? {
              id,
              type: 'terminal',
              title: base,
              titleKey: 'tab.terminal'
            }
          : {
              id,
              type: 'terminal',
              title: uniqueTitle
            }
    } else if (kind === 'files') {
      nextTab = { id, type: 'files', title: tIn(get().settings.locale, 'tab.files'), titleKey: 'tab.files' }
    } else if (kind === 'compile') {
      nextTab = {
        id,
        type: 'compile',
        title: tIn(get().settings.locale, 'tab.compile'),
        titleKey: 'tab.compile'
      }
    } else if (kind === 'review') {
      nextTab = { id, type: 'review', title: tIn(get().settings.locale, 'tab.review'), titleKey: 'tab.review' }
    } else {
      const cleanUrl = url?.trim() || 'https://www.google.com'
      let hostTitle = tIn(get().settings.locale, 'tab.browser')
      try {
        hostTitle = new URL(cleanUrl).hostname || tIn(get().settings.locale, 'tab.browser')
      } catch {
        hostTitle = tIn(get().settings.locale, 'tab.browser')
      }
      nextTab = { id, type: 'browser', title: hostTitle, url: cleanUrl }
    }

    set((prev) => {
      const hasReplace = replaceTabId && prev.rightTabs.some((t) => t.id === replaceTabId)
      const nextTabs = hasReplace
        ? prev.rightTabs.map((t) => (t.id === replaceTabId ? nextTab : t))
        : [...prev.rightTabs, nextTab]
      return {
        rightDockOpen: true,
        rightTabs: nextTabs,
        activeRightTabId: id,
        lastActiveTerminalTabId:
          nextTab.type === 'terminal' ? id : prev.lastActiveTerminalTabId
      }
    })
    return id
  },

  openFilePreviewTab: (filePath, relPath, name, options) => {
    const replaceTabId = options?.replaceTabId
    const forceRaw = options?.forceRaw ?? false
    const s = get()
    const existing = s.rightTabs.find(
      (t) => t.type === 'file-view' && t.filePath.toLowerCase() === filePath.toLowerCase()
    )
    if (existing) {
      set((prev) => ({
        rightDockOpen: true,
        rightTabs: prev.rightTabs
          .filter((t) => !(replaceTabId && replaceTabId !== existing.id && t.id === replaceTabId))
          .map((t) =>
            t.id === existing.id && t.type === 'file-view' ? { ...t, forceRaw } : t
          ),
        activeRightTabId: existing.id
      }))
      return existing.id
    }

    const id = replaceTabId ?? makeTabId('file')
    const nextTab: RightTab = {
      id,
      type: 'file-view',
      title: name,
      filePath,
      relPath,
      forceRaw
    }
    set((prev) => {
      const hasReplace = replaceTabId && prev.rightTabs.some((t) => t.id === replaceTabId)
      return {
        rightDockOpen: true,
        rightTabs: hasReplace
          ? prev.rightTabs.map((t) => (t.id === replaceTabId ? nextTab : t))
          : [...prev.rightTabs, nextTab],
        activeRightTabId: id
      }
    })
    return id
  },

  openLocalInBrowserTab: async (targetPath, title, replaceTabId) => {
    try {
      const url = await window.workbench.getLocalPreviewUrl(targetPath)
      const id = get().openRightFeatureTab('browser', replaceTabId, url)
      get().updateRightTab(id, { title })
    } catch (err) {
      get().showToast(
        err instanceof Error ? err.message : tIn(get().settings.locale, 'dock.toast.openLocalFailed')
      )
    }
  },

  updateRightTab: (tabId, patch) =>
    set((s) => ({
      rightTabs: s.rightTabs.map((t) => (t.id === tabId ? ({ ...t, ...patch } as RightTab) : t))
    })),

  closeRightTab: (tabId) => {
    const closingTab = get().rightTabs.find((t) => t.id === tabId)
    set((s) => {
      const idx = s.rightTabs.findIndex((t) => t.id === tabId)
      if (idx === -1) return {}
      const remaining = s.rightTabs.filter((t) => t.id !== tabId)
      if (remaining.length === 0) {
        const fallback: RightTab = {
          id: makeTabId('newtab'),
          type: 'newtab',
          title: tIn(get().settings.locale, 'dock.newTabTitle'),
          titleKey: 'dock.newTabTitle'
        }
        return {
          rightTabs: [fallback],
          activeRightTabId: fallback.id,
          lastActiveTerminalTabId: null,
          feedTargetTerminalTabId: null
        }
      }
      const nextActive =
        s.activeRightTabId === tabId
          ? remaining[Math.min(idx, remaining.length - 1)].id
          : s.activeRightTabId
      const nextLastTerm =
        s.lastActiveTerminalTabId === tabId
          ? remaining.find((t) => t.type === 'terminal')?.id ?? null
          : s.lastActiveTerminalTabId
      const nextFeedTarget =
        s.feedTargetTerminalTabId === tabId ? null : s.feedTargetTerminalTabId
      return {
        rightTabs: remaining,
        activeRightTabId: nextActive,
        lastActiveTerminalTabId: nextLastTerm,
        feedTargetTerminalTabId: nextFeedTarget
      }
    })
    if (closingTab?.type === 'terminal') {
      get().clearFedDocsForTerminal(tabId)
    }
  },

  closeOtherRightTabs: (keepTabId) => {
    const removedTermIds = get()
      .rightTabs.filter((t) => t.id !== keepTabId && t.type === 'terminal')
      .map((t) => t.id)
    set((s) => {
      const keep = s.rightTabs.find((t) => t.id === keepTabId)
      if (!keep) return {}
      return {
        rightTabs: [keep],
        activeRightTabId: keep.id,
        lastActiveTerminalTabId: keep.type === 'terminal' ? keep.id : null,
        feedTargetTerminalTabId:
          s.feedTargetTerminalTabId === keep.id && keep.type === 'terminal'
            ? keep.id
            : null
      }
    })
    for (const id of removedTermIds) {
      get().clearFedDocsForTerminal(id)
    }
  },

  closeAllRightTabs: () => {
    const removedTermIds = get()
      .rightTabs.filter((t) => t.type === 'terminal')
      .map((t) => t.id)
    set(() => {
      const fallback: RightTab = {
        id: makeTabId('newtab'),
        type: 'newtab',
        title: tIn(get().settings.locale, 'dock.newTabTitle'),
        titleKey: 'dock.newTabTitle'
      }
      return {
        rightTabs: [fallback],
        activeRightTabId: fallback.id,
        lastActiveTerminalTabId: null,
        feedTargetTerminalTabId: null
      }
    })
    for (const id of removedTermIds) {
      get().clearFedDocsForTerminal(id)
    }
  },

  closeFileTabsUnderPath: (targetPath) => {
    set((s) => {
      const normTarget = targetPath.replace(/\//g, '\\').toLowerCase()
      const remaining = s.rightTabs.filter((t) => {
        if (t.type !== 'file-view') return true
        const p = t.filePath.replace(/\//g, '\\').toLowerCase()
        return p !== normTarget && !p.startsWith(normTarget + '\\')
      })
      if (remaining.length === s.rightTabs.length) return {}
      if (remaining.length === 0) {
        const fallback: RightTab = {
          id: makeTabId('newtab'),
          type: 'newtab',
          title: tIn(get().settings.locale, 'dock.newTabTitle'),
          titleKey: 'dock.newTabTitle'
        }
        return {
          rightTabs: [fallback],
          activeRightTabId: fallback.id
        }
      }
      const activeOk = remaining.some((t) => t.id === s.activeRightTabId)
      return {
        rightTabs: remaining,
        activeRightTabId: activeOk ? s.activeRightTabId : remaining[0].id
      }
    })
  },

  closeFileViewTabs: () => {
    set((s) => {
      const remaining = s.rightTabs.filter((t) => t.type !== 'file-view')
      if (remaining.length === s.rightTabs.length) return {}
      if (remaining.length === 0) {
        const fallback: RightTab = {
          id: makeTabId('newtab'),
          type: 'newtab',
          title: tIn(get().settings.locale, 'dock.newTabTitle'),
          titleKey: 'dock.newTabTitle'
        }
        return {
          rightTabs: [fallback],
          activeRightTabId: fallback.id
        }
      }
      const activeOk = remaining.some((t) => t.id === s.activeRightTabId)
      return {
        rightTabs: remaining,
        activeRightTabId: activeOk ? s.activeRightTabId : remaining[0].id
      }
    })
  }
})
