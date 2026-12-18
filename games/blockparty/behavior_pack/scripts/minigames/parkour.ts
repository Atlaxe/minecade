// Paired Parkour (2v2; docs/plans/block-party-minigames.md): teammates are chained together by an
// elastic rope and cross a parkour course, each team on its own: the map holds both courses side by
// side, each with its spawn and its Finish (the user, 2026-12-17: no longer tiled). The rope has SLACK blocks of
// give; past that a spring pulls the player ahead back (and the one behind forward), harder the
// further it stretches. A player who falls off hangs from the rope while their teammate stands on a
// block (the rope holds and draws them up); when neither stands on a block for a moment, both go back
// to the start. Players may only land on SAFE blocks (the user's: ice, packed and blue ice, ladders,
// slime, pale moss, and white wool in the igloo): landing on any other block is out of the course, and
// both go back to the start too (no checkpoints, the user, 2026-12-16), as does a fall below Kill Y.
// Both teammates inside the Finish (the igloo) wins; at time the team nearer it wins, and equal is a
// draw. The rope is drawn in particles. The time left shows top left. Bots run the course to the
// Finish as players do (common.ts,
// botParkour: jumping its gaps, landing only on the safe blocks: botsStandOnly); paired with a player, a
// bot walks their own way a couple of blocks behind instead, jumping where they jumped and landing where they landed, and into the Finish once they're in (the user, 2026-12-17); sprinting to catch up when their teammate is ahead, waiting while the
// rope is taut and their teammate hangs, and drawn up by the rope when they hang themselves.
// The pull is applyKnockback every other tick for a player (a bot's push is an impulse up as well as
// along, and with it every tick a bot rose into the sky; a bot gets moveBot only for being drawn up).
import type { Entity, Player, Vector3 } from "@minecraft/server";
import { moveBot, type Who } from "../bots.ts";
import { MARKUP } from "./arenas.ts";
import { BOT_RUN, BOT_WALK, blockId, botFlying, botParkour, botsStandOnly, botStop, everyTick, fellOut, flat, inside, isPlayer, moveTo, onPlan, standing, stepToward, tilesOf, walkThrough } from "./common.ts";
import { middleOf, type Field, type MinigameDef, type Outcome, type Play } from "./kit.ts";
import { sfx } from "../sounds.ts";

/** How far apart (blocks) teammates get before the rope goes taut. */
const SLACK = 5;
/** How hard a hanger's taut rope draws its standing partner toward it (the hanger's own pull is 1). */
const ANCHOR_PULL = 0.35;
/** Ticks neither teammate stands on a block before both go back. */
const HANG_TICKS = 25;
/** Ticks standing on a block that isn't safe before both go back (one more than a landing's misread). */
const WRONG_TICKS = 1;
/** How close behind its player teammate a bot keeps (blocks). */
const FOLLOW_GAP = 2;
/** A player's way kept for their bot teammate: a point each time they've moved this far, or left or met the ground. */
const TRAIL_STEP = 0.25;
/** Two ground points further apart than this were a jump (the player came back up on the rope, say). */
const TRAIL_JUMP = 1.2;

/** A point of a player's way: where they were, and whether on the ground. */
interface TrailPoint {
  at: Vector3;
  ground: boolean;
}
/** How far below its teammate a hanging player can get before the rope is taken to have failed. */
const ROPE_FAIL = 12;
/** The blocks a player may stand on (the igloo's floor is white wool). */
export const SAFE = /^minecraft:(ice|packed_ice|blue_ice|ladder|slime|pale_moss_block|pale_moss_carpet|white_wool)$/;
const FEET = [[0, 0], [0.25, 0.25], [-0.25, 0.25], [0.25, -0.25], [-0.25, -0.25]];

/** The block a body stands on (the first solid one under its feet), or "" when there is none. */
function groundOf(play: Play, body: { location: Vector3 }): string {
  const { x, y, z } = body.location;
  for (const [ox, oz] of FEET) {
    const id = blockId(play.dimension, { x: x + ox, y: y - 0.5, z: z + oz });
    // A ladder is walked through, but standing on one's top is on the course.
    if (!walkThrough(id) || id === "minecraft:ladder") return id;
  }
  return "";
}

/** A spring's pull from `from` toward `to` for a stretch past the slack: horizontal strength and a lift. */
function pull(from: Vector3, to: Vector3, stretch: number, hang: boolean) {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const flatGap = Math.hypot(dx, dz) || 1;
  const strength = Math.min(0.6, stretch * 0.15);
  return { x: (dx / flatGap) * strength, z: (dz / flatGap) * strength, up: hang ? Math.min(0.6, 0.1 + stretch * 0.12) : 0 };
}

export const PARKOUR: MinigameDef = {
  id: "parkour",
  name: "Paired Parkour",
  kind: "2v2",
  rules: "Cross the course chained to your teammate by an elastic rope. Land only on ice, ladders, slime or pale moss. Both in the igloo wins.",
  tutorial: [
    {
      objective: "You and your teammate are chained by an elastic rope: go too far ahead and it pulls you back, and if you fall you hang from it while your teammate holds on. Land only on ice, ladders, slime and pale moss: anything else, or both of you falling, sends you both back to the start. Both in the igloo wins.",
    },
  ],
  ...onPlan("parkour"),
  problem(field) {
    return field.regions(MARKUP.finish)[0] ? undefined : "its arena map has no Finish";
  },
  spawns(field, sides) {
    return sides.map((count, i) => courseOf(field, i).spawns.slice(0, count));
  },
  async play(play: Play): Promise<Outcome> {
    const { scope, sides, field } = play;
    const courses: Field[] = sides.map((_, i) => courseOf(field, i));
    const total = play.setting("playTime") * 20;
    // Bots land only where players may.
    botsStandOnly(play, SAFE);
    /** Who's over the Finish. */
    const done = sides.map(() => new Set<string>());
    /** Ticks each teammate has stood on a wrong block, and each team has had neither on a block. */
    const wrong = sides.map(() => [0, 0]);
    const hung = sides.map(() => 0);
    /** Until when each team is being put back; its bots go a tick after its players (bots.ts: a body teleported in the same tick as a player can drop off that player's screen). */
    const restarting = sides.map(() => 0);
    /** Each team's player's way, for a bot paired with them to walk and jump just as they did (the user, 2026-12-17). */
    const trails = sides.map((): TrailPoint[] => []);
    /** Bots partway through copying a jump. */
    const jumping = new Set<string>();
    const keepTrail = (trail: TrailPoint[], body: Entity) => {
      const at = { ...body.location };
      const ground = isPlayer(body) && body.isOnGround;
      const last = trail[trail.length - 1];
      // In the air every tick is kept: the bot flies the same arc (a slime bounce too).
      if (last && ground && last.ground && Math.hypot(at.x - last.at.x, at.y - last.at.y, at.z - last.at.z) < TRAIL_STEP) return;
      // A ground point far from the last one: a jump the bot makes too.
      if (last && ground && last.ground && flat(last.at, at) > TRAIL_JUMP) trail.push({ at: last.at, ground: false });
      trail.push({ at, ground });
    };
    /** A bot's tick on its player teammate's way: walk it, jump where they jumped, never nearer them than FOLLOW_GAP. */
    const followTrail = (who: Who, body: Entity, trail: TrailPoint[], mate: Entity) => {
      // Points it stands on are behind it.
      while (trail[0]?.ground && flat(trail[0].at, body.location) < 0.4 && Math.abs(trail[0].at.y - body.location.y) < 0.8) trail.shift();
      const next = trail[0];
      if (!next || (next.ground && flat(next.at, mate.location) < FOLLOW_GAP)) {
        botStop(play, who);
        return;
      }
      // Quick to keep up (the user, 2026-12-17: a slime jump needs it close behind).
      const pace = flat(mate.location, body.location) > FOLLOW_GAP + 1.5 ? BOT_RUN : BOT_WALK;
      if (next.ground) {
        // Far off the way (pushed, pulled by the rope): back onto it by a route.
        if (flat(next.at, body.location) > 3) botParkour(play, who, next.at, pace, 0.4);
        else if (stepToward(body, next.at, pace, 0.3)) trail.shift();
        return;
      }
      // A jump: from where they took off, each tick where they were in the air, as they flew it.
      if (!jumping.has(who.key) && !standing(body)) {
        botStop(play, who);
        return;
      }
      jumping.add(who.key);
      moveBot(body, next.at.x - body.location.x, next.at.y - body.location.y, next.at.z - body.location.z);
      trail.shift();
      if (!trail[0] || trail[0].ground) jumping.delete(who.key);
    };
    const restart = (s: number, tick: number) => {
      trails[s].length = 0;
      for (const who of sides[s]) jumping.delete(who.key);
      restarting[s] = tick + 3;
      wrong[s] = [0, 0];
      hung[s] = 0;
      const course = courses[s];
      sides[s].forEach((who, i) => {
        const spot = course.spawns[i] ?? course.spawns[0];
        if (who.player) moveTo(who, play.bodyOf(who), spot);
        else scope.timeout(() => moveTo(who, play.bodyOf(who), spot), 1);
      });
    };
    let winner: number | undefined;
    await everyTick(play, total, (tick) => {
      sides.forEach((side, s) => {
        const course = courses[s];
        const finish = course.regions(MARKUP.finish)[0];
        const bodies = side.map((who) => play.bodyOf(who));
        if (tick < restarting[s]) return;
        // The rope: who stands on a block, who stands on a wrong one, and who hangs.
        const grounds = bodies.map((body) => (body && standing(body) ? groundOf(play, body) : undefined));
        const held = grounds.map((id) => id !== undefined && SAFE.test(id));
        grounds.forEach((id, i) => {
          wrong[s][i] = id !== undefined && id !== "" && !SAFE.test(id) ? wrong[s][i] + 1 : 0;
        });
        const [a, b] = bodies;
        const pair = side.length === 2 && a !== undefined && b !== undefined;
        hung[s] = pair && !held[0] && !held[1] ? hung[s] + 1 : 0;
        const failed = pair
          ? hung[s] > HANG_TICKS || wrong[s].some((n) => n > WRONG_TICKS) || Math.abs(a.location.y - b.location.y) > ROPE_FAIL || bodies.some((body) => body && fellOut(course, body, course.min.y, 3))
          : wrong[s].some((n) => n > WRONG_TICKS) || bodies.some((body) => body && fellOut(course, body, course.min.y, 3));
        if (failed) {
          restart(s, tick);
          for (const who of side) {
            play.tell(who, "Off the course! Back to the start.", 30);
            who.player?.playSound(sfx("game.player.hurt"), { volume: 1 });
          }
          return;
        }
        // Hanging: off every block, below a teammate who stands on one.
        const hanging = pair ? [0, 1].map((i) => !held[i] && held[1 - i] && bodies[i]!.location.y < bodies[1 - i]!.location.y - 1) : [false, false];
        if (pair && tick % 2 === 0) ropeTick(play, a, b, hanging, reachedAhead(course, a.location, b.location) ? 0 : 1);
        side.forEach((who, i) => {
          const body = bodies[i];
          if (body && who.player && !hanging[i]) keepTrail(trails[s], body);
        });
        side.forEach((who, i) => {
          const body = bodies[i];
          if (!body) return;
          if (finish && inside(finish, body.location, 0.5)) {
            if (!done[s].has(who.key)) who.player?.playSound(sfx("random.levelup"), { volume: 0.8 });
            done[s].add(who.key);
          }
          else done[s].delete(who.key);
          if (isPlayer(body) || botFlying(play, who)) return;
          // A bot: to the Finish; waiting for its teammate past the lead, running to catch them up.
          const mate = bodies[1 - i];
          // Hanging, the rope draws it up; its teammate hanging, it holds still.
          if (hanging[i]) return;
          if (hanging[1 - i] || (mate && flat(mate.location, body.location) > SLACK - 1 && reachedAhead(course, body.location, mate.location))) {
            botStop(play, who);
            return;
          }
          // Paired with a player, it follows their lead: after them, a little behind, by their own jumps (the user, 2026-12-17).
          const mateWho = side[1 - i];
          if (mate && mateWho?.player && !(finish && inside(finish, mate.location, 0.5))) {
            followTrail(who, body, trails[s], mate);
            return;
          }
          const behind = mate !== undefined && flat(mate.location, body.location) > 2 && reachedAhead(course, mate.location, body.location);
          if (finish) botParkour(play, who, middleOf(finish), behind ? BOT_RUN : BOT_WALK, 0.4);
        });
        if (done[s].size >= side.length && winner === undefined) winner = s;
      });
      if (tick % 5 === 0) play.clock(total - tick);
      return winner !== undefined;
    });
    if (winner !== undefined) return { winner };
    // Further along: how close the nearer of each team is to its Finish.
    const along = sides.map((side, s) => {
      const finish = courses[s].regions(MARKUP.finish)[0];
      const gaps = side.map((who) => play.bodyOf(who)).map((body) => (body && finish ? flat(body.location, middleOf(finish)) : 999));
      return -Math.round(Math.min(...gaps));
    });
    return { winner: along[0] === along[1] ? undefined : along[0] > along[1] ? 0 : 1 };
  },
};

/**
 * Team `side`'s course: the map holds both side by side (the user, 2026-12-17: not tiled). Its spawn
 * (a pair of spawns each when the map has 4, else one for both teammates) and the Finish nearest it.
 */
function courseOf(field: Field, side: number): Field {
  const tiles = tilesOf(field);
  if (tiles.length > 1) return tiles[side] ?? tiles[0];
  const spawns = field.spawns.length >= 4 ? field.spawns.slice(side * 2, side * 2 + 2) : [field.spawns[side] ?? field.spawns[0]].filter((spot) => spot !== undefined);
  const start = spawns[0];
  const finishes = field.regions(MARKUP.finish);
  const finish = start ? [...finishes].sort((a, b) => flat(middleOf(a), start) - flat(middleOf(b), start))[0] : finishes[side];
  return {
    ...field,
    spawns: spawns.length === 1 ? [spawns[0], spawns[0]] : spawns,
    regions: (name) => (name === MARKUP.finish ? (finish ? [finish] : []) : field.regions(name)),
  };
}

/** Whether `at` is further along the course than `mate` (it waits for them): nearer the course's far end. */
function reachedAhead(course: Field, at: Vector3, mate: Vector3): boolean {
  const finish = course.regions(MARKUP.finish)[0];
  if (!finish) return false;
  const goal = middleOf(finish);
  return flat(at, goal) < flat(mate, goal);
}

/** The rope for one tick: drawn in particles, and pulling when stretched past SLACK (a hanging player up, else the leader back and the other forward). */
function ropeTick(play: Play, a: Entity, b: Entity, hanging: boolean[], lead: number): void {
  const bodies = [a, b];
  const dx = b.location.x - a.location.x;
  const dy = b.location.y - a.location.y;
  const dz = b.location.z - a.location.z;
  const dist = Math.hypot(dx, dy, dz);
  const stretch = dist - SLACK;
  const points = Math.max(2, Math.min(12, Math.ceil(dist / 0.7)));
  try {
    for (let n = 0; n <= points; n++) {
      const t = n / points;
      play.dimension.spawnParticle(stretch > 0 ? "minecraft:redstone_wire_dust_particle" : "minecraft:basic_smoke_particle", { x: a.location.x + dx * t, y: a.location.y + 1 + dy * t, z: a.location.z + dz * t });
    }
  } catch {
    // unloaded
  }
  if (stretch <= 0) return;
  // Who is pulled toward whom, and how hard: a hanger is held up by the rope, and its partner drawn a little
  // toward it (the user, 2026-12-17: only the one who jumped was pulled); otherwise the leader fully, the trailer a little.
  const hanger = hanging[0] ? 0 : 1;
  const pulls = hanging[0] || hanging[1] ? [[hanger, 1, true], [1 - hanger, ANCHOR_PULL, false]] : [[lead, 1, false], [1 - lead, 0.4, false]];
  for (const [i, scale, hang] of pulls as [number, number, boolean][]) {
    const from = bodies[i].location;
    const to = bodies[1 - i].location;
    const force = pull(from, to, stretch * scale, hang);
    try {
      if (isPlayer(bodies[i])) (bodies[i] as Player).applyKnockback({ x: force.x, z: force.z }, force.up);
      else if (hang) moveBot(bodies[i], force.x * 0.5, 0.3, force.z * 0.5);
      else if (hanging[0] || hanging[1]) moveBot(bodies[i], force.x * 0.5, bodies[i].getVelocity().y, force.z * 0.5);
    } catch {
      // gone
    }
  }
}
