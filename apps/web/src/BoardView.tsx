import {
  type Board,
  BROKEN,
  type Chip,
  type ChipRun,
  type Label,
  type Line,
  type Pin,
  type Point,
  type Rail,
  shown,
  tag,
  type Value,
  type Wire,
} from '@turnout-viewer/core';
import { type PointerEvent, type ReactNode, useLayoutEffect, useRef, useState, type WheelEvent } from 'react';

interface View {
  x: number;
  y: number;
  scale: number;
}

/** A rail's color where it carries something: a value's by its type, the input's grey, errors red. */
export function railColor(rail: Rail, carries: string[]): string {
  if (rail === 'error') {
    return 'var(--bad)';
  }
  if (rail === 'input') {
    return 'var(--muted)';
  }
  // a list or an iterable of a scalar gets the scalar's color
  const only = carries.length === 1 ? (carries[0] ?? '').replace(/^(?:list|iterable)<(.*)>$/, '$1') : '';
  switch (only) {
    case 'string':
      return 'var(--t-string)';
    case 'int':
      return 'var(--t-int)';
    case 'float':
      return 'var(--t-float)';
    case 'bool':
      return 'var(--t-bool)';
    default:
      return 'var(--t-other)';
  }
}

/** A squared line: level from one point to the bend's x, up or down, level to the other point. */
function squared(from: Point, bend: number, to: Point): string {
  return `M ${from.x} ${from.y} H ${bend} V ${to.y} H ${to.x}`;
}

/** A curve from one point to another, leaving and arriving level: straight when they are level, or one above the other. */
function curve(from: Point, to: Point): string {
  const bend = Math.max(12, Math.abs(to.x - from.x) / 2);

  return from.y === to.y || from.x === to.x
    ? `M ${from.x} ${from.y} L ${to.x} ${to.y}`
    : `M ${from.x} ${from.y} C ${from.x + bend} ${from.y}, ${to.x - bend} ${to.y}, ${to.x} ${to.y}`;
}

/**
 * A board drawn: chips where the board puts them, rails from chip to chip. It can be moved (drag
 * the board) and zoomed (the wheel); nothing on it can be edited. A click selects a chip, a double
 * click steps into one that opens. The planner marks chips with what is wrong with them (`marks`).
 */
export function BoardView({
  board,
  selected,
  onSelect,
  onOpen,
  ran,
  carried,
  current,
  stepping,
  pickedWire,
  onPickWire,
  marks,
}: {
  board: Board;
  /** what is wrong with a chip, by its id: shown on it (the planner's) */
  marks?: Map<string, string[]>;
  selected: Chip | null;
  onSelect: (chip: Chip | null) => void;
  /** the rail segment picked (its label or, in a replay, its value clicked) */
  pickedWire: string | null;
  onPickWire: (wire: Wire) => void;
  onOpen: (chip: Chip) => void;
  /** a run replayed: what each chip did (a chip that did not run is not in it) */
  ran: Map<string, ChipRun> | null;
  /** a run replayed: what each rail segment carried (a wire not in it carried nothing) */
  carried: Map<string, Value> | null;
  /** the chip of the event looked at, step by step */
  current: string | null;
  /** looking at the run step by step: what has not run may still run */
  stepping: boolean;
}) {
  const [view, setView] = useState<View>({ x: 0, y: 0, scale: 1 });
  const frame = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);

  // whether the view was zoomed or dragged by hand: then a resize keeps it
  const moved = useRef(false);

  // the board fitted to the view, and again whenever the view changes size
  useLayoutEffect(() => {
    const element = frame.current;
    if (element === null) {
      return;
    }
    moved.current = false;
    const fit = (): void => {
      const { width, height } = element.getBoundingClientRect();
      if (moved.current || width === 0 || height === 0) {
        return;
      }
      // fitted, but never so small the text cannot be read: a long board starts at its left end
      // (`?fit` in the address: the whole board, however small; for pictures)
      const whole = new URLSearchParams(window.location.search).has('fit');
      const scale = Math.min(
        1.1,
        height / board.height,
        whole ? width / board.width : Math.max(0.8, width / board.width),
      );
      const x = board.width * scale <= width ? (width - board.width * scale) / 2 : 0;
      setView({ scale, x, y: Math.max(0, (height - board.height * scale) / 2) });
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(element);

    return () => observer.disconnect();
  }, [board]);

  const onWheel = (event: WheelEvent): void => {
    const rect = event.currentTarget.getBoundingClientRect();
    const [px, py] = [event.clientX - rect.left, event.clientY - rect.top];
    moved.current = true;
    setView((v) => {
      const scale = Math.min(2.5, Math.max(0.2, v.scale * Math.exp(-event.deltaY * 0.0015)));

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
    moved.current = true;
    setView((v) => ({ ...v, x: v.x + dx, y: v.y + dy }));
  };
  const onPointerUp = (): void => {
    if (drag.current !== null && !drag.current.moved) {
      onSelect(null);
    }
    drag.current = null;
  };

  return (
    <div
      ref={frame}
      className="board"
      onWheel={onWheel}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      style={{ backgroundPosition: `${view.x}px ${view.y}px`, backgroundSize: grid(view.scale) }}
    >
      <div className="layer" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}>
        <svg className="wires" width={board.width} height={board.height}>
          {onTop(board.wires, (wire) => pickedWire === wire.id || (carried?.get(wire.id) ?? null) !== null).map(
            (wire) => (
              <WireView
                key={wire.id}
                wire={wire}
                board={board}
                carried={carried === null ? undefined : (carried.get(wire.id) ?? null)}
                picked={pickedWire === wire.id}
                onPick={onPickWire}
              />
            ),
          )}
        </svg>
        {board.chips.map((chip) => (
          <ChipView
            key={chip.id}
            chip={chip}
            selected={selected?.id === chip.id}
            onSelect={onSelect}
            onOpen={onOpen}
            ran={ran === null ? undefined : (ran.get(chip.id) ?? null)}
            current={current === chip.id}
            stepping={stepping}
            marks={marks?.get(chip.id) ?? []}
          />
        ))}
      </div>
    </div>
  );
}

/** Wires sharing a stretch (a squared split): the lit or picked ones drawn last, so they show. */
function onTop(wires: Wire[], raised: (wire: Wire) => boolean): Wire[] {
  return [...wires.filter((wire) => !raised(wire)), ...wires.filter(raised)];
}

/** The board's grid follows the zoom: a line every 20 units, a stronger one every 100. */
function grid(scale: number): string {
  const [major, minor] = [100 * scale, 20 * scale];

  return `${major}px ${major}px, ${major}px ${major}px, ${minor}px ${minor}px, ${minor}px ${minor}px`;
}

function WireView({
  wire,
  board,
  carried,
  picked,
  onPick,
}: {
  wire: Wire;
  board: Board;
  carried: Value | null | undefined;
  picked: boolean;
  onPick: (wire: Wire) => void;
}) {
  const carries = wire.carries.length > 0;
  const from = board.chips.find((c) => c.id === wire.from.chip);
  const to = board.chips.find((c) => c.id === wire.to.chip);
  // in a replay: the path the run took is lit, with what passed; the rest fades
  const replay = carried === undefined ? '' : carried === null ? 'off-path' : 'on-path';

  return (
    <g
      className={`wire rail-${wire.rail} ${carries ? '' : 'empty'} ${replay} ${picked ? 'picked' : ''}`}
      data-from={from?.title}
      data-to={to?.title}
      data-carries={wire.carries.join(', ')}
      data-carried={carried ? shown(carried) : undefined}
      style={{ ['--rail' as string]: railColor(wire.rail, wire.carries) }}
    >
      <path
        className="rail-line"
        d={wire.bend === undefined ? curve(wire.from.at, wire.to.at) : squared(wire.from.at, wire.bend, wire.to.at)}
      />
      {wire.label && carried === undefined && (
        <Picks what={`what this rail carries: ${wire.carries.join(' | ')}`} onPick={() => onPick(wire)}>
          <LabelView label={wire.label} />
        </Picks>
      )}
      {carried && (
        <Picks what="what passed here" onPick={() => onPick(wire)}>
          <ValueBubble
            value={carried}
            from={wire.bend === undefined ? wire.from.at : { x: wire.bend, y: wire.to.at.y }}
            to={wire.to.at}
            rail={wire.rail}
          />
        </Picks>
      )}
    </g>
  );
}

/** Something on a rail that opens it in the panel when clicked (a click, not the start of a drag). */
function Picks({ what, onPick, children }: { what: string; onPick: () => void; children: ReactNode }) {
  return (
    <g
      className="picks"
      role="button"
      aria-label={`Show ${what}`}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.stopPropagation();
        onPick();
      }}
    >
      {children}
    </g>
  );
}

/**
 * What passed along a rail segment in a run, on it: the value when it fits the segment, else its
 * type (the class), else as much as fits; all of it on hover, and in the panel.
 */
function ValueBubble({ value, from, to, rail }: { value: Value; from: Point; to: Point; rail: Rail }) {
  const text = shown(value);
  const room = Math.max(4, Math.floor((Math.abs(to.x - from.x) - 30) / 6.3));
  const type = value.type.replace(/^BrokenPipe: /, '⚡ ');
  const short = text.length <= room ? text : type.length <= room ? type : `${type.slice(0, room - 1)}…`;
  const width = short.length * 6.3 + 14;
  const wrong = rail === 'error' || value.error === true || value.broken === true;
  const x = (from.x + to.x) / 2 - width / 2;
  const y = (from.y + to.y) / 2 - 9;

  return (
    <g className={`value-bubble ${wrong ? 'went-wrong' : ''}`} transform={`translate(${x} ${y})`}>
      <title>{text}</title>
      <rect width={width} height={18} rx={9} />
      <text x={7} y={12.5}>
        {short}
      </text>
    </g>
  );
}

function LabelView({ label }: { label: Label }) {
  return (
    <text className={`rail-label rail-${label.rail}`} x={label.at.x} y={label.at.y} textAnchor={label.anchor}>
      {label.full !== undefined && <title>{label.full}</title>}
      {label.lines.map((line, index) => (
        <tspan
          key={index}
          x={label.at.x}
          dy={index === 0 ? 0 : 13}
          className={line.includes(BROKEN) ? 'broken' : undefined}
        >
          {line}
        </tspan>
      ))}
    </text>
  );
}

function ChipView({
  chip,
  selected,
  onSelect,
  onOpen,
  ran,
  current,
  stepping,
  marks,
}: {
  chip: Chip;
  marks: string[];
  selected: boolean;
  onSelect: (chip: Chip) => void;
  onOpen: (chip: Chip) => void;
  /** in a replay: what it did, or null when it did not run; undefined: no replay */
  ran: ChipRun | null | undefined;
  current: boolean;
  stepping: boolean;
}) {
  const classes = [
    'chip',
    `kind-${chip.kind}`,
    selected ? 'selected' : '',
    chip.inside ? 'opens' : '',
    ran === null ? 'idle' : '',
    ran ? 'ran' : '',
    current ? 'current' : '',
    marks.length > 0 ? 'marked' : '',
  ];
  const end = chip.kind === 'input' || chip.kind === 'output';
  const said =
    end || ran === undefined
      ? ''
      : ran === null
        ? stepping
          ? 'not yet'
          : 'not run'
        : ran.last === undefined
          ? 'running'
          : tag(ran);
  const status = said.startsWith('✓')
    ? 'went-well'
    : said === 'not run' || said === 'not yet'
      ? 'not-run'
      : said === 'running'
        ? 'running'
        : 'went-wrong';

  return (
    <div
      className={classes.filter(Boolean).join(' ')}
      data-chip={chip.title}
      style={{ left: chip.x, top: chip.y, width: chip.width, height: chip.height }}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={() => onSelect(chip)}
      onDoubleClick={() => onOpen(chip)}
      title={chip.inside ? 'Double-click to step inside' : undefined}
    >
      <div className="chip-head">
        {marks.length > 0 && (
          <em className="chip-mark" title={marks.join('\n')} data-marks={marks.join('\n')}>
            ⚠ {marks.length}
          </em>
        )}
        {said !== '' && (
          <em className={`run-tag ${status}`} data-badge={said}>
            {said}
          </em>
        )}
        <b>{chip.title}</b>
        <span>
          {chip.subtitle}
          {chip.facts.yields !== undefined && chip.facts.yields.length > 0 && (
            <em className="effects-mark" title={`Yields ${chip.facts.yields.join(', ')}`}>
              {' '}
              ⇄ asks
            </em>
          )}
          {chip.facts.answers !== undefined && (
            <em className="effects-mark" title={`Answers its questions with ${chip.facts.answers}`}>
              {' '}
              ⇄ answers
            </em>
          )}
          {chip.inside && <em className="opens-mark"> ⤵ opens</em>}
        </span>
      </div>
      <svg className="chip-rails" width={chip.width} height={chip.height}>
        {chip.lines.map((line, index) => (
          <LineView key={index} line={line} chip={chip} />
        ))}
        {chip.hub && <circle className="hub" cx={chip.hub.x} cy={chip.hub.y} r={4} />}
        {chip.labels.map((label, index) => (
          <LabelView key={index} label={label} />
        ))}
        {chip.pins.map((pin, index) => (
          <PinView key={index} pin={pin} />
        ))}
      </svg>
    </div>
  );
}

function LineView({ line, chip }: { line: Line; chip: Chip }) {
  // a value line takes the color of what the chip gives, or of what it takes
  const pin =
    chip.pins.find((p) => p.rail === line.rail && p.side === 'out' && p.carries.length > 0) ??
    chip.pins.find((p) => p.rail === line.rail);

  return (
    <path
      className={`rail-line rail-${line.rail} ${line.carries ? '' : 'empty'}`}
      d={curve(line.from, line.to)}
      style={{ ['--rail' as string]: railColor(line.rail, pin?.carries ?? []) }}
    />
  );
}

function PinView({ pin }: { pin: Pin }) {
  const color = railColor(pin.rail, pin.carries);
  const filled = pin.carries.length > 0;
  const { x, y } = pin.at;
  const title = <title>{pin.carries.join(' | ') || 'nothing'}</title>;

  return pin.rail === 'error' ? (
    <rect
      className={`pin ${filled ? 'wired' : ''}`}
      x={x - 5}
      y={y - 5}
      width={10}
      height={10}
      transform={`rotate(45 ${x} ${y})`}
      style={{ ['--pin' as string]: color }}
    >
      {title}
    </rect>
  ) : (
    <circle className={`pin ${filled ? 'wired' : ''}`} cx={x} cy={y} r={6} style={{ ['--pin' as string]: color }}>
      {title}
    </circle>
  );
}
