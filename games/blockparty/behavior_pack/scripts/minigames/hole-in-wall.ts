// Hole in the Wall (FFA; docs/plans/block-party-minigames.md): players stand on a platform over
// water. Walls come at them one after another from the Wall start, each with holes (1 wide, 2 tall,
// at the floor or raised a block to jump into), fewer than players by default. Get in a hole and the
// wall passes around you; a wall that reaches you outside a hole pushes you off the far edge into the
// water (Kill Y), out. Each wall comes faster than the last, by the same share each time (the user,
// 2026-11-27: the later walls a lot faster), from the First wall speed to the Last. Last one in wins;
// the rest place by when they went out. Each wall is blocks moved a layer at a time, as often as its
// speed says (a layer a tick at most). The wall's number shows top right; nothing else does. Bots walk
// to the nearest free floor hole's line after a moment.
import type { Vector3 } from "@minecraft/server";
import { MARKUP } from "./arenas.ts";
import { BOT_WALK, keepApart, botStep, botWait, everyTick, fellOut, onPlan, placesByOut, setBlock, shuffled } from "./common.ts";
import { inOrder, type MinigameDef, type Outcome, type Play } from "./kit.ts";
import { sfx } from "../sounds.ts";

const WALL = "minecraft:light_blue_concrete";
/** Ticks before a bot heads for a hole (a Medium bot's: botWait). */
const BOT_REACT = 14;
/** Ticks between walls. */
const BETWEEN = 30;
/** Ticks a new wall stands at its start before it moves (its holes in view). */
const SHOWN = 10;

/**
 * Wall `n`'s speed (blocks a second) of `walls`: from `first` to `last`, each wall faster than the
 * one before by the same share, so the early walls stay gentle and the last few come fast.
 */
export function wallSpeed(n: number, walls: number, first: number, last: number): number {
  if (walls <= 1 || first <= 0) return last;
  return first * Math.pow(last / first, n / (walls - 1));
}

interface Hole {
  /** Across the wall (x or z), and how high its bottom is over the platform. */
  across: number;
  raised: number;
}

export const HOLE_IN_WALL: MinigameDef = {
  id: "holeinwall",
  name: "Hole in the Wall",
  kind: "ffa",
  rules: "Get into a hole in each wall as it comes, or it pushes you into the water.",
  tutorial: [
    {
      objective: "Walls come at you with holes in them. Stand in a hole (jump into the raised ones) as the wall passes, or it pushes you into the water. Last one in wins.",
      controls: [
        { input: "move", what: "Get in a hole" },
        { input: "jump", what: "Jump into the high ones" },
      ],
    },
  ],
  ...onPlan("holeinwall"),
  problem(field) {
    if (!field.regions(MARKUP.platform)[0]) return "its arena map has no Platform";
    return field.regions(MARKUP.wallStart)[0] ? undefined : "its arena map has no Wall start";
  },
  spawns(field, sides) {
    return inOrder(field.spawns, sides);
  },
  async play(play: Play): Promise<Outcome> {
    const { field, scope, dimension } = play;
    const platform = field.regions(MARKUP.platform)[0];
    const start = field.regions(MARKUP.wallStart)[0];
    const everyone = play.sides.flat();
    const walls = play.setting("walls");
    const firstSpeed = play.setting("firstSpeed");
    const lastSpeed = play.setting("lastSpeed");
    const holeCount = play.setting("holes");
    // The wall runs across x when it's wider that way (then it moves along z), else across z.
    const acrossX = start.max.x - start.min.x >= start.max.z - start.min.z;
    const lo = acrossX ? start.min.x : start.min.z;
    const hi = acrossX ? start.max.x : start.max.z;
    const from = acrossX ? start.min.z : start.min.x;
    const pMin = acrossX ? platform.min.z : platform.min.x;
    const pMax = acrossX ? platform.max.z : platform.max.x;
    const dir = from <= (pMin + pMax) / 2 ? 1 : -1;
    const to = dir > 0 ? pMax + 1 : pMin - 1;
    // Where feet stand: the spawns' level (a Platform box drawn taller or lower than the floor put the holes' check off by a block).
    const floor = field.spawns[0] ? Math.floor(field.spawns[0].y + 0.01) : platform.max.y + 1;
    const top = Math.max(start.max.y, floor + 2);
    const floorY = platform.min.y;
    const outAt = new Map<string, number>();
    const react = botWait(play, BOT_REACT);
    let tickAll = 0;
    const layer = (at: number, holes: readonly Hole[], block: string) => {
      for (let a = lo; a <= hi; a++) {
        for (let y = floor; y <= top; y++) {
          const open = holes.some((hole) => hole.across === a && y >= floor + hole.raised && y <= floor + hole.raised + 1);
          const spot = acrossX ? { x: a, y, z: at } : { x: at, y, z: a };
          setBlock(dimension, spot, open && block !== "minecraft:air" ? "minecraft:air" : block);
        }
      }
    };
    const across = (spot: Vector3) => (acrossX ? spot.x : spot.z);
    const along = (spot: Vector3) => (acrossX ? spot.z : spot.x);
    for (let n = 0; n < walls && !scope.disposed; n++) {
      if (everyone.length > 1 ? play.inPlay().length <= 1 : play.inPlay().length === 0) break;
      // Blocks a tick, a layer a tick at most; `moved` gathers it up to each whole layer.
      const perTick = Math.min(1, wallSpeed(n, walls, firstSpeed, lastSpeed) / 20);
      let moved = 0;
      const spots = shuffled(
        Array.from({ length: hi - lo + 1 }, (_, i) => lo + i),
        play.random,
      ).slice(0, Math.max(1, holeCount));
      const holes: Hole[] = spots.map((a) => ({ across: a, raised: play.random() < 0.3 ? 1 : 0 }));
      play.status(`Wall ${n + 1} of ${walls}`);
      let at = from;
      layer(at, holes, WALL);
      dimension.playSound(sfx("tile.piston.out"), { x: (platform.min.x + platform.max.x) / 2, y: floor, z: (platform.min.z + platform.max.z) / 2 }, { volume: 1.5 });
      const botHole = new Map<string, Hole>();
      const steps = Math.abs(to - from);
      await everyTick(play, SHOWN + Math.ceil(steps / perTick) + 2, (tick) => {
        tickAll++;
        // Nobody stands inside anyone else (the user, 2026-12-17): they push each other.
        keepApart(play);
        for (const who of play.inPlay()) {
          const body = play.bodyOf(who);
          if (!body) continue;
          if (fellOut(field, body, floorY, 2)) {
            outAt.set(who.key, tickAll);
            play.out(who);
            dimension.playSound(sfx("random.splash"), body.location, { volume: 1 });
            play.say(`${who.name} went in the water.`);
            continue;
          }
          if (who.player || tick < react) continue;
          // A bot: to a floor hole's line, in front of the wall.
          let hole = botHole.get(who.key);
          if (!hole) {
            const floorHoles = holes.filter((one) => one.raised === 0);
            const choices = floorHoles.length > 0 ? floorHoles : holes;
            hole = choices.reduce((best, one) => (Math.abs(one.across + 0.5 - across(body.location)) < Math.abs(best.across + 0.5 - across(body.location)) ? one : best), choices[0]);
            botHole.set(who.key, hole);
          }
          const line = hole.across + 0.5;
          const spot = acrossX ? { x: line, y: body.location.y, z: body.location.z } : { x: body.location.x, y: body.location.y, z: line };
          botStep(play, who, spot, BOT_WALK, 0.15);
        }
        if (tick < SHOWN) return;
        moved += perTick;
        if (moved < 1 - 1e-6) return;
        moved -= 1;
        // The wall steps on: the old layer cleared, the new one laid, anyone it meets outside a hole pushed off.
        layer(at, holes, "minecraft:air");
        at += dir;
        if (at === to) return true;
        layer(at, holes, WALL);
        for (const who of play.inPlay()) {
          const body = play.bodyOf(who);
          if (!body || Math.floor(along(body.location)) !== at) continue;
          const a = Math.floor(across(body.location));
          const feet = body.location.y;
          // Anywhere in the hole's two blocks counts, mid jump too.
          const inHole = holes.some((hole) => hole.across === a && feet >= floor + hole.raised - 0.5 && feet <= floor + hole.raised + 1);
          if (inHole) continue;
          const behind = acrossX ? { x: body.location.x, y: body.location.y, z: at - dir * 2 } : { x: at - dir * 2, y: body.location.y, z: body.location.z };
          play.push(who, behind, 3.5);
          dimension.playSound(sfx("game.player.hurt"), body.location, { volume: 1 });
        }
      });
      layer(at, holes, "minecraft:air");
      await scope.wait(BETWEEN);
    }
    return { places: placesByOut(everyone.map((who) => who.key), outAt) };
  },
};
