// King of the Hill (FFA; docs/plans/block-party-minigames.md): hold the Hill. Every second you're on
// it alone scores a point; a shared second scores nobody. Hits knock others off (Knockback). A fall
// (Kill Y) puts you back at your spawn a moment later. Most points at time wins. The time shows top
// left and each player's own points top right, nobody else's (the user, 2026-11-27: nobody sees
// who's winning). Bots climb onto the hill along routes (up its steps, round what's in the way) to
// its real top, the highest ground in the Hill box (not the box's top, which may be drawn high), and
// once on it hit anyone on or at the hill in reach, holding the top when nobody is there.
import type { Vector3 } from "@minecraft/server";
import type { Who } from "../bots.ts";
import { MARKUP } from "./arenas.ts";
import { BOT_RUN, botBrawl, botRun, everyTick, fellOut, floorOf, groundAt, moveTo, nearestOf, onPlan, placesBy } from "./common.ts";
import { inOrder, middleOf, over, type MinigameDef, type Outcome, type Play, type WorldBox } from "./kit.ts";
import { sfx } from "../sounds.ts";

/** How far round the hill's edge a bot on it still goes after someone (blocks): a climber at its foot. */
const EDGE = 1.5;
/** How close a foe is for a bot off the hill to stop and fight rather than climb. */
const BOT_REACH = 2.2;

/** Where a bot stands on top of the hill: the highest ground in its box (the nearest its middle of equals), else the box's middle. */
function hillTop(play: Play, hill: WorldBox): Vector3 {
  const middle = middleOf(hill);
  let best: { at: Vector3; gap: number } | undefined;
  for (let x = hill.min.x; x <= hill.max.x; x++) {
    for (let z = hill.min.z; z <= hill.max.z; z++) {
      const y = groundAt(play.dimension, x, z, hill.min.y - 1, hill.max.y);
      if (y === undefined) continue;
      const gap = Math.hypot(x + 0.5 - middle.x, z + 0.5 - middle.z);
      if (!best || y > best.at.y || (y === best.at.y && gap < best.gap)) best = { at: { x: x + 0.5, y, z: z + 0.5 }, gap };
    }
  }
  return best?.at ?? middle;
}

/** Whether a spot is on the hill or right at its foot (EDGE blocks round it). */
function atHill(hill: WorldBox, at: Vector3): boolean {
  return at.x >= hill.min.x - EDGE && at.x < hill.max.x + 1 + EDGE && at.z >= hill.min.z - EDGE && at.z < hill.max.z + 1 + EDGE && at.y >= hill.min.y - 1 && at.y <= hill.max.y + 4;
}

export const HILL: MinigameDef = {
  id: "hill",
  name: "King of the Hill",
  kind: "ffa",
  rules: "Stand on the hill alone to score. Knock the others off.",
  tutorial: [
    {
      objective: "Every second you're on the hill alone scores a point; a shared second scores nobody. Knock the others off. Most points wins.",
      controls: [
        { input: "move", what: "Get on the hill" },
        { input: "attack", what: "Knock them off" },
        { input: "jump", what: "Climb up" },
      ],
    },
  ],
  ...onPlan("hill"),
  problem(field) {
    return field.regions(MARKUP.hill)[0] ? undefined : "its arena map has no Hill";
  },
  spawns(field, sides) {
    return inOrder(field.spawns, sides);
  },
  async play(play: Play): Promise<Outcome> {
    const { field, scope } = play;
    const hill = field.regions(MARKUP.hill)[0];
    const top = hillTop(play, hill);
    const everyone = play.sides.flat();
    const starts = new Map(everyone.map((who, i) => [who.key, field.spawns[i] ?? field.spawns[0]]));
    const strength = play.setting("knockback") / 10;
    const total = play.setting("playTime") * 20;
    const respawn = play.setting("respawn") * 20;
    const floorY = floorOf(field.spawns, field);
    const points = new Map(everyone.map((who) => [who.key, 0]));
    const lastHit = new Map<string, number>();
    const down = new Set<string>();
    play.hits("push", strength);
    for (const who of everyone) play.score(who, "Points 0");
    // Those still up, but `who`, and those of them on the hill or at its foot.
    const others = (who: Who) => play.inPlay().filter((one) => one.key !== who.key && !down.has(one.key));
    const atHillNow = (list: readonly Who[]) =>
      list.filter((one) => {
        const body = play.bodyOf(one);
        return body !== undefined && atHill(hill, body.location);
      });
    await everyTick(play, total, (tick) => {
      const onHill: Who[] = [];
      for (const who of play.inPlay()) {
        const body = play.bodyOf(who);
        if (!body || down.has(who.key)) continue;
        if (fellOut(field, body, floorY)) {
          down.add(who.key);
          play.tell(who, "You fell! Back in a moment.");
          play.dimension.playSound(sfx("game.player.hurt"), body.location, { volume: 1 });
          scope.timeout(() => {
            down.delete(who.key);
            const start = starts.get(who.key);
            if (start) moveTo(who, play.bodyOf(who), start);
          }, Math.max(1, respawn));
          continue;
        }
        const up = over(hill, body.location, 1, 2);
        if (up) onHill.push(who);
        if (who.player) continue;
        // A bot: off the hill it climbs on (unless someone's in its way), on it it holds it.
        const foes = others(who);
        const close = nearestOf(play, body.location, foes);
        if (up) botBrawl(play, who, atHillNow(foes), strength, lastHit, top);
        else if (close && close.gap <= BOT_REACH) botBrawl(play, who, foes, strength, lastHit);
        else botRun(play, who, top, BOT_RUN * 0.85, 1);
      }
      const king = onHill.length === 1 ? onHill[0] : undefined;
      if (tick % 20 === 19 && king) {
        const now = (points.get(king.key) ?? 0) + 1;
        points.set(king.key, now);
        play.score(king, `Points ${now}`);
        const kingAt = play.bodyOf(king)?.location;
        if (kingAt) play.dimension.playSound(sfx("random.orb"), kingAt, { volume: 0.5, pitch: 1.5 });
      }
      // Whoever is on the hill hears whether it's scoring for them.
      if (tick % 10 === 0) for (const who of onHill) play.tell(who, king ? "Scoring" : "Shared: nobody scores", 14);
      if (tick % 5 === 0) play.clock(total - tick);
    });
    return { places: placesBy(everyone.map((who) => who.key), (key) => points.get(key) ?? 0) };
  },
};
