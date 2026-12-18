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

  it("jumps from block to block along a diagonal line of stones", () => {
    const stone = (x: number, z: number) => [0, 1, 2, 3].some((i) => x === 2 + 3 * i && z === 12 + 3 * i);
    const dim = world((x, y, z) => y === 0 && stone(x, z));
    const stops = planRoute(dim, { x: 2.5, y: 1, z: 12.5 }, { x: 11.5, y: 1, z: 21.5 });
    expect(stops.filter((s) => s.jump).length).toBeGreaterThanOrEqual(3);
    expect(stops.at(-1)!.x).toBeGreaterThan(10);
  });

  it("jumps up onto pillars off the eight ways (Trap Master's parkour)", () => {
    // A floor, a pillar a block up, then one more block up 3 one way and 2 the other.
    const solid = (x: number, y: number, z: number) => (y === 0 && x >= 0 && x <= 8 && z >= 14 && z <= 16) || (x === 6 && z === 11 && y <= 1 && y >= 0) || (x === 3 && z === 9 && y <= 2 && y >= 0);
    const stops = planRoute(world(solid), { x: 6.5, y: 1, z: 14.5 }, { x: 3.5, y: 3, z: 9.5 });
    expect(stops.filter((s) => s.jump).length).toBe(2);
    expect(stops.at(-1)!.y).toBe(3);
  });

  it("takes a jump a player made when it can make it", () => {
    const dim = world((x, y, z) => y === 0 && z === 15 && (x <= 9 || x >= 12) && x >= 0 && x < 30);
    const stops = planRoute(dim, from, { x: 18.5, y: 1, z: 15.5 }, [{ from: { x: 9.5, y: 1, z: 15.5 }, to: { x: 12.5, y: 1, z: 15.5 } }]);
    expect(stops.some((s) => s.copy)).toBe(true);
  });
});

describe("planRoute and barriers", () => {
  it("never climbs a barrier step", () => {
    const dim = { getBlock: (at: { x: number; y: number; z: number }) => ({ typeId: Math.floor(at.y) === 0 ? "minecraft:stone" : Math.floor(at.x) === 10 && Math.floor(at.y) === 1 ? "minecraft:barrier" : "minecraft:air" }) } as never;
    const stops = planRoute(dim, { x: 2.5, y: 1, z: 15.5 }, { x: 10.5, y: 2, z: 15.5 });
    expect(stops.every((stop) => stop.y < 2)).toBe(true);
  });
});
