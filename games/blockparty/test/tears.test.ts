// The crying animation: the whole upper body leans and bobs from the hips (waist), and the game
// sheds tear particles while it plays (moves.ts, cry).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

describe("Block Party's crying", () => {
  const animations = JSON.parse(read("../resource_pack/animations/blockparty.player.animation.json")).animations;
  const particle = JSON.parse(read("../resource_pack/particles/tear.json")).particle_effect;

  it("leans and bobs the waist, and holds the same bob", () => {
    for (const name of ["animation.blockparty.player.sad.cry", "animation.blockparty.player.sad.cry.hold"]) {
      const waist = animations[name].bones.waist;
      expect(waist.position).toBeDefined();
      expect(waist.rotation).toBeDefined();
    }
    expect(animations["animation.blockparty.player.sad.cry"].bones.body).toBeUndefined();
  });

  it("is the particle moves.ts spawns, falling and gone on landing", () => {
    expect(read("../behavior_pack/scripts/moves.ts")).toContain(`"${particle.description.identifier}"`);
    expect(particle.components["minecraft:particle_motion_dynamic"].linear_acceleration[1]).toBeLessThan(0);
    expect(particle.components["minecraft:particle_motion_collision"].expire_on_contact).toBe(true);
  });
});
