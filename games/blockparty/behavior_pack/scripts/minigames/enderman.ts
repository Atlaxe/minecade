// Enderman Roulette (FFA; docs/plans/block-party-minigames.md). An Enderman stands in front of
// everyone; each round everyone stares at it while it grows restless (portal particles drawn into it,
// more as it goes, and its hum), and at a hidden moment it snaps, screaming: anyone still looking at
// it is out. Looking away first is safe, and the longer you stared the more you score: the safe
// players score in the order they looked away, the last the most (as many points as players), the
// first 1. Once you look away you're done for the round, and told so. Players out place below
// everyone still in, by when they went out; those still in after the last round place by points.
// Nobody sees the points or a clock while it plays (the snap's moment is the game). Players are held
// where they stand and only turn. Bots look away at a random moment of the round's window, now and
// then too late.
// Its particles are vanilla's portal_reverse, which needs its way in (variable.direction) from
// whoever spawns it: without it the client logged a Molang error for every particle on every frame,
// which lagged the game badly (the user, 2026-11-27). A few a second at most.
import { MolangVariableMap } from "@minecraft/server";
import { MARKUP } from "./arenas.ts";
import { botFace, botLook, botSlip, everyTick, isPlayer, lookAngle, onPlan, placesByOut, spawnIn } from "./common.ts";
import { inOrder, type MinigameDef, type Outcome, type Play } from "./kit.ts";
import { sfx } from "../sounds.ts";

/** Ticks between rounds. */
const BETWEEN = 50;
/** How often a bot looks away too late (a Medium bot's: botSlip). */
const BOT_LATE = 0.18;
/** Ticks between its particles: at the start of a round, and at the snap. */
const RESTLESS_FIRST = 8;
const RESTLESS_LAST = 2;
/** How far out its particles start before they're drawn in. */
const DRAW_FROM = 1.6;
/** Ticks between a staring bot's small head moves, and the odds a tick it gives in once most have looked away (past half the shortest snap). */
const BOT_FIDGET = 12;
const BOT_FOLLOW = 0.04;

export const ENDERMAN: MinigameDef = {
  id: "enderman",
  name: "Enderman Roulette",
  kind: "ffa",
  // Where a bot looks is the game (who looked away, when): no idle glances.
  botsIdle: false,
  rules: "Stare at the Enderman, and look away before it snaps. The longer you stare, the more you score.",
  tutorial: [
    {
      objective: "Stare at the Enderman and look away before it snaps: anyone still looking is out. The last to look away scores the most.",
      controls: [{ input: "move", what: "You only turn: look away with the mouse or stick" }],
    },
  ],
  ...onPlan("enderman"),
  problem(field) {
    return field.points(MARKUP.enderman)[0] ? undefined : "its arena map has no Enderman";
  },
  spawns(field, sides) {
    return inOrder(field.spawns, sides);
  },
  async play(play: Play): Promise<Outcome> {
    const { field, scope, dimension } = play;
    const spot = field.points(MARKUP.enderman)[0];
    const head = { x: spot.x, y: spot.y + 2.6, z: spot.z };
    const everyone = play.sides.flat();
    spawnIn(play, "blockparty:enderman", spot, spot.yaw ?? 180, "");
    const rounds = play.setting("rounds");
    const cone = play.setting("cone");
    const snapMin = play.setting("snapMin") * 2;
    const snapMax = Math.max(snapMin + 1, play.setting("snapMax") * 2);
    const points = new Map(everyone.map((who) => [who.key, 0]));
    const outAt = new Map<string, number>();
    // Held where they stand for the whole game: only turning.
    for (const who of everyone) play.freeze(who, (snapMax + BETWEEN + 40) * rounds + 200);
    const looking = (who: (typeof everyone)[number]) => {
      const body = play.bodyOf(who);
      return body ? lookAngle(body, head) <= cone : false;
    };
    /** One portal particle drawn into the Enderman from a little way out. */
    const restless = () => {
      const angle = play.random() * Math.PI * 2;
      const rise = play.random() * 2 - 1;
      const flatness = Math.sqrt(1 - rise * rise);
      const variables = new MolangVariableMap();
      variables.setVector3("variable.direction", { x: Math.cos(angle) * flatness * DRAW_FROM, y: rise * DRAW_FROM, z: Math.sin(angle) * flatness * DRAW_FROM });
      try {
        dimension.spawnParticle("minecraft:portal_reverse_particle", { x: spot.x + (play.random() - 0.5) * 0.6, y: spot.y + 0.8 + play.random() * 2, z: spot.z + (play.random() - 0.5) * 0.6 }, variables);
      } catch {
        // unloaded
      }
    };
    for (let round = 1; round <= rounds && !scope.disposed; round++) {
      const left = play.inPlay();
      if (left.length <= 1 && everyone.length > 1) break;
      const snap = snapMin + Math.floor(play.random() * (snapMax - snapMin));
      // Bots stare first, then look away at their moment (some too late).
      const botAway = new Map(left.filter((who) => !who.player).map((who) => [who.key, play.random() < botSlip(play, BOT_LATE) ? snap + 5 : Math.floor(play.random() * snap * 0.95)]));
      for (const who of left) {
        const body = play.bodyOf(who);
        if (body && !isPlayer(body)) botLook(play, who, head);
      }
      play.notice(`Round ${round}: stare at it...`, 40);
      await scope.wait(30);
      /** Who looked away, in order. */
      const away: string[] = [];
      const lookAway = (who: (typeof everyone)[number]) => {
        away.push(who.key);
        play.tell(who, "You looked away: safe", 60);
      };
      for (const who of left) if (!looking(who)) lookAway(who);
      await everyTick(play, snap, (tick) => {
        for (const who of play.inPlay()) {
          if (away.includes(who.key)) continue;
          const body = play.bodyOf(who);
          if (!body) continue;
          if (!isPlayer(body)) {
            // Like a player: its eyes wander a little on the Enderman, and it gets nervous once most of the others have looked away.
            const nervous = tick > snapMin / 2 && away.length * 2 >= play.inPlay().length && play.random() < BOT_FOLLOW;
            if (tick >= (botAway.get(who.key) ?? snap) || nervous) {
              botFace(body, { x: body.location.x * 2 - head.x, y: body.location.y, z: body.location.z * 2 - head.z });
              lookAway(who);
            } else if (tick % BOT_FIDGET === 0) botLook(play, who, { x: head.x + (play.random() - 0.5) * 0.8, y: head.y + (play.random() - 0.5) * 0.6, z: head.z + (play.random() - 0.5) * 0.8 });
            continue;
          }
          if (!looking(who)) lookAway(who);
        }
        // Restless: more as it goes.
        const every = Math.round(RESTLESS_FIRST - ((RESTLESS_FIRST - RESTLESS_LAST) * tick) / snap);
        if (tick % Math.max(RESTLESS_LAST, every) === 0) restless();
        if (tick % 20 === 0) {
          try {
            dimension.playSound(sfx("mob.endermen.idle"), spot, { volume: 1 + tick / snap });
          } catch {
            // unloaded
          }
        }
      });
      if (scope.disposed) break;
      try {
        dimension.playSound(sfx("mob.endermen.scream"), spot, { volume: 3 });
      } catch {
        // unloaded
      }
      for (const who of play.inPlay()) {
        if (away.includes(who.key)) continue;
        outAt.set(who.key, round);
        play.tell(who, "It caught you looking!");
        play.out(who);
      }
      // The safe score in the order they looked away: the first 1, the last the most.
      away.forEach((key, i) => {
        if (!outAt.has(key)) points.set(key, (points.get(key) ?? 0) + i + 1);
      });
      await scope.wait(BETWEEN);
    }
    return { places: placesByOut(everyone.map((who) => who.key), outAt, (key) => points.get(key) ?? 0) };
  },
};
