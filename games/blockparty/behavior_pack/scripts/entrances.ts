// How Block Party's NPCs come and go on the board (the user, 2026-11-18): the pure parts, so the
// tests can check them; stage.ts plays them.
//   - Chris and his balloon: when the Star moves on, a balloon pops out of Chris and carries him up,
//     over to the new Star's space and down beside it, where the balloon goes (flightPlan).
//   - The Wandering Trader poofs in beside his space in a puff of smoke, his llamas behind him to
//     either side (traderLlamaSpots; the user, 2026-11-27: no walk in, and never a llama on his spot).
//   - The Witch appears and vanishes in a puff of smoke (stage.ts; nothing here).
//   - The Referee at a Versus space and the Villager at a Shop space are there all game (residentRole)
//     when the map placed the space's NPC spot; without it, they come and go in a puff of smoke like
//     the Witch (stage.ts; the user, 2026-11-23).
import type { Vec3 } from "./board.ts";

/** Who stands at a space of a type all game, by type. */
const RESIDENTS: Readonly<Record<string, string>> = { versus: "referee", shop: "villager" };

/** The NPC that stands at a space of `type` all game (the Referee at Versus, the Villager at the Shop), if any. */
export function residentRole(type: string): string | undefined {
  return RESIDENTS[type];
}

/** How high over the higher end a balloon flight goes, in blocks. */
export const CRUISE = 8;
/** Its speeds, blocks a tick: up, across (at its fastest; a long way goes faster, see flightPlan), down. */
const RISE_SPEED = 0.22;
const ACROSS_SPEED = 0.45;
const DESCENT_SPEED = 0.2;
/** The longest a flight across takes, in ticks (a far Star doesn't keep everyone waiting). */
const ACROSS_MOST = 110;

/** A flight from one spot to another: how long it takes, and where it is at each tick of it. */
export interface Flight {
  ticks: number;
  at(tick: number): Vec3;
}

/** Eases from 0 to 1 and stays there: slow out, slow in. */
export function smooth(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
}

/**
 * A balloon flight from `from` to `to`: up to CRUISE over the higher of the two, across, and down,
 * each part eased, the way across starting before the climb is over and the descent before it has
 * arrived, so the corners round off.
 */
export function flightPlan(from: Vec3, to: Vec3, cruise = CRUISE): Flight {
  const top = Math.max(from[1], to[1]) + cruise;
  const rise = Math.max(10, Math.round((top - from[1]) / RISE_SPEED));
  const descent = Math.max(10, Math.round((top - to[1]) / DESCENT_SPEED));
  const across = Math.hypot(to[0] - from[0], to[2] - from[2]);
  const travel = Math.max(20, Math.min(ACROSS_MOST, Math.round(across / ACROSS_SPEED)));
  // Across begins halfway up and ends halfway down.
  const acrossFrom = Math.round(rise / 2);
  const acrossTicks = Math.round(rise / 2) + travel + Math.round(descent / 2);
  const ticks = rise + travel + descent;
  return {
    ticks,
    at(tick: number): Vec3 {
      const t = Math.min(ticks, Math.max(0, tick));
      const h = smooth((t - acrossFrom) / acrossTicks);
      const up = smooth(t / rise);
      const down = smooth((t - rise - travel) / descent);
      const y = t < rise + travel ? from[1] + (top - from[1]) * up : top + (to[1] - top) * down;
      return [from[0] + (to[0] - from[0]) * h, y, from[2] + (to[2] - from[2]) * h];
    },
  };
}

/** How fast a balloon comes straight down (blocks a tick, at its fastest; it eases in and out). */
const DROP_SPEED = 0.16;

/**
 * Straight down from `from` to `to` (Chris coming in under his balloon at the first Stars), eased
 * at both ends; any way across is made along the way.
 */
export function descentPlan(from: Vec3, to: Vec3, speed = DROP_SPEED): Flight {
  const ticks = Math.max(20, Math.round(Math.abs(from[1] - to[1]) / speed));
  return {
    ticks,
    at(tick: number): Vec3 {
      const t = smooth(Math.min(ticks, Math.max(0, tick)) / ticks);
      return [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t, from[2] + (to[2] - from[2]) * t];
    },
  };
}

/** How far behind the Wandering Trader (away from his space) his llamas stand, and how far to either side of him. */
export const LLAMA_BACK = 1.6;
export const LLAMA_SIDE = 1.3;

/**
 * Where the Wandering Trader's two llamas stand when he poofs in at `spot` beside the space at
 * `space` (the user, 2026-11-27: never on his spot): behind him, away from the space, one to each
 * side of him.
 */
export function traderLlamaSpots(spot: Vec3, space: Vec3): Vec3[] {
  const dx = spot[0] - space[0];
  const dz = spot[2] - space[2];
  const gap = Math.hypot(dx, dz);
  // Away from the space (west when he stands on it, which never happens beside a space).
  const [bx, bz] = gap < 0.01 ? [-1, 0] : [dx / gap, dz / gap];
  return [1, -1].map((side): Vec3 => [spot[0] + bx * LLAMA_BACK - bz * LLAMA_SIDE * side, spot[1], spot[2] + bz * LLAMA_BACK + bx * LLAMA_SIDE * side]);
}
