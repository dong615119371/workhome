import {
  VALID_CANVAS_SIDES,
  VALID_CARD_COLORS,
  VALID_EDGE_COLORS,
  VALID_EDGE_PATTERNS
} from '@shared/canvasMutation'

export const CLI_VERSION = '0.3.0'

export const NON_DESTRUCTIVE_ERROR =
  'Workhome CLI 严格禁止破坏性写入（不可修改或删除已有画布、卡片或连线）。请用 `workhome canvas create <名称>` 新开画布，或用 `workhome canvas propose` / `workhome card add` / `workhome edge add` 在空白区非破坏性追加。'

export function buildHelpText(): string {
  return [
    `workhome v${CLI_VERSION} — AI Agent 非破坏性双向白板 CLI`,
    '',
    '协作铁律（代码级强约束）：',
    '  - 严禁修改/删除人类已有画布、卡片或连线；所有写入仅限「新开画布」或「右侧空白区追加」。',
    '  - 独立新方案 -> `workhome canvas create <名称> --stdin`（自动排版一次落图）。',
    '  - 理解/修订/批注人类方案 -> `workhome canvas propose --stdin`（保留原卡不动，自动在右侧空白区并排落图）。',
    '  - 所有命令均支持 `--json` 输出结构化 JSON，支持 `--workspace <dir>` 与 `--canvas <名称或路径>`。',
    '',
    '布线与排版美学（保持画布清爽可读）：',
    '  - 首尾锚点连接：AI 落图块只将「入口首卡 / 结论尾卡」按最明确的方向连到人类原卡（通常 1–2 条最清晰跨区线）；不要从深层子卡反向穿越回原图制造交叉乱线，细节点在卡片正文中直接用 `[C1]` / `[A0]` 引用即可。',
    '  - 勿吝啬间距与灵活换排布：布线较复杂时主动拉大 `--gap`（如 `--gap 320`），或按原图流向切换 `--layout tb` / `lr` / `grid`，给关系标签与折线留足呼吸感。',
    '',
    '只读查询：',
    '  workhome guide                                       一次性输出完整 Agent 指南+范例+当前状态（别名：WorkHomeHelper）',
    '  workhome status                                      查看当前工作区与活动画布',
    '  workhome schema                                      输出批量 JSON Schema 与最小范例',
    '  workhome canvas list [--json]                        列出全部 .canvas 画布',
    '  workhome canvas read [--canvas <c>] [--json]         读取卡片/连线全量属性与边界盒',
    '  workhome canvas compile [--canvas <c>] [--mode concise|verbose] [--max-body <n>] [--write]',
    '  workhome card list [--canvas <c>] [--color <p>] [--prefix <A-Z>] [--json]',
    '  workhome card get <cid|id> [--canvas <c>] [--json]   查看单卡详情与出入连线',
    '  workhome edge list [--canvas <c>] [--node <cid|id>] [--json]',
    '',
    '非破坏性写入（与 GUI 视觉表达能力完全等价）：',
    '  workhome canvas create <名称> [--stdin|--file <p>|--data <json>] [--prefix <A-Z>] [--layout lr|tb|grid] [--allow-suffix]',
    '  workhome canvas duplicate <源画布> [--name <新名>]   无损复制一份新画布',
    '  workhome canvas propose [--canvas <c>] [--stdin|--file <p>|--data <json>] [--prefix <A-Z>] [--layout lr|tb|grid] [--gap <px>]',
    '  workhome card add --title <t> [--body <b>] [--cid <B1>|--prefix <A-Z>] [--color <p>] [--collapsed] [--tag <t>] [--near <cid> | --x <n> --y <n>] [--width <n>] [--height <n>]',
    '  workhome edge add --from <cid|id> --to <cid|id> [--label <l>] [--color <p>] [--pattern <p>] [--from-side <s>] [--to-side <s>]',
    '',
    '枚举值：',
    `  卡片色标 (--color):   ${VALID_CARD_COLORS.join(' | ')}`,
    `  连线颜色 (--color):   ${VALID_EDGE_COLORS.join(' | ')}`,
    `  连线线型 (--pattern): ${VALID_EDGE_PATTERNS.join(' | ')}`,
    `  锚点方向 (--*-side):  ${VALID_CANVAS_SIDES.join(' | ')}`,
    '  排版方向 (--layout):  lr（左到右分层，默认）| tb（上到下分层）| grid（网格）'
  ].join('\n')
}

export function buildGuideText(context?: {
  workspaceFolder: string
  activeCanvasName: string | null
  canvases: { name: string; nodeCount: number; isActive: boolean }[]
}): string {
  const schema = buildSchemaPayload()
  const proposeExample = (schema.examples as { proposeSideBySide: { stdin: unknown } })
    .proposeSideBySide.stdin
  const createExample = {
    cards: [
      { ref: 'root', title: '核心目标', body: '方案总览说明', color: 'glow' },
      { ref: 'sub1', title: '模块 A', body: '关键实现细节', color: 'sage' },
      { ref: 'risk', title: '风险约束', body: '需要避开的坑', color: 'rust' }
    ],
    edges: [
      { from: 'root', to: 'sub1', label: '拆解', color: 'sage' },
      { from: 'risk', to: 'root', label: '约束', color: 'rust', pattern: 'dashed' }
    ]
  }

  const ctxLines = context
    ? [
        '当前会话上下文：',
        `  工作区:   ${context.workspaceFolder}`,
        `  活动画布: ${context.activeCanvasName ?? '（未指定）'}`,
        `  已有画布: ${
          context.canvases.length > 0
            ? context.canvases
                .map((c) => `${c.isActive ? '*' : ''}${c.name}(${c.nodeCount}卡)`)
                .join(' / ')
            : '（空）'
        }`,
        ''
      ]
    : []

  return [
    `# Workhome Agent Guide (v${CLI_VERSION})`,
    '',
    ...ctxLines,
    buildHelpText(),
    '',
    '快速范例 1 — 在当前画布右侧空白区并排落图 + 指向人类卡片 C1 做批注：',
    '  workhome canvas propose --stdin --json',
    JSON.stringify(proposeExample, null, 2),
    '',
    '快速范例 2 — 新开一张独立画布并自动分层排版：',
    '  workhome canvas create "新方案名" --stdin --json',
    JSON.stringify(createExample, null, 2),
    '',
    '快速范例 3 — 单卡批注并连线：',
    '  workhome card add --title "疑问" --body "此处边界待确认" --color amber --near C1 --json',
    '  workhome edge add --from B1 --to C1 --label "批注" --color amber --pattern dashed --json'
  ].join('\n')
}

export function buildSchemaPayload(): Record<string, unknown> {
  return {
    version: CLI_VERSION,
    nonDestructivePolicy:
      'Append-only / create-only. Existing canvases, cards, and edges are immutable through CLI.',
    enums: {
      cardColor: VALID_CARD_COLORS,
      edgeColor: VALID_EDGE_COLORS,
      edgePattern: VALID_EDGE_PATTERNS,
      canvasSide: VALID_CANVAS_SIDES,
      layout: ['lr', 'tb', 'grid']
    },
    batchGraphPayloadSchema: {
      type: 'object',
      properties: {
        cards: {
          type: 'array',
          items: {
            type: 'object',
            required: ['title'],
            properties: {
              ref: { type: 'string', description: 'Optional temporary alias for edges within this batch' },
              cid: { type: 'string', pattern: '^[A-Za-z]\\d{1,3}$', description: 'Optional explicit ID (A0..Z999); auto-allocated if omitted' },
              cidPrefix: { type: 'string', pattern: '^[A-Za-z]$', description: 'Optional letter prefix override' },
              title: { type: 'string' },
              body: { type: 'string' },
              tag: { type: 'string' },
              color: { enum: VALID_CARD_COLORS, default: 'none' },
              collapsed: { type: 'boolean', default: false },
              x: { type: 'number', description: 'Optional explicit X; auto-laid out if omitted' },
              y: { type: 'number', description: 'Optional explicit Y; auto-laid out if omitted' },
              width: { type: 'number', minimum: 180 },
              height: { type: 'number', minimum: 88 }
            }
          }
        },
        edges: {
          type: 'array',
          items: {
            type: 'object',
            required: ['from', 'to'],
            properties: {
              from: { type: 'string', description: 'Batch card ref, existing/new card CID (e.g. C1/B1), or raw node ID' },
              to: { type: 'string', description: 'Batch card ref, existing/new card CID (e.g. C1/B1), or raw node ID' },
              label: { type: 'string' },
              color: { enum: VALID_EDGE_COLORS, default: 'default' },
              pattern: { enum: VALID_EDGE_PATTERNS, default: 'solid' },
              fromSide: { enum: VALID_CANVAS_SIDES, description: 'Auto-inferred from geometry if omitted' },
              toSide: { enum: VALID_CANVAS_SIDES, description: 'Auto-inferred from geometry if omitted' }
            }
          }
        }
      }
    },
    examples: {
      proposeSideBySide: {
        command: 'workhome canvas propose --prefix B --layout lr --stdin --json',
        stdin: {
          cards: [
            {
              ref: 'goal',
              title: 'AI 理解：核心方案拆解',
              body: '保留右侧对照视图，避免破坏原卡片。',
              color: 'glow'
            },
            {
              ref: 'step1',
              title: '步骤一：补齐数据协议',
              body: '统一卡片色标与连线线型校验。',
              color: 'sage'
            },
            {
              ref: 'note',
              title: '批注：边界需确认',
              body: '建议明确离线运行时的默认画布选择逻辑。',
              color: 'amber'
            }
          ],
          edges: [
            { from: 'goal', to: 'step1', label: '推进', color: 'sage' },
            { from: 'note', to: 'C1', label: '批注', color: 'amber', pattern: 'dashed' }
          ]
        }
      }
    }
  }
}
