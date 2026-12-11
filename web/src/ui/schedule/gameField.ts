// Game mode field: a fixed 15x9 tile map. Stops become flags on path tiles in visiting order.
export type Tile = readonly [number, number];

export const FIELD = [
  "TTTTTTTTTTTTTTT",
  "TgfggttggTggfgT",
  "TPPPPPPPPPPPPPT",
  "TPhhgPgwwwgPhhT",
  "TPhhgPgwwwgPhhT",
  "TPPPPPPPgPPPPPT",
  "TttgfgtPgPgfttT",
  "TggggggPPPggggT",
  "TTTTTTTTTTTTTTT",
] as const;

export const FIELD_W = FIELD[0].length;
export const FIELD_H = FIELD.length;

/** Tile letter; outside the field is forest. */
export const tileAt = (x: number, y: number): string => FIELD[y]?.[x] ?? "T";
export const walkable = (x: number, y: number) => tileAt(x, y) === "P" || tileAt(x, y) === "t";

// a loop around the field, spaced so flags don't touch
const MAIN: readonly Tile[] = [
  [1, 5], [1, 3], [2, 2], [4, 2], [6, 2], [8, 2], [10, 2], [12, 2],
  [11, 4], [13, 5], [11, 5], [9, 6], [7, 7], [5, 5], [3, 5],
];
const key = (t: Tile) => `${t[0]},${t[1]}`;
const EXTRA: readonly Tile[] = (() => {
  const used = new Set(MAIN.map(key));
  const out: Tile[] = [];
  for (let y = 0; y < FIELD_H; y++) for (let x = 0; x < FIELD_W; x++) {
    if (tileAt(x, y) === "P" && !used.has(key([x, y]))) out.push([x, y]);
  }
  return out;
})();

/** Flag tiles for n stops: spread along the loop; very long days fill the remaining path tiles. */
export function slotsFor(n: number): Tile[] {
  if (n <= 0) return [];
  // MAIN is a loop, so spread over its whole length; the last flag doesn't wrap back next to the first
  if (n <= MAIN.length) return Array.from({ length: n }, (_, i) => MAIN[Math.floor((i * MAIN.length) / n)]);
  const all = [...MAIN, ...EXTRA];
  return Array.from({ length: n }, (_, i) => all[i % all.length]);
}

/** Shortest walk from a to b over path tiles, excluding a. Empty when b is a or unreachable. */
export function route(a: Tile, b: Tile): Tile[] {
  const prev = new Map<string, Tile | null>([[key(a), null]]);
  const queue: Tile[] = [a];
  while (queue.length) {
    const p = queue.shift()!;
    if (p[0] === b[0] && p[1] === b[1]) break;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const n: Tile = [p[0] + dx, p[1] + dy];
      if (walkable(n[0], n[1]) && !prev.has(key(n))) { prev.set(key(n), p); queue.push(n); }
    }
  }
  if (!prev.has(key(b))) return [];
  const out: Tile[] = [];
  for (let p: Tile | null | undefined = b; p && key(p) !== key(a); p = prev.get(key(p))) out.unshift(p);
  return out;
}

/** A free path tile next to t, for the partner to stand on. */
export function besideOf(t: Tile): Tile {
  for (const [dx, dy] of [[-1, 0], [1, 0], [0, 1], [0, -1]] as const) {
    if (walkable(t[0] + dx, t[1] + dy)) return [t[0] + dx, t[1] + dy];
  }
  return t;
}
