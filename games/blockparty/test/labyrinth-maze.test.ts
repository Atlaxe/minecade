// Labyrinth's maze generator (behavior_pack/scripts/minigames/labyrinth-maze.ts): a 56 x 36 footprint
// of 2 wide corridors and 1 thick walls, every cell reachable, loops once shortcuts are knocked out.
import { describe, expect, it } from "vitest";
import { cellCenter, cellIndex, cellOf, generateMaze, guessStep, layoutFor, neighbors, pickPortals, route, solidAt } from "../behavior_pack/scripts/minigames/labyrinth-maze.ts";

const seeded = (seed: number) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);

describe("Labyrinth maze", () => {
  const layout = layoutFor(60, 40)!;

  it("lets a guessing runner find the exit, each by its own course", () => {
    const maze = generateMaze(layout.cols, layout.rows, seeded(3), 0.12);
    const goal: [number, number] = [layout.cols - 1, layout.rows - 1];
    const courses = [7, 8, 9].map((seed) => {
      const random = seeded(seed);
      const visits = new Map<number, number>();
      let at: [number, number] = [0, 0];
      const course: string[] = [];
      for (let step = 0; step < 5000 && !(at[0] === goal[0] && at[1] === goal[1]); step++) {
        const index = cellIndex(maze, at[0], at[1]);
        visits.set(index, (visits.get(index) ?? 0) + 1);
        const next = guessStep(maze, at, goal, visits, random);
        expect(neighbors(maze, at[0], at[1])).toContainEqual(next);
        at = next;
        course.push(at.join(","));
      }
      expect(at).toEqual(goal);
      return course.join(" ");
    });
    expect(new Set(courses).size).toBe(3);
  });

  it("fits 56 x 36 either way around and nothing smaller", () => {
    expect([layout.fw, layout.fd]).toEqual([56, 36]);
    const turned = layoutFor(36, 56)!;
    expect([turned.fw, turned.fd, turned.cols, turned.rows]).toEqual([36, 56, 11, 18]);
    expect(layoutFor(55, 36)).toBeUndefined();
    expect(layoutFor(40, 40)).toBeUndefined();
  });

  it("connects the start to the exit and every cell to the start", () => {
    for (let seed = 1; seed <= 20; seed++) {
      const maze = generateMaze(layout.cols, layout.rows, seeded(seed), 0.12);
      const path = route(maze, [0, 0], [layout.cols - 1, layout.rows - 1], () => 1);
      expect(path.length).toBeGreaterThan(0);
      const seen = new Set<number>([0]);
      const todo: [number, number][] = [[0, 0]];
      while (todo.length) for (const [c, r] of neighbors(maze, ...todo.pop()!)) if (!seen.has(r * maze.cols + c)) (seen.add(r * maze.cols + c), todo.push([c, r]));
      expect(seen.size).toBe(maze.cols * maze.rows);
    }
  });

  it("has 2 wide corridors, a solid border, and walls only 1 thick", () => {
    const maze = generateMaze(layout.cols, layout.rows, seeded(7), 0.12);
    for (let x = 0; x < layout.fw; x++) for (const z of [0, layout.fd - 1]) expect(solidAt(layout, maze, x, z)).toBe(true);
    for (let z = 0; z < layout.fd; z++) for (const x of [0, layout.fw - 1]) expect(solidAt(layout, maze, x, z)).toBe(true);
    for (let c = 0; c < maze.cols; c++) {
      for (let r = 0; r < maze.rows; r++) {
        const [cx, cz] = cellCenter(layout, c, r);
        for (const [dx, dz] of [[-1, -1], [0, -1], [-1, 0], [0, 0]]) expect(solidAt(layout, maze, cx + dx, cz + dz)).toBe(false);
        expect(cellOf(layout, cx, cz)).toEqual([c, r]);
        // An opening to a neighbor is 2 blocks wide.
        for (const [nc, nr] of neighbors(maze, c, r)) {
          const wx = nc > c ? cx + 1 : nc < c ? cx - 2 : cx;
          const wz = nr > r ? cz + 1 : nr < r ? cz - 2 : cz;
          expect(solidAt(layout, maze, wx, wz) || solidAt(layout, maze, wx + (nc === c ? -1 : 0), wz + (nr === r ? -1 : 0))).toBe(false);
        }
      }
    }
  });

  it("has loops only with shortcuts, and different routes then", () => {
    const edges = (shortcuts: number) => {
      const maze = generateMaze(layout.cols, layout.rows, seeded(3), shortcuts);
      let count = 0;
      for (let c = 0; c < maze.cols; c++) for (let r = 0; r < maze.rows; r++) count += neighbors(maze, c, r).length;
      return { maze, count: count / 2 };
    };
    expect(edges(0).count).toBe(layout.cols * layout.rows - 1);
    expect(edges(0.12).count).toBeGreaterThan(layout.cols * layout.rows - 1);
  });

  it("puts the portals in the two end parts, off the first and last rows", () => {
    for (let seed = 1; seed <= 30; seed++) {
      const maze = generateMaze(layout.cols, layout.rows, seeded(seed), 0.1);
      const [a, b] = pickPortals(maze, seeded(seed + 99));
      expect(a[0]).toBeLessThan(maze.cols / 2);
      expect(b[0]).toBeGreaterThan(maze.cols / 2);
      for (const cell of [a, b]) expect(cell[1]).toBeGreaterThan(0), expect(cell[1]).toBeLessThan(maze.rows - 1);
    }
  });
});
