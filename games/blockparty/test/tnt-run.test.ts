// TNT Run lights only the one block a player stands most on (tnt-run.ts, mostUnder): on a seam, one block goes, not two.
import { describe, expect, it } from "vitest";
import { mostUnder } from "../behavior_pack/scripts/minigames/tnt-run.ts";

const everywhere = () => true;

describe("TNT Run's block underfoot", () => {
  it("is the block under the middle when the feet are all on it", () => {
    expect(mostUnder(5.5, 5.5, 10, everywhere)).toEqual({ x: 5, y: 10, z: 5 });
  });

  it("is the block holding more of the feet on a seam", () => {
    // 0.2 of the feet over x 4, 0.4 over x 5.
    expect(mostUnder(5.1, 5.5, 10, everywhere)).toEqual({ x: 5, y: 10, z: 5 });
    expect(mostUnder(4.9, 5.5, 10, everywhere)).toEqual({ x: 4, y: 10, z: 5 });
  });

  it("skips blocks that aren't floor, and finds none off the floor", () => {
    expect(mostUnder(5.1, 5.5, 10, (at) => at.x === 4)).toEqual({ x: 4, y: 10, z: 5 });
    expect(mostUnder(5.5, 5.5, 10, () => false)).toBeUndefined();
  });
});
