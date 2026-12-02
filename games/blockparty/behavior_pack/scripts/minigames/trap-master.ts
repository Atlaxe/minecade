// Trap Master (1v3; docs/plans/block-party-minigames.md): the trio cross a gauntlet to the Finish.
// The solo watches from a booth and hits levers, each springing its trap, the lever then waiting a
// few seconds. Four kinds of trap: drop (the floor in its box drops away for a moment), vanish (every
// block in its box vanishes for a moment), TNT (a lit TNT drops into its box and blows, throwing
// runners near it: a push, breaking nothing), water (water pours over its box for a moment). The nth
// lever of a kind works the nth trap of that kind. A runner who falls (Kill Y) or touches water goes
// back to the start; one who reaches the Finish is through and watches the rest (play.finish). The
// runners win if at least half get through before time; else the master. The time left shows top left.
// Bots: the master watches the runners and springs a trap after its reaction time when a runner will
// be in it as it goes off (a TNT's fuse ahead of them). Runners run the course as players do
// (common.ts, botParkour: jumping its gaps), keep out of a sprung trap until it's over, and run a
// trap's lever is waiting; at a trap that's ready, some fake (a step in, a pause, a step back) so the
// master wastes it, and the rest run it.
import { world, type Vector3 } from "@minecraft/server";
import type { Who } from "../bots.ts";
import { MARKUP } from "./arenas.ts";
import { BOT_RUN, BOT_WALK, blockId, blocksOf, botArm, botFlying, botLook, botOdds, botParkour, botStop, botWait, everyTick, fellOut, inside, isPlayer, moveTo, now, onPlan, setBlock, spawnIn, removeEntity } from "./common.ts";
import { middleOf, over, type MinigameDef, type Outcome, type Play, type WorldBox } from "./kit.ts";

const KINDS = ["drop", "vanish", "tnt", "water"] as const;
type Kind = (typeof KINDS)[number];
const TRAPS: Record<Kind, string> = { drop: MARKUP.dropTraps, vanish: MARKUP.vanishTraps, tnt: MARKUP.tntTraps, water: MARKUP.waterTraps };
const LEVERS: Record<Kind, string> = { drop: MARKUP.dropLevers, vanish: MARKUP.vanishLevers, tnt: MARKUP.tntLevers, water: MARKUP.waterLevers };
/** Ticks a TNT falls before it blows. */
const FUSE = 30;
/** Ticks a bot master watches a runner headed into a trap before it springs it (a Medium bot's: botWait). */
const BOT_REACT = 8;
/** Ticks from a lever to its trap catching someone, by kind (the water has to pour, the TNT to blow). */
const DELAY: Record<Kind, number> = { drop: 2, vanish: 2, tnt: FUSE, water: 6 };
/** The odds a bot runner fakes at a trap that's ready (a Medium bot's: botOdds), and how long it holds the fake and waits after, in ticks. */
const BOT_FAKE = 0.4;
const FAKE_HOLD = 10;
const FAKE_WAIT = 30;

interface Trap {
  kind: Kind;
  box: WorldBox;
  lever: Vector3;
  /** When its lever works again (system tick). */
  ready: number;
  /** Until when it's sprung (system tick): its floor gone, its water pouring, its TNT falling. */
  until: number;
  /** The blocks it took away, to put back. */
  taken?: { at: Vector3; id: string }[];
}

/** A bot runner at a trap: running it, or faking (in a step, holding, back out and waiting). */
interface Approach {
  trap: Trap;
  plan: "run" | "in" | "hold" | "out";
  /** The tick its hold or its wait ends. */
  until: number;
}

export const TRAP_MASTER: MinigameDef = {
  id: "trapmaster",
  name: "Trap Master",
  kind: "1v3",
  rules: "Runners: cross the gauntlet to the Finish. Master: spring the traps from your booth.",
  tutorial: [
    {
      objective: "Hit the levers in your booth to spring the traps on the runners. Stop half of them from reaching the Finish and you win.",      controls: [{ input: "attack", what: "Hit a lever to spring its trap" }],
    },
    {
      objective: "Cross the gauntlet to the Finish. A fall or a touch of water sends you back to the start. Half of you through wins it.",
      controls: [
        { input: "move", what: "Run the course" },
        { input: "jump", what: "Jump the gaps" },
        { input: "sprint", what: "Run" },
      ],
    },
  ],
  ...onPlan("trapmaster"),
  problem(field) {
    if (!field.regions(MARKUP.finish)[0]) return "its arena map has no Finish";
    return field.points(MARKUP.master)[0] ? undefined : "its arena map has no Master spawn";
  },
  spawns(field, sides) {
    return [field.points(MARKUP.master).slice(0, sides[0] ?? 1), field.points(MARKUP.runners).slice(0, sides[1] ?? 0)];
  },
  async play(play: Play): Promise<Outcome> {
    const { field, scope, sides, dimension } = play;
    const [masters, runners] = sides;
    const master = masters[0];
    const finish = field.regions(MARKUP.finish)[0];
    const goal = middleOf(finish);
    const starts = field.points(MARKUP.runners);
    const total = play.setting("playTime") * 20;
    const open = Math.max(5, play.setting("open") * 2);
    const cooldown = play.setting("cooldown") * 20;
    const radius = play.setting("tntRadius");
    const needed = Math.ceil(runners.length / 2);
    const traps: Trap[] = KINDS.flatMap((kind) => {
      const boxes = field.regions(TRAPS[kind]);
      const levers = field.points(LEVERS[kind]);
      return boxes.flatMap((box, i) => (levers[i] ? [{ kind, box, lever: levers[i], ready: 0, until: 0 }] : []));
    });
    for (const trap of traps) setBlock(dimension, trap.lever, "minecraft:lever", { lever_direction: "up_north_south" });
    const floorY = Math.min(...starts.map((spot) => spot.y)) - 1;
    const safe = new Set<string>();
    const startOf = (who: Who) => starts[runners.indexOf(who)] ?? starts[0];
    const sendBack = (who: Who, why: string) => {
      moveTo(who, play.bodyOf(who), startOf(who));
      play.tell(who, `${why} Back to the start.`);
    };
    const end = (trap: Trap) => {
      for (const block of trap.taken ?? []) setBlock(dimension, block.at, block.id);
      trap.taken = undefined;
      if (trap.kind === "water") {
        // The water and its flow, in and around the box.
        const around = { min: { x: trap.box.min.x - 3, y: trap.box.min.y - 2, z: trap.box.min.z - 3 }, max: { x: trap.box.max.x + 3, y: trap.box.max.y, z: trap.box.max.z + 3 } };
        for (const at of blocksOf(around)) if (blockId(dimension, at).includes("water")) setBlock(dimension, at, "minecraft:air");
      }
    };
    const spring = (trap: Trap) => {
      if (now() < trap.ready) return;
      trap.ready = now() + cooldown;
      trap.until = now() + (trap.kind === "tnt" ? FUSE + 5 : open + 2);
      dimension.playSound("random.click", trap.lever);
      if (trap.kind === "drop" || trap.kind === "vanish") {
        const blocks = trap.kind === "drop" ? blocksOf({ min: trap.box.min, max: { ...trap.box.max, y: trap.box.min.y } }) : blocksOf(trap.box);
        trap.taken = blocks.map((at) => ({ at, id: blockId(dimension, at) })).filter((block) => block.id !== "minecraft:air" && block.id !== "");
        for (const block of trap.taken) setBlock(dimension, block.at, "minecraft:air");
        scope.timeout(() => end(trap), open);
      } else if (trap.kind === "water") {
        for (const at of blocksOf({ min: { ...trap.box.min, y: trap.box.max.y }, max: trap.box.max })) setBlock(dimension, at, "minecraft:water");
        scope.timeout(() => end(trap), open);
      } else {
        const middle = middleOf(trap.box);
        const tnt = spawnIn(play, "minecraft:tnt", { x: middle.x, y: trap.box.max.y + 3, z: middle.z });
        scope.timeout(() => {
          const at = tnt?.isValid ? tnt.location : middle;
          removeEntity(tnt);
          try {
            dimension.spawnParticle("minecraft:huge_explosion_emitter", at);
          } catch {
            // unloaded
          }
          dimension.playSound("random.explode", at, { volume: 2 });
          for (const who of runners) {
            const body = play.bodyOf(who);
            if (body && !play.isOut(who) && Math.hypot(body.location.x - at.x, body.location.y - at.y, body.location.z - at.z) <= radius) play.push(who, at, 2.5);
          }
        }, FUSE);
      }
    };
    const leverAt = (at: Vector3) => traps.find((trap) => Math.floor(trap.lever.x) === at.x && Math.floor(trap.lever.y) === at.y && Math.floor(trap.lever.z) === at.z);
    const byMaster = (id: string) => play.bodyOf(master)?.id === id;
    scope.subscribe(world.afterEvents.entityHitBlock, ({ damagingEntity, hitBlock }) => {
      const trap = leverAt(hitBlock.location);
      if (trap && byMaster(damagingEntity.id)) spring(trap);
    });
    scope.subscribe(world.afterEvents.playerInteractWithBlock, ({ player, block }) => {
      const trap = leverAt(block.location);
      if (trap && byMaster(player.id)) spring(trap);
    });
    play.notice(`${master.name} springs the traps. The rest: reach the Finish, ${needed} through wins.`);

    // The way through, for the bots: how far along it a spot is (from the runners' start toward the
    // Finish), each trap's stretch of it, and how far short of a sprung trap a runner keeps.
    const start = starts[0] ?? field.spawns[0] ?? goal;
    const length = Math.hypot(goal.x - start.x, goal.z - start.z) || 1;
    const ux = (goal.x - start.x) / length;
    const uz = (goal.z - start.z) / length;
    const along = (at: Vector3) => (at.x - start.x) * ux + (at.z - start.z) * uz;
    const stretch = new Map(
      traps.map((trap) => {
        const { min, max } = trap.box;
        const ends = [along(min), along({ x: max.x + 1, y: 0, z: min.z }), along({ x: min.x, y: 0, z: max.z + 1 }), along({ x: max.x + 1, y: 0, z: max.z + 1 })];
        return [trap, { lo: Math.min(...ends), hi: Math.max(...ends) }] as const;
      }),
    );
    const keepOff = (trap: Trap) => (trap.kind === "tnt" ? radius + 1 : trap.kind === "water" ? 4 : 1.2);
    /** A spot `s` along the way, beside `at` as far as it is off the way. */
    const onWay = (at: Vector3, s: number): Vector3 => ({ x: at.x + ux * (s - along(at)), y: at.y, z: at.z + uz * (s - along(at)) });
    const approaches = new Map<string, Approach>();
    const runBot = (who: Who, at: Vector3) => {
      if (botFlying(play, who)) return;
      const s = along(at);
      const trap = traps.filter((one) => stretch.get(one)!.hi > s).sort((p, q) => stretch.get(p)!.lo - stretch.get(q)!.lo)[0];
      const span = trap && stretch.get(trap)!;
      if (!trap || !span || span.lo - keepOff(trap) - 2.5 > s) {
        approaches.delete(who.key);
        botParkour(play, who, goal, BOT_WALK, 0.4);
        return;
      }
      const inTrap = s > span.lo - 0.3;
      if (now() < trap.until) {
        // Sprung: out of its way till it's over (on through a TNT's blast, when already in it).
        approaches.delete(who.key);
        if (inTrap && trap.kind === "tnt") botParkour(play, who, goal, BOT_RUN, 0.4);
        else if (s > span.lo - keepOff(trap)) botParkour(play, who, onWay(at, span.lo - keepOff(trap) - 0.3), BOT_WALK, 0.2);
        else botStop(play, who);
        return;
      }
      let plan = approaches.get(who.key);
      if (plan?.trap !== trap) {
        // Its lever waiting, or already in it: run it. Ready: fake now and then (never a TNT: its fuse gives it away), else run it.
        const fake = now() >= trap.ready && !inTrap && trap.kind !== "tnt" && play.random() < botOdds(play, BOT_FAKE);
        approaches.set(who.key, (plan = { trap, plan: fake ? "in" : "run", until: 0 }));
      }
      if (now() < trap.ready) plan.plan = "run";
      if (plan.plan === "in") {
        if (botParkour(play, who, onWay(at, span.lo + 0.1), BOT_WALK, 0.2)) Object.assign(plan, { plan: "hold", until: now() + botWait(play, FAKE_HOLD) + Math.floor(play.random() * 8) });
      } else if (plan.plan === "hold") {
        botStop(play, who);
        if (now() >= plan.until) Object.assign(plan, { plan: "out", until: now() + botWait(play, FAKE_WAIT) });
      } else if (plan.plan === "out") {
        if (botParkour(play, who, onWay(at, span.lo - 1.5), BOT_WALK * 1.2, 0.2) && now() >= plan.until) plan.plan = "run";
      } else botParkour(play, who, goal, BOT_RUN, 0.4);
    };

    // The bot master: each runner's speed (to see where they'll be), and when it first saw each trap about to catch someone.
    const speeds = new Map<string, { at: Vector3; x: number; z: number }>();
    const watching = new Map<Trap, { since: number; will: boolean }>();
    const react = botWait(play, BOT_REACT);
    const masterBot = (tick: number) => {
      const masterBody = play.bodyOf(master);
      if (!masterBody || isPlayer(masterBody)) return;
      const moving = runners.flatMap((who) => {
        const body = play.bodyOf(who);
        if (!body || safe.has(who.key) || play.isOut(who)) return [];
        const at = body.location;
        const last = speeds.get(who.key);
        const dx = last ? at.x - last.at.x : 0;
        const dz = last ? at.z - last.at.z : 0;
        const jump = Math.hypot(dx, dz) > 1;
        const speed = { at, x: jump || !last ? 0 : last.x * 0.6 + dx * 0.4, z: jump || !last ? 0 : last.z * 0.6 + dz * 0.4 };
        speeds.set(who.key, speed);
        return [speed];
      });
      if (tick % 10 === 0 && moving[0]) botLook(play, master, moving[0].at, true);
      for (const trap of traps) {
        if (now() < trap.ready) continue;
        const delay = DELAY[trap.kind];
        const middle = middleOf(trap.box);
        const caught = moving.some(({ at, x, z }) => {
          const then = { x: at.x + x * delay, y: at.y, z: at.z + z * delay };
          return trap.kind === "tnt" ? Math.hypot(then.x - middle.x, then.z - middle.z) <= radius - 0.5 : inside(trap.box, then, trap.kind === "water" ? 1.5 : 0.3);
        });
        if (!caught) {
          watching.delete(trap);
          continue;
        }
        let seen = watching.get(trap);
        if (!seen) watching.set(trap, (seen = { since: tick, will: play.random() < botOdds(play, 0.75) }));
        if (seen.will && tick - seen.since >= react) {
          // Its lever pulled, as a player hits it.
          botLook(play, master, trap.lever);
          botArm(play, master);
          spring(trap);
          watching.delete(trap);
        }
      }
    };

    await everyTick(play, total, (tick) => {
      for (const who of runners) {
        if (safe.has(who.key) || play.isOut(who)) continue;
        const body = play.bodyOf(who);
        if (!body) continue;
        const at = body.location;
        if (over(finish, at, 1, 3)) {
          safe.add(who.key);
          play.say(`${who.name} made it through.`);
          play.finish(who);
          continue;
        }
        if (fellOut(field, body, floorY, 2)) sendBack(who, "You fell!");
        else if (blockId(dimension, at).includes("water") || blockId(dimension, { x: at.x, y: at.y + 1, z: at.z }).includes("water")) sendBack(who, "Water!");
        else if (!isPlayer(body)) runBot(who, at);
      }
      masterBot(tick);
      if (tick % 5 === 0) play.clock(total - tick);
      return safe.size >= needed;
    });
    for (const trap of traps) end(trap);
    return { winner: safe.size >= needed ? 1 : 0 };
  },
};
