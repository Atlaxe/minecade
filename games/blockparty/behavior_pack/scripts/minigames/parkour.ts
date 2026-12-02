// Paired Parkour (2v2, tiled; docs/plans/block-party-minigames.md): teammates are tied together by a
// lead and cross a parkour course, each team on its own copy; when one falls (Kill Y), both go back
// to their last checkpoint. First team with both over the Finish wins; at time the team further along
// wins, and equal is a draw. The lead is the players pack's (private_packs/players) between two
// players; without it, or with a bot, a player further along than 5 blocks is tugged back toward their
// teammate, and a bot that far ahead waits. The time left shows top left, and each player sees their
// own team's checkpoints top right. Bots run the course from checkpoint to checkpoint as players do
// (common.ts, botParkour: jumping its gaps), sprinting to catch up when their teammate is ahead.
// The tug was a push once (play.push): a bot's push is an impulse up as well as along, and with it
// every tick a bot rose into the sky (the user, 2026-11-27: bots "not visible").
import type { Vector3 } from "@minecraft/server";
import type { Who } from "../bots.ts";
import { MARKUP } from "./arenas.ts";
import { BOT_RUN, BOT_WALK, botFlying, botParkour, botStop, everyTick, fellOut, flat, inside, isPlayer, moveTo, onPlan, tilesOf } from "./common.ts";
import { middleOf, type Field, type MinigameDef, type Outcome, type Play } from "./kit.ts";

/** How far apart the lead lets teammates get. */
const LEAD = 5;

/** Ties `who` to `holder` with the players pack's lead, if both are players and it's installed. True when it took. */
function leash(who: Who, holder: Who): boolean {
  try {
    const leashable = who.player?.getComponent("minecraft:leashable");
    if (!leashable || !holder.player) return false;
    leashable.leashTo(holder.player);
    return true;
  } catch {
    return false;
  }
}

function unleash(who: Who): void {
  try {
    const leashable = who.player?.getComponent("minecraft:leashable");
    if (leashable?.isLeashed) leashable.unleash();
  } catch {
    // gone
  }
}

export const PARKOUR: MinigameDef = {
  id: "parkour",
  name: "Paired Parkour",
  kind: "2v2",
  rules: "Cross the course tied to your teammate. One falls, both go back. Both over the Finish wins.",
  tutorial: [
    {
      objective: "You and your teammate are tied together. Cross the parkour course: when one of you falls, both go back to your last checkpoint. Both over the Finish wins.",
      controls: [
        { input: "move", what: "Cross together" },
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
    const tied = sides.map((side) => side.length === 2 && leash(side[1], side[0]));
    scope.add(() => sides.flat().forEach(unleash));
    /** Until when each team is being put back; its bots go a tick after its players (bots.ts: a body teleported in the same tick as a player can drop off that player's screen). */
    const restarting = sides.map(() => 0);
    const restart = (s: number, tick: number) => {
      restarting[s] = tick + 3;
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
        // One falls: both back.
        if (bodies.some((body) => body && fellOut(course, body, course.min.y, 3))) {
          restart(s, tick);
          for (const who of side) {
            play.tell(who, "A fall! Back to your checkpoint.", 30);
            who.player?.playSound("game.player.hurt", { volume: 1 });
          }
          return;
        }
        side.forEach((who, i) => {
          const body = bodies[i];
          if (!body) return;
          checkpoints.forEach((box, c) => {
            if (c > reached[s] && inside(box, body.location, 0.5)) {
              reached[s] = c;
              who.player?.playSound("note.pling", { volume: 0.8, pitch: 1.5 });
            }
          });
          if (finish && inside(finish, body.location, 0.5)) {
            if (!done[s].has(who.key)) who.player?.playSound("random.levelup", { volume: 0.8 });
            done[s].add(who.key);
          }
          else done[s].delete(who.key);
          if (isPlayer(body) || botFlying(play, who)) return;
          // A bot: the next checkpoint, then the Finish; waiting for its teammate past the lead, running to catch them up.
          const mate = bodies[1 - i];
          if (mate && flat(mate.location, body.location) > LEAD - 1 && reachedAhead(course, body.location, mate.location)) {
            botStop(play, who);
            return;
          }
          const behind = mate !== undefined && flat(mate.location, body.location) > 2 && reachedAhead(course, mate.location, body.location);
          const next = checkpoints[reached[s] + 1] ?? finish;
          if (next) botParkour(play, who, middleOf(next), behind ? BOT_RUN : BOT_WALK, 0.4);
        });
        // No lead: a player too far ahead is tugged back toward their teammate, along the ground (a bot that far ahead waits, above).
        if (!tied[s] && tick % 4 === 0 && bodies.length === 2 && bodies[0] && bodies[1] && flat(bodies[0].location, bodies[1].location) > LEAD) {
          const ahead = reachedAhead(course, bodies[0].location, bodies[1].location) ? 0 : 1;
          const player = side[ahead].player;
          const from = bodies[ahead]!.location;
          const to = bodies[1 - ahead]!.location;
          const gap = flat(from, to);
          const pull = Math.min(1, (gap - LEAD) * 0.5) / gap;
          try {
            if (player?.isOnGround) player.applyKnockback({ x: (to.x - from.x) * pull, z: (to.z - from.z) * pull }, 0);
          } catch {
            // gone
          }
        }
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
