// TNT Run (FFA; docs/plans/block-party-minigames.md): every floor block a player steps on vanishes a
// moment after. The map's floors are already built (the user's TNT layers); the game finds every TNT
// block in the arena at the start (no marked floor: the user, 2026-12-16) and only activates them:
// the block a player stands most on is lit (fuse hiss, smoke), turns to white concrete, and goes a
// moment later with a puff, never an explosion. On a seam between blocks only that one goes, so the
// game lasts longer. Layers under it catch a fall; below the last (Kill Y), a player is out. Last one
// in wins; the rest place by when they fell. Bots walk to TNT blocks still standing on their own
// layer, along routes over the floor. The time left shows top left; nobody sees how many are left.
import type { Vector3 } from "@minecraft/server";
import { MARKUP } from "./arenas.ts";
import { BOT_WALK, blockId, botStep, everyTick, fellOut, findBlocks, onPlan, placesByOut, setBlock } from "./common.ts";
import { inOrder, type MinigameDef, type Outcome, type Play } from "./kit.ts";
import { sfx } from "../sounds.ts";

/** How far from a player's middle their feet's corners reach. */
const FOOT = 0.3;
const TNT = "minecraft:tnt";
/** What a lit block turns into until it goes. */
const LIT = "minecraft:white_concrete";
/** How many times a lit block flips between white and TNT before it goes. */
const FLASHES = 8;

/**
 * The floor block a body at (x, z) stands most on, of those `isFloor` says are floor: the one under
 * the largest share of its feet (0.6 across), the nearest its middle of equals. Undefined off the floor.
 */
export function mostUnder(x: number, z: number, y: number, isFloor: (at: { x: number; y: number; z: number }) => boolean): { x: number; y: number; z: number } | undefined {
  let best: { at: { x: number; y: number; z: number }; share: number } | undefined;
  for (const bx of new Set([Math.floor(x - FOOT), Math.floor(x + FOOT)])) {
    for (const bz of new Set([Math.floor(z - FOOT), Math.floor(z + FOOT)])) {
      const at = { x: bx, y, z: bz };
      if (!isFloor(at)) continue;
      const share = (Math.min(x + FOOT, bx + 1) - Math.max(x - FOOT, bx)) * (Math.min(z + FOOT, bz + 1) - Math.max(z - FOOT, bz));
      if (!best || share > best.share) best = { at, share };
    }
  }
  return best?.at;
}

export const TNT_RUN: MinigameDef = {
  id: "tntrun",
  name: "TNT Run",
  kind: "ffa",
  rules: "Every TNT block you step on is lit and vanishes. Keep moving, and don't fall through the last floor.",
  tutorial: [
    {
      objective: "Every TNT block you step on lights up and vanishes a moment later. Keep moving: fall through the last floor and you're out. Last one standing wins.",
      controls: [
        { input: "move", what: "Keep moving" },
        { input: "jump", what: "Hop the gaps" },
        { input: "sprint", what: "Run" },
      ],
    },
  ],
  ...onPlan("tntrun"),
  spawns(field, sides) {
    return inOrder(field.spawns, sides);
  },
  async play(play: Play): Promise<Outcome> {
    const { field, dimension } = play;
    // Every TNT block in the arena (a test arena's floors too, laid as TNT); its Floor boxes only where it has no TNT.
    let tnt = findBlocks(play, [TNT]);
    if (tnt.length === 0) tnt = field.regions(MARKUP.floor).flatMap((box) => findBlocks(play, [TNT], box));
    const floor = new Set(tnt.map((at) => `${at.x},${at.y},${at.z}`));
    const onFloor = (at: Vector3) => floor.has(`${at.x},${at.y},${at.z}`);
    const everyone = play.sides.flat();
    const delay = Math.max(1, play.setting("delay") * 2);
    const total = play.setting("playTime") * 20;
    /** Blocks going, by "x,y,z": the tick they go. */
    const going = new Map<string, { from: number; until: number; lit: boolean }>();
    const targets = new Map<string, Vector3>();
    const outAt = new Map<string, number>();
    const bottom = tnt.length > 0 ? Math.min(...tnt.map((at) => at.y)) - 1 : field.min.y;
    const puff = (at: Vector3, particle: string) => {
      try {
        dimension.spawnParticle(particle, at);
      } catch {
        // unloaded
      }
    };
    /** A bot's next spot: a TNT block still standing on its own layer, nobody's lit, a few blocks off (never where it stands). */
    const pickTarget = (from: Vector3): Vector3 | undefined => {
      const layer = Math.floor(from.y - 0.5);
      let best: { at: Vector3; score: number } | undefined;
      for (let i = 0; i < 24; i++) {
        const at = tnt[Math.floor(play.random() * tnt.length)];
        if (!at || at.y !== layer || going.has(`${at.x},${at.y},${at.z}`) || blockId(dimension, at) !== TNT) continue;
        const gap = Math.hypot(at.x + 0.5 - from.x, at.z + 0.5 - from.z);
        if (gap < 2) continue;
        const score = Math.abs(gap - 5) * (0.5 + play.random());
        if (!best || score < best.score) best = { at: { x: at.x + 0.5, y: layer + 1, z: at.z + 0.5 }, score };
      }
      return best?.at;
    };
    await everyTick(play, total, (tick) => {
      for (const who of play.inPlay()) {
        const body = play.bodyOf(who);
        if (!body) continue;
        const at = body.location;
        if (fellOut(field, body, bottom, 1)) {
          outAt.set(who.key, tick);
          play.tell(who, "You fell!");
          dimension.playSound(sfx("game.player.hurt"), at, { volume: 1 });
          play.out(who);
          continue;
        }
        // The one block they stand most on goes a moment after (on a seam, only that one).
        // Mostly on a block already lit, nothing new is lit.
        const block = mostUnder(at.x, at.z, Math.floor(at.y - 0.05), (cell) => onFloor(cell) && [TNT, LIT].includes(blockId(dimension, cell)));
        const key = block && `${block.x},${block.y},${block.z}`;
        if (block && key && !going.has(key) && blockId(dimension, block) === TNT) {
          going.set(key, { from: tick, until: tick + delay, lit: true });
          // Lit: white, a hiss and smoke on the block they stand on.
          setBlock(dimension, block, LIT);
          const top = { x: block.x + 0.5, y: block.y + 1, z: block.z + 0.5 };
          dimension.playSound(sfx("random.fuse"), top, { volume: 0.4 });
          puff(top, "minecraft:basic_smoke_particle");
        }
        if (!who.player) {
          const target = targets.get(who.key);
          // A spot gone white or gone is given up for another.
          const stale = target && (going.has(`${target.x - 0.5},${target.y - 1},${target.z - 0.5}`) || blockId(dimension, { x: target.x, y: target.y - 1, z: target.z }) !== TNT);
          if (!target || stale || Math.abs(target.y - at.y) > 1.5 || botStep(play, who, target, BOT_WALK, 0.5)) {
            const next = pickTarget(at);
            if (next) targets.set(who.key, next);
            else targets.delete(who.key);
          }
        }
      }
      for (const [key, when] of going) {
        const [x, y, z] = key.split(",").map(Number);
        if (when.until > tick) {
          // Flashing between TNT and white, faster and faster, till it goes (the user, 2026-12-17).
          const share = (tick - when.from) / Math.max(1, when.until - when.from);
          const lit = Math.floor(share * share * FLASHES) % 2 === 0;
          if (lit !== when.lit) {
            when.lit = lit;
            setBlock(dimension, { x, y, z }, lit ? LIT : TNT);
          }
          continue;
        }
        going.delete(key);
        setBlock(dimension, { x, y, z }, "minecraft:air");
        if (tick % 4 === 0) dimension.playSound(sfx("dig.sand"), { x: x + 0.5, y, z: z + 0.5 }, { volume: 0.6 });
        puff({ x: x + 0.5, y: y + 0.5, z: z + 0.5 }, "minecraft:explosion_particle");
      }
      if (tick % 5 === 0) play.clock(total - tick);
      return everyone.length > 1 ? play.inPlay().length <= 1 : play.inPlay().length === 0;
    });
    return { places: placesByOut(everyone.map((who) => who.key), outAt) };
  },
};
