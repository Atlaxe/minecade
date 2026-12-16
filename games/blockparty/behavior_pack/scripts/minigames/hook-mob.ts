// Hook the Mob (FFA, and 2v2 by its teams; docs/plans/block-party-minigames.md): mobs wander the pool
// in the middle; each player stands at the edge of their own pit. Cast your fishing rod, hook a mob,
// and reel it in: it flies up in an arc toward you, over your head and down behind you (the user,
// 2026-11-27: a reel pulls the mob your way), so stand with your pit at your back. Land it in your pit
// to score (chickens 1, pigs 2, sheep 2, cows 3). A mob in a pit stays there and keeps scoring for
// that pit, until anyone hooks it out of it and reels it into their own (players stand on platforms, and
// reach other pits' mobs from them). The pool is refilled as mobs leave it. A creeper in a pit blows, and
// that pit's player loses 3: reel one in standing at someone else's pit. Most points wins. A hook landing on a mob hooks
// it; the second use reels it in, from up to the reach away. One that lands outside every pit goes
// back to the pool. Each player sees their own points (a team's, in a 2v2) top right, nobody else's;
// the time left shows top left. Vanilla farm mobs; the creeper is the game's own (blockparty:creeper:
// the servers play on Peaceful, where a vanilla creeper is gone as it spawns), lit and swelling as it
// flies. Bots reel the nearest good mob into their own pit every few seconds; now and then one walks
// to the leading pit and reels a creeper into it, then walks back.
import { world, type Entity, type Vector3 } from "@minecraft/server";
import type { Who } from "../bots.ts";
import { MARKUP } from "./arenas.ts";
import { BOT_WALK, botArm, botLook, botOdds, botStep, botWait, everyTick, flat, inside, item, onPlan, pick, placesBy, removeEntity, sideMap, spawnIn, spotIn, winnerBy } from "./common.ts";
import { inOrder, middleOf, type MinigameDef, type Outcome, type Play, type WorldBox } from "./kit.ts";
import { sfx } from "../sounds.ts";

const MOBS = [
  { type: "minecraft:chicken", points: 1 },
  { type: "minecraft:pig", points: 2 },
  { type: "minecraft:sheep", points: 2 },
  { type: "minecraft:cow", points: 3 },
] as const;
const CREEPER = "blockparty:creeper";
const CREEPER_COST = 3;
/** A throw's ticks in the air, and its height at the top. */
const FLIGHT = 24;
const ARC = 5;
/** How far past the reeler a mob comes down (blocks): into a pit a stride deep behind them. */
const PAST = 3;
/** Ticks between a bot's throws (a Medium bot's: botWait). */
const BOT_EVERY = 70;
/** Longest a bot spends on its way to another pit with a creeper before it gives up. */
const RAID_TICKS = 200;

interface Mob {
  entity: Entity;
  type: string;
  points: number;
  /** The pit it lies in (it stays there, and scores for its owner, until someone hooks it out). */
  pit?: number;
  /** In the air: from, to, ticks flown; and who threw it. */
  flying?: { from: Vector3; to: Vector3; t: number; by: Who };
}

/** Where a reeled mob comes down: `past` blocks beyond the reeler, on the line from the mob through them. */
function pastYou(you: Vector3, mob: Vector3, past = PAST): Vector3 {
  const dx = you.x - mob.x;
  const dz = you.z - mob.z;
  const length = Math.hypot(dx, dz) || 1;
  return { x: you.x + (dx / length) * past, y: you.y, z: you.z + (dz / length) * past };
}

/** Where to stand to reel a mob from the pool into a pit: PAST blocks from the pit's middle toward the pool's. */
function reelSpot(pit: WorldBox, pool: WorldBox): Vector3 {
  const middle = middleOf(pit);
  const toward = middleOf(pool);
  const dx = toward.x - middle.x;
  const dz = toward.z - middle.z;
  const length = Math.hypot(dx, dz) || 1;
  return { x: middle.x + (dx / length) * PAST, y: middle.y, z: middle.z + (dz / length) * PAST };
}

export const HOOK_MOB: MinigameDef = {
  id: "hookmob",
  name: "Hook the Mob",
  kind: "ffa",
  rules: "Hook a mob with your rod and reel it in over your head into your pit. Creepers cost the pit they land in.",
  tutorial: [
    {
      objective: "Cast your rod at a mob, then reel it in: it flies over your head and lands behind you. Stand with your pit at your back to score; reel a creeper in at someone else's pit to cost them.",
      controls: [
        { input: "use", what: "Cast, then reel in" },
        { input: "move", what: "Stand with a pit behind you" },
      ],
    },
  ],
  ...onPlan("hookmob"),
  problem(field) {
    if (!field.regions(MARKUP.pool)[0]) return "its arena map has no Pool";
    return field.regions(MARKUP.pits).length > 0 ? undefined : "its arena map has no Pits";
  },
  spawns(field, sides) {
    return inOrder(field.spawns, sides);
  },
  async play(play: Play): Promise<Outcome> {
    const { field, scope, dimension, sides } = play;
    const pool = field.regions(MARKUP.pool)[0];
    const pits = field.regions(MARKUP.pits);
    const everyone = sides.flat();
    const sideOf = sideMap(sides);
    const pitOf = new Map(everyone.map((who, i) => [who.key, i]));
    const total = play.setting("playTime") * 20;
    const most = play.setting("mobs");
    const creepers = play.setting("creeperShare") / 100;
    const reach = play.setting("reach");
    /** Points lost to creepers, by side; a side's score is its pits' mobs less this. */
    const lost = sides.map(() => 0);
    const scores = sides.map(() => 0);
    const pitSide = pits.map((_, pit) => {
      const owner = everyone.find((who) => pitOf.get(who.key) === pit);
      return owner ? sideOf.get(owner.key) : undefined;
    });
    const mobs: Mob[] = [];
    const hooked = new Map<string, Mob>();
    // Each side's own points, top right for its players alone.
    const showScore = (side: number) => {
      for (const who of sides[side] ?? []) play.score(who, `Points ${scores[side]}`);
    };
    const recount = () => {
      sides.forEach((_, side) => {
        scores[side] = mobs.reduce((sum, mob) => sum + (mob.pit !== undefined && pitSide[mob.pit] === side ? mob.points : 0), 0) - lost[side];
        showScore(side);
      });
    };
    recount();
    const refill = () => {
      while (mobs.filter((mob) => mob.pit === undefined).length < most) {
        const before = mobs.length;
        spawnMob();
        if (mobs.length === before) break;
      }
    };
    const spawnMob = () => {
      const creeper = play.random() < creepers;
      const kind = creeper ? { type: CREEPER, points: -CREEPER_COST } : pick(MOBS, play.random);
      const entity = spawnIn(play, kind.type, spotIn(pool, play.random, 1), play.random() * 360 - 180);
      if (entity) mobs.push({ entity, type: kind.type, points: kind.points });
    };
    for (let i = 0; i < most; i++) spawnMob();
    for (const who of everyone) play.give(who, item("minecraft:fishing_rod"), 0);
    const throwMob = (mob: Mob, by: Who, to: Vector3) => {
      if (mob.flying || !mob.entity.isValid) return;
      mob.flying = { from: { ...mob.entity.location }, to, t: 0, by };
      if (mob.pit !== undefined) {
        // Taken out of a pit: its owner loses it, and the pool is not what it was.
        mob.pit = undefined;
        recount();
      }
      for (const [key, one] of hooked) if (one === mob) hooked.delete(key);
      // A creeper lights up and swells as it flies.
      if (mob.type === CREEPER) {
        try {
          mob.entity.setProperty("blockparty:lit", true);
          dimension.playSound(sfx("random.fuse"), mob.entity.location);
        } catch {
          // gone
        }
      }
    };
    // Hooked: the rod's hook lands on a mob.
    scope.subscribe(world.afterEvents.projectileHitEntity, (event) => {
      if (event.projectile.typeId !== "minecraft:fishing_hook") return;
      const hit = event.getEntityHit()?.entity;
      const mob = mobs.find((one) => hit && one.entity.isValid && one.entity.id === hit.id);
      const who = everyone.find((one) => one.player?.id === event.source?.id);
      if (mob && who && !mob.flying) {
        hooked.set(who.key, mob);
        play.tell(who, "Hooked! Use again to reel it in.", 40);
      }
    });
    // Reeled in: toward the reeler, over their head and down PAST blocks behind them.
    scope.subscribe(world.afterEvents.itemUse, ({ source, itemStack }) => {
      if (itemStack.typeId !== "minecraft:fishing_rod") return;
      const who = everyone.find((one) => one.player?.id === source.id);
      const mob = who && hooked.get(who.key);
      if (!who || !mob) return;
      if (!mob.entity.isValid || flat(mob.entity.location, source.location) > reach + 0.5) {
        hooked.delete(who.key);
        play.tell(who, "Too far away: it got loose.", 40);
        return;
      }
      throwMob(mob, who, pastYou(source.location, mob.entity.location));
    });
    const land = (mob: Mob) => {
      const at = mob.entity.location;
      const pit = pits.findIndex((box) => inside(box, at, 0.8));
      if (pit < 0) {
        // Back to the pool, unlit.
        mob.entity.teleport(spotIn(pool, play.random, 1));
        if (mob.type === CREEPER) {
          try {
            mob.entity.setProperty("blockparty:lit", false);
          } catch {
            // gone
          }
        }
        return;
      }
      const owner = everyone.find((who) => pitOf.get(who.key) === pit);
      const side = pitSide[pit];
      if (mob.type === CREEPER) {
        try {
          dimension.spawnParticle("minecraft:huge_explosion_emitter", at);
        } catch {
          // unloaded
        }
        dimension.playSound(sfx("random.explode"), at, { volume: 2 });
        if (side !== undefined) lost[side] += CREEPER_COST;
        if (owner) play.tell(owner, "A creeper blew up in your pit!", 40);
        mobs.splice(mobs.indexOf(mob), 1);
        removeEntity(mob.entity);
      } else {
        // It stays in the pit, scoring, until someone hooks it out again.
        dimension.playSound(sfx("random.pop"), at);
        mob.pit = pit;
        try {
          mob.entity.teleport(spotIn(pits[pit], play.random, 1));
        } catch {
          // gone
        }
      }
      recount();
      refill();
    };
    // Each bot's spot at its own pit (where it stands at Go), and its walk to another pit with a creeper.
    const home = new Map<string, Vector3>();
    for (const who of everyone) {
      const body = play.bodyOf(who);
      if (!who.player && body) home.set(who.key, { ...body.location });
    }
    const raids = new Map<string, { at: Vector3; until: number }>();
    const returning = new Set<string>();
    const nextBot = new Map(everyone.filter((who) => !who.player).map((who) => [who.key, botWait(play, 30) + Math.floor(play.random() * botWait(play, 40))]));
    await everyTick(play, total, (tick) => {
      if (tick % 5 === 0) play.clock(total - tick);
      for (const mob of [...mobs]) {
        if (!mob.entity.isValid) {
          mobs.splice(mobs.indexOf(mob), 1);
          recount();
          refill();
          continue;
        }
        const flight = mob.flying;
        if (flight) {
          flight.t++;
          const k = flight.t / FLIGHT;
          const at = { x: flight.from.x + (flight.to.x - flight.from.x) * k, y: flight.from.y + (flight.to.y - flight.from.y) * k + ARC * 4 * k * (1 - k), z: flight.from.z + (flight.to.z - flight.from.z) * k };
          try {
            mob.entity.teleport(at);
            mob.entity.clearVelocity();
          } catch {
            // gone
          }
          if (flight.t >= FLIGHT) {
            mob.flying = undefined;
            land(mob);
          }
        } else if (tick % 10 === 0) {
          // Mobs stay where they are: in the pool, or in their pit.
          const home = mob.pit === undefined ? pool : pits[mob.pit];
          if (!inside(home, mob.entity.location, 1)) mob.entity.teleport(spotIn(home, play.random, 1));
        }
      }
      // Bots: the nearest good mob into their own pit, reeled the way a player does it; now and then a
      // walk to the leading pit (another side's) to reel a creeper in there, and a walk back.
      for (const who of everyone) {
        if (who.player) continue;
        const body = play.bodyOf(who);
        const spot = home.get(who.key);
        if (!body || !spot) continue;
        const reel = (mob: Mob) => {
          botLook(play, who, mob.entity.location);
          botArm(play, who);
          throwMob(mob, who, pastYou(body.location, mob.entity.location));
        };
        const raid = raids.get(who.key);
        if (raid) {
          const creepers = mobs.filter((one) => one.type === CREEPER && !one.flying && one.pit === undefined);
          if (tick >= raid.until || creepers.length === 0) {
            raids.delete(who.key);
            returning.add(who.key);
          } else if (botStep(play, who, raid.at, BOT_WALK, 0.4)) {
            // There: the nearest creeper in reach, reeled in over its head into that pit.
            const creeper = creepers.filter((one) => flat(one.entity.location, body.location) <= reach).sort((a, b) => flat(a.entity.location, body.location) - flat(b.entity.location, body.location))[0];
            if (creeper) reel(creeper);
            raids.delete(who.key);
            returning.add(who.key);
          }
          continue;
        }
        if (returning.has(who.key)) {
          if (botStep(play, who, spot, BOT_WALK, 0.4)) returning.delete(who.key);
          continue;
        }
        if (tick < (nextBot.get(who.key) ?? 0)) continue;
        nextBot.set(who.key, tick + botWait(play, BOT_EVERY) + Math.floor(play.random() * botWait(play, 40)));
        const own = sideOf.get(who.key) ?? 0;
        const creeper = mobs.some((one) => one.type === CREEPER && !one.flying && one.pit === undefined);
        // The leading side among the others (a bot knows the points, as a sharp player would guess them).
        const others = sides.map((_, side) => side).filter((side) => side !== own);
        const leader = others.sort((a, b) => scores[b] - scores[a])[0];
        const target = leader !== undefined ? sides[leader]?.[0] : undefined;
        const theirs = target ? pits[pitOf.get(target.key) ?? -1] : undefined;
        if (creeper && theirs && play.random() < 0.25) {
          raids.set(who.key, { at: reelSpot(theirs, pool), until: tick + RAID_TICKS });
          continue;
        }
        const good = mobs.filter((one) => one.type !== CREEPER && !one.flying && one.pit === undefined && flat(one.entity.location, body.location) <= reach).sort((a, b) => flat(a.entity.location, body.location) - flat(b.entity.location, body.location))[0];
        if (!good) continue;
        if (play.random() < botOdds(play, 0.7)) reel(good);
        else {
          // A miss: reeled a little to the side, so it comes down beside the pit.
          botLook(play, who, good.entity.location);
          botArm(play, who);
          const landing = pastYou(body.location, good.entity.location);
          const side = play.random() < 0.5 ? 1 : -1;
          const dx = landing.x - body.location.x;
          const dz = landing.z - body.location.z;
          throwMob(good, who, { x: landing.x - dz * side, y: landing.y, z: landing.z + dx * side });
        }
      }
    });
    if (sides.every((side) => side.length === 1)) return { places: placesBy(sides.map((side) => side[0].key), (key) => scores[sideOf.get(key) ?? 0]) };
    return { winner: winnerBy(scores) };
  },
};
