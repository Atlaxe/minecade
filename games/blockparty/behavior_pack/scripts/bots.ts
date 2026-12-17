// Bots (the user's idea, 2026-11-17): a game one player starts gets bots in the empty seats (the
// lobby's Bots option, which also sets how well they play: bot-skill.ts), so a whole game can be
// watched to work out how it flows. A bot is an entity of the game's own (blockparty:bot, on the
// player's model; vanilla's zombie model maps a 64 x 32 skin and stretched Steve's) wearing one of
// Minecraft's skins (bot-skins.ts: a different one for each bot, at random, kept every time it's made
// again), and named after it (the user, 2026-11-27: "Kai", "Tennis Steve"; botName), its name shown
// over its head and on its card like a player's. It moves and acts like a player
// (the user, 2026-11-27): it turns as it walks rather than snapping round, looks at what it's after,
// swings its arm to hit, open, use, throw or place, crouches, draws a bow, and holds and wears what a
// minigame hands out. Its client entity plays the player's own animations for those (vanilla's arm
// swing, sneak, bow draw and holding) from its blockparty:swing and blockparty:pose properties. It sits in a seat like a player: its piece walks the board, it rolls
// (the die over its head, a short think, a hop), picks a way at a branch, buys a Star when it has the
// coins, and plays the minigames, each step after a delay so you can see it happen. Bots move by a set
// speed each tick (clearVelocity, then applyImpulse), keeping their fall.
//
// A bot that goes a long way with a player (into a minigame's arena and back) is made again where it
// goes, after the player has got there (respawn): a body teleported in the same tick as a player is
// dropped by that player's screen with the place they left and never sent again, so the user saw the
// bots vanish at the first minigame while the server still had them playing.
import { system, type Dimension, type Entity, type Player, type Vector3 } from "@minecraft/server";
import { describeError, log, type Scope } from "@minecade/minigame-core";
import { BOT_SKINS, pickSkin, type BotSkin } from "./bot-skins.ts";
import { sfx } from "./sounds.ts";

export const BOT_ENTITY = "blockparty:bot";
/** The bot's skin: its index in BOT_SKINS (bot-skins.ts). */
const SKIN_PROPERTY = "blockparty:skin";
/** A counter that goes up by one for each arm swing: the client plays the player's swing when it changes. */
const SWING_PROPERTY = "blockparty:swing";
const SWING_COUNT = 64;
/** The bot's stance: POSE_CODES's. */
const POSE_PROPERTY = "blockparty:pose";

/** A bot's stance, as a player's: standing, crouching (sneaking) or drawing a bow. */
export type BotPose = "stand" | "crouch" | "bow";
export const POSE_CODES: Readonly<Record<BotPose, number>> = { stand: 0, crouch: 1, bow: 2 };

/** Most degrees a walking bot turns in a tick, and a bot looking at something turns (yaw) and tilts its head (pitch): a bot never snaps round. */
const TURN_STEP = 30;
const LOOK_YAW_STEP = 10;
const LOOK_PITCH_STEP = 8;
/** How high a bot's eyes are over its feet (a player's). */
const EYE_HEIGHT = 1.62;

/** Someone in the game: a player, or a bot. */
export interface Who {
  name: string;
  /** The lowercased name everything is kept under. */
  key: string;
  /** The player, or the bot's entity. */
  body: Entity;
  player?: Player;
}

export function isPlayer(body: Entity): body is Player {
  return body.typeId === "minecraft:player";
}

export function whoOf(player: Player): Who {
  return { name: player.name, key: player.name.toLowerCase(), body: player, player };
}

/** A body's name: a player's gamertag, a bot's name tag. */
export function nameOf(body: Entity): string {
  return isPlayer(body) ? body.name : String(body.getDynamicProperty("bpBotName") ?? "");
}

/** A bot's walk in blocks a tick: a player's (4.3 a second). */
export const BOT_WALK = 0.215;
/** A bot's run in blocks a tick: a player's sprint (5.6 a second). */
export const BOT_RUN = 0.28;

/** Gravity on a bot, blocks a tick each tick. */
const BOT_GRAVITY = 0.08;
/** The air's drag on a fall each tick, and the fastest fall (a player's). */
const BOT_DRAG = 0.98;
const BOT_TERMINAL = 3.92;

/** The upward speed that takes a bot up `climb` blocks with a little to spare (a hop up a step), at most a jump's. */
export function hopUp(climb: number): number {
  return Math.min(0.42, Math.sqrt(2 * BOT_GRAVITY * (climb + 0.15)));
}

/**
 * A bot moves as a player can (the user, 2026-12-16: bots levitated up barrier walls): it goes up
 * only on a jump it took from the ground, at most one every HOP_EVERY ticks, and only for the
 * RISE_TICKS a jump rises; any other rise its step finds is dropped. Bodies in `flyers` (the Boss
 * Fight's Wither) are let be.
 */
// A jump is in the air 12 ticks: a bot that jumped again sooner (its ground test fooled by a wall) would climb a little each time.
const HOP_EVERY = 13;
const RISE_TICKS = 8;
const jumped = new Map<string, number>();
const flyers = new Set<string>();

/** Lets a bot rise by its minigame's own pushes (a flying boss): its steps keep whatever it's rising at. */
export function letFly(body: Entity): void {
  flyers.add(body.id);
}

/** Whether a bot may jump again now (its last jump was long enough ago). */
export function canJump(body: Entity): boolean {
  return sinceJump(body) >= HOP_EVERY;
}

/** Ticks since a bot last jumped. */
function sinceJump(body: Entity): number {
  return system.currentTick - (jumped.get(body.id) ?? -999);
}

/** How a bot is told to be on the ground (common.ts sets it to standing(); isOnGround alone misreads a bot). */
let onGround = (body: Entity): boolean => body.isOnGround;
export function setGroundTest(test: (body: Entity) => boolean): void {
  onGround = test;
}

/**
 * One tick's step for a bot: `x` and `z` blocks this tick, keeping whatever it's falling at; `climb`
 * (blocks) a step up ahead, which it hops up only from the ground (never in the air: that was a bot
 * levitating up a wall); a bot set moving doesn't step up on its own.
 */
export function stepBot(body: Entity, x: number, z: number, climb = 0): void {
  try {
    // getVelocity reads the last tick's move, before gravity: set back as it is, a bot rose or fell at
    // one speed for good (jumps 3 blocks high, slow falls: the user, 2026-12-17). In the air it gets
    // gravity and drag here, as a player's fall does.
    const fall = body.getVelocity().y;
    const flying = flyers.has(body.id);
    const ground = onGround(body);
    let y = ground || flying ? fall : Math.max(-BOT_TERMINAL, (fall - BOT_GRAVITY) * BOT_DRAG);
    if (climb > 0 && fall <= 0.01 && sinceJump(body) >= HOP_EVERY && ground) {
      y = hopUp(climb);
      jumped.set(body.id, system.currentTick);
    } else if (y > 0 && sinceJump(body) > RISE_TICKS && !flying) y = 0;
    // Nothing under it: it falls, even when the engine still reads it on the ground (the block under it was broken).
    if (y <= 0.01 && y > -BOT_GRAVITY && sinceJump(body) > RISE_TICKS && !flying && !ground) y = -BOT_GRAVITY;
    // In water a bot swims as a player holding jump does (the user, 2026-12-17: bots stuck in water):
    // in deep water it bobs with its head at the surface, not floating on it (the user, 2026-12-17:
    // they walked over water); a block deep it walks the bottom; a bank in front of it it climbs out onto.
    if (!flying && waterAt(body, 0.3)) {
      const along = Math.hypot(x, z);
      if (along > 0.01 && bankAhead(body, x / along, z / along)) y = BANK_UP;
      else if (sinceJump(body) > RISE_TICKS) {
        y = waterAt(body, SWIM_HEAD) ? SWIM_UP : Math.max(y, -SWIM_SINK);
        x *= SWIM_ALONG;
        z *= SWIM_ALONG;
      }
    }
    // Walking into a ladder at its feet or head (one a block off the ground too), a bot climbs it as a player does (the user, 2026-12-17: Trap Master).
    const going = Math.hypot(x, z);
    if (!flying && going > 0.01 && ladderAhead(body, x / going, z / going)) y = LADDER_UP;
    body.clearVelocity();
    body.applyImpulse({ x, y, z });
    if (Math.hypot(x, z) > 0.01) {
      // Walking wins over a look it was turning to: a bot faces the way it goes (the user, 2026-12-17).
      if (Math.hypot(x, z) > 0.05 && poseOf(body) !== "bow") looks.delete(body.id);
      turnToward(body, (Math.atan2(-x, z) * 180) / Math.PI);
    }
  } catch {
    // gone
  }
}

/** A climbing bot's rise a tick on a ladder (a player's), and what it climbs. */
const LADDER_UP = 0.2;
const CLIMBABLE = /ladder|vine/;

/** Whether a ladder (or vines) is where a bot stands or just ahead of it the way it goes, at its feet or its head. */
function ladderAhead(body: Entity, ux: number, uz: number): boolean {
  try {
    const { x, y, z } = body.location;
    for (const reach of [0, 0.45]) {
      for (const up of [0.1, 1.1]) if (CLIMBABLE.test(idAt(body, x + ux * reach, y + up, z + uz * reach))) return true;
    }
  } catch {
    // gone
  }
  return false;
}

/** A swimming bot's rise a tick (a player holding jump in water), and its speed along, a share of a walk's. */
const SWIM_UP = 0.1;
const SWIM_ALONG = 0.7;
/** How high over its feet a swimming bot keeps the surface (its head out), how fast it sinks to it, and how fast it climbs a bank. */
const SWIM_HEAD = 1.4;
const SWIM_SINK = 0.04;
const BANK_UP = 0.3;

function idAt(body: Entity, x: number, y: number, z: number): string {
  try {
    return body.dimension.getBlock({ x: Math.floor(x), y: Math.floor(y), z: Math.floor(z) })?.typeId ?? "";
  } catch {
    return "";
  }
}

/** Whether the block `up` blocks over a bot's feet is water. */
function waterAt(body: Entity, up: number): boolean {
  try {
    return idAt(body, body.location.x, body.location.y + up, body.location.z).includes("water");
  } catch {
    // gone
    return false;
  }
}

/** Whether a block stops a body: not air, water or a plant it swims or walks through. */
function blocks(id: string): boolean {
  return id !== "" && id !== "minecraft:air" && !/water|seagrass|kelp|_grass$|fern|flower|lily_pad/.test(id);
}

/** A bank a swimming bot can climb out onto, the way (`ux`, `uz`): ground just ahead from its feet to its head, with room over it. */
function bankAhead(body: Entity, ux: number, uz: number): boolean {
  const { x, y, z } = body.location;
  const ax = x + ux * 0.7;
  const az = z + uz * 0.7;
  for (const up of [0.1, 0.6, 1.1, 1.6]) {
    if (blocks(idAt(body, ax, y + up, az)) && !blocks(idAt(body, ax, y + up + 1, az)) && !blocks(idAt(body, ax, y + up + 2, az))) return true;
  }
  return false;
}

/**
 * Sets a bot moving `x`, `y` and `z` blocks this tick, turned the way it goes along the ground: its
 * walk on the board, where the walk's plan (walk-plan.ts) says how far up or down each tick, so it
 * jumps, falls and climbs as the plan does.
 */
export function moveBot(body: Entity, x: number, y: number, z: number): void {
  try {
    body.clearVelocity();
    body.applyImpulse({ x, y, z });
    if (Math.hypot(x, z) > 0.01) turnToward(body, (Math.atan2(-x, z) * 180) / Math.PI);
  } catch {
    // gone
  }
}

/** The shortest turn from one yaw to another, in degrees (-180 to 180). */
export function yawGap(from: number, to: number): number {
  return ((((to - from) % 360) + 540) % 360) - 180;
}

/** Turns a walking bot toward `yaw` by at most TURN_STEP this tick, its look easing back to level. */
function turnToward(body: Entity, yaw: number): void {
  if (looks.has(body.id)) return;
  const { x, y } = body.getRotation();
  const gap = yawGap(y, yaw);
  body.setRotation({ x: x * 0.7, y: y + Math.max(-TURN_STEP, Math.min(TURN_STEP, gap)) });
}

/** Bots turning to look somewhere, by body id: the look they're turning to. */
const looks = new Map<string, { body: Entity; yaw: number; pitch: number }>();
let looking: number | undefined;

/** Turns every bot with a look to take a step toward it; stops when they're all there. */
function turnLooks(): void {
  for (const [id, look] of looks) {
    try {
      const { x, y } = look.body.getRotation();
      const turn = yawGap(y, look.yaw);
      const tilt = look.pitch - x;
      look.body.setRotation({ x: x + Math.max(-LOOK_PITCH_STEP, Math.min(LOOK_PITCH_STEP, tilt)), y: y + Math.max(-LOOK_YAW_STEP, Math.min(LOOK_YAW_STEP, turn)) });
      if (Math.abs(turn) <= LOOK_YAW_STEP && Math.abs(tilt) <= LOOK_PITCH_STEP) looks.delete(id);
    } catch {
      looks.delete(id);
    }
  }
  if (looks.size === 0 && looking !== undefined) {
    system.clearRun(looking);
    looking = undefined;
  }
}

/** Has a bot turn to a yaw and pitch (degrees) a few degrees a tick, not at once. */
export function turnTo(body: Entity, yaw: number, pitch: number): void {
  looks.set(body.id, { body, yaw, pitch: Math.max(-89, Math.min(89, pitch)) });
  looking ??= system.runInterval(turnLooks, 1);
}

/** Turns a bot to look at a spot (at its eye height, when `eyes`, as at a player's or bot's face): its body round and its head up or down, a little each tick. */
export function lookAt(body: Entity, at: Vector3, eyes = false): void {
  try {
    const from = body.location;
    const dx = at.x - from.x;
    const dz = at.z - from.z;
    const dy = at.y + (eyes ? EYE_HEIGHT : 0) - (from.y + EYE_HEIGHT);
    const yaw = (Math.atan2(-dx, dz) * 180) / Math.PI;
    const pitch = (-Math.atan2(dy, Math.hypot(dx, dz)) * 180) / Math.PI;
    turnTo(body, yaw, pitch);
  } catch {
    // gone
  }
}

/** A bot swings its arm, as a player does to hit, open, use, throw or place something. */
export function swingArm(body: Entity): void {
  try {
    const count = body.getProperty(SWING_PROPERTY);
    body.setProperty(SWING_PROPERTY, ((typeof count === "number" ? count : 0) + 1) % SWING_COUNT);
  } catch {
    // gone
  }
}

/** The sounds of a landed hit, as a player hit by a player makes them, at whoever was hit (a bot takes no vanilla hits, so it makes none of its own). */
export function hitSound(hit: Entity): void {
  try {
    hit.dimension.playSound(sfx("game.player.attack.strong"), hit.location);
    hit.dimension.playSound(sfx("game.player.hurt"), hit.location);
  } catch {
    // gone
  }
}

/** A bot's stance now. */
export function poseOf(body: Entity): BotPose {
  try {
    const code = body.getProperty(POSE_PROPERTY);
    return (Object.keys(POSE_CODES) as BotPose[]).find((pose) => POSE_CODES[pose] === code) ?? "stand";
  } catch {
    return "stand";
  }
}

function showPose(body: Entity, pose: BotPose): void {
  try {
    if (body.getProperty(POSE_PROPERTY) !== POSE_CODES[pose]) body.setProperty(POSE_PROPERTY, POSE_CODES[pose]);
  } catch {
    // gone
  }
}

/** Bodies in a crouch tap of their own (tapCrouch), by entity id: setPose ends it. */
const tapping = new Set<string>();

/** Puts a bot in a stance (crouching while it defuses, drawing a bow), which stays until another. */
export function setPose(body: Entity, pose: BotPose): void {
  tapping.delete(body.id);
  showPose(body, pose);
}

/**
 * Half of a crouch tap, the way players bob down and up while they wait: down only from standing,
 * and up only from its own tap's crouch (a stance set meanwhile stays).
 */
export function tapCrouch(body: Entity, down: boolean): void {
  if (down) {
    if (poseOf(body) !== "stand") return;
    tapping.add(body.id);
    showPose(body, "crouch");
  } else if (tapping.delete(body.id)) showPose(body, "stand");
}

/** What each bot body holds, by entity id (holdItem). */
const held = new Map<string, string>();

/** A bot holds an item in its hand (as a player holds their selected slot's), or nothing. */
export function holdItem(body: Entity, itemId: string | undefined): void {
  if (itemId) held.set(body.id, itemId);
  else held.delete(body.id);
  const send = () => body.runCommand(`replaceitem entity @s slot.weapon.mainhand 0 ${itemId ?? "air"}`);
  try {
    send();
  } catch {
    // gone, or not an item this server knows
  }
  // Sent again a moment later: an item given as a body is made (before its skin's model is in) can draw at the head (the user, 2026-12-17).
  // shortcut: a guess at the cause, unseen; if items still sit on heads, look at the client's attach timing.
  if (itemId) {
    system.runTimeout(() => {
      try {
        if (body.isValid && held.get(body.id) === itemId) send();
      } catch {
        // gone
      }
    }, 10);
  }
}

/** What a bot holds (holdItem), if anything. */
export function heldBy(body: Entity): string | undefined {
  return held.get(body.id);
}

/** Forgets a body that's gone: what it held, and any crouch tap of its own. */
function forget(id: string): void {
  held.delete(id);
  worn.delete(id);
  tapping.delete(id);
}

type Worn = { head?: string; chest?: string; legs?: string; feet?: string };
/** What each bot body wears (wearArmor), by entity id: a rest away takes it off and puts it back. */
const worn = new Map<string, Worn>();

/** What a bot wears (wearArmor), if anything. */
export function wornBy(body: Entity): Worn | undefined {
  return worn.get(body.id);
}

/** A bot puts on armor, by slot (anything left out stays as it is). */
export function wearArmor(body: Entity, armor: Worn): void {
  worn.set(body.id, { ...worn.get(body.id), ...armor });
  for (const [slot, id] of [
    ["head", armor.head],
    ["chest", armor.chest],
    ["legs", armor.legs],
    ["feet", armor.feet],
  ] as const) {
    if (!id) continue;
    try {
      body.runCommand(`replaceitem entity @s slot.armor.${slot} 0 ${id}`);
    } catch {
      // gone, or not an item this server knows
    }
  }
}

/** A bot's hands and armor emptied: an invisible body still shows what it holds and wears. */
export function stripBot(body: Entity): void {
  holdItem(body, undefined);
  worn.delete(body.id);
  for (const slot of ["head", "chest", "legs", "feet"]) {
    try {
      body.runCommand(`replaceitem entity @s slot.armor.${slot} 0 air`);
    } catch {
      // gone
    }
  }
}

/** Steers a bot a tick toward `target` at `speed` blocks a tick; true once it's within `near`. */
export function stepToward(body: Entity, target: Vector3, speed: number, near = 0.3): boolean {
  let at: Vector3;
  try {
    at = body.location;
  } catch {
    return true;
  }
  const dx = target.x - at.x;
  const dz = target.z - at.z;
  const gap = Math.hypot(dx, dz);
  if (gap <= near) {
    stepBot(body, 0, 0);
    return true;
  }
  const step = Math.min(speed, gap);
  // A step up close ahead (a zombie after its target onto a space's marker, or up a block where the
  // board rises): hop up it.
  const climb = target.y - at.y;
  stepBot(body, (dx / gap) * step, (dz / gap) * step, gap < 1.5 && climb > 0.05 && climb <= 1.3 ? climb : 0);
  return false;
}

/** A bot's hop (a jump, as a player's): it rolls the die by it. */
export function hop(body: Entity): void {
  if (sinceJump(body) < HOP_EVERY) return;
  jumped.set(body.id, system.currentTick);
  try {
    body.applyImpulse({ x: 0, y: 0.42, z: 0 });
  } catch {
    // gone
  }
}

/** Ticks a bot thinks before a step: between `min` and `max`. */
export function thinkTicks(random: () => number, min = 20, max = 40): number {
  return min + Math.floor(random() * (max - min + 1));
}

/** A bot's name: its skin's ("Tennis Steve"), with a number after it ("Steve 2") when someone in `taken` has that name already. */
export function botName(skin: string, taken: readonly string[]): string {
  const used = new Set(taken.map((name) => name.toLowerCase()));
  if (!used.has(skin.toLowerCase())) return skin;
  for (let n = 2; ; n++) if (!used.has(`${skin} ${n}`.toLowerCase())) return `${skin} ${n}`;
}

export class Bots {
  private readonly dimension: Dimension;
  /** The skins this build can draw (bot-skins.ts, wearableSkins), and the game's random. */
  private readonly wearable: readonly number[];
  private readonly random: () => number;
  /** Bodies by lowercased name, in the order the bots were added, each with its skin (an index in BOT_SKINS). */
  private readonly bodies = new Map<string, { name: string; skin: number; body?: Entity }>();

  constructor(scope: Scope, dimension: Dimension, wearable: readonly number[], random: () => number) {
    this.dimension = dimension;
    this.wearable = wearable;
    this.random = random;
    scope.add(() => this.removeAll());
  }

  /**
   * Sits `count` bots down, each in a skin no other bot wears while there are enough, and named after
   * it, never as anyone in `taken` (the players here) or another bot is; each gets a body at `at`.
   */
  add(count: number, at: Vector3, taken: readonly string[] = []): Who[] {
    const added: Who[] = [];
    for (let i = 0; i < count; i++) {
      const skin = pickSkin(this.wearable, [...this.bodies.values()].map((entry) => entry.skin), this.random);
      const name = botName(BOT_SKINS[skin].name, [...taken, ...[...this.bodies.values()].map((entry) => entry.name)]);
      this.bodies.set(name.toLowerCase(), { name, skin });
      const body = this.spawn(name, at);
      if (body) added.push({ name, key: name.toLowerCase(), body });
    }
    return added;
  }

  has(name: string): boolean {
    return this.bodies.has(name.toLowerCase());
  }

  get count(): number {
    return this.bodies.size;
  }

  /** A bot's skin. */
  skinOf(name: string): BotSkin | undefined {
    const entry = this.bodies.get(name.toLowerCase());
    return entry ? BOT_SKINS[entry.skin] : undefined;
  }

  /** A bot with its body (a new one at `at` when the old is gone and `at` is given). */
  who(name: string, at?: Vector3): Who | undefined {
    const entry = this.bodies.get(name.toLowerCase());
    if (!entry) return undefined;
    const body = entry.body?.isValid ? entry.body : at ? this.spawn(entry.name, at) : undefined;
    return body ? { name: entry.name, key: entry.name.toLowerCase(), body } : undefined;
  }

  /** Every bot with a body. */
  all(): Who[] {
    return [...this.bodies.values()].flatMap((entry) => (entry.body?.isValid ? [{ name: entry.name, key: entry.name.toLowerCase(), body: entry.body }] : []));
  }

  /** A bot's body made again at `at` facing `yaw` (the old one taken away); `who` gets the new body. */
  respawn(who: Who, at: Vector3, yaw = 180): void {
    const entry = this.bodies.get(who.key);
    if (!entry) return;
    if (entry.body) forget(entry.body.id);
    try {
      if (entry.body?.isValid) entry.body.remove();
    } catch {
      // gone already
    }
    const body = this.spawn(entry.name, at);
    if (!body) return;
    try {
      body.setRotation({ x: 0, y: yaw });
    } catch {
      // gone
    }
    who.body = body;
  }

  private spawn(name: string, at: Vector3): Entity | undefined {
    try {
      const body = this.dimension.spawnEntity(BOT_ENTITY, at);
      body.setDynamicProperty("bpBotName", name); // not nameTag: no names over heads
      const entry = this.bodies.get(name.toLowerCase());
      if (entry) {
        entry.body = body;
        body.setProperty(SKIN_PROPERTY, entry.skin);
      }
      return body;
    } catch (error) {
      log.warn(`blockparty: ${name} couldn't be placed: ${describeError(error)}`);
      return undefined;
    }
  }

  private removeAll(): void {
    for (const entry of this.bodies.values()) {
      if (entry.body) forget(entry.body.id);
      try {
        if (entry.body?.isValid) entry.body.remove();
      } catch {
        // gone with the world
      }
    }
    this.bodies.clear();
  }
}
