/**
 * Hand-drawn outlines for rounded rectangles, and hand-drawn lines, as SVG path data.
 *
 * Both edges of a line get broad lumps plus small scallops, from seeded noise so a shape comes
 * out the same on every render. This is plain geometry rather than an SVG filter, because
 * Firefox and Chrome apply displacement filters with noticeably different strength.
 */

interface Options {
  width: number;
  height: number;
  radius: number;
  strokeWidth: number;
  seed: number;
}

type Point = [x: number, y: number];
type Segment = { length: number; at: (t: number) => [x: number, y: number, nx: number, ny: number] };

/** Returns an `outer` shape to fill with the outline colour, and an `inner` one for the fill */
export function wobblyOutline({ width, height, radius, strokeWidth, seed }: Options) {
  const segments = roundedRect(width, height, Math.min(radius, width / 2, height / 2));
  const length = segments.reduce((sum, segment) => sum + segment.length, 0);
  const offsets = edgeOffsets(length, strokeWidth, seed, { lumps: 2.5, scallops: 1.2 });

  const outer: Point[] = [];
  const inner: Point[] = [];
  const steps = Math.ceil(length / 3);

  for (let i = 0; i < steps; i++) {
    const u = i / steps;
    const [x, y, nx, ny] = pointAt(segments, u * length);
    const [out, into] = offsets(u);

    outer.push([x + nx * out, y + ny * out]);
    inner.push([x + nx * into, y + ny * into]);
  }

  return { outer: toPath(outer), inner: toPath(inner) };
}

/**
 * A hand-drawn line with round ends, as a shape to fill. `points` is its centreline, which
 * should be dense (a few units apart), like the output of `cubic` and `polyline` below.
 */
export function wobblyLine(points: Point[], strokeWidth: number, seed: number) {
  const distances = [0];
  for (let i = 1; i < points.length; i++) {
    distances.push(distances[i - 1] + Math.hypot(...sub(points[i], points[i - 1])));
  }
  const length = distances[distances.length - 1];
  const offsets = edgeOffsets(length, strokeWidth, seed, {
    lumps: strokeWidth * 0.2,
    scallops: strokeWidth * 0.12,
  });

  const left: Point[] = [];
  const right: Point[] = [];
  const caps: { at: Point; tangent: Point; radius: number }[] = [];

  points.forEach((point, i) => {
    const next = points[Math.min(i + 1, points.length - 1)];
    const previous = points[Math.max(i - 1, 0)];
    const [tx, ty] = normalize(sub(next, previous));
    const [l, r] = offsets(distances[i] / length);
    left.push([point[0] - ty * l, point[1] + tx * l]);
    right.push([point[0] - ty * r, point[1] + tx * r]);

    if (i === 0 || i === points.length - 1) {
      const [cx, cy] = [point[0] - ty * ((l + r) / 2), point[1] + tx * ((l + r) / 2)];
      caps.push({ at: [cx, cy], tangent: [tx, ty], radius: (l - r) / 2 });
    }
  });

  // Half circles join the two edges at each end
  const cap = ({ at, tangent: [tx, ty], radius }: (typeof caps)[number], direction: 1 | -1) =>
    Array.from({ length: 7 }, (_, k): Point => {
      const angle = (Math.PI * (k + 1)) / 8;
      const along = Math.sin(angle) * radius * direction;
      const across = Math.cos(angle) * radius * direction;
      return [at[0] + tx * along - ty * across, at[1] + ty * along + tx * across];
    });

  return toPath([...left, ...cap(caps[1], 1), ...right.reverse(), ...cap(caps[0], -1)]);
}

/** Dense points along a cubic Bézier curve */
export function cubic(p0: Point, p1: Point, p2: Point, p3: Point): Point[] {
  // The control polygon is always at least as long as the curve, so this is dense enough
  const hull = Math.hypot(...sub(p1, p0)) + Math.hypot(...sub(p2, p1)) + Math.hypot(...sub(p3, p2));
  const steps = Math.ceil(hull / 3);

  return Array.from({ length: steps + 1 }, (_, i): Point => {
    const t = i / steps;
    const s = 1 - t;
    const [a, b, c, d] = [s * s * s, 3 * s * s * t, 3 * s * t * t, t * t * t];
    return [
      a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0],
      a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1],
    ];
  });
}

/** Dense points along straight lines through each of `corners` */
export function polyline(...corners: Point[]): Point[] {
  const points: Point[] = [corners[0]];
  for (let i = 1; i < corners.length; i++) {
    const [from, to] = [corners[i - 1], corners[i]];
    const steps = Math.ceil(Math.hypot(...sub(to, from)) / 3);
    for (let k = 1; k <= steps; k++) {
      points.push([from[0] + ((to[0] - from[0]) * k) / steps, from[1] + ((to[1] - from[1]) * k) / steps]);
    }
  }
  return points;
}

/**
 * A `width` × `height` strip with a hand-drawn top edge and a flat bottom, for blending the top
 * of a coloured block into the page. The edge wanders across the strip's full height.
 */
export function wobblyEdge(width: number, height: number, seed: number) {
  const rand = random(seed);
  const lumps = loopNoise(Math.round(width / 140), rand);
  const scallops = loopNoise(Math.round(width / 10), rand);
  const steps = Math.ceil(width / 3);

  const edge = Array.from({ length: steps + 1 }, (_, i): Point => {
    const u = i / steps;
    return [u * width, (height / 2) * (1 + lumps(u) * 0.7 + scallops(u) * 0.2)];
  });

  return toPath([...edge, [width, height], [0, height]]);
}

/**
 * How far each edge of a line sits from its centreline, `u` of the way along it: both edges
 * shift together with the lumps, the gap between them varies a little, and each edge gets its
 * own scallops.
 */
function edgeOffsets(
  length: number,
  strokeWidth: number,
  seed: number,
  amount: { lumps: number; scallops: number },
) {
  const rand = random(seed);
  const lumps = loopNoise(Math.round(length / 140), rand);
  const thickness = loopNoise(Math.round(length / 60), rand);
  const outerScallops = loopNoise(Math.round(length / 10), rand);
  const innerScallops = loopNoise(Math.round(length / 10), rand);

  return (u: number): [outer: number, inner: number] => {
    const shift = lumps(u) * amount.lumps;
    const half = (strokeWidth / 2) * (1 + thickness(u) * 0.15);
    return [
      shift + half + outerScallops(u) * amount.scallops,
      shift - half + innerScallops(u) * amount.scallops,
    ];
  };
}

function sub(a: Point, b: Point): Point {
  return [a[0] - b[0], a[1] - b[1]];
}

function normalize([x, y]: Point): Point {
  const length = Math.hypot(x, y) || 1;
  return [x / length, y / length];
}

/** Clockwise from the top-left, each segment giving points with their outward normals */
function roundedRect(w: number, h: number, r: number): Segment[] {
  const { PI } = Math;
  return [
    line(r, 0, w - r, 0, 0, -1),
    arc(w - r, r, r, -PI / 2),
    line(w, r, w, h - r, 1, 0),
    arc(w - r, h - r, r, 0),
    line(w - r, h, r, h, 0, 1),
    arc(r, h - r, r, PI / 2),
    line(0, h - r, 0, r, -1, 0),
    arc(r, r, r, PI),
  ];
}

function line(x1: number, y1: number, x2: number, y2: number, nx: number, ny: number): Segment {
  return {
    length: Math.hypot(x2 - x1, y2 - y1),
    at: (t) => [x1 + (x2 - x1) * t, y1 + (y2 - y1) * t, nx, ny],
  };
}

function arc(cx: number, cy: number, r: number, start: number): Segment {
  return {
    length: (r * Math.PI) / 2,
    at: (t) => {
      const angle = start + (t * Math.PI) / 2;
      const nx = Math.cos(angle);
      const ny = Math.sin(angle);
      return [cx + nx * r, cy + ny * r, nx, ny];
    },
  };
}

function pointAt(segments: Segment[], distance: number) {
  for (const segment of segments) {
    if (segment.length > 0 && distance <= segment.length) {
      return segment.at(distance / segment.length);
    }
    distance -= segment.length;
  }
  return segments[segments.length - 1].at(1);
}

/** Smooth noise in [-1, 1] that wraps around, so the outline's start and end meet seamlessly */
function loopNoise(cells: number, rand: () => number) {
  const count = Math.max(3, cells);
  const values = Array.from({ length: count }, () => rand() * 2 - 1);

  return (u: number) => {
    const x = u * count;
    const i = Math.floor(x);
    const f = x - i;
    const a = values[i % count];
    const b = values[(i + 1) % count];
    return a + (b - a) * f * f * (3 - 2 * f);
  };
}

/** mulberry32: a small seeded PRNG */
function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function toPath(points: Point[]) {
  return `M${points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join("L")}Z`;
}
