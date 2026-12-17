// Labyrinth's maze, as plain data (no game calls, so a test can run it): a grid of cells, each a 2 x 2
// block corridor, 1 block of wall between them, so the maze is built from a 3 block pitch. 18 x 11
// cells take 55 x 34 blocks; the footprint is 56 x 36 (the leftover block or two is more border wall),
// turned a quarter when the Maze area is taller than wide. After a perfect maze (one way between any
// two cells), a share of the walls still standing are knocked out, so there are loops and shortcuts.

/** The footprint, long side and short side, in blocks. */
export const MAZE_LONG = 56;
export const MAZE_SHORT = 36;
/** Cells along the long side and the short side. */
const CELLS_LONG = 18;
const CELLS_SHORT = 11;

export interface Layout {
  cols: number;
  rows: number;
  /** The footprint, in blocks. */
  fw: number;
  fd: number;
  /** Where the maze itself starts in the footprint (the leftover is border wall). */
  ox: number;
  oz: number;
  /** Where the footprint starts in the Maze area. */
  x0: number;
  z0: number;
}

/** The footprint laid in an area `w` x `d` blocks (centered), or undefined when it doesn't fit either way around. */
export function layoutFor(w: number, d: number): Layout | undefined {
  const turned = !(w >= MAZE_LONG && d >= MAZE_SHORT);
  if (turned && !(w >= MAZE_SHORT && d >= MAZE_LONG)) return undefined;
  const fw = turned ? MAZE_SHORT : MAZE_LONG;
  const fd = turned ? MAZE_LONG : MAZE_SHORT;
  const cols = turned ? CELLS_SHORT : CELLS_LONG;
  const rows = turned ? CELLS_LONG : CELLS_SHORT;
  return { cols, rows, fw, fd, ox: (fw - (3 * cols + 1)) >> 1, oz: (fd - (3 * rows + 1)) >> 1, x0: (w - fw) >> 1, z0: (d - fd) >> 1 };
}

/** The maze: for each cell, a bit for a way east (1) and one for a way south (2). */
export interface Maze {
  cols: number;
  rows: number;
  links: Uint8Array;
}

const EAST = 1;
const SOUTH = 2;

export const cellIndex = (maze: Pick<Maze, "cols">, c: number, r: number): number => r * maze.cols + c;

/** The cells next to one with a way through (not counting portals). */
export function neighbors(maze: Maze, c: number, r: number): [number, number][] {
  const out: [number, number][] = [];
  if (c + 1 < maze.cols && maze.links[cellIndex(maze, c, r)] & EAST) out.push([c + 1, r]);
  if (c > 0 && maze.links[cellIndex(maze, c - 1, r)] & EAST) out.push([c - 1, r]);
  if (r + 1 < maze.rows && maze.links[cellIndex(maze, c, r)] & SOUTH) out.push([c, r + 1]);
  if (r > 0 && maze.links[cellIndex(maze, c, r - 1)] & SOUTH) out.push([c, r - 1]);
  return out;
}

export function shuffle<T>(list: readonly T[], random: () => number): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** A random maze: a perfect one, then `shortcuts` (0 to 1) of the walls left between cells knocked out. */
export function generateMaze(cols: number, rows: number, random: () => number, shortcuts: number): Maze {
  const maze: Maze = { cols, rows, links: new Uint8Array(cols * rows) };
  const seen = new Uint8Array(cols * rows);
  const open = (c: number, r: number, nc: number, nr: number) => {
    if (nc > c) maze.links[cellIndex(maze, c, r)] |= EAST;
    else if (nc < c) maze.links[cellIndex(maze, nc, nr)] |= EAST;
    else if (nr > r) maze.links[cellIndex(maze, c, r)] |= SOUTH;
    else maze.links[cellIndex(maze, nc, nr)] |= SOUTH;
  };
  const stack: [number, number][] = [[0, 0]];
  seen[0] = 1;
  while (stack.length > 0) {
    const [c, r] = stack[stack.length - 1];
    const next = shuffle(
      [
        [c + 1, r],
        [c - 1, r],
        [c, r + 1],
        [c, r - 1],
      ] as [number, number][],
      random,
    ).find(([nc, nr]) => nc >= 0 && nr >= 0 && nc < cols && nr < rows && !seen[cellIndex(maze, nc, nr)]);
    if (!next) {
      stack.pop();
      continue;
    }
    seen[cellIndex(maze, next[0], next[1])] = 1;
    open(c, r, next[0], next[1]);
    stack.push(next);
  }
  const walls: [number, number, number, number][] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (c + 1 < cols && !(maze.links[cellIndex(maze, c, r)] & EAST)) walls.push([c, r, c + 1, r]);
      if (r + 1 < rows && !(maze.links[cellIndex(maze, c, r)] & SOUTH)) walls.push([c, r, c, r + 1]);
    }
  }
  const knock = Math.round(walls.length * Math.max(0, Math.min(1, shortcuts)));
  for (const [c, r, nc, nr] of shuffle(walls, random).slice(0, knock)) open(c, r, nc, nr);
  return maze;
}

/** Whether a block of the footprint (counted from its corner) is wall. */
export function solidAt(layout: Layout, maze: Maze, x: number, z: number): boolean {
  const lx = x - layout.ox;
  const lz = z - layout.oz;
  if (lx < 0 || lz < 0 || lx > 3 * maze.cols || lz > 3 * maze.rows) return true;
  const rx = lx % 3;
  const rz = lz % 3;
  if (rx !== 0 && rz !== 0) return false;
  if (rx === 0 && rz === 0) return true;
  if (rx === 0) {
    const k = lx / 3;
    if (k === 0 || k === maze.cols) return true;
    return !(maze.links[cellIndex(maze, k - 1, Math.floor(lz / 3))] & EAST);
  }
  const k = lz / 3;
  if (k === 0 || k === maze.rows) return true;
  return !(maze.links[cellIndex(maze, Math.floor(lx / 3), k - 1)] & SOUTH);
}

/** A cell's middle, in the footprint's own coordinates (the line between its two blocks each way). */
export function cellCenter(layout: Layout, c: number, r: number): [number, number] {
  return [layout.ox + 3 * c + 2, layout.oz + 3 * r + 2];
}

/** The cell a footprint spot is in (the wall block after a cell counts to it), clamped to the grid. */
export function cellOf(layout: Layout, x: number, z: number): [number, number] {
  const c = Math.floor((x - layout.ox - 1) / 3);
  const r = Math.floor((z - layout.oz - 1) / 3);
  return [Math.max(0, Math.min(layout.cols - 1, c)), Math.max(0, Math.min(layout.rows - 1, r))];
}

/** Whether a straight line between two footprint spots crosses no wall. */
export function clearLine(layout: Layout, maze: Maze, a: [number, number], b: [number, number]): boolean {
  const gap = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const steps = Math.ceil(gap / 0.4);
  for (let i = 0; i <= steps; i++) {
    const t = steps === 0 ? 0 : i / steps;
    if (solidAt(layout, maze, Math.floor(a[0] + (b[0] - a[0]) * t), Math.floor(a[1] + (b[1] - a[1]) * t))) return false;
  }
  return true;
}

/**
 * Two cells for the portal rooms, one in each end part of the maze (not the first or last cell, not
 * the middle one the hunter starts in), in different rows' reach.
 */
export function pickPortals(maze: Maze, random: () => number): [[number, number], [number, number]] {
  const part = Math.max(2, Math.floor(maze.cols / 3));
  const spot = (from: number): [number, number] => [from + Math.floor(random() * part), 1 + Math.floor(random() * (maze.rows - 2))];
  return [spot(1), spot(maze.cols - 1 - part)];
}

/**
 * The cheapest way between two cells as a list of cells, the first being `from`: [] when there is
 * none. Each step costs `cost(from, to)` (a bot's own taste for a route: random per edge makes
 * different bots take different ways); a portal pair is a step too, at `portalCost`.
 */
export function route(maze: Maze, from: [number, number], to: [number, number], cost: (a: number, b: number) => number, portals?: [[number, number], [number, number]], portalCost = 3): [number, number][] {
  const n = maze.cols * maze.rows;
  const start = cellIndex(maze, from[0], from[1]);
  const goal = cellIndex(maze, to[0], to[1]);
  const dist = new Float64Array(n).fill(Infinity);
  const came = new Int32Array(n).fill(-1);
  const done = new Uint8Array(n);
  dist[start] = 0;
  const portalA = portals ? cellIndex(maze, portals[0][0], portals[0][1]) : -1;
  const portalB = portals ? cellIndex(maze, portals[1][0], portals[1][1]) : -1;
  for (;;) {
    let at = -1;
    for (let i = 0; i < n; i++) if (!done[i] && dist[i] < Infinity && (at < 0 || dist[i] < dist[at])) at = i;
    if (at < 0 || at === goal) break;
    done[at] = 1;
    const next = neighbors(maze, at % maze.cols, Math.floor(at / maze.cols)).map(([c, r]) => [cellIndex(maze, c, r), cost(at, cellIndex(maze, c, r))] as const);
    if (at === portalA) next.push([portalB, portalCost]);
    else if (at === portalB) next.push([portalA, portalCost]);
    for (const [to2, weight] of next) {
      if (dist[at] + weight < dist[to2]) {
        dist[to2] = dist[at] + weight;
        came[to2] = at;
      }
    }
  }
  if (came[goal] < 0 && start !== goal) return [];
  const path: [number, number][] = [];
  for (let at = goal; ; at = came[at]) {
    path.push([at % maze.cols, Math.floor(at / maze.cols)]);
    if (at === start) break;
  }
  return path.reverse();
}

/** The odds a guessing runner takes the way nearest the exit's direction (else any of the least tried, at random). */
const GUESS_TOWARD = 0.6;

/**
 * A runner who doesn't know the maze (the user, 2026-12-17: bots must guess the way): its next cell
 * from `at`, with `visits` the times it has been in each cell (cellIndex). The ways it has tried least
 * come first, so it explores and backs out of dead ends; among those it leans toward `goal`, at
 * random, so no two runners take the same course. A way into `goal` is always taken.
 */
export function guessStep(maze: Maze, at: [number, number], goal: [number, number], visits: ReadonlyMap<number, number>, random: () => number): [number, number] {
  const ways = neighbors(maze, at[0], at[1]);
  const into = ways.find(([c, r]) => c === goal[0] && r === goal[1]);
  if (into) return into;
  if (ways.length === 0) return at;
  const tried = (cell: [number, number]) => visits.get(cellIndex(maze, cell[0], cell[1])) ?? 0;
  const least = Math.min(...ways.map(tried));
  const fresh = shuffle(ways.filter((cell) => tried(cell) === least), random);
  if (random() >= GUESS_TOWARD) return fresh[0];
  const gap = ([c, r]: [number, number]) => Math.hypot(goal[0] - c, goal[1] - r);
  return fresh.reduce((best, cell) => (gap(cell) < gap(best) ? cell : best));
}

/** A hunter bot's next place to head for when it has seen no one: a recent sighting, a portal now and then, or a random junction. */
export function wanderGoal(maze: Maze, random: () => number, lastSeen: [number, number] | undefined, portals: [[number, number], [number, number]], from: [number, number]): [number, number] {
  if (lastSeen) return lastSeen;
  if (random() < 0.15) return portals[random() < 0.5 ? 0 : 1];
  const junctions: [number, number][] = [];
  for (let r = 0; r < maze.rows; r++) for (let c = 0; c < maze.cols; c++) if ((c !== from[0] || r !== from[1]) && neighbors(maze, c, r).length >= 3) junctions.push([c, r]);
  return junctions[Math.floor(random() * junctions.length)] ?? [Math.floor(random() * maze.cols), Math.floor(random() * maze.rows)];
}
