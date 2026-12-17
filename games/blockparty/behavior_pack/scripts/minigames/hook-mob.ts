// Hook the Mob (FFA, and 2v2 by its teams; docs/plans/block-party-minigames.md): mobs wander the pool
// in the middle; each player stands at the edge of their own pit. Cast your fishing rod, hook a mob,
// and reel it in: it flies up in an arc into your own pit (the user, 2026-12-16: toward your pit, not
// you); a creeper flies into the pit nearest you, so reel one in beside someone else's. Land it in a pit
// to score (chickens 1, pigs 2, sheep 2, cows 3). A mob in a pit stays there and keeps scoring for
// that pit, until anyone hooks it out of it and reels it into their own (players stand on platforms, and
// reach other pits' mobs from them). The pool is refilled as mobs leave it. A creeper in a pit blows, and
// that pit's player loses 3: reel one in standing at someone else's pit. Most points wins. A hook landing on a mob hooks
// it; the second use reels it in, from up to the reach away. One that lands outside every pit goes
// back to the pool. Each player sees their own points (a team's, in a 2v2) top right, nobody else's;
// the time left shows top left. Vanilla farm mobs; the creeper is the game's own (blockparty:creeper:
// the servers play on Peaceful, where a vanilla creeper is gone as it spawns), lit and swelling as it
// flies. Each player's pit is the one nearest their spawn. On a map with Towers, everyone keeps to
// the tower they start on: stepping off puts them back (the user, 2026-12-17). Bots reel the nearest
// good mob into their own pit every few seconds; with no towers, now and then one walks to the leading
// pit and reels a creeper into it, then walks back.
import { world, type Entity, type Vector3 } from "@minecraft/server";
import type { Who } from "../bots.ts";
import { MARKUP } from "./arenas.ts";
import { BOT_WALK, botArm, botLook, botOdds, botStep, botWait, everyTick, flat, inside, item, moveTo, onPlan, pick, placesBy, removeEntity, sideMap, spawnIn, spotIn, winnerBy } from "./common.ts";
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
/** Ticks a bot's line shows from its rod to the mob before it reels, and what draws the line. */
const CAST = 14;
const LINE = "minecraft:endrod";
/** A throw's ticks in the air, and its height at the top. */
const FLIGHT = 24;
const ARC = 5;
/** How far past the reeler a mob comes down (blocks): into a pit a stride deep behind them. */
const PAST = 3;
/** A mob in a pit is held still (no wandering out): slowness this strong. */
const HELD = 255;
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

/** The spot inside a box nearest `at` (a little in from its sides). */
function clampInto(box: WorldBox, at: Vector3): Vector3 {
  const clamp = (value: number, lo: number, hi: number) => Math.min(hi + 0.7, Math.max(lo + 0.3, value));
  return { x: clamp(at.x, box.min.x, box.max.x), y: Math.max(at.y, box.min.y + 1), z: clamp(at.z, box.min.z, box.max.z) };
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
  rules: "Hook a mob with your rod and reel it into your pit. Creepers cost the pit they land in.",
  tutorial: [
    {
      objective: "Cast your rod at a mob, then reel it in: it flies into your pit to score. A creeper flies into the pit nearest you, so reel one in beside someone else's pit to cost them.",
      controls: [
        { input: "use", item: "textures/items/fishing_rod_uncast", what: "Cast, then reel in" },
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
    // Each player's pit is the one nearest their spawn (the user, 2026-12-17: mobs flew to the tower across), never one another has.
    const spawnAt = inOrder(field.spawns, everyone.map(() => 1)).flat();
    const pitOf = new Map<string, number>();
    everyone.forEach((who, i) => {
      const from = spawnAt[i];
      const free = pits.map((_, pit) => pit).filter((pit) => ![...pitOf.values()].includes(pit));
      const pit = from ? free.sort((a, b) => flat(middleOf(pits[a]), from) - flat(middleOf(pits[b]), from))[0] : free[0];
      if (pit !== undefined) pitOf.set(who.key, pit);
    });
    // Each player's tower (the one their spawn stands in): off it, they're put back on it.
    const towers = field.regions(MARKUP.towers);
    /** Over a tower (a jump above it counts), not off its side or fallen below it. */
    const onTower = (box: WorldBox, at: Vector3) => at.x >= box.min.x - 0.3 && at.x <= box.max.x + 1.3 && at.z >= box.min.z - 0.3 && at.z <= box.max.z + 1.3 && at.y >= box.min.y - 0.5;
    const towerOf = new Map(everyone.flatMap((who, i) => {
      const from = spawnAt[i];
      const tower = from && towers.find((box) => inside(box, from, 0.5));
      return tower && from ? [[who.key, { tower, from }] as const] : [];
    }));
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
    /** Holds a pit's mob still, or lets it move again. */
    const setHeld = (mob: Mob, held: boolean) => {
      try {
        if (held) mob.entity.addEffect("slowness", total + 200, { amplifier: HELD, showParticles: false });
        else mob.entity.removeEffect("slowness");
      } catch {
        // gone
      }
    };
    /** Where a reeled mob comes down: in the reeler's own pit; a creeper in the pit nearest the reeler (raid someone else's). */
    const pitLanding = (mob: Mob, by: Who, from: Vector3): Vector3 => {
      const own = pits[pitOf.get(by.key) ?? -1];
      const nearest = [...pits].sort((a, b) => flat(middleOf(a), from) - flat(middleOf(b), from))[0];
      const pit = mob.type === CREEPER ? nearest : (own ?? nearest);
      return pit ? spotIn(pit, play.random, 1) : pastYou(from, mob.entity.location);
    };
    const throwMob = (mob: Mob, by: Who, to: Vector3) => {
      if (mob.flying || !mob.entity.isValid) return;
      mob.flying = { from: { ...mob.entity.location }, to, t: 0, by };
      if (mob.pit !== undefined) {
        // Taken out of a pit: its owner loses it, and the pool is not what it was.
        mob.pit = undefined;
        recount();
      }
      for (const [key, one] of hooked) if (one === mob) hooked.delete(key);
      setHeld(mob, false);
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
      // No words: the hook on it says so (the user, 2026-12-17).
      if (mob && who && !mob.flying) hooked.set(who.key, mob);
    });
    // Reeled in: into the reeler's pit (pitLanding).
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
      throwMob(mob, who, pitLanding(mob, who, source.location));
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
        setHeld(mob, true);
      }
      recount();
      refill();
    };
    /**
     * A bot casts at a mob as a player does, so everyone sees what it hooked (the user, 2026-12-17): it
     * looks and swings, a line runs from its rod to the mob for CAST ticks, then `reeled` (the throw).
     */
    const cast = (who: Who, body: Entity, mob: Mob, reeled: () => void) => {
      botLook(play, who, mob.entity.location);
      botArm(play, who);
      hooked.set(who.key, mob);
      for (let t = 0; t < CAST; t += 2) {
        scope.timeout(() => {
          if (!body.isValid || !mob.entity.isValid || mob.flying) return;
          const from = { x: body.location.x, y: body.location.y + 1.4, z: body.location.z };
          const to = { x: mob.entity.location.x, y: mob.entity.location.y + 0.6, z: mob.entity.location.z };
          const steps = Math.max(2, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z) * 2));
          for (let i = 0; i <= steps; i++) {
            const k = i / steps;
            try {
              // A sag in the middle, as a line hangs.
              dimension.spawnParticle(LINE, { x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k - Math.sin(Math.PI * k) * 0.4, z: from.z + (to.z - from.z) * k });
            } catch {
              // unloaded
            }
          }
        }, t);
      }
      scope.timeout(() => {
        if (hooked.get(who.key) === mob) hooked.delete(who.key);
        if (body.isValid && mob.entity.isValid && !mob.flying) {
          botArm(play, who);
          reeled();
        }
      }, CAST);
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
      if (tick % 4 === 0) {
        for (const who of everyone) {
          const stay = towerOf.get(who.key);
          const body = play.bodyOf(who);
          if (stay && body && !onTower(stay.tower, body.location)) moveTo(who, body, stay.from);
        }
      }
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
        } else if (mob.pit !== undefined) {
          // A mob in a pit never gets out of it, not even a step: put back at the pit's nearest inside spot.
          const at = mob.entity.location;
          const box = pits[mob.pit];
          if (at.x < box.min.x || at.x > box.max.x + 1 || at.z < box.min.z || at.z > box.max.z + 1) mob.entity.teleport(clampInto(box, at));
        } else if (tick % 10 === 0 && !inside(pool, mob.entity.location, 1)) mob.entity.teleport(spotIn(pool, play.random, 1));
      }
      // Bots: the nearest good mob into their own pit, reeled the way a player does it; now and then a
      // walk to the leading pit (another side's) to reel a creeper in there, and a walk back.
      for (const who of everyone) {
        if (who.player) continue;
        const body = play.bodyOf(who);
        const spot = home.get(who.key);
        if (!body || !spot) continue;
        const reel = (mob: Mob) => cast(who, body, mob, () => throwMob(mob, who, pitLanding(mob, who, body.location)));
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
        // No walks to another pit when everyone keeps to their tower.
        if (creeper && theirs && !towerOf.has(who.key) && play.random() < 0.25) {
          raids.set(who.key, { at: reelSpot(theirs, pool), until: tick + RAID_TICKS });
          continue;
        }
        const good = mobs.filter((one) => one.type !== CREEPER && !one.flying && one.pit === undefined && flat(one.entity.location, body.location) <= reach).sort((a, b) => flat(a.entity.location, body.location) - flat(b.entity.location, body.location))[0];
        if (!good) continue;
        if (play.random() < botOdds(play, 0.7)) reel(good);
        else {
          // A miss: reeled a little to the side, so it comes down beside the pit.
          const landing = pitLanding(good, who, body.location);
          const side = play.random() < 0.5 ? 1 : -1;
          const dx = landing.x - body.location.x;
          const dz = landing.z - body.location.z;
          cast(who, body, good, () => throwMob(good, who, { x: landing.x - dz * side, y: landing.y, z: landing.z + dx * side }));
        }
      }
    });
    if (sides.every((side) => side.length === 1)) return { places: placesBy(sides.map((side) => side[0].key), (key) => scores[sideOf.get(key) ?? 0]) };
    return { winner: winnerBy(scores) };
  },
};
