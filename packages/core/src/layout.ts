import type { ElkNode } from 'elkjs/lib/elk.bundled.js';
import type { Board, Chip } from './board.ts';

/**
 * Where each chip of a board goes: a layered layout, left to right, computed by elkjs. Chips
 * have fixed sizes and pins at fixed places (inputs on the left, outputs on the right, one row
 * each), so wires can be drawn from pin to pin.
 */

export const CHIP = {
  /** the title bar: the title and a line under it */
  head: 42,
  row: 26,
  padding: 6,
  minWidth: 150,
  maxWidth: 360,
  /** approximate widths of a character: a title (14px, bold), a pin's type (12.5px) */
  titleChar: 8.2,
  pinChar: 7.2,
} as const;

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Placed {
  width: number;
  height: number;
  chips: Record<string, Box>;
}

export function sizeOf(chip: Chip): { width: number; height: number } {
  const rows = Math.max(chip.inputs.length, chip.outputs.length, 1);
  const widest = Math.max(
    chip.title.length * CHIP.titleChar + 28,
    chip.subtitle.length * 6.4 + 28,
    ...Array.from({ length: rows }, (_, row) => {
      const input = chip.inputs[row];
      const left =
        input === undefined ? 0 : input.label.length + (input.name === undefined ? 0 : input.name.length + 2);
      const right = chip.outputs[row]?.label.length ?? 0;

      return (left + right) * CHIP.pinChar + (left > 0 && right > 0 ? 56 : 36);
    }),
  );

  return {
    width: Math.round(Math.min(CHIP.maxWidth, Math.max(CHIP.minWidth, widest))),
    height: CHIP.head + rows * CHIP.row + CHIP.padding,
  };
}

/** A pin's place on its chip, from the chip's top left corner. */
export function pinAt(chip: Chip, width: number, side: 'in' | 'out', pin: string): { x: number; y: number } {
  const pins = side === 'in' ? chip.inputs : chip.outputs;
  const row = Math.max(
    0,
    pins.findIndex((p) => p.id === pin),
  );

  return { x: side === 'in' ? 0 : width, y: CHIP.head + row * CHIP.row + CHIP.row / 2 };
}

/** elkjs, loaded when the first board is laid out (it is most of the viewer's code) */
let elk: Promise<{ layout: (graph: ElkNode) => Promise<ElkNode> }> | null = null;

export async function layout(board: Board): Promise<Placed> {
  const sizes = new Map(board.chips.map((chip) => [chip.id, sizeOf(chip)]));
  const graph: ElkNode = {
    id: 'board',
    layoutOptions: {
      'elk.algorithm': 'layered',
      'elk.direction': 'RIGHT',
      'elk.spacing.nodeNode': '36',
      'elk.layered.spacing.nodeNodeBetweenLayers': '90',
      'elk.layered.nodePlacement.strategy': 'NETWORK_SIMPLEX',
      'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
      'elk.padding': '[top=40,left=40,bottom=40,right=40]',
    },
    children: board.chips.map((chip) => {
      const size = sizes.get(chip.id) ?? sizeOf(chip);

      return {
        id: chip.id,
        ...size,
        layoutOptions: { 'elk.portConstraints': 'FIXED_POS' },
        ports: [
          ...chip.inputs.map((pin) => ({
            id: `${chip.id}.in.${pin.id}`,
            ...pinAt(chip, size.width, 'in', pin.id),
            width: 1,
            height: 1,
            layoutOptions: { 'elk.port.side': 'WEST' },
          })),
          ...chip.outputs.map((pin) => ({
            id: `${chip.id}.out.${pin.id}`,
            ...pinAt(chip, size.width, 'out', pin.id),
            width: 1,
            height: 1,
            layoutOptions: { 'elk.port.side': 'EAST' },
          })),
        ],
      };
    }),
    edges: board.wires.map((wire) => ({
      id: wire.id,
      sources: [`${wire.from.chip}.out.${wire.from.pin}`],
      targets: [`${wire.to.chip}.in.${wire.to.pin}`],
      // the value track is the spine: kept straight before the error wires
      layoutOptions: { 'elk.layered.priority.straightness': wire.track === 'value' ? '10' : '1' },
    })),
  };
  elk ??= import('elkjs/lib/elk.bundled.js').then(({ default: ELK }) => new ELK());
  const placed = await (await elk).layout(graph);
  const chips: Record<string, Box> = {};
  for (const node of placed.children ?? []) {
    chips[node.id] = { x: node.x ?? 0, y: node.y ?? 0, width: node.width ?? 0, height: node.height ?? 0 };
  }

  return { width: placed.width ?? 0, height: placed.height ?? 0, chips };
}
