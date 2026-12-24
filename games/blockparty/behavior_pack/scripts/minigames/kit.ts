// What a Block Party minigame is (docs/plans/block-party.md, "Minigames"), and what it gets to play
// with. A minigame plays on its arena map (arenas.ts: each minigame its own entry in the map editor,
// its published Arena box placed where the arena goes, the board map's arena slot or the empty space
// far east of the board), or, while it has none, on a test arena of its own laid in code there. Both
// come to the minigame as a Field: the arena's box and its markup where it now is in the world. The
// runner (minigame-runner.ts) lays it behind the loading screen, puts everyone on its spawns, shows
// the rules until everyone is ready, counts down, calls play(), and takes everyone back to the
// board; play() says how it went.
import { BlockVolume, type Dimension, type Entity, type ItemStack, type Vector3 } from "@minecraft/server";
import { arenaBox, mapTimeTicks, type Box, type MapConfig, type MapPosition, type PlacedArena, type Scope } from "@minecade/minigame-core";
import type { BotSkill } from "../bot-skill.ts";
import type { Who } from "../bots.ts";
import type { Kind } from "../minigame-rules.ts";
import type { TutorialSide } from "../screen-codes.ts";

export type Vec3 = [number, number, number];

/**
 * How long a notice stays in the dialogue box, in ticks (dialogue.ts, notify: the user wants no
 * titles or subtitles, so the game's own words show in the box with no speaker). A notice that
 * follows another quickly (the roulette's names, the countdown) simply takes its place.
 */
export const NOTICE = {
  /** A notice on its own. */
  show: 50,
  /** One of a run, each replaced by the next before it ends. */
  swap: 30,
  /** A countdown's number: a second each. */
  count: 20,
  /** The end of a run (the roulette's pick, Go). */
  land: 50,
  /** A minigame's results. */
  results: 70,
} as const;

/** How a minigame went: places best first (each a group of keys tied for it), or the side that won (undefined: a draw). */
export type Outcome = { places: string[][] } | { winner: number | undefined };

/** A spot in the world, and its facing when the map gave it one. */
export interface Spot extends Vector3 {
  yaw?: number;
  pitch?: number;
}

/** A box in the world: whole blocks, both corners inside. */
export interface WorldBox {
  min: Vector3;
  max: Vector3;
}

/** The arena being played, where it is in the world: its box, and its markup there. */
export interface Field {
  /** The arena's lowest corner, and its size. */
  min: Vector3;
  size: Vec3;
  /** Its plain spawns, in order. */
  spawns: Spot[];
  /** A team's spawns ("red"). */
  teamSpawns(team: string): Spot[];
  /** A named point's spots, a named region's boxes. */
  points(name: string): Spot[];
  regions(name: string): WorldBox[];
  /** Where players who are out watch from (the map's spectator spawn). */
  watch?: Spot;
  /** What everyone looks through while the rules show (the map's Start view camera). */
  camera?: Required<Spot>;
  /** The arena's own time of day, in ticks. */
  time?: number;
  /** The map's Kill Y in the world: a player below it has fallen out. */
  killY?: number;
  /**
   * A tiled arena's copies (arenas.ts, TILED; piece 9), side by side, each its own markup: one for
   * each player or side, in side order. This field is the first copy's markup over all of them.
   */
  tiles?: Field[];
}

/** A test arena's markup (made in code, already in the world's terms) as a Field. */
export function testField(
  min: Vector3,
  size: Vec3,
  markup: { spawns?: Spot[]; teamSpawns?: Record<string, Spot[]>; points?: Record<string, Spot[]>; regions?: Record<string, WorldBox[]> },
): Field {
  return {
    min,
    size,
    spawns: markup.spawns ?? [],
    teamSpawns: (team) => markup.teamSpawns?.[team] ?? [],
    points: (name) => markup.points?.[name] ?? [],
    regions: (name) => markup.regions?.[name] ?? [],
  };
}

/** An arena map's markup, its Arena box placed (placeArena), as a Field. */
export function mapField(config: MapConfig, placed: PlacedArena): Field {
  const spot = (position: MapPosition): Spot => placed.point(position);
  const world = (box: Box): WorldBox => {
    const turned = placed.box(box);
    return { min: { x: turned.min[0], y: turned.min[1], z: turned.min[2] }, max: { x: turned.max[0], y: turned.max[1], z: turned.max[2] } };
  };
  const time = mapTimeTicks(config.time);
  const box = arenaBox(config);
  // The Start view, as servers get it: the lens of the camera players wait looking through.
  const view = config.startView ? placed.point(config.startView) : undefined;
  return {
    min: { x: placed.min[0], y: placed.min[1], z: placed.min[2] },
    size: placed.size,
    spawns: (config.spawns ?? []).map(spot),
    teamSpawns: (team) => (config.teamSpawns?.[team] ?? []).map(spot),
    points: (name) => (config.points?.[name] ?? []).map(spot),
    regions: (name) => (config.regions?.[name] ?? []).map(world),
    ...(config.spectatorSpawn ? { watch: spot(config.spectatorSpawn) } : {}),
    ...(view ? { camera: { x: view.x, y: view.y, z: view.z, yaw: view.yaw ?? 0, pitch: view.pitch ?? 0 } } : {}),
    ...(time !== undefined ? { time } : {}),
    ...(config.killY !== undefined && box ? { killY: placed.point([box.min[0], config.killY, box.min[2]]).y } : {}),
  };
}

/** An arena map's Arena box size (x, y, z), before any turning. */
export function arenaSize(config: MapConfig): Vec3 | undefined {
  const box = arenaBox(config);
  return box ? [box.max[0] - box.min[0] + 1, box.max[1] - box.min[1] + 1, box.max[2] - box.min[2] + 1] : undefined;
}

/**
 * What a hit does to a minigame's players while it plays (piece 13): nothing, the default (Block
 * Party cancels every hit); a push (a 0-damage hit, vanilla's knockback, and on a bot a push by
 * script); or real damage (vanilla's, falls too: a lethal hit goes to onDown). Teammates never.
 */
export type HitMode = "none" | "push" | "real";

/** What a minigame plays with. */
export interface Play {
  /** The minigame's own: everything in it ends with the minigame. */
  scope: Scope;
  dimension: Dimension;
  /** The arena, where it is: its box and its markup. */
  field: Field;
  /** FFA and duels: each alone. 2v2: two pairs. 1v3: the solo, then the rest. */
  sides: Who[][];
  random(): number;
  /** How well its bots play (the lobby's Bots option; bot-skill.ts): common.ts's bot helpers go by it, and so do the minigame's own bot calls. */
  skill: BotSkill;
  /** Everyone still in. */
  inPlay(): Who[];
  /** Takes someone off the field: a player watches as a spectator over the arena, a bot from the stand beside it. */
  out(who: Who): void;
  /**
   * Someone who has finished (reached the goal) watches the rest as `out` does, but isn't counted
   * out (the end's bonus Stars count outs): they're done, not beaten. isOut is true for them after.
   */
  finish(who: Who): void;
  isOut(who: Who): boolean;
  /** A body now: a player who left has none. */
  bodyOf(who: Who): Entity | undefined;
  /** Holds a player where they are for `ticks` (a bot is simply not moved). */
  freeze(who: Who, ticks: number): void;
  /** The game's own words to everyone as a title for `ticks` (NOTICE.show by default): the first row the title, the rest its subtitle. Never the dialogue box in a minigame (the user, 2026-12-17). Keep it a few words. */
  notice(text: string, ticks?: number): void;
  say(text: string): void;
  /**
   * What everyone must know while it plays and can't see (Hot Floor's color, a wall coming): top
   * right for everyone, in the core's bubble over each player's own words; "" takes it away. Never a
   * score, the time, or who's ahead (the user, 2026-11-27: nobody sees who's winning a minigame).
   */
  status(text: string): void;
  /** The time left top left for everyone, in ticks (every timed minigame shows it, the user's call); undefined takes it away. */
  clock(ticksLeft: number | undefined): void;
  /**
   * A player's own score top right ("Eggs 5", "Lives §a3"), in the core's bubble, until it changes:
   * theirs alone, so nobody sees who's ahead. Undefined takes it away. Bots have none.
   */
  score(who: Who, text: string | undefined): void;
  /** A title (and subtitle) for everyone, or for `who` alone, for `ticks` (Item Scramble's item to find). */
  title(text: string, subtitle?: string, ticks?: number, who?: Who): void;
  /** A Game setting's value (arenas.ts): the arena map's own, else its default. */
  setting(key: string): number;
  /** Words for one player above their hotbar, for `ticks` (NOTICE.show by default): the top right keeps to the bare minimum (the user, 2026-12-17). */
  tell(who: Who, text: string, ticks?: number): void;
  /** A round-based minigame's round, "now / total", in its own bubble top right; undefined takes it away. */
  rounds(now: number | undefined, total?: number): void;
  /** Words above one player's hotbar for `ticks` ("Jump to plant"), in place of their top right while it shows. */
  hint(who: Who, text: string, ticks: number): void;
  /** What a hit does from now on (HitMode); `strength` scales a push (1 is vanilla's). */
  hits(mode: HitMode, strength?: number): void;
  /** A lethal hit with real damage: the player is kept up at full health, and `handler` says what comes of it. */
  onDown(handler: (who: Who, cause: string) => void): void;
  /**
   * With real damage, a hit on a player before it lands (inside a before-event: decide only): a new
   * amount, "cancel", or nothing to keep it. Boss Fight's Wither takes hits into its own health.
   */
  onHurt(handler: (victim: Who, damage: number, cause: string, attacker: Who | undefined) => number | "cancel" | void): void;
  /** Whether a hit pushed `who` in the last few ticks (a bot's steps wait meanwhile, so the push carries it). */
  pushed(who: Who): boolean;
  /** How bot `who` regards `other` this game (feelings.ts): -100 (a grudge) to 100 (a liking); 0 outside a game. */
  regard(who: Who, other: Who): number;
  /** `by` wronged `victim` (a hit, an arrow), `amount` points: a bot remembers it for the rest of the game (feelings.ts). */
  wronged(victim: Who, by: Who, amount: number): void;
  /** Pushes `who` away from `from`, `strength` times a hit's push (a bot's hit, a blast, a slap). */
  push(who: Who, from: Vector3, strength?: number): void;
  /**
   * A player gets `item` in a hotbar slot (the first empty one), taken back when the minigame ends;
   * a bot holds it in its hand when it's the first item it gets or goes in the first slot (what a
   * player would hold), and gets nothing else (botHold changes what it holds).
   */
  give(who: Who, item: ItemStack, slot?: number): void;
  /** What MinigameDef.prepare returned, if it has one. */
  prepared: unknown;
}

export interface MinigameDef {
  /** Its arena's id too (arenas.ts): its arena maps are blockparty-<id>'s. */
  id: string;
  name: string;
  kind: Kind;
  /** The rules, one line: the tutorial's objective when it has no tutorial of its own. */
  rules: string;
  /**
   * The tutorial panel while everyone gets ready (block-party-ui.md, "The minigame tutorial"): what
   * to do and its controls, the first side's (or everyone's), then the second side's when it has its
   * own (a 1v3's trio). In code with its name and rules while the minigames are test ones.
   */
  tutorial?: readonly TutorialSide[];
  /** Its test arena (while it has no arena map): its size (x, y, z), laying it from `min`, and its markup there. */
  size: Vec3;
  build(dimension: Dimension, min: Vector3, random: () => number): void;
  testField(min: Vector3): Field;
  /** Why it can't be played on a field (an arena map's floor too small), or undefined. */
  problem?(field: Field): string | undefined;
  /** Where each member of each side starts on a field: [side][member]. */
  spawns(field: Field, sides: readonly number[]): Spot[][];
  play(play: Play): Promise<Outcome>;
  /** The share of its arena map's bare big dripleaves that get a moss carpet, which keeps them from tipping (Minecart Dodge; the user, 2026-12-24). */
  leafCarpets?: number;
  /**
   * False when its bots mustn't look round or bob while they stand still (bot-life.ts), because the
   * minigame reads where they look (the Enderman's stare) or moves their heads itself (Simon Says).
   */
  botsIdle?: boolean;
  /** True when its own start already says it has begun (Enderman Roulette's spin, Button Mash's lift off): no "Go" under the countdown. */
  quietStart?: boolean;
  /** True when nobody's body is to be seen, from the moment they're put on the arena (Count the Mobs). */
  hideBodies?: boolean;
  /**
   * Its own camera for the rules and the countdown, in place of the map's Start view: a minigame
   * watched through one camera the whole game (Count the Mobs' pen, Tug of War's rope) starts on it.
   */
  startView?(field: Field): Required<Spot> | undefined;
  /** Runs once the arena is laid, behind the stars, before the rules: what it builds (Labyrinth's maze) is there from the first frame. Its result is play.prepared. */
  prepare?(field: Field, dimension: Dimension, random: () => number, setting: (key: string) => number): unknown;
  /** A side's own camera from the countdown on, in place of their eyes (Labyrinth's hunter, high over their head). */
  ownView?(field: Field, side: number, setting: (key: string) => number): Required<Spot> | undefined;
}

/** A camera at `from` looking at `to`: its yaw and pitch (down is positive). */
export function viewToward(from: Vector3, to: Vector3): Required<Spot> {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const yaw = (Math.atan2(-dx, dz) * 180) / Math.PI;
  const pitch = (-Math.atan2(to.y - from.y, Math.hypot(dx, dz)) * 180) / Math.PI;
  return { x: from.x, y: from.y, z: from.z, yaw, pitch };
}

/** A camera marker's spot as a view: its own facing when it has one, else looking at `fallback`. */
export function markerView(spot: Spot, fallback: Vector3): Required<Spot> {
  return spot.yaw !== undefined ? { x: spot.x, y: spot.y, z: spot.z, yaw: spot.yaw, pitch: spot.pitch ?? 0 } : viewToward(spot, fallback);
}

/** Hands out spawns in order, each side its own players' worth (FFA and duels: one each). */
export function inOrder(spawns: readonly Spot[], sides: readonly number[]): Spot[][] {
  let next = 0;
  return sides.map((count) => spawns.slice(next, (next += count)));
}

/** Whether a spot is over a box's footprint, from `below` under its lowest layer to `above` over its top. */
export function over(box: WorldBox, at: Vector3, below = 1, above = 3): boolean {
  return at.x >= box.min.x && at.x < box.max.x + 1 && at.z >= box.min.z && at.z < box.max.z + 1 && at.y >= box.min.y - below && at.y <= box.max.y + 1 + above;
}

/** A box's middle, standing on its top. */
export function middleOf(box: WorldBox): Vector3 {
  return { x: (box.min.x + box.max.x + 1) / 2, y: box.max.y + 1, z: (box.min.z + box.max.z + 1) / 2 };
}

/** Most blocks one fill may set (the game's limit for a fill command, kept to here too). */
const FILL_MAX = 32768;

/** Fills a box with one block (`from` and `to` its corners, both in), in parts small enough to fill. */
export function fill(dimension: Dimension, from: Vector3, to: Vector3, block: string): void {
  const min = { x: Math.min(from.x, to.x), y: Math.min(from.y, to.y), z: Math.min(from.z, to.z) };
  const max = { x: Math.max(from.x, to.x), y: Math.max(from.y, to.y), z: Math.max(from.z, to.z) };
  const layer = (max.x - min.x + 1) * (max.z - min.z + 1);
  const layers = Math.max(1, Math.floor(FILL_MAX / layer));
  for (let y = min.y; y <= max.y; y += layers) {
    dimension.fillBlocks(new BlockVolume({ x: min.x, y, z: min.z }, { x: max.x, y: Math.min(max.y, y + layers - 1), z: max.z }), block);
  }
}

/** A point `dx`, `dy`, `dz` from `min`, on a block's middle. */
export function at(min: Vector3, dx: number, dy: number, dz: number): Vector3 {
  return { x: min.x + dx + 0.5, y: min.y + dy, z: min.z + dz + 0.5 };
}

/** Spread `count` spots evenly across a line from `a` to `b`. */
export function spread(a: Vector3, b: Vector3, count: number): Vector3[] {
  return Array.from({ length: count }, (_, i) => {
    const t = count === 1 ? 0.5 : i / (count - 1);
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t };
  });
}

/** "12 s". */
export function secondsText(ticks: number): string {
  return `${Math.max(0, Math.ceil(ticks / 20))} s`;
}
