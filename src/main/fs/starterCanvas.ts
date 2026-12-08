import { type CanvasDoc, serializeNodeMarkdownText } from '@shared/types'

export function createStarterCanvasDoc(): CanvasDoc {
  return {
    'x-wb': {
      version: 1,
      nextCid: 6
    },
    nodes: [
      {
        id: 'node-c1',
        type: 'text',
        x: 60,
        y: 80,
        width: 280,
        height: 150,
        text: serializeNodeMarkdownText(
          '核心目标：把碎片想法理清',
          '双击空白处随时新建卡片；从卡片边缘拖出连线，直接在箭头上写明你想要的关系。'
        ),
        'x-wb': {
          cid: 'C1',
          title: '核心目标：把碎片想法理清',
          body: '双击空白处随时新建卡片；从卡片边缘拖出连线，直接在箭头上写明你想要的关系。',
          colorPreset: 'glow'
        }
      },
      {
        id: 'node-c2',
        type: 'text',
        x: 420,
        y: 20,
        width: 260,
        height: 130,
        text: serializeNodeMarkdownText(
          '拆解子模块与细节',
          '连线关系完全自由填写，比如「包含」「推进」「依赖」「因果」。'
        ),
        'x-wb': {
          cid: 'C2',
          title: '拆解子模块与细节',
          body: '连线关系完全自由填写，比如「包含」「推进」「依赖」「因果」。',
          colorPreset: 'none'
        }
      },
      {
        id: 'node-c3',
        type: 'text',
        x: 420,
        y: 200,
        width: 260,
        height: 130,
        text: serializeNodeMarkdownText(
          '一键编译并投喂终端 Agent',
          '点击右侧终端顶栏的「一键投喂」，把精简 Markdown 交给本机 CLI Agent 执行。'
        ),
        'x-wb': {
          cid: 'C3',
          title: '一键编译并投喂终端 Agent',
          body: '点击右侧终端顶栏的「一键投喂」，把精简 Markdown 交给本机 CLI Agent 执行。',
          colorPreset: 'sage'
        }
      },
      {
        id: 'node-c4',
        type: 'text',
        x: 60,
        y: 300,
        width: 280,
        height: 120,
        text: serializeNodeMarkdownText(
          '硬约束：不做死板表单',
          '保持空白卡片的自由度，不把画布做成节点编程 IDE。'
        ),
        'x-wb': {
          cid: 'C4',
          title: '硬约束：不做死板表单',
          body: '保持空白卡片的自由度，不把画布做成节点编程 IDE。',
          colorPreset: 'rust'
        }
      },
      {
        id: 'node-c5',
        type: 'text',
        x: 750,
        y: 110,
        width: 240,
        height: 120,
        text: serializeNodeMarkdownText(
          '待权衡：自由度 vs 约束力',
          '用箭头写清张力与权衡点，提醒 Agent 给出取舍建议。'
        ),
        'x-wb': {
          cid: 'C5',
          title: '待权衡：自由度 vs 约束力',
          body: '用箭头写清张力与权衡点，提醒 Agent 给出取舍建议。',
          colorPreset: 'amber'
        }
      }
    ],
    edges: [
      {
        id: 'edge-1',
        fromNode: 'node-c1',
        toNode: 'node-c2',
        fromEnd: 'none',
        toEnd: 'arrow',
        label: '拆解'
      },
      {
        id: 'edge-2',
        fromNode: 'node-c1',
        toNode: 'node-c3',
        fromEnd: 'none',
        toEnd: 'arrow',
        label: '整理完毕后交付'
      },
      {
        id: 'edge-3',
        fromNode: 'node-c4',
        toNode: 'node-c1',
        fromEnd: 'none',
        toEnd: 'arrow',
        label: '约束：避免工具栏膨胀'
      },
      {
        id: 'edge-4',
        fromNode: 'node-c2',
        toNode: 'node-c5',
        fromEnd: 'none',
        toEnd: 'arrow',
        label: '存在权衡张力'
      },
      {
        id: 'edge-5',
        fromNode: 'node-c3',
        toNode: 'node-c5',
        fromEnd: 'none',
        toEnd: 'arrow',
        label: '参考背景'
      }
    ]
  }
}

export function createEmptyCanvasDoc(): CanvasDoc {
  return {
    'x-wb': {
      version: 1,
      nextCid: 1
    },
    nodes: [],
    edges: []
  }
}
