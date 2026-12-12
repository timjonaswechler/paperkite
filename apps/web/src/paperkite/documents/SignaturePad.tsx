/*! ReUI Signature Pad, adapted from https://reui.io/r/signature-pad.json
MIT License

Copyright (c) 2025 Keenthemes Inc

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
*/
import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from "react";
import { useGT } from "gt-react";
import { randomUUID } from "../../lib/utils";

type SignaturePadPoint = [x: number, y: number, size: number];
export type SignaturePadStroke = { id: string; points: SignaturePadPoint[] };

const round = (value: number) => Math.round(value * 100) / 100;
const pair = (x: number, y: number) => `${round(x)} ${round(y)}`;

/* Past ~100 degrees the averaged tangent flips and the outline pinches, so a
   stroke is split there and each piece gets its own round caps. */
const CORNER_COS = -0.17;

function circlePath(x: number, y: number, r: number) {
  const radius = round(Math.max(r, 0.25));
  return `M${pair(x - radius, y)}a${radius} ${radius} 0 1 0 ${round(radius * 2)} 0a${radius} ${radius} 0 1 0 ${round(-radius * 2)} 0Z`;
}

/**
 * One filled outline: the left offset forward, a round cap, the right offset
 * back, a round cap. Every arc sweeps the same way as the outline itself, so
 * overlapping pieces and self-crossing loops add up under the default
 * `nonzero` fill instead of punching holes.
 */
function outlinePath(points: SignaturePadPoint[], from: number, to: number) {
  const [startX, startY, startSize] = points[from]!;
  if (from === to) return circlePath(startX, startY, startSize / 2);

  const left: [number, number][] = [];
  const right: [number, number][] = [];
  let nx = 0;
  let ny = 1;

  for (let i = from; i <= to; i++) {
    const [ax, ay] = points[Math.max(i - 1, from)]!;
    const [bx, by] = points[Math.min(i + 1, to)]!;
    const length = Math.hypot(bx - ax, by - ay);
    if (length > 1e-6) {
      nx = -(by - ay) / length;
      ny = (bx - ax) / length;
    }
    const [x, y, size] = points[i]!;
    const r = size / 2;
    left.push([x + nx * r, y + ny * r]);
    right.push([x - nx * r, y - ny * r]);
  }

  const last = left.length - 1;
  const endRadius = round(points[to]![2] / 2);
  const startRadius = round(startSize / 2);

  let d = `M${pair(...left[0]!)}`;
  for (let i = 1; i < last; i++) {
    const [x, y] = left[i]!;
    d += `Q${pair(x, y)} ${pair((x + left[i + 1]![0]) / 2, (y + left[i + 1]![1]) / 2)}`;
  }
  d += `L${pair(...left[last]!)}A${endRadius} ${endRadius} 0 0 0 ${pair(...right[last]!)}`;
  for (let i = last - 1; i > 0; i--) {
    const [x, y] = right[i]!;
    d += `Q${pair(x, y)} ${pair((x + right[i - 1]![0]) / 2, (y + right[i - 1]![1]) / 2)}`;
  }
  return `${d}L${pair(...right[0]!)}A${startRadius} ${startRadius} 0 0 0 ${pair(...left[0]!)}Z`;
}

function isCorner(a: SignaturePadPoint, b: SignaturePadPoint, c: SignaturePadPoint) {
  const ux = b[0] - a[0];
  const uy = b[1] - a[1];
  const vx = c[0] - b[0];
  const vy = c[1] - b[1];
  const lengths = Math.hypot(ux, uy) * Math.hypot(vx, vy);
  return lengths > 0 && (ux * vx + uy * vy) / lengths < CORNER_COS;
}

/** The SVG path data of one stroke's filled outline, shared by the pad and every export. */
function getSignaturePadStrokePath(points: SignaturePadPoint[]) {
  if (points.length === 0) return "";

  let d = "";
  let start = 0;
  for (let i = 1; i < points.length - 1; i++) {
    if (isCorner(points[i - 1]!, points[i]!, points[i + 1]!)) {
      d += outlinePath(points, start, i);
      start = i;
    }
  }
  return d + outlinePath(points, start, points.length - 1);
}

/** The ink's bounding box, stroke width included, or `null` when there is no ink. */
function getSignaturePadBounds(strokes: SignaturePadStroke[]) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const stroke of strokes) {
    for (const [x, y, size] of stroke.points) {
      const r = size / 2;
      minX = Math.min(minX, x - r);
      minY = Math.min(minY, y - r);
      maxX = Math.max(maxX, x + r);
      maxY = Math.max(maxY, y + r);
    }
  }

  if (minX === Infinity) return null;
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}
export function drawSignature(strokes: SignaturePadStroke[]) {
  const box = getSignaturePadBounds(strokes);
  if (!box || box.width < 6 || box.height < 3) return;
  const scale = Math.min(720 / (box.width + 4), 240 / (box.height + 4));
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil((box.width + 4) * scale);
  canvas.height = Math.ceil((box.height + 4) * scale);
  const ctx = canvas.getContext("2d")!;
  ctx.scale(scale, scale);
  ctx.translate(2 - box.x, 2 - box.y);
  for (const { points } of strokes) {
    const path = new Path2D(getSignaturePadStrokePath(points));
    // oxlint-disable-next-line unicorn/no-array-fill-with-reference-type -- CanvasRenderingContext2D.fill accepts a Path2D object.
    ctx.fill(path);
  }
  return canvas.toDataURL("image/png").split(",")[1];
}
type LiveStroke = {
  pointerId: number;
  pointerType: string;
  points: SignaturePadPoint[];
  left: number;
  top: number;
  scaleX: number;
  scaleY: number;
  time: number;
  velocity: number;
  size: number;
  /* The unsmoothed last position. Streamline trails the pointer, so without
     it a stroke lifted in motion ended short (12px on a fast 200px line). */
  rawX: number;
  rawY: number;
};

export function SignaturePadArea({
  strokes,
  onValueChange,
}: {
  strokes: SignaturePadStroke[];
  onValueChange: (next: SignaturePadStroke[]) => void;
}) {
  const gt = useGT();
  const liveRef = useRef<LiveStroke | null>(null);
  const pathRef = useRef<SVGPathElement>(null);
  const frameRef = useRef(0);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- release a pending browser paint if the dialog closes mid-stroke
  useEffect(() => () => cancelAnimationFrame(frameRef.current), []);

  const paint = () => {
    frameRef.current = 0;
    const live = liveRef.current;
    pathRef.current?.setAttribute("d", live ? getSignaturePadStrokePath(live.points) : "");
  };

  const schedulePaint = () => {
    if (!frameRef.current) frameRef.current = requestAnimationFrame(paint);
  };

  const addSample = (
    live: LiveStroke,
    clientX: number,
    clientY: number,
    pressure: number,
    time: number,
  ) => {
    const x = Math.max(0, Math.min(600, (clientX - live.left) * live.scaleX));
    const y = Math.max(0, Math.min(200, (clientY - live.top) * live.scaleY));
    live.rawX = x;
    live.rawY = y;

    const minWidth = 1.6,
      maxWidth = 4.2,
      smoothing = 0.45;
    const usePressure = live.pointerType === "pen";
    const pressed = minWidth + (maxWidth - minWidth) * Math.min(pressure, 1);
    const previous = live.points[live.points.length - 1];

    if (!previous) {
      /* A pen at rest is slow, so it starts near full width; at the midpoint
         a tap left a dot a third the weight of the line beside it. */
      live.size = usePressure ? pressed : minWidth + (maxWidth - minWidth) * 0.8;
      live.time = time;
      live.points.push([round(x), round(y), round(live.size)]);
      return;
    }

    /* Streamline: each point moves only part of the way toward the pointer. */
    const follow = 1 - smoothing * 0.85;
    const sx = previous[0] + (x - previous[0]) * follow;
    const sy = previous[1] + (y - previous[1]) * follow;
    const distance = Math.hypot(sx - previous[0], sy - previous[1]);
    if (distance < 0.75) return;

    const speed = distance / Math.max(time - live.time, 1);
    live.velocity = live.velocity * 0.3 + speed * 0.7;
    live.time = time;
    const target = usePressure ? pressed : Math.max(maxWidth / (live.velocity + 1), minWidth);
    live.size += (target - live.size) * 0.35;
    live.points.push([round(sx), round(sy), round(live.size)]);
  };

  /** `commit: false` discards: a pointercancel is the platform taking the pointer back, often a rejected palm. */
  const finish = (pointerId: number, commit = true) => {
    const live = liveRef.current;
    if (!live || live.pointerId !== pointerId) return;
    liveRef.current = null;
    cancelAnimationFrame(frameRef.current);
    frameRef.current = 0;
    /* Cleared in the same discrete event that commits the stroke, so React
       paints the committed path in this frame and the ink never blinks. */
    pathRef.current?.setAttribute("d", "");
    if (!commit) return;
    const last = live.points[live.points.length - 1];
    if (last && Math.hypot(live.rawX - last[0], live.rawY - last[1]) >= 0.5) {
      live.points.push([round(live.rawX), round(live.rawY), round(live.size)]);
    }

    onValueChange([...strokes, { id: randomUUID(), points: live.points }]);
  };
  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    const area = event.currentTarget;

    const pointerType = event.pointerType;
    if (!event.isPrimary || (pointerType === "mouse" && event.button !== 0)) return;
    /* A pen landing mid-stroke means the touch stroke was a resting palm. */
    const live = liveRef.current;
    if (live) {
      if (live.pointerType !== "touch" || pointerType !== "pen") return;
      liveRef.current = null;
    }
    area.setPointerCapture(event.pointerId);
    const rect = area.getBoundingClientRect();
    const next: LiveStroke = {
      pointerId: event.pointerId,
      pointerType,
      points: [],

      left: rect.left,
      top: rect.top,
      scaleX: 600 / rect.width,
      scaleY: 200 / rect.height,
      time: event.timeStamp,
      velocity: 0,
      size: 0,
      rawX: 0,
      rawY: 0,
    };
    liveRef.current = next;
    addSample(next, event.clientX, event.clientY, event.pressure, event.timeStamp);
    schedulePaint();
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const live = liveRef.current;
    if (!live || live.pointerId !== event.pointerId) return;
    /* A fast pen reports several samples per frame; the coalesced list keeps
       curves round instead of cutting across them. */
    const samples = event.nativeEvent.getCoalescedEvents?.() ?? [];
    for (const sample of samples.length ? samples : [event.nativeEvent]) {
      addSample(live, sample.clientX, sample.clientY, sample.pressure, sample.timeStamp);
    }
    schedulePaint();
  };

  return (
    <div
      role="group"
      aria-label={gt("Draw your signature")}
      className="relative aspect-[3/1] w-full cursor-crosshair touch-none overflow-hidden rounded-lg border bg-white select-none"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={(event) => finish(event.pointerId)}
      onLostPointerCapture={(event) => finish(event.pointerId, false)}
      onPointerCancel={(event) => finish(event.pointerId, false)}
      onContextMenu={(event) => event.preventDefault()}
    >
      <svg
        viewBox="0 0 600 200"
        className="pointer-events-none absolute inset-0 size-full fill-black"
        aria-hidden="true"
      >
        <path
          d="M24 153 H576"
          stroke="currentColor"
          className="text-muted-foreground/40"
          strokeDasharray="5 5"
        />
        {strokes.map((stroke) => (
          <path key={stroke.id} d={getSignaturePadStrokePath(stroke.points)} />
        ))}
        <path ref={pathRef} />
      </svg>
    </div>
  );
}
