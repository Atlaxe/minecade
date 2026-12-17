// A bot rises only on a jump it took from the ground (bots.ts, stepBot): no levitating up walls.
import { describe, expect, it } from "vitest";
import { system } from "@minecraft/server";
import { setGroundTest, stepBot } from "../behavior_pack/scripts/bots.ts";

/** A body whose vertical speed is gravity's each tick after what it was given; `ground` says whether it stands. */
function body(id: string) {
  let vy = 0;
  let y = 0;
  return {
    id,
    get y() {
      return y;
    },
    getVelocity: () => ({ x: 0, y: vy, z: 0 }),
    clearVelocity: () => (vy = 0),
    applyImpulse: (impulse: { y: number }) => (vy += impulse.y),
    getRotation: () => ({ x: 0, y: 0 }),
    setRotation: () => {},
    tick() {
      y += vy;
      vy = (vy - 0.08) * 0.98;
    },
  };
}

describe("a bot's rise", () => {
  it("never keeps climbing when the ground test wrongly says it stands (pressed on a wall)", () => {
    setGroundTest(() => true);
    const bot = body("climber");
    for (let tick = 0; tick < 200; tick++) {
      stepBot(bot as never, 0.2, 0, 1);
      bot.tick();
      (system as unknown as { currentTick: number }).currentTick++;
    }
    // Hops at most every 13 ticks, each about 1.25 blocks up and falling back with nothing under it: never off into the sky.
    expect(bot.y).toBeLessThan(3);
  });

  it("drops a rise it didn't jump for", () => {
    setGroundTest(() => false);
    const bot = body("pushed");
    bot.applyImpulse({ y: 0.4 });
    for (let tick = 0; tick < 20; tick++) (system as unknown as { currentTick: number }).currentTick++;
    stepBot(bot as never, 0, 0);
    expect(bot.getVelocity().y).toBeLessThanOrEqual(0);
  });

  it("falls with nothing under it, even with no fall speed read back (the block under it was broken)", () => {
    setGroundTest(() => false);
    const bot = body("walker");
    for (let tick = 0; tick < 20; tick++) (system as unknown as { currentTick: number }).currentTick++;
    stepBot(bot as never, 0.1, 0);
    expect(bot.getVelocity().y).toBeLessThan(0);
  });

  it("falls as a player does when it's stepped every tick (the server reads back the last move, before gravity)", () => {
    setGroundTest(() => false);
    // Measured on BDS (2026-12-17): a bot's velocity set each tick moves it by exactly that, and reads back the same.
    let vy = 0;
    const bot = { id: "faller", getVelocity: () => ({ x: 0, y: vy, z: 0 }), clearVelocity: () => (vy = 0), applyImpulse: (i: { y: number }) => (vy += i.y), getRotation: () => ({ x: 0, y: 0 }), setRotation: () => {} };
    let y = 10;
    for (let tick = 0; tick < 15; tick++) {
      (system as unknown as { currentTick: number }).currentTick++;
      stepBot(bot as never, 0, 0);
      y += vy;
    }
    // A player falls 5.6 blocks in 15 ticks; the old step fell 1.2 (0.078 a tick).
    expect(10 - y).toBeGreaterThan(5);
  });
});
