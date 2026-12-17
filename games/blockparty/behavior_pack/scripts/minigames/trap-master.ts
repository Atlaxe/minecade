// Trap Master (1v3; docs/plans/block-party-minigames.md): the trio cross a gauntlet to the Finish.
// The solo watches from a booth and jumps on its buttons (2 x 2 pads of terracotta), each springing
// its trap: green is ready, brown while the master stands on it, then once they step off it cools
// down red, orange, yellow, lime and back to green. 9 traps of 7 kinds (the user's): water logs (the
// logs over the water vanish), lava (the obsidian turns to lava, its magma stays), slime (the one way through
// the barrier after the slime jumps fills with a block pushing up), TNT (TNT falls on a few of its
// drop spots and blows), cobweb (cobwebs 3 x 3 around each runner in it), tightrope (its fence gates
// open over the dripstone) and parkour (its jump blocks vanish); each vanished block, opened gate,
// filled way and cobweb is put back after a moment. Each button works the trap of its kind nearest
// it (two water log and two lava traps on the user's map, each its own button). Each runner has 3 lives (a Game setting) and one Leap: being in water or lava, a TNT
// blast, the dripstone, a fall below Kill Y and running out of hearts (real damage: magma and falls
// hurt) each take a life and send them back to the start; out of lives,
// they're out. Hearts never grow back by themselves (natural regeneration is off while it plays). One
// who reaches the Finish is through and watches the rest (play.finish); how many are through shows
// top right for everyone. The runners
// win if at least half get through before time; else the master.
// Bots: the master watches the runners and, when a runner will be in a trap by the time it gets to
// that trap's button and it goes off, walks onto the button and back off. Runners run the course as
// players do (common.ts, botParkour), waypoint to waypoint through each trap in turn (round the
// course's walls), keep out of a sprung trap until it's over, walk a tightrope's
// fence line, fake at ready traps now and then so the master wastes them, and use their Leap when
// they've been stuck at a gap for a while. Nothing pushes a bot here: every hurt sends it back.
import { EntityComponentTypes, world, type Entity, type Player, type Vector3 } from "@minecraft/server";
import { leapPush } from "@minecade/minigame-core/config";
import type { Who } from "../bots.ts";
import { MARKUP } from "./arenas.ts";
import {
  BOT_RUN,
  BOT_WALK,
  blockAt,
  blockId,
  blocksOf,
  botFlying,
  botHold,
  botLeap,
  botLook,
  botOdds,
  botPace,
  botParkour,
  botStep,
  botStop,
  botWait,
  everyTick,
  Hearts,
  fellOut,
  flat,
  isPlayer,
  item,
  moveTo,
  now,
  onPlan,
  removeEntity,
  setBlock,
  shuffled,
  spawnIn,
  standing,
  walkThrough,
} from "./common.ts";
import { middleOf, over, type MinigameDef, type Outcome, type Play, type WorldBox } from "./kit.ts";
import { sfx } from "../sounds.ts";

const KINDS = ["waterlog", "lava", "slime", "tnt", "cobweb", "tightrope", "parkour"] as const;
type Kind = (typeof KINDS)[number];
/** Each kind's trap regions (the TNT's are its drop spots) and its buttons. */
const TRAPS: Record<Exclude<Kind, "tnt">, string> = {
  waterlog: MARKUP.waterLogTraps,
  lava: MARKUP.lavaTraps,
  slime: MARKUP.slimeTraps,
  cobweb: MARKUP.cobwebTraps,
  tightrope: MARKUP.tightropeTraps,
  parkour: MARKUP.parkourTraps,
};
const BUTTONS: Record<Kind, string> = {
  waterlog: MARKUP.waterLogButtons,
  lava: MARKUP.lavaButtons,
  slime: MARKUP.slimeButtons,
  tnt: MARKUP.tntButtons,
  cobweb: MARKUP.cobwebButtons,
  tightrope: MARKUP.tightropeButtons,
  parkour: MARKUP.parkourButtons,
};
/** Ticks a TNT falls before it blows. */
const FUSE = 30;
/** Ticks a bot master watches a runner headed into a trap before it sets off for the button (a Medium bot's: botWait). */
const BOT_REACT = 8;
/** Ticks from a press to the trap catching someone, by kind (the TNT has to fall and blow). */
const DELAY: Record<Kind, number> = { waterlog: 2, lava: 2, slime: 4, tnt: FUSE, cobweb: 1, tightrope: 2, parkour: 2 };
/** The odds a bot runner fakes at a trap that's ready (a Medium bot's: botOdds), and how long it holds the fake and waits after, in ticks. */
const BOT_FAKE = 0.4;
const FAKE_HOLD = 10;
const FAKE_WAIT = 30;
/** Ticks after losing a life when nothing takes another. */
const GRACE = 20;
/** The Leap: a feather, used once, thrown the way the runner looks (Bridges' numbers: leapPush). */
const LEAP_ITEM = "minecraft:feather";
const LEAP = { forward: 3.2, lift: 0.55, up: 1 };
/** A bot uses its Leap after this many ticks with no way on, onto ground up to LEAP_REACH blocks ahead, at up to LEAP_SPEED blocks a tick. */
const BOT_STUCK = 40;
const LEAP_REACH = 8;
const LEAP_SPEED = 0.75;
/** A bot runner in the air this long has been thrown somewhere it can't come back from: back to the start, no life lost. */
const BOT_AIRBORNE = 100;
/** A bot master that hasn't got onto the button it's after in this many ticks gives up on it. */
const BOT_GIVE_UP = 100;

/** A button's terracotta: brown while held, then red, orange, yellow and lime evenly across the cooldown, then green (ready). */
const COOLING = ["red", "orange", "yellow", "lime"] as const;
export function buttonColor(held: boolean, cooledFor: number | undefined, cooldown: number): string {
  if (held) return "minecraft:brown_terracotta";
  if (cooledFor === undefined || cooledFor >= cooldown) return "minecraft:green_terracotta";
  return `minecraft:${COOLING[Math.min(COOLING.length - 1, Math.floor((Math.max(0, cooledFor) * COOLING.length) / cooldown))]}_terracotta`;
}

interface Trap {
  kind: Kind;
  /** Where it catches runners (the TNT's: its drop spots' footprint, down to the course). */
  area: WorldBox;
  /** Its button's blocks (the lowest layer of its box). */
  button: WorldBox;
  /** The TNT's drop spots. */
  drops: Vector3[];
  /** Ready; held (the master on it); or cooling since `since` (system tick). */
  state: "ready" | "held" | "cooling";
  since: number;
  /** The terracotta its button shows now. */
  color?: string;
  /** Until when it's sprung (system tick): runners keep out. */
  until: number;
  /** Puts back what it changed. */
  undo?: () => void;
  /** A tightrope's fences and gates, each block's middle (bots walk along them). */
  fences: Vector3[];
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
  rules: "Runners: cross the gauntlet to the Finish before your lives run out. Master: jump on your buttons to spring the traps.",
  tutorial: [
    {
      objective: "Jump on a green button in your booth to spring its trap on the runners. It cools down once you step off. Stop half of them from reaching the Finish and you win.",
      controls: [
        { input: "move", what: "Walk to a button" },
        { input: "jump", what: "Jump on a button to spring its trap" },
      ],
    },
    {
      objective: "Cross the gauntlet to the Finish. Water, lava, TNT, dripstone and falls each cost a life and send you back to the start. Half of you through wins it.",
      controls: [
        { input: "move", what: "Run the course" },
        { input: "jump", what: "Jump the gaps" },
        { input: "use", what: "Leap with the feather (once)" },
      ],
    },
  ],
  ...onPlan("trapmaster"),
  problem(field) {
    if (!field.regions(MARKUP.finish)[0]) return "its arena map has no Finish";
    if (!KINDS.some((kind) => field.regions(BUTTONS[kind])[0])) return "its arena map has no trap buttons";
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
    const masterSpawn = field.points(MARKUP.master)[0];
    const total = play.setting("playTime") * 20;
    const open = Math.max(5, play.setting("open") * 2);
    const cooldown = play.setting("cooldown") * 20;
    const radius = play.setting("tntRadius");
    const tntCount = play.setting("tntCount");
    const webTime = play.setting("cobwebTime") * 20;
    const needed = Math.ceil(runners.length / 2);
    const dripstone = field.regions(MARKUP.dripstone);

    // The way through, for the bots: how far along it a spot is (from the runners' start toward the
    // Finish), and how far off it to one side.
    const start = starts[0] ?? field.spawns[0] ?? goal;
    const length = Math.hypot(goal.x - start.x, goal.z - start.z) || 1;
    const ux = (goal.x - start.x) / length;
    const uz = (goal.z - start.z) / length;
    const along = (at: Vector3) => (at.x - start.x) * ux + (at.z - start.z) * uz;
    const across = (at: Vector3) => -(at.x - start.x) * uz + (at.z - start.z) * ux;
    const wayAt = (s: number, side: number, y: number): Vector3 => ({ x: start.x + ux * s - uz * side, y, z: start.z + uz * s + ux * side });

    const trapOf = (kind: Kind, area: WorldBox, button: WorldBox, drops: Vector3[] = []): Trap => {
      const fences = kind === "tightrope" ? blocksOf(area).flatMap((at) => (/fence/.test(blockId(dimension, at)) ? [{ x: at.x + 0.5, y: at.y, z: at.z + 0.5 }] : [])) : [];
      return { kind, area, button: { min: button.min, max: { ...button.max, y: button.min.y } }, drops, state: "ready", since: 0, until: 0, fences };
    };
    const traps: Trap[] = KINDS.flatMap((kind) => {
      const buttons = field.regions(BUTTONS[kind]);
      if (kind === "tnt") {
        const drops = field.points(MARKUP.tntDrops);
        if (!buttons[0] || drops.length === 0) return [];
        const xs = drops.map((at) => Math.floor(at.x));
        const zs = drops.map((at) => Math.floor(at.z));
        const ys = drops.map((at) => Math.floor(at.y));
        const area = { min: { x: Math.min(...xs), y: Math.min(...ys) - 12, z: Math.min(...zs) }, max: { x: Math.max(...xs), y: Math.max(...ys), z: Math.max(...zs) } };
        return [trapOf(kind, area, buttons[0], drops)];
      }
      // Each button works the trap nearest it, the closest pairs first (a booth laid out like its
      // course: the user's map has the north button for the north trap, listed in the other order).
      const areas = field.regions(TRAPS[kind]);
      const pairs = areas.flatMap((area, a) => buttons.map((button, b) => ({ a, b, gap: flat(middleOf(area), middleOf(button)) }))).sort((x, y) => x.gap - y.gap);
      const usedAreas = new Set<number>();
      const usedButtons = new Set<number>();
      const made: Trap[] = [];
      for (const { a, b } of pairs) {
        if (usedAreas.has(a) || usedButtons.has(b)) continue;
        usedAreas.add(a);
        usedButtons.add(b);
        made.push(trapOf(kind, areas[a], buttons[b]));
      }
      return made;
    });

    // No hearts back by themselves: a hurt runner stays hurt (the user, 2026-12-17).
    const regen = world.gameRules.naturalRegeneration;
    world.gameRules.naturalRegeneration = false;
    play.scope.add(() => {
      world.gameRules.naturalRegeneration = regen;
    });
    // Lives, top right for each runner.
    const lives = new Map(runners.map((who) => [who.key, play.setting("lives")]));
    const grace = new Map<string, number>();
    const safe = new Set<string>();
    const leapt = new Set<string>();
    /** Bots caught in cobwebs, till when. */
    const webbed = new Map<string, number>();
    const startOf = (who: Who) => starts[runners.indexOf(who)] ?? starts[0];
    /** Each bot runner's next waypoint along the course (an index into `waypoints`, below). */
    const nextWay = new Map<string, number>();
    const livesText = (left: number) => `${left} ${left === 1 ? "life" : "lives"}`;
    for (const who of runners) play.score(who, `Lives ${lives.get(who.key)}`);
    play.status(`Through 0 of ${runners.length}`);
    const hurt = (who: Who, why: string) => {
      if (safe.has(who.key) || play.isOut(who) || now() < (grace.get(who.key) ?? 0)) return;
      grace.set(who.key, now() + GRACE);
      const body = play.bodyOf(who);
      if (body) dimension.playSound(sfx("game.player.hurt"), body.location);
      const left = (lives.get(who.key) ?? 1) - 1;
      lives.set(who.key, left);
      webbed.delete(who.key);
      if (left <= 0) {
        play.score(who, undefined);
        play.say(`${who.name} is out of lives.`);
        play.out(who);
        return;
      }
      play.score(who, `Lives ${left}`);
      hearts.heal(who);
      try {
        who.player?.extinguishFire();
      } catch {
        // gone
      }
      nextWay.delete(who.key);
      moveTo(who, body, startOf(who));
      play.tell(who, `${why} ${livesText(left)} left. Back to the start.`);
    };

    // Real damage (the user): magma burns, falls hurt (a landing on dripstone too); out of hearts is a life lost.
    const downed = (who: Who) => {
      if (runners.includes(who)) hurt(who, "Out of hearts!");
      else hearts.heal(who);
    };
    const hearts = new Hearts(play, downed);

    // The Leap: a feather each, used once.
    for (const who of runners) play.give(who, item(LEAP_ITEM, { name: "Leap" }));
    const leapDone = (who: Who) => {
      leapt.add(who.key);
      const body = play.bodyOf(who);
      if (body) dimension.playSound(sfx("mob.enderdragon.flap"), body.location, { pitch: 1.6, volume: 0.6 });
      if (!who.player) {
        botHold(play, who, undefined);
        return;
      }
      takeFeather(who.player);
    };
    scope.subscribe(world.afterEvents.itemUse, ({ source, itemStack }) => {
      if (itemStack.typeId !== LEAP_ITEM) return;
      const who = runners.find((one) => one.player?.id === source.id);
      if (!who || leapt.has(who.key) || safe.has(who.key) || play.isOut(who)) return;
      try {
        const push = leapPush(source.getViewDirection(), LEAP);
        source.applyKnockback({ x: push.x, z: push.z }, push.vertical);
      } catch {
        return;
      }
      leapDone(who);
    });

    // Each button: terracotta laid on its blocks, its color kept up to date.
    const paint = (trap: Trap) => {
      const color = buttonColor(trap.state === "held", trap.state === "cooling" ? now() - trap.since : undefined, cooldown);
      if (color === trap.color) return;
      trap.color = color;
      for (const at of blocksOf(trap.button)) setBlock(dimension, at, color);
    };
    for (const trap of traps) paint(trap);

    /** Runners still running whose body is over a box. */
    const runnersOver = (box: WorldBox, below: number, above: number) =>
      runners.flatMap((who) => {
        const body = play.bodyOf(who);
        return body && !safe.has(who.key) && !play.isOut(who) && over(box, body.location, below, above) ? [{ who, body }] : [];
      });
    /** Takes away every block in a box but air and liquids, until undone. */
    const vanish = (box: WorldBox) => {
      const taken = blocksOf(box)
        .map((at) => ({ at, id: blockId(dimension, at) }))
        .filter((block) => !walkThrough(block.id));
      for (const block of taken) setBlock(dimension, block.at, "minecraft:air");
      return () => taken.forEach((block) => setBlock(dimension, block.at, block.id));
    };
    /** Turns every `from` block in a box into `to` (the lava trap's obsidian into lava), until undone. */
    const swap = (box: WorldBox, from: string, to: string) => {
      const cells = blocksOf(box).filter((at) => blockId(dimension, at) === from);
      for (const at of cells) setBlock(dimension, at, to);
      return () => cells.forEach((at) => setBlock(dimension, at, from));
    };
    /** Puts `id` in a box's empty blocks, until undone. */
    const fillEmpty = (cells: Vector3[], id: string) => {
      const placed = cells.filter((at) => blockId(dimension, at) === "minecraft:air");
      for (const at of placed) setBlock(dimension, at, id);
      return () => placed.forEach((at) => blockId(dimension, at) === id && setBlock(dimension, at, "minecraft:air"));
    };
    const setGates = (box: WorldBox, open: boolean) => {
      for (const at of blocksOf(box)) {
        const block = blockAt(dimension, at);
        try {
          if (block?.typeId.includes("fence_gate")) block.setPermutation(block.permutation.withState("open_bit", open));
        } catch {
          // unloaded
        }
      }
    };
    const boom = (at: Vector3) => {
      try {
        dimension.spawnParticle("minecraft:huge_explosion_emitter", at);
      } catch {
        // unloaded
      }
      dimension.playSound(sfx("random.explode"), at, { volume: 2 });
      for (const who of runners) {
        const body = play.bodyOf(who);
        if (body && Math.hypot(body.location.x - at.x, body.location.y - at.y, body.location.z - at.z) <= radius) hurt(who, "Boom!");
      }
    };

    const spring = (trap: Trap) => {
      trap.undo?.();
      trap.undo = undefined;
      dimension.playSound(sfx("random.click"), middleOf(trap.button));
      let lasts = open;
      const { area } = trap;
      // The lava trap's obsidian turns to lava and back (never its magma: the user).
      if (trap.kind === "lava") {
        // Lava that ran out of the trap goes too when it closes (what was lava before stays).
        const around = { min: { x: area.min.x - 2, y: area.min.y - 1, z: area.min.z - 2 }, max: { x: area.max.x + 2, y: area.max.y + 1, z: area.max.z + 2 } };
        const spot = (at: Vector3) => `${at.x},${at.y},${at.z}`;
        const wasLava = new Set(blocksOf(around).filter((at) => blockId(dimension, at).includes("lava")).map(spot));
        const back = swap(area, "minecraft:obsidian", "minecraft:lava");
        trap.undo = () => {
          back();
          for (const at of blocksOf(around)) if (!wasLava.has(spot(at)) && blockId(dimension, at).includes("lava")) setBlock(dimension, at, "minecraft:air");
        };
      }
      else if (trap.kind === "waterlog" || trap.kind === "parkour") trap.undo = vanish(area);
      else if (trap.kind === "tightrope") {
        setGates(area, true);
        trap.undo = () => setGates(area, false);
      } else if (trap.kind === "slime") {
        // The block under the way through pushes up into it, a layer at a time; runners in it are pushed back out.
        const id = blockId(dimension, { x: area.min.x, y: area.min.y - 1, z: area.min.z });
        const block = walkThrough(id) ? "minecraft:smooth_stone" : id;
        const undos: (() => void)[] = [];
        trap.undo = () => undos.splice(0).forEach((undo) => undo());
        dimension.playSound(sfx("tile.piston.out"), middleOf(area));
        for (let y = area.min.y; y <= area.max.y; y++) {
          scope.timeout(() => {
            if (!trap.undo) return;
            for (const { who, body } of runnersOver({ min: { ...area.min, y }, max: { ...area.max, y } }, 0.5, 0)) {
              const s = along(body.location);
              moveTo(who, body, { ...wayAt(Math.min(s, along(middleOf(area))) - 2, across(body.location), body.location.y), yaw: (Math.atan2(-ux, uz) * 180) / Math.PI });
            }
            undos.push(fillEmpty(blocksOf({ min: { ...area.min, y }, max: { ...area.max, y } }), block));
          }, (y - area.min.y) * 2);
        }
      } else if (trap.kind === "cobweb") {
        lasts = webTime;
        const cells: Vector3[] = [];
        for (const { who, body } of runnersOver(area, 1, 2)) {
          const { x, y, z } = body.location;
          for (let dy = 0; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) cells.push({ x: Math.floor(x) + dx, y: Math.floor(y) + dy, z: Math.floor(z) + dz });
          if (!who.player) webbed.set(who.key, now() + webTime);
        }
        trap.undo = fillEmpty(cells, "minecraft:web");
      } else {
        lasts = FUSE + 5;
        for (const drop of shuffled(trap.drops, play.random).slice(0, tntCount)) {
          const tnt = spawnIn(play, "minecraft:tnt", drop);
          scope.timeout(() => {
            const at = tnt?.isValid ? tnt.location : drop;
            removeEntity(tnt);
            boom(at);
          }, FUSE);
        }
      }
      trap.until = now() + lasts;
      const undo = trap.undo;
      if (undo) {
        scope.timeout(() => {
          if (trap.undo !== undo) return;
          undo();
          trap.undo = undefined;
        }, lasts);
      }
    };
    play.notice(`${master.name} springs the traps. The rest: reach the Finish, ${needed} through wins.`);

    // Each trap's stretch of the way, and how far short of a sprung trap a runner keeps.
    const stretch = new Map(
      traps.map((trap) => {
        const { min, max } = trap.area;
        const ends = [along(min), along({ x: max.x + 1, y: 0, z: min.z }), along({ x: min.x, y: 0, z: max.z + 1 }), along({ x: max.x + 1, y: 0, z: max.z + 1 })];
        return [trap, { lo: Math.min(...ends), hi: Math.max(...ends) }] as const;
      }),
    );
    const keepOff = (trap: Trap) => (trap.kind === "tnt" ? radius + 1 : trap.kind === "cobweb" ? 2 : 1.2);

    // The course for the bots, waypoint to waypoint (the user: walled courses, never straight at the
    // Finish): each trap's middle, nearest first from the start, then the Finish. Routes go round walls between.
    const waypoints: Vector3[] = [];
    {
      const left = traps.filter((trap) => trap.kind !== "tnt").map((trap) => ({ ...middleOf(trap.area), y: trap.kind === "slime" ? trap.area.min.y : trap.area.max.y + 1 }));
      let from: Vector3 = start;
      while (left.length > 0) {
        const i = left.reduce((best, at, j) => (flat(from, at) < flat(from, left[best]) ? j : best), 0);
        from = left.splice(i, 1)[0];
        waypoints.push(from);
      }
      waypoints.push(goal);
    }
    /** A bot's waypoint now: the next it hasn't reached (within a block and a half, or passed toward the Finish). */
    const wayOf = (who: Who, at: Vector3): Vector3 => {
      let i = nextWay.get(who.key) ?? 0;
      while (i < waypoints.length - 1 && ((flat(at, waypoints[i]) < 1.5 && Math.abs(at.y - waypoints[i].y) < 2) || along(at) > along(waypoints[i]) + 1.5)) i++;
      nextWay.set(who.key, i);
      return waypoints[i];
    };

    // The bot runners.
    const approaches = new Map<string, Approach>();
    const progress = new Map<string, { best: number; since: number }>();
    const airborne = new Map<string, number>();
    /**
     * Where a bot runs to: the Finish, or over a tightrope the fence a few blocks ahead nearest its
     * own side of the way (so it keeps to the line it's on, and gets onto the nearest one).
     */
    const aimOf = (who: Who, at: Vector3): Vector3 => {
      const s = along(at);
      const side = across(at);
      const ahead = traps.flatMap((trap) => trap.fences).filter((fence) => along(fence) > s + 1 && along(fence) < s + 4);
      if (ahead.length === 0) return wayOf(who, at);
      const next = ahead.reduce((best, one) => {
        const gap = Math.abs(across(one) - side) - Math.abs(across(best) - side);
        return gap < -0.3 || (gap <= 0.3 && along(one) > along(best)) ? one : best;
      });
      return { x: next.x, y: at.y, z: next.z };
    };
    /** The Leap, for a bot stuck at a gap: onto the first ground past it, up to LEAP_REACH ahead. */
    const leapBot = (who: Who, at: Vector3): boolean => {
      const to = aimOf(who, at);
      const gap = flat(at, to) || 1;
      const wx = (to.x - at.x) / gap;
      const wz = (to.z - at.z) / gap;
      let past = false;
      for (let d = 1; d <= LEAP_REACH; d += 0.25) {
        const x = at.x + wx * d;
        const z = at.z + wz * d;
        const ground = !walkThrough(blockId(dimension, { x, y: at.y - 0.5, z })) && walkThrough(blockId(dimension, { x, y: at.y + 0.5, z }));
        if (!ground) past = true;
        else if (past) {
          const land = Math.min(d + 0.5, LEAP_REACH);
          return botLeap(play, who, { x: at.x + wx * land, y: at.y, z: at.z + wz * land }, LEAP_SPEED);
        }
      }
      return false;
    };
    /** A bot running on toward the Finish, its Leap used when it's been stuck a while. */
    const runOn = (who: Who, at: Vector3, speed: number) => {
      const s = along(at);
      const seen = progress.get(who.key);
      if (!seen || s > seen.best + 0.5) progress.set(who.key, { best: s, since: now() });
      else if (now() - seen.since > BOT_STUCK && !leapt.has(who.key) && leapBot(who, at)) {
        leapDone(who);
        return;
      }
      botParkour(play, who, aimOf(who, at), speed, 0.4);
    };
    const runBot = (who: Who, body: Entity, at: Vector3) => {
      // Thrown somewhere it can't come back from (it never landed): back to the start.
      if (standing(body)) airborne.delete(who.key);
      else if (!airborne.has(who.key)) airborne.set(who.key, now());
      else if (now() - airborne.get(who.key)! > BOT_AIRBORNE) {
        airborne.delete(who.key);
        moveTo(who, body, startOf(who));
        return;
      }
      if (botFlying(play, who)) return;
      if (now() < (webbed.get(who.key) ?? 0)) {
        progress.delete(who.key);
        botStop(play, who);
        return;
      }
      const s = along(at);
      const trap = traps.filter((one) => stretch.get(one)!.hi > s).sort((p, q) => stretch.get(p)!.lo - stretch.get(q)!.lo)[0];
      const span = trap && stretch.get(trap);
      if (!trap || !span || span.lo - keepOff(trap) - 2.5 > s) {
        approaches.delete(who.key);
        runOn(who, at, BOT_WALK);
        return;
      }
      const inTrap = s > span.lo - 0.3;
      if (now() < trap.until) {
        // Sprung: out of its way till it's over (on through a TNT's blast or a cobweb's, when already in it).
        approaches.delete(who.key);
        progress.delete(who.key);
        if (inTrap && (trap.kind === "tnt" || trap.kind === "cobweb")) botParkour(play, who, aimOf(who, at), BOT_RUN, 0.4);
        else if (s > span.lo - keepOff(trap)) botParkour(play, who, wayAt(span.lo - keepOff(trap) - 0.3, across(at), at.y), BOT_WALK, 0.2);
        else botStop(play, who);
        return;
      }
      let plan = approaches.get(who.key);
      if (plan?.trap !== trap) {
        // Its button cooling, or already in it: run it. Ready: fake now and then (never a TNT: its fuse gives it away), else run it.
        const fake = trap.state === "ready" && !inTrap && trap.kind !== "tnt" && play.random() < botOdds(play, BOT_FAKE);
        approaches.set(who.key, (plan = { trap, plan: fake ? "in" : "run", until: 0 }));
      }
      if (trap.state !== "ready") plan.plan = "run";
      if (plan.plan !== "run") progress.delete(who.key);
      if (plan.plan === "in") {
        if (botParkour(play, who, wayAt(span.lo + 0.1, across(at), at.y), BOT_WALK, 0.2)) Object.assign(plan, { plan: "hold", until: now() + botWait(play, FAKE_HOLD) + Math.floor(play.random() * 8) });
      } else if (plan.plan === "hold") {
        botStop(play, who);
        if (now() >= plan.until) Object.assign(plan, { plan: "out", until: now() + botWait(play, FAKE_WAIT) });
      } else if (plan.plan === "out") {
        if (botParkour(play, who, wayAt(span.lo - 1.5, across(at), at.y), BOT_WALK * 1.2, 0.2) && now() >= plan.until) plan.plan = "run";
      } else runOn(who, at, BOT_RUN);
    };

    // The bot master: each runner's speed (to see where they'll be), when it first saw each trap about
    // to catch someone, and the button it's walking to (then back to its spawn, stepping off).
    const speeds = new Map<string, { at: Vector3; x: number; z: number }>();
    const watching = new Map<Trap, { since: number; will: boolean }>();
    const react = botWait(play, BOT_REACT);
    let target: Trap | undefined;
    let targetSince = 0;
    let back = false;
    const masterBot = (tick: number, masterBody: Entity) => {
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
      if (target) {
        if (target.state !== "ready" || now() - targetSince > BOT_GIVE_UP) back = true;
        if (!back) botStep(play, master, middleOf(target.button), BOT_RUN, 0.2);
        else if (!masterSpawn || botStep(play, master, masterSpawn, BOT_WALK, 0.4) || flat(masterBody.location, middleOf(target.button)) > 4) {
          target = undefined;
          back = false;
        }
        return;
      }
      if (tick % 10 === 0 && moving[0]) botLook(play, master, moving[0].at, true);
      for (const trap of traps) {
        if (trap.state !== "ready") continue;
        const ticks = flat(masterBody.location, middleOf(trap.button)) / botPace(play, BOT_RUN) + DELAY[trap.kind];
        const caught = moving.some(({ at, x, z }) => over(trap.area, { x: at.x + x * ticks, y: at.y, z: at.z + z * ticks }, 1, 3));
        if (!caught) {
          watching.delete(trap);
          continue;
        }
        let seen = watching.get(trap);
        if (!seen) watching.set(trap, (seen = { since: tick, will: play.random() < botOdds(play, 0.75) }));
        if (seen.will && tick - seen.since >= react) {
          watching.delete(trap);
          target = trap;
          targetSince = now();
          return;
        }
      }
    };

    const ended = () => safe.size >= needed || safe.size + runners.filter((who) => !safe.has(who.key) && !play.isOut(who)).length < needed;
    await everyTick(play, total, (tick) => {
      // The buttons: a press springs a ready trap; stepping off starts its cooldown. A bot master presses only the one it's after.
      const masterBody = play.bodyOf(master);
      for (const trap of traps) {
        const on = !!masterBody && over(trap.button, masterBody.location, 0, 1) && (isPlayer(masterBody) || trap === target);
        if (trap.state === "ready" && on) {
          trap.state = "held";
          spring(trap);
        } else if (trap.state === "held" && !on) Object.assign(trap, { state: "cooling", since: now() });
        else if (trap.state === "cooling" && now() - trap.since >= cooldown) trap.state = "ready";
        paint(trap);
      }
      for (const who of runners) {
        if (safe.has(who.key) || play.isOut(who)) continue;
        const body = play.bodyOf(who);
        if (!body) continue;
        const at = body.location;
        if (over(finish, at, 1, 3)) {
          safe.add(who.key);
          play.score(who, undefined);
          play.say(`${who.name} made it through.`);
          play.status(`Through ${safe.size} of ${runners.length}`);
          play.finish(who);
          continue;
        }
        // Only in it, never standing beside it (the user): lava in the block their feet are in, water by the game's own test.
        const feet = blockId(dimension, { x: at.x, y: at.y + 0.1, z: at.z });
        if (fellOut(field, body, Math.min(...starts.map((spot) => spot.y)) - 1, 3)) hurt(who, "You fell!");
        else if (feet.includes("lava")) hurt(who, "Lava!");
        else if (body.isInWater) hurt(who, "Water!");
        else if (dripstone.some((box) => over(box, at, 0, 1))) hurt(who, "Dripstone!");
        else if (!isPlayer(body)) {
          // A bot has no vanilla hearts: magma burns it as it burns a player who doesn't sneak.
          if (tick % 10 === 0 && standing(body) && blockId(dimension, { x: at.x, y: at.y - 0.5, z: at.z }) === "minecraft:magma") hearts.hurt(who, 1, undefined, "fire", downed);
          runBot(who, body, at);
        }
      }
      if (masterBody && !isPlayer(masterBody)) masterBot(tick, masterBody);
      if (tick % 5 === 0) play.clock(total - tick);
      return ended();
    });
    for (const trap of traps) trap.undo?.();
    return { winner: safe.size >= needed ? 1 : 0 };
  },
};

/** Takes a player's Leap feather away once it's used. */
function takeFeather(player: Player): void {
  try {
    const inventory = player.getComponent(EntityComponentTypes.Inventory)?.container;
    if (!inventory) return;
    for (let slot = 0; slot < inventory.size; slot++) if (inventory.getItem(slot)?.typeId === LEAP_ITEM) inventory.setItem(slot);
  } catch {
    // gone
  }
}
