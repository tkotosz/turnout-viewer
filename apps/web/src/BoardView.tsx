import { type Board, type Chip, layout, type Pin, pinAt, type Placed, type Wire } from '@pipeline-viewer/core';
import { type PointerEvent, useEffect, useLayoutEffect, useRef, useState, type WheelEvent } from 'react';

interface View {
  x: number;
  y: number;
  scale: number;
}

/** A pin's color: a value's by its type, an error's red. */
export function pinColor(pin: Pick<Pin, 'label' | 'track'>): string {
  if (pin.track === 'error') {
    return 'var(--bad)';
  }
  const type = pin.label.replace(/^list<(.*)>$/, '$1');
  switch (type) {
    case 'string':
      return 'var(--t-string)';
    case 'int':
      return 'var(--t-int)';
    case 'float':
      return 'var(--t-float)';
    case 'bool':
      return 'var(--t-bool)';
    case 'mixed':
      return 'var(--t-unknown)';
    default:
      return 'var(--t-other)';
  }
}

const isList = (pin: Pin): boolean => pin.label.startsWith('list<') || pin.label === 'array';

/**
 * A board drawn: its chips where the layout puts them, wires from pin to pin. It can be moved
 * (drag the board) and zoomed (the wheel); nothing on it can be edited. A click selects a chip,
 * a double click steps into one that opens.
 */
export function BoardView({
  board,
  selected,
  onSelect,
  onOpen,
}: {
  board: Board;
  selected: Chip | null;
  onSelect: (chip: Chip | null) => void;
  onOpen: (chip: Chip) => void;
}) {
  const [placed, setPlaced] = useState<Placed | null>(null);
  const [view, setView] = useState<View>({ x: 0, y: 0, scale: 1 });
  const frame = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);

  useEffect(() => {
    let current = true;
    void layout(board).then((result) => current && setPlaced(result));

    return () => {
      current = false;
    };
  }, [board]);

  // the board fitted to the view when laid out
  useLayoutEffect(() => {
    const element = frame.current;
    if (placed === null || element === null) {
      return;
    }
    const { width, height } = element.getBoundingClientRect();
    const scale = Math.min(1, width / placed.width, height / placed.height);
    setView({ scale, x: (width - placed.width * scale) / 2, y: Math.max(0, (height - placed.height * scale) / 2) });
  }, [placed]);

  const onWheel = (event: WheelEvent): void => {
    const rect = event.currentTarget.getBoundingClientRect();
    const [px, py] = [event.clientX - rect.left, event.clientY - rect.top];
    setView((v) => {
      const scale = Math.min(2, Math.max(0.2, v.scale * Math.exp(-event.deltaY * 0.0015)));

      return { scale, x: px - ((px - v.x) * scale) / v.scale, y: py - ((py - v.y) * scale) / v.scale };
    });
  };

  const onPointerDown = (event: PointerEvent): void => {
    if (event.button !== 0) {
      return;
    }
    drag.current = { x: event.clientX, y: event.clientY, moved: false };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event: PointerEvent): void => {
    const start = drag.current;
    if (start === null) {
      return;
    }
    const [dx, dy] = [event.clientX - start.x, event.clientY - start.y];
    if (!start.moved && Math.hypot(dx, dy) < 3) {
      return;
    }
    drag.current = { x: event.clientX, y: event.clientY, moved: true };
    setView((v) => ({ ...v, x: v.x + dx, y: v.y + dy }));
  };
  const onPointerUp = (): void => {
    if (drag.current !== null && !drag.current.moved) {
      onSelect(null);
    }
    drag.current = null;
  };

  const chips = new Map(board.chips.map((chip) => [chip.id, chip]));

  return (
    <div
      ref={frame}
      className="board"
      onWheel={onWheel}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      style={{ backgroundPosition: `${view.x}px ${view.y}px`, backgroundSize: sizes(view.scale) }}
    >
      {placed !== null && (
        <div className="layer" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}>
          <svg className="wires" width={placed.width} height={placed.height}>
            {board.wires.map((wire) => (
              <WireView key={wire.id} wire={wire} chips={chips} placed={placed} />
            ))}
          </svg>
          {board.chips.map((chip) => (
            <ChipView
              key={chip.id}
              chip={chip}
              placed={placed}
              selected={selected?.id === chip.id}
              wired={
                new Set(board.wires.flatMap((w) => [`${w.from.chip} out ${w.from.pin}`, `${w.to.chip} in ${w.to.pin}`]))
              }
              onSelect={onSelect}
              onOpen={onOpen}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/** The board's grid follows the zoom: a line every 20 units, a stronger one every 100. */
function sizes(scale: number): string {
  const [major, minor] = [100 * scale, 20 * scale];

  return `${major}px ${major}px, ${major}px ${major}px, ${minor}px ${minor}px, ${minor}px ${minor}px`;
}

function ChipView({
  chip,
  placed,
  selected,
  wired,
  onSelect,
  onOpen,
}: {
  chip: Chip;
  placed: Placed;
  selected: boolean;
  wired: Set<string>;
  onSelect: (chip: Chip) => void;
  onOpen: (chip: Chip) => void;
}) {
  const box = placed.chips[chip.id];
  if (box === undefined) {
    return null;
  }
  const rows = Math.max(chip.inputs.length, chip.outputs.length);
  const classes = ['chip', `kind-${chip.kind}`, selected ? 'selected' : '', chip.inside ? 'opens' : ''];

  return (
    <div
      className={classes.filter(Boolean).join(' ')}
      data-chip={chip.title}
      style={{ left: box.x, top: box.y, width: box.width, height: box.height }}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={() => onSelect(chip)}
      onDoubleClick={() => onOpen(chip)}
      title={chip.inside ? 'Double-click to step inside' : undefined}
    >
      <div className="chip-head">
        <b>{chip.title}</b>
        <span>
          {chip.subtitle}
          {chip.inside && <em className="opens-mark"> ⤵ opens</em>}
        </span>
      </div>
      {Array.from({ length: rows }, (_, row) => {
        const input = chip.inputs[row];
        const output = chip.outputs[row];

        return (
          <div className="chip-row" key={row}>
            {input ? <PinView pin={input} side="in" wired={wired.has(`${chip.id} in ${input.id}`)} /> : <span />}
            {output ? <PinView pin={output} side="out" wired={wired.has(`${chip.id} out ${output.id}`)} /> : <span />}
          </div>
        );
      })}
    </div>
  );
}

function PinView({ pin, side, wired }: { pin: Pin; side: 'in' | 'out'; wired: boolean }) {
  const dot = (
    <i
      className={['pin', pin.track, isList(pin) ? 'list' : '', wired ? 'wired' : ''].filter(Boolean).join(' ')}
      style={{ ['--pin' as string]: pinColor(pin) }}
    />
  );

  return (
    <span
      className={`port ${side} ${pin.track}`}
      title={pin.name !== undefined ? `${pin.name}: ${pin.label}` : pin.label}
    >
      {side === 'in' && dot}
      <code>
        {pin.name !== undefined && <span className="pin-name">{pin.name}: </span>}
        {pin.label}
      </code>
      {side === 'out' && dot}
    </span>
  );
}

function WireView({ wire, chips, placed }: { wire: Wire; chips: Map<string, Chip>; placed: Placed }) {
  const [from, to] = [chips.get(wire.from.chip), chips.get(wire.to.chip)];
  const [a, b] = [placed.chips[wire.from.chip], placed.chips[wire.to.chip]];
  if (!from || !to || !a || !b) {
    return null;
  }
  const start = pinAt(from, a.width, 'out', wire.from.pin);
  const end = pinAt(to, b.width, 'in', wire.to.pin);
  const [x1, y1, x2, y2] = [a.x + start.x, a.y + start.y, b.x + end.x, b.y + end.y];
  const bend = Math.max(40, Math.abs(x2 - x1) / 2);
  const path = `M ${x1} ${y1} C ${x1 + bend} ${y1}, ${x2 - bend} ${y2}, ${x2} ${y2}`;
  const pin = from.outputs.find((p) => p.id === wire.from.pin);
  const color = wire.track === 'declined' ? 'var(--muted)' : pin ? pinColor(pin) : 'var(--wire)';

  return (
    <g
      className={`wire ${wire.track}`}
      data-from={from.title}
      data-to-kind={to.kind}
      data-to={to.title}
      style={{ ['--wire-color' as string]: color }}
    >
      <path className="wire-line" d={path} />
      {wire.label !== undefined && (
        <text className="wire-label" x={(x1 + x2) / 2} y={(y1 + y2) / 2 - 6}>
          {wire.label}
        </text>
      )}
    </g>
  );
}
