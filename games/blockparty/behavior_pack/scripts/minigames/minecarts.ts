// Minecart Dodge (FFA; docs/plans/block-party-minigames.md): a lane-crossing race through a
// mineshaft, from the start across the lanes to the Finish. Track lanes: carts run along them, each
// lane its own speed and way, now and then a TNT cart that blows when it reaches a player, sending
// everyone near back; a cart that hits you sends you back to the start. Water lanes: logs float along
// them, carrying whoever stands on them; falling in the water sends you back. First over the Finish
// wins, and whoever makes it watches the rest (play.finish); at time the rest place by the furthest
// lane reached, then by who got there first. The time left shows top left.
// The carts are vanilla's minecarts moved by script (their rail physics can't be told where to go).
// The logs are blocks moved a block at a time, carrying their riders with them (the plan's fallback
// for piece 17, which needs its spike for smooth logs). Bots cross as players do: a track lane at a
// run once no cart will reach them on the way over (now and then misjudged, more often for a weaker
// bot), else they wait a step short of it, backing out of a lane when a cart comes; over the water
// they jump from the bank to a log that will be there when they land (common.ts, botLeap), log to
// log, and on to the far bank, jumping back when their log nears the lane's end.
import type { Dimension, Entity, Vector3 } from "@minecraft/server";
import type { Who } from "../bots.ts";
import { MARKUP } from "./arenas.ts";
import { BOT_RUN, BOT_WALK, blockId, botFlying, botLeap, botParkour, botSlip, botsStandOnly, botStep, botStop, everyTick, flat, jumpTicks, moveTo, onPlan, onlyBotsLeft, pick, placesBy, removeEntity, setBlock, spawnIn, standing, walkThrough } from "./common.ts";
import { inOrder, middleOf, over, type MinigameDef, type Outcome, type Play, type Spot, type WorldBox } from "./kit.ts";
import { sfx } from "../sounds.ts";

const CARTS = ["minecraft:minecart", "minecraft:chest_minecart", "minecraft:hopper_minecart"] as const;
const TNT_CART = "minecraft:tnt_minecart";
const LOG = "minecraft:oak_log";
const WATER = "minecraft:water";
/** Ground nobody may stand on (the user, 2026-12-17): standing on it a moment sends you back, and bots never step on it. */
const OFF_LIMITS = /^minecraft:(tuff|stone|andesite|deepslate|cobbled_deepslate)$/;
const ALLOWED_GROUND = /^(?!minecraft:(tuff|stone|andesite|deepslate|cobbled_deepslate)$)/;
/** Ticks on off-limits ground or in water before it counts (a skim or a stumble doesn't). */
const SLIP_TICKS = 3;
/** How close a cart gets to hit a player. */
const HIT = 0.9;
/** Half a player's width: a corner of them over a rail counts as standing on it. */
const HALF_WIDTH = 0.3;

/** Whether someone stands on a rail, or partly on one (the user, 2026-12-17: only they get hit). */
function onRails(dimension: Dimension, at: Vector3): boolean {
  for (const dx of [-HALF_WIDTH, HALF_WIDTH]) {
    for (const dz of [-HALF_WIDTH, HALF_WIDTH]) {
      const foot = { x: Math.floor(at.x + dx), y: Math.floor(at.y + 0.01), z: Math.floor(at.z + dz) };
      if (blockId(dimension, foot).includes("rail")) return true;
    }
  }
  return false;
}

interface Lane {
  box: WorldBox;
  alongX: boolean;
  /** Its way (+1 or -1) and speed, blocks a tick. */
  dir: number;
  speed: number;
  /** Where along the crossing it is (its middle across the lane). */
  cross: number;
}

interface Cart {
  entity: Entity | undefined;
  lane: Lane;
  pos: number;
  tnt: boolean;
}

interface Log {
  lane: Lane;
  /** Its back end along the lane, and its length. */
  pos: number;
  length: number;
  next: number;
}

function laneOf(box: WorldBox, random: () => number, speed: number, index: number): Lane {
  const alongX = box.max.x - box.min.x >= box.max.z - box.min.z;
  return { box, alongX, dir: index % 2 === 0 ? 1 : -1, speed: speed * (0.8 + random() * 0.4), cross: alongX ? (box.min.z + box.max.z + 1) / 2 : (box.min.x + box.max.x + 1) / 2 };
}

/** A lane from a marked start to a marked end (a block each): it runs that way, its speed a little off the setting's. */
function markedLane(from: Spot, to: Spot, random: () => number, speed: number): Lane {
  const fx = Math.floor(from.x);
  const fz = Math.floor(from.z);
  const tx = Math.floor(to.x);
  const tz = Math.floor(to.z);
  const alongX = Math.abs(tx - fx) >= Math.abs(tz - fz);
  const y = Math.floor(from.y);
  const box: WorldBox = alongX
    ? { min: { x: Math.min(fx, tx), y, z: fz }, max: { x: Math.max(fx, tx), y, z: fz } }
    : { min: { x: fx, y, z: Math.min(fz, tz) }, max: { x: fx, y, z: Math.max(fz, tz) } };
  const dir = (alongX ? tx - fx : tz - fz) < 0 ? -1 : 1;
  return { box, alongX, dir, speed: speed * (0.8 + random() * 0.4), cross: (alongX ? fz : fx) + 0.5 };
}

function laneStart(lane: Lane): number {
  const lo = lane.alongX ? lane.box.min.x : lane.box.min.z;
  const hi = (lane.alongX ? lane.box.max.x : lane.box.max.z) + 1;
  return lane.dir > 0 ? lo : hi;
}

function laneEnd(lane: Lane): number {
  const lo = lane.alongX ? lane.box.min.x : lane.box.min.z;
  const hi = (lane.alongX ? lane.box.max.x : lane.box.max.z) + 1;
  return lane.dir > 0 ? hi : lo;
}

function pointOn(lane: Lane, pos: number): Vector3 {
  return lane.alongX ? { x: pos, y: lane.box.min.y, z: lane.cross } : { x: lane.cross, y: lane.box.min.y, z: pos };
}

export const MINECARTS: MinigameDef = {
  id: "minecarts",
  name: "Minecart Dodge",
  kind: "ffa",
  rules: "Cross the mineshaft to the Finish: dodge the carts, ride the logs over the water.",
  tutorial: [
    {
      objective: "Get across to the Finish. A cart that hits you, or the water, sends you back to the start. Ride the logs across the water. First over wins.",
    },
  ],
  leafCarpets: 2 / 3,
  ...onPlan("minecarts"),
  problem(field) {
    if (!field.regions(MARKUP.finish)[0]) return "its arena map has no Finish";
    if (field.points(MARKUP.cartStarts).length !== field.points(MARKUP.cartEnds).length) return "its arena map has a different number of Cart starts and Cart ends";
    if (field.points(MARKUP.logStarts).length !== field.points(MARKUP.logEnds).length) return "its arena map has a different number of Log starts and Log ends";
    return undefined;
  },
  spawns(field, sides) {
    return inOrder(field.spawns, sides);
  },
  async play(play: Play): Promise<Outcome> {
    const { field, dimension } = play;
    // Bots route round the off-limits ground (over the dripleaves), as players must.
    botsStandOnly(play, ALLOWED_GROUND);
    const finish = field.regions(MARKUP.finish)[0];
    const goal = middleOf(finish);
    const everyone = play.sides.flat();
    const starts = new Map(everyone.map((who, i) => [who.key, field.spawns[i] ?? field.spawns[0]]));
    const total = play.setting("playTime") * 20;
    const cartSpeed = play.setting("cartSpeed") / 20;
    const cartGap = play.setting("cartGap") * 2;
    const tntShare = play.setting("tntShare") / 100;
    const tntRadius = play.setting("tntRadius");
    const logSpeed = play.setting("logSpeed") / 20;
    const logMin = play.setting("logMin");
    const logMax = Math.max(logMin, play.setting("logMax"));
    const respawn = play.setting("respawn") * 2;
    // Lanes are the marked starts and ends (nth start to nth end); a map with none falls back to its lane boxes.
    const lanesOf = (starts: string, ends: string, boxes: string, speed: number, first: number): Lane[] => {
      const from = field.points(starts);
      const to = field.points(ends);
      return from.length ? from.map((spot, i) => markedLane(spot, to[i], play.random, speed)) : field.regions(boxes).map((box, i) => laneOf(box, play.random, speed, i + first));
    };
    const tracks = lanesOf(MARKUP.cartStarts, MARKUP.cartEnds, MARKUP.tracks, cartSpeed, 0);
    const waters = lanesOf(MARKUP.logStarts, MARKUP.logEnds, MARKUP.waterLanes, logSpeed, 1);
    const carts: Cart[] = [];
    const logs: Log[] = [];
    // When each lane's first cart and log appear: the delay, then each lane a stagger later than the one before.
    const nextCart = tracks.map((_, i) => (play.setting("cartDelay") + i * play.setting("cartStagger")) * 2);
    const nextLog = waters.map((_, i) => (play.setting("logDelay") + i * play.setting("logStagger")) * 2);
    /** Ticks in a row each player has stood in the water. */
    const wet = new Map<string, number>();
    /** How far along the crossing each player has got (the start's line is 0), and when. */
    const startLine = field.spawns[0] ?? goal;
    const crossing = (at: Vector3) => flat(at, startLine);
    const furthest = new Map(everyone.map((who) => [who.key, { gap: 0, at: 0 }]));
    const finished: string[] = [];
    const resting = new Map<string, number>();
    const sendBack = (who: (typeof everyone)[number], why: string, tick: number) => {
      if (resting.has(who.key)) return;
      resting.set(who.key, tick + Math.max(1, respawn));
      play.tell(who, `${why} Back to the start.`, 30);
      const start = starts.get(who.key);
      if (start) moveTo(who, play.bodyOf(who), start);
      play.freeze(who, Math.max(1, respawn));
    };
    const logBlocks = (log: Log): Vector3[] =>
      Array.from({ length: log.length }, (_, i) => {
        const at = pointOn(log.lane, Math.floor(log.pos) - log.lane.dir * i);
        return { x: Math.floor(at.x), y: log.lane.box.min.y, z: Math.floor(at.z) };
      });
    /** The blocks a log stands in now (each was water), and putting one back. */
    const logged = new Set<string>();
    const unlog = (block: Vector3) => {
      if (logged.delete(`${block.x},${block.y},${block.z}`)) setBlock(dimension, block, WATER);
    };
    const onLog = (at: Vector3) => logs.some((log) => logBlocks(log).some((block) => Math.floor(at.x) === block.x && Math.floor(at.z) === block.z && Math.abs(at.y - (block.y + 1)) < 0.4));

    // The bots' crossing. The lanes all run one way (along x or z); the crossing goes across them,
    // `way` toward the Finish. `across` and `along` read a spot that way; `spot` makes one back.
    const lanes = [...tracks, ...waters];
    const alongX = lanes[0]?.alongX ?? true;
    const across = (v: Vector3) => (alongX ? v.z : v.x);
    const along = (v: Vector3) => (alongX ? v.x : v.z);
    const spot = (a: number, c: number, y: number): Vector3 => (alongX ? { x: a, y, z: c } : { x: c, y, z: a });
    const way = Math.sign(across(goal) - across(startLine)) || 1;
    const inLane = (lane: Lane, a: number) => a >= (lane.alongX ? lane.box.min.x : lane.box.min.z) && a <= (lane.alongX ? lane.box.max.x : lane.box.max.z);
    /** Whether a cart in track `index` comes within reach of `a` (along it) between `from` and `to` ticks from now, the next one to come out too. */
    const cartNear = (index: number, a: number, from: number, to: number, tick: number) => {
      const lane = tracks[index];
      const near = (pos: number, after: number, reach: number) => {
        for (let t = Math.max(from, after); t <= to; t++) if (Math.abs(pos + lane.dir * lane.speed * (t - after) - a) <= reach) return true;
        return false;
      };
      return carts.some((cart) => cart.lane === lane && near(cart.pos, 0, (cart.tnt ? tntRadius : HIT) + 0.6)) || near(laneStart(lane), nextCart[index] - tick, HIT + 0.6);
    };
    /** A water lane's log blocks (along it) `ahead` ticks from now, as the logs step. */
    const logCells = (lane: Lane, ahead: number, tick: number): Set<number> => {
      const cells = new Set<number>();
      const period = Math.max(1, Math.round(1 / lane.speed));
      for (const log of logs) {
        if (log.lane !== lane) continue;
        const moves = tick + ahead >= log.next ? 1 + Math.floor((tick + ahead - log.next) / period) : 0;
        const front = Math.floor(log.pos) + lane.dir * moves;
        for (let i = 0; i < log.length; i++) if (inLane(lane, front - lane.dir * i)) cells.add(front - lane.dir * i);
      }
      return cells;
    };
    /** Each bot's lane it's sizing up now, and whether it misjudges this one (a weaker bot more often). */
    const sizing = new Map<string, { lane: Lane; careless: boolean }>();
    /**
     * A jump over the water from where a bot stands, `dir` rows at a time toward the Finish (1) or
     * back (-1): onto the first row past the water, a log that will be under it when it lands (not at
     * either end of the log, unless it's careless) or the bank. False when none is in reach.
     */
    const jumpOver = (who: Who, at: Vector3, dir: number, careless: boolean, tick: number) => {
      const a = along(at);
      const c = across(at);
      for (let k = 1; k <= 3; k++) {
        const row = Math.floor(c) + way * dir * k;
        const lane = waters.find((one) => Math.floor(one.cross) === row);
        if (lane) {
          const ticks = jumpTicks(lane.box.min.y + 1 - at.y) ?? 12;
          const later = logCells(lane, ticks + 1, tick);
          const cells = [...logCells(lane, careless ? ticks : ticks - 1, tick)].filter((cell) => careless || later.has(cell));
          const reach = BOT_RUN * ticks;
          const best = cells.filter((cell) => Math.hypot(cell + 0.5 - a, row + 0.5 - c) <= reach).sort((p, q) => Math.abs(p + 0.5 - a) - Math.abs(q + 0.5 - a))[0];
          return best !== undefined && botLeap(play, who, spot(best + 0.5, row + 0.5, lane.box.min.y + 1));
        }
        const ground = spot(a, row + 0.5, at.y);
        const id = blockId(dimension, { ...ground, y: at.y - 0.5 });
        if (!walkThrough(id) && !OFF_LIMITS.test(id)) return botLeap(play, who, spot(a + Math.max(-1, Math.min(1, along(goal) - a)), row + 0.5, at.y));
      }
      return false;
    };
    const botCross = (who: Who, at: Vector3, tick: number) => {
      if (botFlying(play, who)) return;
      const a = along(at);
      // Progress across, growing toward the Finish; the next lane not crossed yet (or the one it's in).
      const c = across(at) * way;
      const next = lanes.filter((lane) => lane.cross * way > c - 0.95).sort((p, q) => p.cross * way - q.cross * way)[0];
      if (!next) {
        botParkour(play, who, { x: goal.x, y: at.y, z: goal.z }, BOT_WALK, 0.4);
        return;
      }
      let size = sizing.get(who.key);
      if (size?.lane !== next) sizing.set(who.key, (size = { lane: next, careless: play.random() < botSlip(play, 0.05) }));
      const dist = next.cross * way - c;
      const steer = a + Math.max(-0.6, Math.min(0.6, along(goal) - a));
      const index = tracks.indexOf(next);
      if (index >= 0) {
        // A track lane: over it at a run when no cart reaches it on the way, else a step short of it.
        const over = (dist + 1.05) / BOT_RUN;
        const out = spot(steer, next.cross + way * 1.05, at.y);
        const wait = spot(a, next.cross - way * 1.05, at.y);
        if (dist < 0.95) {
          // In it: on across, unless a cart gets there first and backing out is quicker.
          const back = (1.05 - dist) / BOT_RUN;
          botStep(play, who, back < over && cartNear(index, a, 0, Math.ceil(over) + 1, tick) ? wait : out, BOT_RUN, 0.1);
        } else if (size.careless || !cartNear(index, a, Math.max(0, Math.floor((dist - 0.95) / BOT_RUN)), Math.ceil(over) + 2, tick)) botStep(play, who, out, BOT_RUN, 0.1);
        else if (dist < 1.05 || dist > 1.4) botStep(play, who, wait, BOT_WALK, 0.05);
        else botStop(play, who);
        return;
      }
      // The water: walk while there's ground ahead (not a log: logs move), else jump from where it stands.
      const ahead = spot(a, across(at) + way * (0.25 + BOT_WALK), at.y - 0.5);
      const id = blockId(dimension, ahead);
      // Off-limits ground ahead: a route over what may be stood on (the dripleaves) to the water's bank.
      if (OFF_LIMITS.test(id)) {
        botParkour(play, who, spot(steer, next.cross - way * 1.5, at.y), BOT_WALK, 0.6);
        return;
      }
      if (!walkThrough(id) && !id.includes("log")) {
        botStep(play, who, spot(a, across(at) + way * 1.5, at.y), BOT_WALK, 0.05);
        return;
      }
      if (jumpOver(who, at, 1, size.careless, tick)) return;
      // Riding a log near the lane's end: back the way it came, or into the water with it.
      const riding = waters.find((lane) => Math.floor(lane.cross) === Math.floor(across(at)));
      if (riding && onLog(at) && (laneEnd(riding) - a) * riding.dir < 3 && jumpOver(who, at, -1, false, tick)) return;
      botStop(play, who);
    };
    await everyTick(play, total, (tick) => {
      // Carts come along each track lane, now and then a TNT one.
      tracks.forEach((lane, i) => {
        if (tick < nextCart[i]) return;
        nextCart[i] = tick + Math.round(cartGap * (0.6 + play.random() * 0.8));
        const tnt = play.random() < tntShare;
        const pos = laneStart(lane);
        carts.push({ entity: spawnIn(play, tnt ? TNT_CART : pick(CARTS, play.random), pointOn(lane, pos), lane.alongX ? (lane.dir > 0 ? -90 : 90) : lane.dir > 0 ? 0 : 180), lane, pos, tnt });
      });
      for (const cart of [...carts]) {
        cart.pos += cart.lane.dir * cart.lane.speed;
        const at = pointOn(cart.lane, cart.pos);
        if ((cart.lane.dir > 0 && cart.pos > laneEnd(cart.lane)) || (cart.lane.dir < 0 && cart.pos < laneEnd(cart.lane)) || !cart.entity?.isValid) {
          removeEntity(cart.entity);
          carts.splice(carts.indexOf(cart), 1);
          continue;
        }
        try {
          cart.entity.teleport(at);
          cart.entity.clearVelocity();
        } catch {
          // gone
        }
        for (const who of play.inPlay()) {
          const body = play.bodyOf(who);
          if (!body || resting.has(who.key) || finished.includes(who.key) || flat(body.location, at) > HIT + HALF_WIDTH || Math.abs(body.location.y - at.y) > 1.5) continue;
          // A TNT cart blows up anyone near; a plain one on rails only hits who's on them (a lane laid without rails hits by distance).
          if (!cart.tnt && onRails(dimension, at) && !onRails(dimension, body.location)) continue;
          if (cart.tnt) {
            try {
              dimension.spawnParticle("minecraft:huge_explosion_emitter", at);
            } catch {
              // unloaded
            }
            dimension.playSound(sfx("random.explode"), at, { volume: 2 });
            for (const near of play.inPlay()) {
              const nearBody = play.bodyOf(near);
              if (nearBody && flat(nearBody.location, at) <= tntRadius) sendBack(near, "Boom!", tick);
            }
            removeEntity(cart.entity);
            carts.splice(carts.indexOf(cart), 1);
            break;
          }
          sendBack(who, "A cart got you!", tick);
        }
      }
      // Logs float along each water lane, carrying whoever stands on them a block at a time.
      waters.forEach((lane, i) => {
        if (tick < nextLog[i]) return;
        const length = logMin + Math.floor(play.random() * (logMax - logMin + 1));
        nextLog[i] = tick + Math.round((length + 2 + play.random() * 4) / lane.speed);
        logs.push({ lane, pos: laneStart(lane) + (lane.dir > 0 ? 0 : -1), length, next: tick });
      });
      for (const log of [...logs]) {
        if (tick < log.next) continue;
        log.next = tick + Math.max(1, Math.round(1 / log.lane.speed));
        const before = logBlocks(log);
        // Riders move with it.
        const riders = play.inPlay().filter((who) => {
          const body = play.bodyOf(who);
          return body && before.some((block) => Math.floor(body.location.x) === block.x && Math.floor(body.location.z) === block.z && Math.abs(body.location.y - (block.y + 1)) < 0.6);
        });
        for (const block of before) unlog(block);
        log.pos += log.lane.dir;
        const after = logBlocks(log);
        const gone = after.every((block) => (log.lane.alongX ? block.x < log.lane.box.min.x || block.x > log.lane.box.max.x : block.z < log.lane.box.min.z || block.z > log.lane.box.max.z));
        if (gone) {
          logs.splice(logs.indexOf(log), 1);
          continue;
        }
        for (const block of after) {
          const inLane = log.lane.alongX ? block.x >= log.lane.box.min.x && block.x <= log.lane.box.max.x : block.z >= log.lane.box.min.z && block.z <= log.lane.box.max.z;
          // Only over water: the map's own plants on the lane (its dripleafs) stay as they are (the user, 2026-12-17).
          if (inLane && blockId(dimension, block).includes("water")) {
            setBlock(dimension, block, LOG, { pillar_axis: log.lane.alongX ? "x" : "z" });
            logged.add(`${block.x},${block.y},${block.z}`);
          }
        }
        for (const who of riders) {
          const body = play.bodyOf(who);
          if (!body) continue;
          const step = log.lane.alongX ? { x: log.lane.dir, z: 0 } : { x: 0, z: log.lane.dir };
          try {
            body.teleport({ x: body.location.x + step.x, y: body.location.y, z: body.location.z + step.z }, { keepVelocity: true });
          } catch {
            // gone
          }
        }
      }
      for (const who of play.inPlay()) {
        const body = play.bodyOf(who);
        if (!body || finished.includes(who.key)) continue;
        const back = resting.get(who.key);
        if (back !== undefined) {
          if (tick < back) continue;
          resting.delete(who.key);
        }
        if (over(finish, body.location, 1, 2)) {
          finished.push(who.key);
          play.tell(who, "You made it across!", 40);
          play.finish(who);
          continue;
        }
        const at = body.location;
        // Any water at all (the user, 2026-12-17), or off-limits ground, for SLIP_TICKS: not on a log.
        const wetNow = !onLog(at) && (blockId(dimension, at).includes("water") || blockId(dimension, { x: at.x, y: at.y - 0.3, z: at.z }).includes("water"));
        const under = blockId(dimension, { x: at.x, y: at.y - 0.5, z: at.z });
        const offNow = !wetNow && standing(body) && OFF_LIMITS.test(under);
        wet.set(who.key, wetNow || offNow ? (wet.get(who.key) ?? 0) + 1 : 0);
        if ((wet.get(who.key) ?? 0) >= SLIP_TICKS) {
          wet.set(who.key, 0);
          sendBack(who, wetNow ? "In the water!" : "Off the path!", tick);
          continue;
        }
        const gap = Math.floor(crossing(at));
        const best = furthest.get(who.key)!;
        if (gap > best.gap) furthest.set(who.key, { gap, at: tick });
        if (!who.player) botCross(who, at, tick);
      }
      if (tick % 5 === 0) play.clock(total - tick);
      return play.inPlay().length === 0 || onlyBotsLeft(play, everyone, finished);
    });
    for (const log of logs) for (const block of logBlocks(log)) unlog(block);
    const rest = everyone.map((who) => who.key).filter((key) => !finished.includes(key));
    return { places: [...finished.map((key) => [key]), ...placesBy(rest, (key) => (furthest.get(key)?.gap ?? 0) * 100000 - (furthest.get(key)?.at ?? 0))] };
  },
};
