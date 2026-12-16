// Paired Parkour (2v2, tiled; docs/plans/block-party-minigames.md): teammates are chained together by an
// elastic rope and cross a parkour course, each team on its own copy. The rope has SLACK blocks of
// give; past that a spring pulls the player ahead back (and the one behind forward), harder the
// further it stretches. A player who falls off hangs from the rope while their teammate stands on a
// block (the rope holds and draws them up); when neither stands on a block for a moment, both go back
// to their last checkpoint. Players may only stand on SAFE blocks (light blue glass, ice, pale moss;
// white wool in the igloo): standing on any other block for a moment is a fall too. Both teammates
// inside the Finish (the igloo) wins; at time the team further along wins, and equal is a draw. The
// rope is drawn in particles. The time left shows top left, and each player sees their own team's
// checkpoints top right. Bots run the course from checkpoint to checkpoint as players do (common.ts,
// botParkour: jumping its gaps), sprinting to catch up when their teammate is ahead, waiting while the
// rope is taut and their teammate hangs, and drawn up by the rope when they hang themselves.
// The pull is applyKnockback every other tick for a player (a bot's push is an impulse up as well as
// along, and with it every tick a bot rose into the sky; a bot gets moveBot only for being drawn up).
import type { Entity, Player, Vector3 } from "@minecraft/server";
import { moveBot } from "../bots.ts";
import { MARKUP } from "./arenas.ts";
import { BOT_RUN, BOT_WALK, blockId, botFlying, botParkour, botStop, everyTick, fellOut, flat, inside, isPlayer, moveTo, onPlan, standing, tilesOf, walkThrough } from "./common.ts";
import { middleOf, type Field, type MinigameDef, type Outcome, type Play } from "./kit.ts";
import { sfx } from "../sounds.ts";

/** How far apart (blocks) teammates get before the rope goes taut. */
const SLACK = 5;
/** Ticks neither teammate stands on a block before both go back. */
const HANG_TICKS = 25;
/** Ticks standing on a block that isn't safe before both go back. */
const WRONG_TICKS = 10;
/** How far below its teammate a hanging player can get before the rope is taken to have failed. */
const ROPE_FAIL = 12;
/** The blocks a player may stand on (the igloo's floor is white wool). */
export const SAFE = /^minecraft:(light_blue_stained_glass|ice|packed_ice|blue_ice|pale_moss_block|white_wool)$/;
const FEET = [[0, 0], [0.25, 0.25], [-0.25, 0.25], [0.25, -0.25], [-0.25, -0.25]];

/** The block a body stands on (the first solid one under its feet), or "" when there is none. */
function groundOf(play: Play, body: { location: Vector3 }): string {
  const { x, y, z } = body.location;
  for (const [ox, oz] of FEET) {
    const id = blockId(play.dimension, { x: x + ox, y: y - 0.5, z: z + oz });
    if (!walkThrough(id)) return id;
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
  rules: "Cross the course chained to your teammate by an elastic rope. Stand only on light blue glass, ice or pale moss. Both in the igloo wins.",
  tutorial: [
    {
      objective: "You and your teammate are chained by an elastic rope: go too far ahead and it pulls you back, and if you fall you hang from it while your teammate holds on. You can only stand on light blue glass, ice and pale moss. If you both fall, you both go back to your last checkpoint. Both in the igloo wins.",
      controls: [
        { input: "move", what: "Cross together, not too far apart" },
        { input: "jump", what: "Jump the gaps" },
        { input: "sprint", what: "Run" },
      ],
    },
  ],
  ...onPlan("parkour"),
  problem(field) {
    return field.regions(MARKUP.finish)[0] ? undefined : "its arena map has no Finish";
  },
  spawns(field, sides) {
    const tiles = tilesOf(field);
    return sides.map((count, i) => (tiles[i] ?? tiles[0]).spawns.slice(0, count));
  },
  async play(play: Play): Promise<Outcome> {
    const { scope, sides, field } = play;
    const tiles = tilesOf(field);
    const courses: Field[] = sides.map((_, i) => tiles[i] ?? tiles[0]);
    const total = play.setting("playTime") * 20;
    /** Each team's last checkpoint (-1: the start), and who's over the Finish. */
    const reached = sides.map(() => -1);
    const done = sides.map(() => new Set<string>());
    /** Ticks each teammate has stood on a wrong block, and each team has had neither on a block. */
    const wrong = sides.map(() => [0, 0]);
    const hung = sides.map(() => 0);
    /** Until when each team is being put back; its bots go a tick after its players (bots.ts: a body teleported in the same tick as a player can drop off that player's screen). */
    const restarting = sides.map(() => 0);
    const restart = (s: number, tick: number) => {
      restarting[s] = tick + 3;
      wrong[s] = [0, 0];
      hung[s] = 0;
      const course = courses[s];
      const checkpoint = course.regions(MARKUP.checkpoints)[reached[s]];
      sides[s].forEach((who, i) => {
        const spot = checkpoint ? { ...middleOf(checkpoint), x: middleOf(checkpoint).x + (i === 0 ? -0.6 : 0.6) } : (course.spawns[i] ?? course.spawns[0]);
        if (who.player) moveTo(who, play.bodyOf(who), spot);
        else scope.timeout(() => moveTo(who, play.bodyOf(who), spot), 1);
      });
    };
    /** Each team's checkpoints as its players last saw them top right. */
    const shown = sides.map(() => -2);
    let winner: number | undefined;
    await everyTick(play, total, (tick) => {
      sides.forEach((side, s) => {
        const course = courses[s];
        const checkpoints = course.regions(MARKUP.checkpoints);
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
          ? hung[s] > HANG_TICKS || wrong[s].some((n) => n > WRONG_TICKS) || Math.abs(a.location.y - b.location.y) > ROPE_FAIL
          : bodies.some((body) => body && fellOut(course, body, course.min.y, 3));
        if (failed) {
          restart(s, tick);
          for (const who of side) {
            play.tell(who, "A fall! Back to your checkpoint.", 30);
            who.player?.playSound(sfx("game.player.hurt"), { volume: 1 });
          }
          return;
        }
        // Hanging: off every block, below a teammate who stands on one.
        const hanging = pair ? [0, 1].map((i) => !held[i] && held[1 - i] && bodies[i]!.location.y < bodies[1 - i]!.location.y - 1) : [false, false];
        if (pair && tick % 2 === 0) ropeTick(play, a, b, hanging, reachedAhead(course, a.location, b.location) ? 0 : 1);
        side.forEach((who, i) => {
          const body = bodies[i];
          if (!body) return;
          checkpoints.forEach((box, c) => {
            if (c > reached[s] && inside(box, body.location, 0.5)) {
              reached[s] = c;
              who.player?.playSound(sfx("note.pling"), { volume: 0.8, pitch: 1.5 });
            }
          });
          if (finish && inside(finish, body.location, 0.5)) {
            if (!done[s].has(who.key)) who.player?.playSound(sfx("random.levelup"), { volume: 0.8 });
            done[s].add(who.key);
          }
          else done[s].delete(who.key);
          if (isPlayer(body) || botFlying(play, who)) return;
          // A bot: the next checkpoint, then the Finish; waiting for its teammate past the lead, running to catch them up.
          const mate = bodies[1 - i];
          // Hanging, the rope draws it up; its teammate hanging, it holds still.
          if (hanging[i]) return;
          if (hanging[1 - i] || (mate && flat(mate.location, body.location) > SLACK - 1 && reachedAhead(course, body.location, mate.location))) {
            botStop(play, who);
            return;
          }
          const behind = mate !== undefined && flat(mate.location, body.location) > 2 && reachedAhead(course, mate.location, body.location);
          const next = checkpoints[reached[s] + 1] ?? finish;
          if (next) botParkour(play, who, middleOf(next), behind ? BOT_RUN : BOT_WALK, 0.4);
        });
        if (shown[s] !== reached[s] && checkpoints.length > 0) {
          shown[s] = reached[s];
          for (const who of side) play.score(who, `Checkpoints ${reached[s] + 1} of ${checkpoints.length}`);
        }
        if (done[s].size >= side.length && winner === undefined) winner = s;
      });
      if (tick % 5 === 0) play.clock(total - tick);
      return winner !== undefined;
    });
    if (winner !== undefined) return { winner };
    // Further along: checkpoints, then how close the nearer of each team is to its next one.
    const along = sides.map((side, s) => {
      const course = courses[s];
      const next = course.regions(MARKUP.checkpoints)[reached[s] + 1] ?? course.regions(MARKUP.finish)[0];
      const gaps = side.map((who) => play.bodyOf(who)).map((body) => (body && next ? flat(body.location, middleOf(next)) : 999));
      return reached[s] * 1000 - Math.round(Math.min(...gaps));
    });
    return { winner: along[0] === along[1] ? undefined : along[0] > along[1] ? 0 : 1 };
  },
};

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
  // Who is pulled toward whom, and how hard: a hanger is held up by the rope; otherwise the leader fully, the trailer a little.
  const pulls = hanging[0] || hanging[1] ? [[hanging[0] ? 0 : 1, 1, true]] : [[lead, 1, false], [1 - lead, 0.4, false]];
  for (const [i, scale, hang] of pulls as [number, number, boolean][]) {
    const from = bodies[i].location;
    const to = bodies[1 - i].location;
    const force = pull(from, to, stretch * scale, hang);
    try {
      if (isPlayer(bodies[i])) (bodies[i] as Player).applyKnockback({ x: force.x, z: force.z }, force.up);
      else if (hang) moveBot(bodies[i], force.x * 0.5, 0.3, force.z * 0.5);
    } catch {
      // gone
    }
  }
}
