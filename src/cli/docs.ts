import {
  VALID_CANVAS_SIDES,
  VALID_CARD_COLORS,
  VALID_EDGE_COLORS,
  VALID_EDGE_PATTERNS
} from '@shared/canvasMutation'

export const CLI_VERSION = '0.4.7'

export const NON_DESTRUCTIVE_ERROR =
  'Workhome CLI is strictly non-destructive: existing canvases, edges, and protected cards can never be deleted or modified. Create a new canvas with `workhome canvas create <name>`, append into empty space with `workhome canvas propose` / `workhome card add` / `workhome edge add`, or use `workhome card edit <cid>` ONLY on user-authorized [editable] cards.'

export function buildHelpText(): string {
  return [
    `workhome v${CLI_VERSION} — non-destructive bidirectional whiteboard CLI for AI Agents`,
    '',
    'Hard rules (enforced in code):',
    '  - Never delete or overwrite existing human canvases or edges, and never modify protected cards. Writes default to "create a new canvas" or "append into empty space".',
    '  - Whitelist-only in-place card edits: `workhome card edit <cid>` ONLY updates cards explicitly marked `[editable]` by the user (`aiEditable: true`, not `locked`).',
    '  - Read-only canvases (`(read-only)` / `readOnly: true`) reject ALL writes (`canvas propose`, `card add`, `edge add`, `card edit`) with exit code 2.',
    '  - Explicit sub-canvas scope: permissions never inherit from a parent canvas or portal card into linked sub-canvases; pass `--canvas <sub.canvas>` explicitly.',
    '  - Independent new plan -> `workhome canvas create <name> --stdin` (auto-laid out in a single pass).',
    '  - Understand / revise / annotate a human plan -> `workhome canvas propose --stdin` (keeps every existing card untouched and lays out side-by-side to the right).',
    '  - Every command supports `--json` for structured output, plus `--workspace <dir>` and `--canvas <name-or-path>`.',
    '',
    'Wiring & layout aesthetics (keep the canvas clean and readable):',
    '  - Anchor endpoints only: an AI block should connect only its "entry card / conclusion card" to the human cards, in the clearest direction (usually 1-2 crisp cross-region edges). Do not route deep child cards back across the original graph; reference details in the card body with `[C1]` / `[A0]` instead.',
    '  - Do not skimp on spacing: when wiring gets complex, increase `--gap` (e.g. `--gap 320`) or switch `--layout tb` / `lr` / `grid` to match the original flow direction, leaving room for edge labels and bends.',
    '',
    'Read-only queries:',
    '  workhome guide | helper                               One-shot full Agent guide + examples + current state (alias: WorkHomeHelper)',
    '  workhome --version | -v [--json]                      Print CLI version',
    '  workhome status [--canvas <c>] [--json]               Show workspace, active canvas, and enriched canvas inventory',
    '  workhome schema                                       Print batch JSON Schema + minimal examples',
    '  workhome canvas list [--json]                         List all .canvas files with absolute paths and link audit',
    '  workhome canvas links [canvas] [--json]               List file / sub-canvas references inside a canvas',
    '  workhome files [subpath] [--search <q>] [--hidden] [--max <n>] [--json]',
    '                                                        List workspace files or search by name (read-only)',
    '  workhome canvas read [--canvas <c>] [--json]          Read full card/edge properties, permissions, and bounding box (alias: canvas inspect)',
    '  workhome canvas compile [--canvas <c>] [--mode concise|verbose] [--max-body <n>] [--write]',
    '  workhome card list [--canvas <c>] [--color <p>] [--prefix <A-Z>] [--json]',
    '  workhome card get <cid|id> [--canvas <c>] [--json]    Show one card with permissions and incoming/outgoing edges',
    '  workhome edge list [--canvas <c>] [--node <cid|id>] [--json]',
    '',
    'Enriched status / canvas list fields (JSON):',
    '  name, fileName, fullPath (absolute), compiledMarkdownPath (absolute), compiledMarkdownExists,',
    '  readOnly, nodeCount, updatedAt, isActive, linkedSubCanvases[{ cid, file, resolvedPath, exists, outsideWorkspace }]',
    '',
    'Non-destructive writes (full parity with the GUI visual vocabulary):',
    '  workhome canvas create <name> [--stdin|--file <p>|--data <json>] [--prefix <A-Z>] [--layout lr|tb|grid] [--allow-suffix]',
    '  workhome canvas duplicate <source> [--name <new-name>]   Lossless copy into a new canvas',
    '  workhome canvas propose [--canvas <c>] [--stdin|--file <p>|--data <json>] [--prefix <A-Z>] [--layout lr|tb|grid] [--gap <px>]',
    '  workhome card add --title <t> [--body <b>] [--cid <B1>|--prefix <A-Z>] [--color <p>] [--collapsed] [--tag <t>] [--near <cid> | --x <n> --y <n>] [--width <n>] [--height <n>]',
    '  workhome edge add --from <cid|id> --to <cid|id> [--label <l>] [--color <p>] [--pattern <p>] [--from-side <s>] [--to-side <s>]',
    '',
    'Authorized in-place card edits (whitelist-only `[editable]` cards, unlocked, non-read-only canvas):',
    '  workhome card edit <cid|id> [--title <t>] [--body <b>] [--tag <t>] [--color <p>] [--collapsed true|false] [--canvas <c>] [--json]',
    '',
    'Enums:',
    `  Card color (--color):   ${VALID_CARD_COLORS.join(' | ')}`,
    `  Edge color (--color):   ${VALID_EDGE_COLORS.join(' | ')}`,
    `  Edge pattern (--pattern): ${VALID_EDGE_PATTERNS.join(' | ')}`,
    `  Anchor side (--*-side):  ${VALID_CANVAS_SIDES.join(' | ')}`,
    '  Layout (--layout):  lr (left-to-right layers, default) | tb (top-to-bottom layers) | grid'
  ].join('\n')
}

export function buildGuideText(context?: {
  workspaceFolder: string
  activeCanvasName: string | null
  canvases: { name: string; nodeCount: number; isActive: boolean; readOnly?: boolean }[]
}): string {
  const schema = buildSchemaPayload()
  const proposeExample = (schema.examples as { proposeSideBySide: { stdin: unknown } })
    .proposeSideBySide.stdin
  const createExample = {
    cards: [
      { ref: 'root', title: 'Core goal', body: 'Plan overview', color: 'glow' },
      { ref: 'sub1', title: 'Module A', body: 'Key implementation details', color: 'sage' },
      { ref: 'risk', title: 'Risks', body: 'Pitfalls to avoid', color: 'rust' }
    ],
    edges: [
      { from: 'root', to: 'sub1', label: 'breaks down into', color: 'sage' },
      { from: 'risk', to: 'root', label: 'constrains', color: 'rust', pattern: 'dashed' }
    ]
  }

  const ctxLines = context
    ? [
        'Current session context:',
        `  Workspace:     ${context.workspaceFolder}`,
        `  Active canvas: ${context.activeCanvasName ?? '(none)'}`,
        `  Canvases:      ${
          context.canvases.length > 0
            ? context.canvases
                .map(
                  (c) =>
                    `${c.isActive ? '*' : ''}${c.name}${c.readOnly ? ' (read-only)' : ''}(${c.nodeCount} cards)`
                )
                .join(' / ')
            : '(empty)'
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
    'Quick example 1 — lay out side-by-side in empty space on the right and annotate human card C1:',
    '  workhome canvas propose --stdin --json',
    JSON.stringify(proposeExample, null, 2),
    '',
    'Quick example 2 — create a brand-new standalone canvas with automatic layered layout:',
    '  workhome canvas create "new-plan" --stdin --json',
    JSON.stringify(createExample, null, 2),
    '',
    'Quick example 3 — annotate with a single card and connect it:',
    '  workhome card add --title "Open question" --body "Boundary needs confirmation" --color amber --near C1 --json',
    '  workhome edge add --from B1 --to C1 --label "annotation" --color amber --pattern dashed --json',
    '',
    'Quick example 4 — inspect workspace files (include hidden entries, cap the result set, or search):',
    '  workhome files docs --hidden --max 50 --json',
    '  workhome files --search spec --max 20 --json',
    '',
    'Quick example 5 — audit all local file / sub-canvas references in the active canvas:',
    '  workhome canvas links --json',
    '',
    'Quick example 6 — update a user-authorized `[editable]` card in-place (or target a sub-canvas explicitly):',
    '  workhome card edit C1 --title "Refined spec" --body "Updated details" --collapsed false --json',
    '  workhome card edit A1 --body "Sub-canvas update" --canvas sub.canvas --json'
  ].join('\n')
}

export function buildSchemaPayload(): Record<string, unknown> {
  return {
    version: CLI_VERSION,
    nonDestructivePolicy:
      'Append-only / create-only by default, with whitelist-only in-place edits via `workhome card edit <cid>` on `[editable]` unlocked cards. Canvases marked `(read-only)` reject all writes.',
    permissionModel: {
      cardEditPolicy:
        'Whitelist-only: `workhome card edit <cid>` requires `x-wb.aiEditable === true`, `x-wb.locked !== true`, and a writable canvas; all other existing cards, edges, and geometries remain immutable.',
      readOnlyCanvasPolicy:
        'When a canvas has `x-wb.readOnly === true` (`(read-only)`), all CLI writes (`canvas propose`, `card add`, `edge add`, `card edit`) exit with code 2 (`CANVAS_READ_ONLY`).',
      subCanvasScope:
        'Permissions never inherit across parent -> sub-canvas links. Always pass `--canvas <sub.canvas>` explicitly when targeting a sub-canvas.'
    },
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
    readOnlyCommands: {
      status: {
        syntax: 'workhome status [--canvas <c>] [--json]',
        returns: {
          workspaceFolder: 'absolute workspace path',
          activeCanvas: 'name, fullPath, compiledMarkdownPath, compiledMarkdownExists, readOnly, linkedSubCanvases (and canvas-list fields)',
          canvases: 'enriched entries with absolute fullPath / compiledMarkdownPath, readOnly, and linkedSubCanvases'
        }
      },
      canvasList: {
        syntax: 'workhome canvas list [--json]',
        itemFields: [
          'name',
          'fileName',
          'fullPath',
          'compiledMarkdownPath',
          'compiledMarkdownExists',
          'readOnly',
          'nodeCount',
          'updatedAt',
          'isActive',
          'linkedSubCanvases'
        ],
        linkedSubCanvases: [
          'cid',
          'file',
          'resolvedPath',
          'exists',
          'outsideWorkspace'
        ]
      },
      files: {
        syntax: 'workhome files [subpath] [--search <query>] [--hidden] [--max <n>] [--json]',
        options: {
          subpath: 'optional directory inside the workspace; escaping paths are rejected',
          search: 'workspace-wide bounded filename/path search (returns absolute fullPath, relPath, isDir)',
          hidden: 'include dotfiles / dot-directories (default: false)',
          max: 'positive integer cap on returned entries (default: 200 for list, 24 for search)'
        }
      },
      canvasLinks: {
        syntax: 'workhome canvas links [canvas] [--json]',
        linkFields: [
          'cid',
          'title',
          'rawRef',
          'kind',
          'resolvedPath',
          'exists',
          'outsideWorkspace'
        ],
        kinds: ['sub-canvas', 'file'],
        resolution: 'relative refs resolve from the canvas directory, then from the workspace root; outside-workspace refs report resolvedPath: null and outsideWorkspace: true'
      },
      canvasRead: {
        syntax: 'workhome canvas read [--canvas <c>] [--json]',
        aliases: ['canvas inspect'],
        returns: ['canvasPath', 'canvasName', 'readOnly', 'cardCount', 'edgeCount', 'bounds', 'cards', 'edges']
      },
      canvasCompile: {
        syntax: 'workhome canvas compile [--canvas <c>] [--mode concise|verbose] [--max-body <n>] [--write] [--json]',
        options: {
          mode: 'concise (default) | verbose',
          maxBody: 'character limit per card body (default: 1200)',
          write: 'persist compiled Markdown to .workbench/out/<canvas>.md'
        }
      },
      cardList: {
        syntax: 'workhome card list [--canvas <c>] [--color <p>] [--prefix <A-Z>] [--json]',
        returns: ['canvasPath', 'count', 'cards']
      },
      cardGet: {
        syntax: 'workhome card get <cid|id> [--canvas <c>] [--json]',
        returns: ['canvasPath', 'card', 'incoming', 'outgoing']
      },
      edgeList: {
        syntax: 'workhome edge list [--canvas <c>] [--node <cid|id>] [--json]',
        returns: ['canvasPath', 'count', 'edges']
      }
    },
    writeCommands: {
      canvasCreate: {
        syntax: 'workhome canvas create <name> [--stdin|--file <p>|--data <json>] [--prefix <A-Z>] [--layout lr|tb|grid] [--allow-suffix] [--json]',
        policy: 'Creates a new .canvas file inside .workbench/canvases/; refuses to overwrite existing canvases unless --allow-suffix auto-numbers.'
      },
      canvasDuplicate: {
        syntax: 'workhome canvas duplicate <source> [--name <new-name>] [--json]',
        policy: 'Losslessly duplicates an existing canvas into a new file without overwriting.'
      },
      canvasPropose: {
        syntax: 'workhome canvas propose [--canvas <c>] [--stdin|--file <p>|--data <json>] [--prefix <A-Z>] [--layout lr|tb|grid] [--gap <px>] [--json]',
        policy: 'Appends a laid-out subgraph into empty space to the right of existing cards; rejects read-only canvases.'
      },
      cardAdd: {
        syntax: 'workhome card add --title <t> [--body <b>] [--cid <B1>|--prefix <A-Z>] [--color <p>] [--collapsed] [--tag <t>] [--near <cid> | --x <n> --y <n>] [--width <n>] [--height <n>] [--canvas <c>] [--json]',
        policy: 'Appends a single card without modifying existing cards; rejects read-only canvases.'
      },
      edgeAdd: {
        syntax: 'workhome edge add --from <cid|id> --to <cid|id> [--label <l>] [--color <p>] [--pattern <p>] [--from-side <s>] [--to-side <s>] [--canvas <c>] [--json]',
        policy: 'Appends a directed edge between existing cards (skips exact duplicates); rejects read-only canvases.'
      }
    },
    authorizedWriteCommands: {
      cardEdit: {
        syntax:
          'workhome card edit <cid|id> [--title <t>] [--body <b>] [--tag <t>] [--color <p>] [--collapsed true|false] [--canvas <c>] [--json]',
        scope:
          'Whitelist-only in-place edit on cards marked `[editable]` (`aiEditable: true`, not `locked`) in a non-read-only canvas. Pass `--canvas <sub.canvas>` explicitly for sub-canvases.',
        errorCodes: ['CANVAS_READ_ONLY', 'CARD_NOT_AI_EDITABLE', 'CARD_LOCKED']
      }
    },
    examples: {
      proposeSideBySide: {
        command: 'workhome canvas propose --prefix B --layout lr --stdin --json',
        stdin: {
          cards: [
            {
              ref: 'goal',
              title: 'AI reading: core plan breakdown',
              body: 'Keep the comparison view on the right; never touch the original cards.',
              color: 'glow'
            },
            {
              ref: 'step1',
              title: 'Step 1: fill in the data protocol',
              body: 'Unify card color and edge pattern validation.',
              color: 'sage'
            },
            {
              ref: 'note',
              title: 'Note: boundary needs confirmation',
              body: 'Clarify the default canvas selection logic for offline runs.',
              color: 'amber'
            }
          ],
          edges: [
            { from: 'goal', to: 'step1', label: 'advances', color: 'sage' },
            { from: 'note', to: 'C1', label: 'annotation', color: 'amber', pattern: 'dashed' }
          ]
        }
      }
    }
  }
}
