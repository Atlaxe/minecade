// Enderman Roulette (FFA; docs/plans/block-party-minigames.md; reworked 2026-12-17 from the user's
// look). An Enderman stands in front of everyone; each round "Start Staring" comes up as a title and
// everyone stares at it, scoring like King of the Hill: points go up every moment you stare (your own
// score top right), and you can look away and back as you like. At a hidden moment it snaps, its face
// angry (its scary face) and screaming: anyone looking at it then is out. Before it snaps it grows
// restless (portal particles drawn into it and its hum), but only in a warning before the snap, which
// is shorter and less to be trusted each round: later, sometimes late or missing, sometimes a false
// alarm. At most 5 rounds. Players out place below everyone still in, by when they went out; those
// still in after the last round place by points. Players are held where they stand and only turn.
// Bots stare and look away like players, more cautious when the particles come, now and then too late.
// Its particles are vanilla's portal_reverse, which needs its way in (variable.direction) from
// whoever spawns it: without it the client logged a Molang error for every particle on every frame,
// which lagged the game badly (the user, 2026-11-27). A few a second at most.
import { MolangVariableMap } from "@minecraft/server";
import { MARKUP } from "./arenas.ts";
import { botFace, botLook, botSlip, everyTick, isPlayer, lookAngle, onPlan, placesByOut, spawnIn } from "./common.ts";
import { inOrder, type MinigameDef, type Outcome, type Play } from "./kit.ts";
import { sfx } from "../sounds.ts";

/** Ticks between rounds, and the most rounds (the user, 2026-12-17). */
const BETWEEN = 50;
const MOST_ROUNDS = 5;
/** How often a bot looks away too late (a Medium bot's: botSlip). */
const BOT_LATE = 0.18;
/** Ticks between its particles as the warning starts, and at the snap. */
const RESTLESS_FIRST = 6;
const RESTLESS_LAST = 2;
/** The warning before the snap, in ticks: the first round's, and the last's. */
const WARN_FIRST = 60;
const WARN_LAST = 15;
/** How far off the warning's start may be, in ticks, by the last round (none in the first), and the odds by then of no warning or a false one. */
const WARN_DRIFT = 20;
const WARN_MISS = 0.25;
const FALSE_ALARM = 0.35;
/** Ticks staring takes for a point. */
const POINT_EVERY = 5;
/** How far out its particles start before they're drawn in. */
const DRAW_FROM = 1.6;
/** Ticks between a bot's small head moves while it stares, and its odds a tick of looking away (or back) when calm and when it sees particles. */
const BOT_FIDGET = 12;
const BOT_GLANCE = 0.01;
const BOT_SPOOKED = 0.15;
const BOT_BACK = 0.04;
/** The Enderman's angry face (its client entity's scary face). */
const ANGRY = "blockparty:angry";

export const ENDERMAN: MinigameDef = {
  id: "enderman",
  name: "Enderman Roulette",
  kind: "ffa",
  // Where a bot looks is the game (who looked away, when): no idle glances.
  botsIdle: false,
  rules: "Stare at the Enderman to score, and look away before it snaps. The longer you stare, the more you score.",
  tutorial: [
    {
      objective: "Stare at the Enderman to score points, and look away before it snaps: anyone looking then is out. Watch for its particles.",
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
    const enderman = spawnIn(play, "blockparty:enderman", spot, spot.yaw ?? 180, "");
    const angry = (on: boolean) => {
      try {
        enderman?.setProperty(ANGRY, on);
      } catch {
        // gone
      }
    };
    const rounds = Math.min(MOST_ROUNDS, play.setting("rounds"));
    const cone = play.setting("cone");
    const snapMin = play.setting("snapMin") * 2;
    const snapMax = Math.max(snapMin + 1, play.setting("snapMax") * 2);
    const points = new Map(everyone.map((who) => [who.key, 0]));
    const stared = new Map(everyone.map((who) => [who.key, 0]));
    const outAt = new Map<string, number>();
    const score = (who: (typeof everyone)[number]) => play.score(who, `${points.get(who.key) ?? 0} points`);
    for (const who of everyone) score(who);
    // Held where they stand for the whole game: only turning.
    for (const who of everyone) play.freeze(who, (snapMax + BETWEEN + 40) * rounds + 200);
    /** Bots looking at it now (a bot's look is the game's to say). */
    const botStaring = new Set<string>();
    const looking = (who: (typeof everyone)[number]) => {
      if (!who.player) return botStaring.has(who.key);
      const body = play.bodyOf(who);
      return body ? lookAngle(body, head) <= cone : false;
    };
    const stare = (who: (typeof everyone)[number], on: boolean) => {
      const body = play.bodyOf(who);
      if (!body || isPlayer(body)) return;
      if (on) {
        botStaring.add(who.key);
        botLook(play, who, head);
      } else {
        botStaring.delete(who.key);
        botFace(body, { x: body.location.x * 2 - head.x, y: body.location.y, z: body.location.z * 2 - head.z });
      }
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
      angry(false);
      const snap = snapMin + Math.floor(play.random() * (snapMax - snapMin));
      // The warning: shorter each round, and by the last, off by more, sometimes missing, sometimes a false alarm.
      const late = rounds > 1 ? (round - 1) / (rounds - 1) : 0;
      const warn = Math.round(WARN_FIRST - (WARN_FIRST - WARN_LAST) * late);
      const drift = Math.round((play.random() - 0.5) * 2 * WARN_DRIFT * late);
      const warnAt = play.random() < WARN_MISS * late ? Infinity : Math.max(0, snap - warn + drift);
      const falseAt = play.random() < FALSE_ALARM * late ? Math.floor(play.random() * Math.max(1, snap - warn * 2)) : -1;
      // Bots that slip look back at it too late.
      const slips = new Set(left.filter((who) => !who.player && play.random() < botSlip(play, BOT_LATE)).map((who) => who.key));
      for (const who of left) stare(who, true);
      play.title("Start Staring", "", 40);
      await scope.wait(20);
      await everyTick(play, snap, (tick) => {
        const warned = (tick >= warnAt && tick < snap) || (falseAt >= 0 && tick >= falseAt && tick < falseAt + warn / 2);
        for (const who of play.inPlay()) {
          if (!who.player) {
            const body = play.bodyOf(who);
            if (!body) continue;
            if (botStaring.has(who.key)) {
              // Particles make it nervous; a slipping bot stays on regardless.
              if (!slips.has(who.key) && play.random() < (warned ? BOT_SPOOKED : BOT_GLANCE)) stare(who, false);
              else if (tick % BOT_FIDGET === 0) botLook(play, who, { x: head.x + (play.random() - 0.5) * 0.8, y: head.y + (play.random() - 0.5) * 0.6, z: head.z + (play.random() - 0.5) * 0.8 });
            } else if (!warned && play.random() < BOT_BACK) stare(who, true);
          }
          if (!looking(who)) continue;
          // Points go up the longer you stare, as on a hill.
          const time = (stared.get(who.key) ?? 0) + 1;
          stared.set(who.key, time);
          if (time % POINT_EVERY === 0) {
            points.set(who.key, (points.get(who.key) ?? 0) + 1);
            score(who);
          }
        }
        if (warned) {
          const into = tick >= warnAt ? (tick - warnAt) / Math.max(1, snap - warnAt) : (tick - falseAt) / Math.max(1, warn / 2);
          const every = Math.round(RESTLESS_FIRST - (RESTLESS_FIRST - RESTLESS_LAST) * Math.min(1, into));
          if (tick % Math.max(RESTLESS_LAST, every) === 0) restless();
          if (tick % 10 === 0) {
            try {
              dimension.playSound(sfx("mob.endermen.idle"), spot, { volume: 1 + into });
            } catch {
              // unloaded
            }
          }
        }
      });
      if (scope.disposed) break;
      angry(true);
      try {
        dimension.playSound(sfx("mob.endermen.scream"), spot, { volume: 3 });
      } catch {
        // unloaded
      }
      for (const who of play.inPlay()) {
        if (!looking(who)) continue;
        outAt.set(who.key, round);
        play.title("It caught you looking!", "", 50, who);
        play.out(who);
      }
      await scope.wait(BETWEEN);
    }
    angry(false);
    return { places: placesByOut(everyone.map((who) => who.key), outAt, (key) => points.get(key) ?? 0) };
  },
};
