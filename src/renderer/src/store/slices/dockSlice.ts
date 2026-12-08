import type { DockSlice, RightTab, WorkbenchSliceCreator } from '../types'

export function makeTabId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`
}

export const createDockSlice: WorkbenchSliceCreator<DockSlice> = (set, get) => ({
  rightTabs: [{ id: 'term-default', type: 'terminal', title: '终端' }],
  activeRightTabId: 'term-default',
  lastActiveTerminalTabId: 'term-default',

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

  openNewRightTab: () =>
    set((s) => {
      // Reuse existing newtab if it's already active
      const active = s.rightTabs.find((t) => t.id === s.activeRightTabId)
      if (active?.type === 'newtab') {
        return { rightDockOpen: true }
      }
      const id = makeTabId('newtab')
      const tab: RightTab = { id, type: 'newtab', title: '新标签页' }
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
      const termCount = s.rightTabs.filter((t) => t.type === 'terminal').length
      nextTab = {
        id,
        type: 'terminal',
        title: termCount === 0 ? '终端' : `终端 ${termCount + 1}`
      }
    } else if (kind === 'files') {
      nextTab = { id, type: 'files', title: '文件' }
    } else if (kind === 'compile') {
      nextTab = { id, type: 'compile', title: '编译预览' }
    } else if (kind === 'review') {
      nextTab = { id, type: 'review', title: '审查' }
    } else {
      const cleanUrl = url?.trim() || 'https://www.google.com'
      let hostTitle = '浏览器'
      try {
        hostTitle = new URL(cleanUrl).hostname || '浏览器'
      } catch {
        hostTitle = '浏览器'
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
      get().showToast(err instanceof Error ? err.message : '无法在浏览器中打开该本地路径')
    }
  },

  updateRightTab: (tabId, patch) =>
    set((s) => ({
      rightTabs: s.rightTabs.map((t) => (t.id === tabId ? ({ ...t, ...patch } as RightTab) : t))
    })),

  closeRightTab: (tabId) =>
    set((s) => {
      const idx = s.rightTabs.findIndex((t) => t.id === tabId)
      if (idx === -1) return {}
      const remaining = s.rightTabs.filter((t) => t.id !== tabId)
      if (remaining.length === 0) {
        const fallback: RightTab = {
          id: makeTabId('newtab'),
          type: 'newtab',
          title: '新标签页'
        }
        return {
          rightTabs: [fallback],
          activeRightTabId: fallback.id,
          lastActiveTerminalTabId: null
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
      return {
        rightTabs: remaining,
        activeRightTabId: nextActive,
        lastActiveTerminalTabId: nextLastTerm
      }
    }),

  closeOtherRightTabs: (keepTabId) =>
    set((s) => {
      const keep = s.rightTabs.find((t) => t.id === keepTabId)
      if (!keep) return {}
      return {
        rightTabs: [keep],
        activeRightTabId: keep.id,
        lastActiveTerminalTabId: keep.type === 'terminal' ? keep.id : null
      }
    }),

  closeAllRightTabs: () =>
    set(() => {
      const fallback: RightTab = {
        id: makeTabId('newtab'),
        type: 'newtab',
        title: '新标签页'
      }
      return {
        rightTabs: [fallback],
        activeRightTabId: fallback.id,
        lastActiveTerminalTabId: null
      }
    }),

  closeFileTabsUnderPath: (targetPath) =>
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
          title: '新标签页'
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
})
