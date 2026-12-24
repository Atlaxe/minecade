// Leg Breaker (FFA; docs/plans/block-party-minigames.md): everyone jumps down a shaft through layers
// of platforms with holes in them; first to the Bottom wins. Each layer mixes five blocks landing
// their own (vanilla) way: slime bounces you back up, cobweb catches you, hay takes most of a fall,
// concrete none of it, magma burns. Falls hurt for real; a hard landing (3 hearts or more) breaks a
// leg: Slowness for 3 seconds. No hearts left: back to the top a moment later, healed. At time the
// rest place by how deep they got. The game lays random layers in the Layers box each time (evenly
// spaced, random noise of the five blocks, holes), only into air: the map's own blocks stay (the
// user, 2026-12-16); a map with Layers off keeps its own. The time left shows top left; nobody sees
// who's deepest. Bots look round them for the nearest drop (open ground with air under it, whatever
// built it), walk there along a route and step off (they take no fall damage).
import { world, type Vector3 } from "@minecraft/server";
import type { Who } from "../bots.ts";
import { MARKUP } from "./arenas.ts";
import { BOT_WALK, blockId, botPace, botStep, everyTick, flat, grounded, Hearts, isPlayer, moveTo, onPlan, onlyBotsLeft, placesBy, setBlock, stepToward, walkThrough } from "./common.ts";
import { inOrder, over, type MinigameDef, type Outcome, type Play, type WorldBox } from "./kit.ts";
import { sfx } from "../sounds.ts";

const BLOCKS = [
  { key: "slime", id: "minecraft:slime" },
  { key: "cobweb", id: "minecraft:web" },
  { key: "hay", id: "minecraft:hay_block" },
  { key: "concrete", id: "minecraft:white_concrete" },
  { key: "magma", id: "minecraft:magma" },
] as const;
/** A hard landing, in half hearts, and the broken leg's Slowness. */
const HARD_LANDING = 6;
const BROKEN_TICKS = 60;
/** How far round a bot looks for a drop (blocks), and how near it walks straight into it (a route stops at a gap). */
const DROP_LOOK = 10;
const DROP_NEAR = 1.6;

/** Whether a body can stand in a block (and the one over it): free of anything solid, and not lava. */
function roomAt(play: Play, x: number, y: number, z: number): boolean {
  const feet = blockId(play.dimension, { x, y, z });
  return walkThrough(feet) && !feet.includes("lava") && walkThrough(blockId(play.dimension, { x, y: y + 1, z }));
}

/** The nearest drop to `at`: a spot on its level with room to stand and nothing under it, so a step there falls. */
function dropNear(play: Play, at: Vector3): Vector3 | undefined {
  const feet = Math.floor(at.y + 0.05);
  let best: { at: Vector3; gap: number } | undefined;
  for (let dx = -DROP_LOOK; dx <= DROP_LOOK; dx++) {
    for (let dz = -DROP_LOOK; dz <= DROP_LOOK; dz++) {
      const gap = Math.hypot(dx, dz);
      if (gap > DROP_LOOK || (best && gap >= best.gap)) continue;
      const x = Math.floor(at.x) + dx;
      const z = Math.floor(at.z) + dz;
      const under = blockId(play.dimension, { x, y: feet - 1, z });
      if (!walkThrough(under) || under.includes("lava") || !roomAt(play, x, feet, z)) continue;
      best = { at: { x: x + 0.5, y: feet, z: z + 0.5 }, gap };
    }
  }
  return best?.at;
}

/** Where the feet of a body falling at `at` land: over the first block below it that isn't walked through (40 down at most). */
function landingY(play: Play, at: Vector3): number | undefined {
  for (let y = Math.floor(at.y) - 1; y >= Math.floor(at.y) - 40; y--) {
    if (!walkThrough(blockId(play.dimension, { x: at.x, y, z: at.z }))) return y + 1;
  }
  return undefined;
}

/** Lays `count` random layers in a box, evenly spaced; returns each layer's height. */
function layLayers(play: Play, box: WorldBox): number[] {
  const count = play.setting("layerCount");
  const holes = play.setting("holes") / 100;
  const weights = BLOCKS.map((block) => Math.max(0, play.setting(block.key)));
  const sum = weights.reduce((a, b) => a + b, 0) || 1;
  const height = box.max.y - box.min.y + 1;
  const ys: number[] = [];
  for (let i = 0; i < count; i++) {
    const y = box.max.y - Math.round(((i + 0.5) * height) / count);
    ys.push(y);
    for (let x = box.min.x; x <= box.max.x; x++) {
      for (let z = box.min.z; z <= box.max.z; z++) {
        const at = { x, y, z };
        // Only into air: the map's own blocks in the box stay as built.
        if (blockId(play.dimension, at) !== "minecraft:air" || play.random() < holes) continue;
        // Plain noise: every block its own roll, no patches.
        let roll = play.random() * sum;
        let pick: string = BLOCKS[0].id;
        for (let b = 0; b < BLOCKS.length; b++) {
          roll -= weights[b];
          if (roll < 0) {
            pick = BLOCKS[b].id;
            break;
          }
        }
        setBlock(play.dimension, at, pick);
      }
    }
  }
  return ys;
}

export const LEG_BREAKER: MinigameDef = {
  id: "legbreaker",
  name: "Leg Breaker",
  kind: "ffa",
  rules: "Drop down the shaft through the layers. First to the bottom wins. Falls hurt.",
  tutorial: [
    {
      objective: "Drop down the shaft through the holes in each layer. Slime bounces, cobweb catches, hay softens a fall, magma burns. Falls hurt: first to the bottom wins.",
      controls: [
        { input: "sneak", what: "Stand on magma without burning" },
      ],
    },
  ],
  ...onPlan("legbreaker"),
  problem(field) {
    return field.regions(MARKUP.bottom)[0] ? undefined : "its arena map has no Bottom";
  },
  spawns(field, sides) {
    return inOrder(field.spawns, sides);
  },
  async play(play: Play): Promise<Outcome> {
    const { field, scope, dimension } = play;
    const bottom = field.regions(MARKUP.bottom)[0];
    const layersBox = field.regions(MARKUP.layers)[0];
    const everyone = play.sides.flat();
    const starts = new Map(everyone.map((who, i) => [who.key, field.spawns[i] ?? field.spawns[0]]));
    const total = play.setting("playTime") * 20;
    const respawn = Math.max(1, play.setting("respawn") * 20);
    if (layersBox) layLayers(play, layersBox);
    const topY = Math.max(...field.spawns.map((spot) => spot.y));
    const deepest = new Map(everyone.map((who) => [who.key, 0]));
    const finished: string[] = [];
    const resting = new Set<string>();
    const down = (who: Who) => {
      if (resting.has(who.key)) return;
      resting.add(who.key);
      play.tell(who, "Out of hearts! Back to the top.");
      const at = play.bodyOf(who)?.location;
      if (at) dimension.playSound(sfx("game.player.die"), at, { volume: 1 });
      scope.timeout(() => {
        hearts.heal(who);
        resting.delete(who.key);
        const start = starts.get(who.key);
        if (start) moveTo(who, play.bodyOf(who), start);
      }, respawn);
    };
    const hearts = new Hearts(play, down);
    // A hard landing breaks a leg.
    scope.subscribe(world.afterEvents.entityHurt, ({ hurtEntity, damage, damageSource }) => {
      if (!isPlayer(hurtEntity) || damageSource.cause !== "fall" || damage < HARD_LANDING) return;
      const who = everyone.find((one) => one.player?.id === hurtEntity.id);
      if (!who) return;
      try {
        hurtEntity.addEffect("slowness", BROKEN_TICKS, { amplifier: 1 });
      } catch {
        // gone
      }
      play.tell(who, "You broke a leg!", 40);
      dimension.playSound(sfx("mob.zombie.hurt"), hurtEntity.location, { volume: 1 });
    });
    const holes = new Map<string, Vector3>();
    await everyTick(play, total, (tick) => {
      for (const who of play.inPlay()) {
        if (finished.includes(who.key) || resting.has(who.key)) continue;
        const body = play.bodyOf(who);
        if (!body) continue;
        const depth = topY - body.location.y;
        if (depth > (deepest.get(who.key) ?? 0)) deepest.set(who.key, depth);
        if (over(bottom, body.location, 1, 2)) {
          finished.push(who.key);
          play.tell(who, "You reached the bottom!", 40);
          dimension.playSound(sfx("random.levelup"), body.location, { volume: 0.8 });
          continue;
        }
        if (who.player) continue;
        // A bot heads for the nearest drop on the level it stands on, or, falling, on the layer it will land on, steering
        // toward it on the way down as a player does (the user, 2026-12-17: they fell, waited, then moved).
        const falling = !grounded(body);
        const level = falling ? landingY(play, body.location) : Math.floor(body.location.y + 0.05);
        const hole = holes.get(who.key);
        if (level !== undefined && (!hole || Math.floor(hole.y) !== level || tick % 40 === 0)) {
          const next = dropNear(play, { x: body.location.x, y: level, z: body.location.z });
          if (next) holes.set(who.key, next);
          else holes.delete(who.key);
        }
        const target = holes.get(who.key);
        // Close to it, straight in: a route stops at the edge of a gap.
        if (target && (falling || flat(body.location, target) < DROP_NEAR)) stepToward(body, target, botPace(play, BOT_WALK), 0.05);
        else if (target) botStep(play, who, target, BOT_WALK, 0.15);
      }
      if (tick % 5 === 0) play.clock(total - tick);
      return finished.length >= play.inPlay().length || onlyBotsLeft(play, everyone, finished);
    });
    const rest = everyone.map((who) => who.key).filter((key) => !finished.includes(key));
    return { places: [...finished.map((key) => [key]), ...placesBy(rest, (key) => Math.floor(deepest.get(key) ?? 0))] };
  },
};
