// A chasing bot's route (common.ts, planRoute): round a wall, over a gap, up a step.
import { describe, expect, it } from "vitest";
import { planRoute } from "../behavior_pack/scripts/minigames/common.ts";

/** A world of `solid(x, y, z)` blocks: stone where true, air elsewhere. */
function world(solid: (x: number, y: number, z: number) => boolean) {
  return { getBlock: (at: { x: number; y: number; z: number }) => ({ typeId: solid(Math.floor(at.x), Math.floor(at.y), Math.floor(at.z)) ? "minecraft:stone" : "minecraft:air" }) } as never;
}
const floor = (x: number, y: number, z: number) => y === 0 && x >= 0 && x < 30 && z >= 0 && z < 30;
const from = { x: 2.5, y: 1, z: 15.5 };

describe("planRoute", () => {
  it("goes round a wall two blocks high", () => {
    const dim = world((x, y, z) => floor(x, y, z) || (x === 10 && y >= 1 && y <= 2 && z >= 9 && z <= 21));
    const stops = planRoute(dim, from, { x: 18.5, y: 1, z: 15.5 });
    expect(stops.length).toBeGreaterThan(10);
    expect(stops.some((s) => s.z < 9 || s.z > 21)).toBe(true);
    expect(stops.at(-1)!.x).toBeGreaterThan(17);
  });

  it("jumps a gap when there's no way round", () => {
    const dim = world((x, y, z) => floor(x, y, z) && x !== 10 && x !== 11);
    const stops = planRoute(dim, from, { x: 18.5, y: 1, z: 15.5 });
    expect(stops.some((s) => s.jump)).toBe(true);
    expect(stops.at(-1)!.x).toBeGreaterThan(17);
  });

  it("goes as near as it can when the goal is walled in", () => {
    const dim = world((x, y, z) => floor(x, y, z) || (x === 10 && y >= 1 && y <= 2));
    const stops = planRoute(dim, from, { x: 18.5, y: 1, z: 15.5 });
    expect(stops.at(-1)!.x).toBeLessThan(10);
  });
});
