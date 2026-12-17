// Rising Lava (FFA; docs/plans/block-party-minigames.md): lava (or water, the map's choice) fills the
// Rise box from its bottom, a layer at a time, faster as it goes. Players climb the map's platforms;
// whoever it reaches (its top passes their feet) is out. Last one in wins; everyone still in when it
// reaches the top ties first. Hits do no damage, so lava only looks the part. The time until it
// reaches the top shows top left (nobody sees how many are left). Bots climb the way the players went
// up (botFollowTrail: from a player's trail near them, along it, jumps and all); with no trail near,
// the highest ground within 10 blocks, looked for again every few seconds, walked to along a route.
import type { Vector3 } from "@minecraft/server";
import { MARKUP } from "./arenas.ts";
import { BOT_WALK, blockId, botFollowTrail, botStep, everyTick, highestGround, onPlan, placesByOut, setBlock } from "./common.ts";
import { inOrder, type MinigameDef, type Outcome, type Play } from "./kit.ts";
import { sfx } from "../sounds.ts";

/** How far round a bot looks for higher ground (blocks), how far over its feet, and ticks before it looks again. */
const LOOK = 10;
const LOOK_UP = 8;
const LOOK_AGAIN = 60;

export const RISING_LAVA: MinigameDef = {
  id: "risinglava",
  name: "Rising Lava",
  kind: "ffa",
  rules: "Climb! The lava rises a layer at a time, faster and faster. It reaches you, you're out.",
  tutorial: [
    {
      objective: "The lava rises a layer at a time, faster as it goes. Climb the platforms to stay above it. Last one in wins.",
      controls: [
        { input: "move", what: "Climb" },
        { input: "jump", what: "Up a step" },
        { input: "sprint", what: "Run" },
      ],
    },
  ],
  ...onPlan("risinglava"),
  problem(field) {
    return field.regions(MARKUP.rise)[0] ? undefined : "its arena map has no Rise box";
  },
  spawns(field, sides) {
    return inOrder(field.spawns, sides);
  },
  async play(play: Play): Promise<Outcome> {
    const { field, dimension } = play;
    const rise = field.regions(MARKUP.rise)[0];
    const everyone = play.sides.flat();
    const liquid = play.setting("water") === 1 ? "minecraft:water" : "minecraft:lava";
    const startDelay = play.setting("startDelay") * 20;
    const first = play.setting("riseEvery") * 2;
    const last = play.setting("riseEnd") * 2;
    const layers = rise.max.y - rise.min.y + 1;
    /** Each layer's pace (ticks after the one before it), and the tick the last one fills: the time shown. */
    const paceOf = (filled: number) => Math.max(1, Math.round(first + (last - first) * (filled / Math.max(1, layers - 1))));
    const topAt = startDelay + Array.from({ length: layers - 1 }, (_, filled) => paceOf(filled)).reduce((sum, ticks) => sum + ticks, 0);
    // Long enough for every layer at its pace, and a little more.
    const total = Math.max(topAt, startDelay + Math.ceil(((first + last) / 2) * layers)) + 40;
    const outAt = new Map<string, number>();
    /** The highest layer filled so far (below the box: none). */
    let level = rise.min.y - 1;
    let nextAt = startDelay;
    const fillLayer = (y: number) => {
      for (let x = rise.min.x; x <= rise.max.x; x++) for (let z = rise.min.z; z <= rise.max.z; z++) if (blockId(dimension, { x, y, z }) === "minecraft:air") setBlock(dimension, { x, y, z }, liquid);
    };
    /** A bot's goal: the highest ground near it (a hill's top, the next ledge up), reached along a route up the slope. */
    const higher = (from: Vector3): Vector3 | undefined => highestGround(dimension, from, LOOK, LOOK_UP, 1);
    const targets = new Map<string, { at: Vector3; until: number }>();
    play.notice(`The ${liquid.includes("water") ? "water" : "lava"} is coming! Climb!`);
    await everyTick(play, total, (tick) => {
      if (tick >= nextAt && level < rise.max.y) {
        level++;
        fillLayer(level);
        dimension.playSound(sfx(liquid.includes("water") ? "random.splash" : "liquid.lavapop"), { x: (rise.min.x + rise.max.x) / 2, y: level, z: (rise.min.z + rise.max.z) / 2 }, { volume: 1.2 });
        nextAt = tick + paceOf(level - rise.min.y);
      }
      for (const who of play.inPlay()) {
        const body = play.bodyOf(who);
        if (!body) continue;
        if (body.location.y < level + 1 - 0.05) {
          outAt.set(who.key, tick);
          play.out(who);
          dimension.playSound(sfx(liquid.includes("water") ? "random.splash" : "fire.ignite"), body.location, { volume: 1 });
          play.say(`The ${liquid.includes("water") ? "water" : "lava"} got ${who.name}.`);
          continue;
        }
        if (who.player) continue;
        // The way a player went up, when one went from near here (the user, 2026-12-17); else its own way.
        if (botFollowTrail(play, who, (at, from) => at.y > from.y + 1 && at.y > level + 2)) continue;
        const target = targets.get(who.key);
        // Looked for again now and then (higher ground comes in reach as it climbs), and when the liquid reaches its goal.
        if (!target || tick >= target.until || target.at.y < level + 1.5) {
          const next = higher(body.location);
          if (next) targets.set(who.key, { at: next, until: tick + LOOK_AGAIN });
          else targets.delete(who.key);
        }
        const goal = targets.get(who.key);
        if (goal) botStep(play, who, goal.at, BOT_WALK, 0.4);
      }
      if (tick % 5 === 0) play.clock(topAt - tick);
      if (level >= rise.max.y) return true;
      return everyone.length > 1 ? play.inPlay().length <= 1 : play.inPlay().length === 0;
    });
    return { places: placesByOut(everyone.map((who) => who.key), outAt) };
  },
};
