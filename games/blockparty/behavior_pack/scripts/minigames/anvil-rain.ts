// Anvil Rain (FFA; docs/plans/block-party-minigames.md): anvils fall over the floor, each marked by a
// shadow a moment before it drops, faster as time goes. A falling anvil that reaches you puts you out
// (no damage: the game judges it). Last one in wins; the rest place by when they went out.
// An anvil never stays on the floor (the user, 2026-11-27: they're only there to hit players): the
// moment one lands it's gone, in a puff. So the safe area shrinks without them: ring by ring from the
// edge, a closing ring gets an anvil on every block of it, its floor turns red, and from then on
// anyone standing on red gets anvils dropped on them until they step off. The time left shows top
// left. Bots step off a shadow after a moment's reaction, and off the red.
import type { Vector3 } from "@minecraft/server";
import { MARKUP } from "./arenas.ts";
import { BOT_WALK, blockId, botStep, botWait, everyTick, flat, onPlan, placesByOut, setBlock } from "./common.ts";
import { inOrder, type MinigameDef, type Outcome, type Play } from "./kit.ts";
import { sfx } from "../sounds.ts";

/** A falling block's speed gain a tick. */
const GRAVITY = 0.04;
/** Ticks before a bot sees a shadow under it (a Medium bot's: botWait). */
const BOT_REACT = 8;
/** Ticks after its expected landing an anvil is taken as landed even if it was never seen as a block. */
const LATE = 20;
/** What a closed ring's floor turns into. */
const CLOSED_FLOOR = "minecraft:red_concrete";

interface Drop {
  x: number;
  z: number;
  /** The block it lands in, the tick its shadow showed, the tick it drops, and when it should land. */
  y: number;
  shownAt: number;
  dropAt: number;
  landAt: number;
  dropped: boolean;
  /** A closing ring's anvil: its landing turns the floor under it red. */
  closing: boolean;
}

export const ANVIL_RAIN: MinigameDef = {
  id: "anvilrain",
  name: "Anvil Rain",
  kind: "ffa",
  rules: "Anvils fall where shadows show. Keep out from under them, and off the red floor.",
  tutorial: [
    {
      objective: "Anvils fall where the shadows show, faster as time goes. Rings of floor turn red from the edge in: anvils find anyone standing on red. Don't be under one when it lands.",
      controls: [
        { input: "move", what: "Dodge the shadows" },
        { input: "sprint", what: "Run" },
      ],
    },
  ],
  ...onPlan("anvilrain"),
  problem(field) {
    return field.regions(MARKUP.floor)[0] ? undefined : "its arena map has no Floor box";
  },
  spawns(field, sides) {
    return inOrder(field.spawns, sides);
  },
  async play(play: Play): Promise<Outcome> {
    const { field, dimension } = play;
    const box = field.regions(MARKUP.floor)[0];
    const everyone = play.sides.flat();
    const total = play.setting("playTime") * 20;
    const warning = Math.max(3, play.setting("warning") * 2);
    const startRate = play.setting("startRate");
    const endRate = play.setting("endRate");
    const ringEvery = play.setting("ringEvery") * 20;
    const top = box.max.y;
    const width = box.max.x - box.min.x + 1;
    const depth = box.max.z - box.min.z + 1;
    const rings = Math.floor(Math.min(width, depth) / 2);
    /** How many rings have closed: blocks closer to the edge than this are red. */
    let closed = 0;
    const drops: Drop[] = [];
    const outAt = new Map<string, number>();
    const fleeTo = new Map<string, Vector3>();
    const react = botWait(play, BOT_REACT);
    /** Where an anvil dropped on (x, z) lands: on the first block under the box's top (anvils never stay, so it never changes). */
    const landings = new Map<string, number | undefined>();
    const landing = (x: number, z: number): number | undefined => {
      const key = `${x},${z}`;
      if (landings.has(key)) return landings.get(key);
      let found: number | undefined;
      for (let y = top - 1; y >= box.min.y - 1; y--) {
        if (blockId(dimension, { x, y, z }) !== "minecraft:air") {
          found = y + 1 < top ? y + 1 : undefined;
          break;
        }
      }
      landings.set(key, found);
      return found;
    };
    /** Which ring a block is in (0 the edge's). */
    const ringOf = (x: number, z: number) => Math.min(x - box.min.x, box.max.x - x, z - box.min.z, box.max.z - z);
    const queue = (x: number, z: number, tick: number, closing = false): Drop | undefined => {
      if (drops.some((drop) => drop.x === x && drop.z === z)) return undefined;
      const y = landing(x, z);
      if (y === undefined) return undefined;
      const fall = Math.ceil(Math.sqrt((2 * (top - y)) / GRAVITY));
      const drop = { x, z, y, shownAt: tick, dropAt: tick + warning, landAt: tick + warning + fall, dropped: false, closing };
      drops.push(drop);
      return drop;
    };
    const ring = (r: number): [number, number][] => {
      const cells: [number, number][] = [];
      for (let x = box.min.x + r; x <= box.max.x - r; x++) {
        for (let z = box.min.z + r; z <= box.max.z - r; z++) {
          if (x === box.min.x + r || x === box.max.x - r || z === box.min.z + r || z === box.max.z - r) cells.push([x, z]);
        }
      }
      return cells;
    };
    const safeSpot = (): Vector3 => {
      const r = Math.min(closed + 1, rings - 1);
      const x = box.min.x + r + play.random() * Math.max(1, width - 2 * r);
      const z = box.min.z + r + play.random() * Math.max(1, depth - 2 * r);
      return { x, y: box.min.y + 1, z };
    };
    /** A landed anvil gone at once in a puff, wherever it stopped in its column (a closing ring's turns the floor red). */
    const clear = (drop: Drop) => {
      if (!drop.closing) dimension.playSound(sfx("random.anvil_land"), { x: drop.x + 0.5, y: drop.y, z: drop.z + 0.5 }, { volume: 0.8 });
      for (let y = drop.y; y <= top; y++) if (blockId(dimension, { x: drop.x, y, z: drop.z }).includes("anvil")) setBlock(dimension, { x: drop.x, y, z: drop.z }, "minecraft:air");
      if (drop.closing) setBlock(dimension, { x: drop.x, y: drop.y - 1, z: drop.z }, CLOSED_FLOOR);
      try {
        dimension.spawnParticle("minecraft:critical_hit_emitter", { x: drop.x + 0.5, y: drop.y + 0.3, z: drop.z + 0.5 });
      } catch {
        // unloaded
      }
    };
    /** Whether a dropped anvil has landed: it's a block where it lands, or it's well past its time. */
    const landed = (drop: Drop, tick: number) => tick >= drop.landAt - 6 && (tick >= drop.landAt + LATE || blockId(dimension, { x: drop.x, y: drop.y, z: drop.z }).includes("anvil"));
    /** A landed anvil: whoever is under it is out, and it's gone. */
    const land = (drop: Drop, tick: number) => {
      drops.splice(drops.indexOf(drop), 1);
      for (const who of play.inPlay()) {
        const body = play.bodyOf(who);
        if (!body) continue;
        const at = body.location;
        const under = Math.abs(at.x - (drop.x + 0.5)) < 0.8 && Math.abs(at.z - (drop.z + 0.5)) < 0.8 && at.y > drop.y - 0.5 && at.y < drop.y + 1.5;
        if (!under) continue;
        outAt.set(who.key, tick);
        play.tell(who, "An anvil got you!");
        dimension.playSound(sfx("game.player.hurt"), at, { volume: 1 });
        play.out(who);
      }
      clear(drop);
    };
    let owed = 0;
    const ended = await everyTick(play, total, (tick) => {
      // New drops: their rate climbs from the start's to the end's, inside the safe area.
      owed += (startRate + ((endRate - startRate) * tick) / total) / 20;
      while (owed >= 1) {
        owed--;
        const spot = safeSpot();
        queue(Math.floor(spot.x), Math.floor(spot.z), tick);
      }
      // A ring closes: every block of it gets an anvil, and its floor turns red as they land.
      if (tick > 0 && ringEvery > 0 && tick % ringEvery === 0 && closed < rings - 1) {
        for (const [x, z] of ring(closed)) queue(x, z, tick, true);
        dimension.playSound(sfx("random.anvil_break"), { x: (box.min.x + box.max.x) / 2, y: top, z: (box.min.z + box.max.z) / 2 }, { volume: 1.5 });
        closed++;
      }
      // Anyone on a closed ring gets an anvil over them (one at a time) until they step off it.
      for (const who of play.inPlay()) {
        const body = play.bodyOf(who);
        if (!body) continue;
        const x = Math.floor(body.location.x);
        const z = Math.floor(body.location.z);
        if (x < box.min.x || x > box.max.x || z < box.min.z || z > box.max.z || ringOf(x, z) >= closed) continue;
        if (!drops.some((drop) => !drop.closing && Math.abs(drop.x - x) <= 1 && Math.abs(drop.z - z) <= 1)) queue(x, z, tick);
      }
      // Shadows, drops and landings.
      for (const drop of [...drops]) {
        if (!drop.dropped) {
          if (tick % 4 === 0) {
            try {
              dimension.spawnParticle("minecraft:basic_smoke_particle", { x: drop.x + 0.5, y: drop.y + 0.1, z: drop.z + 0.5 });
            } catch {
              // unloaded
            }
          }
          if (tick >= drop.dropAt) {
            drop.dropped = true;
            setBlock(dimension, { x: drop.x, y: top, z: drop.z }, "minecraft:anvil");
          }
          continue;
        }
        if (landed(drop, tick)) land(drop, tick);
      }
      // Bots: off a shadow they're under, a moment after it shows, and off the red.
      for (const who of play.inPlay()) {
        if (who.player) continue;
        const body = play.bodyOf(who);
        if (!body) continue;
        const threat = drops.find((drop) => tick - drop.shownAt >= react && flat(body.location, { x: drop.x + 0.5, y: 0, z: drop.z + 0.5 }) < 1.6);
        const onRed = ringOf(Math.floor(body.location.x), Math.floor(body.location.z)) < closed;
        let target = fleeTo.get(who.key);
        if ((threat && (!target || flat(target, { x: threat.x + 0.5, y: 0, z: threat.z + 0.5 }) < 2)) || (onRed && !target)) {
          target = safeSpot();
          fleeTo.set(who.key, target);
        }
        if (target && botStep(play, who, target, BOT_WALK)) fleeTo.delete(who.key);
      }
      if (tick % 5 === 0) play.clock(total - tick);
      return everyone.length > 1 ? play.inPlay().length <= 1 : play.inPlay().length === 0;
    });
    // Anvils still falling when it ends land after it: each is gone as it lands, nobody judged.
    const falling = drops.filter((drop) => drop.dropped);
    for (let tick = ended; falling.length > 0 && !play.scope.disposed; tick++) {
      for (const drop of [...falling]) {
        if (!landed(drop, tick)) continue;
        falling.splice(falling.indexOf(drop), 1);
        clear(drop);
      }
      await play.scope.wait(1);
    }
    play.clock(undefined);
    return { places: placesByOut(everyone.map((who) => who.key), outAt) };
  },
};
