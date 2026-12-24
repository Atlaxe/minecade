// What the minigames built on a test arena of test-arenas.ts share (docs/plans/block-party-minigames.md,
// "How a minigame is built"): the arena from its plan, places from scores or from who went out when,
// a tick loop, the moves their bots make, the game's own entities and blocks, and the items they hand
// out. Kept small: each minigame's own rules stay in its file. The bots' moves go by how well the
// game's bots play (play.skill; bot-skill.ts): botStep, botRun, botWalkTo and botBrawl step at its
// pace, botBrawl and Hearts.botSwing wait its time between hits, and botWait, botAim, botOdds and
// botSlip give a minigame's own bot numbers for its level (each written as a Medium bot's).
// Bots act like players (bots.ts): every hit of botBrawl and Hearts.botSwing and every throw of
// throwFrom swings the bot's arm, a bot holds what a minigame gives it and wears what wear() puts on,
// and botArm (a chest opened, a button pressed, a block placed or broken), botCrouch, botLook,
// botHold and botShoot (a bow drawn, then let go) show the rest.
import { BlockPermutation, BlockTypes, BlockVolume, EntityComponentTypes, EntityDamageCause, EquipmentSlot, GameMode, ItemLockMode, ItemStack, system, world, type Block, type Dimension, type Entity, type Vector3 } from "@minecraft/server";
import { BOT_ENTITY, BOT_RUN, BOT_WALK, heldBy, holdItem, hop, isPlayer, lookAt, moveBot, poseOf, canJump, hitSound, setGroundTest, setPose, stepBot, stripBot, turnTo, stepToward, swingArm, wearArmor, wornBy, type Who } from "../bots.ts";
import { FADED_PROPERTY } from "../fade.ts";
import { aim, odds, pace, slip, wait } from "../bot-skill.ts";
import { WRONG } from "../feelings.ts";
import { sfx } from "../sounds.ts";
import { dyedLeather, dyeName, type LeatherPiece } from "@minecade/minigame-core/config";
import { TEST_ARENAS, layTestArena, testArenaCopies, testArenaField } from "./test-arenas.ts";
import { middleOf, secondsText, type Field, type MinigameDef, type Play, type Spot, type WorldBox } from "./kit.ts";

export { BOT_RUN, BOT_WALK, hop, isPlayer, moveBot, stepBot, stepToward };

/**
 * A minigame's test arena (test-arenas.ts) as its MinigameDef's size, build and testField, with its
 * Kill Y. A tiled one (arenas.ts, TILED) is laid as many copies side by side as fit, each copy's
 * markup in the field's tiles.
 */
export function onPlan(id: string): Pick<MinigameDef, "size" | "build" | "testField"> {
  const plan = TEST_ARENAS[id];
  if (!plan) throw new Error(`no test arena for ${id}`);
  const copies = testArenaCopies(id);
  const fieldAt = (min: Vector3): Field => {
    const field = testArenaField(plan, min);
    return plan.killY !== undefined ? { ...field, killY: min.y + plan.killY } : field;
  };
  const size: [number, number, number] = [plan.size[0] * copies, plan.size[1], plan.size[2]];
  return {
    size,
    build(dimension, min) {
      layTestArena(dimension, plan, min, copies);
    },
    testField(min) {
      const first = fieldAt(min);
      if (copies <= 1) return first;
      return { ...first, size, tiles: Array.from({ length: copies }, (_, copy) => fieldAt({ x: min.x + copy * plan.size[0], y: min.y, z: min.z })) };
    },
  };
}

/** A field's copies: its tiles, or itself alone. */
export function tilesOf(field: Field): Field[] {
  return field.tiles && field.tiles.length > 0 ? field.tiles : [field];
}

/** How close two bodies may stand (blocks, level) before keepApart pushes them, and how hard. */
const APART = 0.6;
const APART_PUSH = 0.12;

/**
 * Players and bots still in bump into each other instead of standing in one spot (the user,
 * 2026-12-17: Hole in the Wall): any two closer than a body's width are pushed apart a little, a
 * player by knockback (keeping their fall), a bot nudged over. Call it every tick.
 */
export function keepApart(play: Play): void {
  const bodies = play.inPlay().flatMap((who) => {
    const body = play.bodyOf(who);
    return body ? [body] : [];
  });
  for (let i = 0; i < bodies.length; i++) {
    for (let j = i + 1; j < bodies.length; j++) {
      try {
        const a = bodies[i].location;
        const b = bodies[j].location;
        if (Math.abs(a.y - b.y) > 1.8) continue;
        let dx = b.x - a.x;
        let dz = b.z - a.z;
        const gap = Math.hypot(dx, dz);
        if (gap >= APART) continue;
        if (gap < 0.01) [dx, dz] = [play.random() - 0.5, play.random() - 0.5];
        const length = Math.hypot(dx, dz) || 1;
        const push = APART_PUSH * (1 - gap / APART) + 0.03;
        nudge(bodies[i], (-dx / length) * push, (-dz / length) * push);
        nudge(bodies[j], (dx / length) * push, (dz / length) * push);
      } catch {
        // gone
      }
    }
  }
}

function nudge(body: Entity, x: number, z: number): void {
  if (isPlayer(body)) body.applyKnockback({ x: x * 2.5, z: z * 2.5 }, body.getVelocity().y);
  else body.teleport({ x: body.location.x + x, y: body.location.y, z: body.location.z + z }, { keepVelocity: true });
}

/** Places best first from a score each (higher is better, or lower with `lower`); equal scores tie. */
export function placesBy(keys: readonly string[], score: (key: string) => number, lower = false): string[][] {
  const sorted = [...keys].sort((a, b) => (lower ? score(a) - score(b) : score(b) - score(a)));
  const places: string[][] = [];
  let last: number | undefined;
  for (const key of sorted) {
    const value = score(key);
    if (last !== undefined && value === last) places[places.length - 1].push(key);
    else places.push([key]);
    last = value;
  }
  return places;
}

/**
 * Places from who went out when: everyone still in first, tied (or by `standing`'s score when it's
 * given), then the later out before the sooner; out on the same tick ties.
 */
export function placesByOut(keys: readonly string[], outAt: ReadonlyMap<string, number>, standing?: (key: string) => number): string[][] {
  const still = keys.filter((key) => !outAt.has(key));
  const first = still.length === 0 ? [] : standing ? placesBy(still, standing) : [still];
  const gone = placesBy(
    keys.filter((key) => outAt.has(key)),
    (key) => outAt.get(key) ?? 0,
  );
  return [...first, ...gone];
}

/** A team minigame's winner from each side's score: the higher, or a draw. */
export function winnerBy(scores: readonly number[]): number | undefined {
  if (scores.length < 2 || scores[0] === scores[1]) return undefined;
  return scores[0] > scores[1] ? 0 : 1;
}

/**
 * Runs `each` once a tick for up to `ticks` ticks, until it returns true or the minigame ends.
 * Resolves with how many ticks it ran.
 */
export async function everyTick(play: Play, ticks: number, each: (tick: number) => boolean | void): Promise<number> {
  let tick = 0;
  for (; tick < ticks && !play.scope.disposed; tick++) {
    if (each(tick) === true) break;
    await play.scope.wait(1);
  }
  return tick;
}

/**
 * Whether every player still here has finished a race and only bots are left in it: it ends there
 * rather than have everyone watch a bot (the user, 2026-12-24). Never with no players at all.
 */
export function onlyBotsLeft(play: Play, everyone: readonly Who[], finished: readonly string[]): boolean {
  const players = everyone.filter((who) => who.player && play.bodyOf(who));
  return players.length > 0 && players.every((who) => finished.includes(who.key));
}

/** "Time 12 s". */
export function clock(ticksLeft: number): string {
  return secondsText(ticksLeft);
}

/** A Medium bot's speed (blocks a tick) for this game's bots: what every step a bot takes goes at. */
export function botPace(play: Play, speed: number): number {
  return pace(play.skill, speed);
}

/** A Medium bot's wait in ticks (a reaction time, a gap between throws or digs) for this game's bots. */
export function botWait(play: Play, ticks: number): number {
  return wait(play.skill, ticks);
}

/** A Medium bot's throw or shot error (blocks off) for this game's bots. */
export function botAim(play: Play, error: number): number {
  return aim(play.skill, error);
}

/** The odds this game's bots get a call right (an answer, a guess, a good pick) that a Medium bot gets right at `chance`. */
export function botOdds(play: Play, chance: number): number {
  return odds(play.skill, chance);
}

/** The odds this game's bots slip (a mistake, a late start) that a Medium bot does at `chance`. */
export function botSlip(play: Play, chance: number): number {
  return slip(play.skill, chance);
}

/** A bot's body now, or nothing for a player or someone gone. */
function botBody(play: Play, who: Who): Entity | undefined {
  const body = play.bodyOf(who);
  return body && !isPlayer(body) && body.isValid ? body : undefined;
}

/** Someone out of sight for the rest of the minigame: a player invisible (the runner's cleanup takes it off), a bot faded out too, with nothing held or worn showing. */
export function hide(play: Play, who: Who): void {
  const body = play.bodyOf(who);
  if (!body) return;
  try {
    body.addEffect("invisibility", 20 * 60 * 30, { showParticles: false });
    if (!isPlayer(body)) {
      body.setProperty(FADED_PROPERTY, true);
      stripBot(body);
    }
  } catch {
    // gone
  }
}

/**
 * Waiting to come back after a fall (Capture the Wool, Defend the Core; the user, 2026-12-17): a
 * player turns spectator (invisible, nothing can touch them) and is held still, a bot fades out; both
 * are back as they were after `ticks`. The caller moves them and heals them.
 */
export function restAway(play: Play, who: Who, ticks: number): void {
  const body = play.bodyOf(who);
  if (!body) return;
  play.freeze(who, ticks);
  const player = who.player;
  const mode = player?.getGameMode();
  // A faded bot still shows its armor and what it holds (the user, 2026-12-17): off while it rests, back on after.
  const armor = player ? undefined : wornBy(body);
  const holding = player ? undefined : heldBy(body);
  try {
    if (player) player.setGameMode(GameMode.Spectator);
    else {
      body.setProperty(FADED_PROPERTY, true);
      stripBot(body);
    }
  } catch {
    // gone
  }
  play.scope.timeout(() => {
    try {
      if (player && mode !== undefined && player.isValid) player.setGameMode(mode);
      else if (!player && body.isValid) {
        body.setProperty(FADED_PROPERTY, false);
        if (armor) wearArmor(body, armor);
        if (holding) holdItem(body, holding);
      }
    } catch {
      // gone
    }
  }, ticks);
}

/** A bot swings its arm, as a player does to open a chest, press a button, place or break a block. */
export function botArm(play: Play, who: Who): void {
  const body = botBody(play, who);
  if (body) swingArm(body);
}

/** A bot crouches (sneaks), or stands up again, as a player does to defuse, bridge or count down. */
export function botCrouch(play: Play, who: Who, on: boolean): void {
  const body = botBody(play, who);
  if (body && (poseOf(body) === "crouch") !== on) setPose(body, on ? "crouch" : "stand");
}

/** A bot looks at a spot (its body round, its head up or down); at a face with `eyes` (a body's location). */
export function botLook(play: Play, who: Who, at: Vector3, eyes = false): void {
  const body = botBody(play, who);
  if (body) lookAt(body, at, eyes);
}

/** A bot holds an item (its id) in its hand, or nothing. */
export function botHold(play: Play, who: Who, itemId: string | undefined): void {
  const body = botBody(play, who);
  if (body && heldBy(body) !== itemId) holdItem(body, itemId);
}

/** Ticks a bot draws its bow before it lets go (a Medium bot's: botWait); a player's full draw is a second. */
const BOW_DRAW = 16;
/** Bots drawing a bow now, by key. */
const drawing = new Set<string>();

/** Whether a bot is drawing its bow now (botShoot): it stands while it draws. */
export function botDrawing(who: Who): boolean {
  return drawing.has(who.key);
}

/**
 * A bot shoots a bow at a spot like a player: it takes the bow in hand, draws it looking at where
 * `at` says, lets an arrow go (throwFrom) at the end of the draw, at where `at` says then, and puts
 * the bow down for what it held. False when it's drawing already (or isn't a bot).
 */
export function botShoot(play: Play, who: Who, at: () => Vector3 | undefined, options: { speed?: number; error?: number } = {}): boolean {
  const body = botBody(play, who);
  if (!body || drawing.has(who.key)) return false;
  const before = heldBy(body);
  const target = at();
  if (!target) return false;
  drawing.add(who.key);
  holdItem(body, "minecraft:bow");
  setPose(body, "bow");
  lookAt(body, target);
  const draw = botWait(play, BOW_DRAW);
  // It keeps its aim on the target as it draws.
  for (let tick = 2; tick < draw; tick += 2) {
    play.scope.timeout(() => {
      const now = at();
      if (now && body.isValid) lookAt(body, now);
    }, tick);
  }
  play.scope.timeout(() => {
    drawing.delete(who.key);
    if (!body.isValid) return;
    const now = at();
    if (now) throwFrom(play, body, now, { type: "minecraft:arrow", speed: options.speed ?? 2.5, error: options.error ?? 0 });
    setPose(body, "stand");
    holdItem(body, before);
  }, draw);
  // The minigame ending mid-draw still lowers the bow: a bow stance kept raises its arms (and whatever it holds next) to its face.
  play.scope.add(() => {
    if (!drawing.delete(who.key) || !body.isValid) return;
    setPose(body, "stand");
    holdItem(body, before);
  });
  return true;
}

/** Who's a bot among those still in. */
export function botsIn(play: Play): Who[] {
  return play.inPlay().filter((who) => !who.player);
}

/** A level distance. */
export function flat(a: Vector3, b: Vector3): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

/** Blocks nearer a bot's worst grudge (regard -100) seems to it when it picks a foe, and a liking (100) as much farther. */
const GRUDGE_BLOCKS = 6;

/**
 * The nearest of `others` still in to `from`, and how far. With `by` (a bot picking a foe), each
 * seems nearer the more it holds a grudge against them and farther the more it likes them
 * (feelings.ts): it goes after someone it doesn't like over someone a little nearer, and leaves a
 * friend be while anyone else is about.
 */
export function nearestOf(play: Play, from: Vector3, others: readonly Who[], by?: Who): { who: Who; body: Entity; gap: number } | undefined {
  let best: { who: Who; body: Entity; gap: number } | undefined;
  let bestSeems = Infinity;
  const picking = by && !by.player ? targetsOf(play) : undefined;
  if (by && picking) {
    // No more than the bots less one (at least one) after the same player (the user, 2026-12-17): the rest pick someone else.
    const limit = Math.max(1, play.inPlay().filter((who) => !who.player).length - 1);
    const after = (who: Who) => [...picking.values()].filter((one) => one.key === who.key && system.currentTick - one.at < TARGET_KEPT).length - (picking.get(by.key)?.key === who.key ? 1 : 0);
    const open = others.filter((who) => !who.player || after(who) < limit);
    // A bot fights players, never another bot, while a player it may go after is still in.
    if (open.some((who) => who.player && !play.isOut(who))) others = open.filter((who) => who.player);
    else if (open.some((who) => who.key !== by.key && !play.isOut(who))) others = open;
  }
  for (const who of others) {
    if (play.isOut(who)) continue;
    const body = play.bodyOf(who);
    if (!body) continue;
    const gap = flat(from, body.location);
    const seems = gap + (by ? (play.regard(by, who) / 100) * GRUDGE_BLOCKS : 0);
    if (seems < bestSeems) {
      best = { who, body, gap };
      bestSeems = seems;
    }
  }
  if (by && picking && best) picking.set(by.key, { key: best.who.key, at: system.currentTick });
  return best;
}

/** Ticks a bot's pick of a foe counts toward the limit on bots after one player. */
const TARGET_KEPT = 20;
const targets = new WeakMap<Play, Map<string, { key: string; at: number }>>();
function targetsOf(play: Play): Map<string, { key: string; at: number }> {
  let map = targets.get(play);
  if (!map) targets.set(play, (map = new Map()));
  return map;
}

/** A random spot standing on a box's floor (its lowest layer plus one), `inset` blocks in from its sides. */
export function spotIn(box: WorldBox, random: () => number, inset = 1): Vector3 {
  const span = (lo: number, hi: number) => {
    const from = lo + inset;
    const to = hi + 1 - inset;
    return to > from ? from + random() * (to - from) : (lo + hi + 1) / 2;
  };
  return { x: span(box.min.x, box.max.x), y: box.min.y + 1, z: span(box.min.z, box.max.z) };
}

/** Whether a spot is inside a box (whole blocks, both corners in). */
export function inside(box: WorldBox, at: Vector3, margin = 0): boolean {
  return at.x >= box.min.x - margin && at.x < box.max.x + 1 + margin && at.y >= box.min.y - margin && at.y < box.max.y + 1 + margin && at.z >= box.min.z - margin && at.z < box.max.z + 1 + margin;
}

/** A field's floor box: the arena's whole footprint at its floor (for wandering when it marks none). */
export function wholeFloor(field: Field): WorldBox {
  return { min: { x: field.min.x, y: field.min.y, z: field.min.z }, max: { x: field.min.x + field.size[0] - 1, y: field.min.y, z: field.min.z + field.size[2] - 1 } };
}

/**
 * A bot's step this tick toward `target` at `speed` (a Medium bot's: botPace), unless a push is
 * carrying it (Play.pushed), as a player gets there: up steps, round walls and over gaps (botChase).
 * True once it's there.
 */
export function botStep(play: Play, who: Who, target: Vector3, speed = BOT_WALK, near = 0.3): boolean {
  return botChase(play, who, target, speed, near);
}

/** A bot's step straight at `target`, whatever's in the way (in the air, or wading): botChase's when it has nothing better. */
function walkStraight(play: Play, who: Who, target: Vector3, speed: number, near: number): boolean {
  const body = play.bodyOf(who);
  if (!body || isPlayer(body) || play.pushed(who)) return false;
  return stepToward(body, target, botPace(play, speed), near);
}

/** A bot sprint jumps at this pace or faster (blocks a tick: about a sprint's), on a run longer than SPRINT_JUMP_FROM blocks, at these odds a tick. */
const SPRINT_JUMP_PACE = 0.25;
const SPRINT_JUMP_FROM = 6;
const SPRINT_JUMP_ODDS = 0.5;
/** A bot asked to walk at a full pace sprints when its spot is farther than this, as players do (the user, 2026-12-17: bots never sprinted). */
const SPRINT_FROM = 4;

/** A bot's pace for a walk at `speed` with `gap` blocks to go: a sprint when it's a full-pace walk and a long way. */
function walkPace(play: Play, speed: number, gap: number): number {
  return botPace(play, speed >= BOT_WALK && gap > SPRINT_FROM ? Math.max(speed, BOT_RUN) : speed);
}

/** A bot stands still (keeping its fall), unless a push is carrying it. */
export function botStop(play: Play, who: Who): void {
  const body = play.bodyOf(who);
  if (!body || isPlayer(body) || play.pushed(who)) return;
  stepBot(body, 0, 0);
}

/** Turns a bot to face a spot. */
export function botFace(body: Entity, at: Vector3): void {
  try {
    const yaw = (Math.atan2(-(at.x - body.location.x), at.z - body.location.z) * 180) / Math.PI;
    turnTo(body, yaw, 0);
  } catch {
    // gone
  }
}

/** Whether a body is on the ground (a bot's fall has stopped, a player's on ground). */
export function grounded(body: Entity): boolean {
  // A bot's vertical speed never reads 0 on the ground (gravity's pull is read back each tick), so it's standing()'s test.
  return standing(body);
}

/** A bot's jump, if it's on the ground. */
export function botJump(body: Entity): void {
  if (!isPlayer(body) && grounded(body)) hop(body);
}

/** A spot's yaw toward another. */
export function yawToward(from: Vector3, to: Vector3): number {
  return (Math.atan2(-(to.x - from.x), to.z - from.z) * 180) / Math.PI;
}

/** The game's own entity (or a vanilla one) at `at`, gone when the minigame ends (its scope). */
export function spawnIn(play: Play, typeId: string, at: Vector3, yaw?: number, name?: string): Entity | undefined {
  try {
    const entity = play.dimension.spawnEntity(typeId as never, at);
    if (yaw !== undefined) entity.setRotation({ x: 0, y: yaw });
    if (name !== undefined) entity.nameTag = name;
    play.scope.add(() => {
      try {
        if (entity.isValid) entity.remove();
      } catch {
        // gone
      }
    });
    return entity;
  } catch {
    return undefined;
  }
}

/** Removes an entity, if it's still there. */
export function removeEntity(entity: Entity | undefined): void {
  try {
    if (entity?.isValid) entity.remove();
  } catch {
    // gone
  }
}

/** The block at a spot, if its chunk is loaded. */
export function blockAt(dimension: Dimension, at: Vector3): Block | undefined {
  try {
    return dimension.getBlock({ x: Math.floor(at.x), y: Math.floor(at.y), z: Math.floor(at.z) });
  } catch {
    return undefined;
  }
}

/** Sets one block (with states), quietly when its chunk isn't loaded. */
export function setBlock(dimension: Dimension, at: Vector3, id: string, states?: Record<string, string | number | boolean>): void {
  try {
    const block = blockAt(dimension, at);
    if (!block) return;
    if (states) block.setPermutation(BlockPermutation.resolve(id, states));
    else block.setType(id);
  } catch {
    // unloaded, or not a block this server knows
  }
}

/** The block id at a spot ("" when it can't be read). */
export function blockId(dimension: Dimension, at: Vector3): string {
  try {
    return blockAt(dimension, at)?.typeId ?? "";
  } catch {
    return "";
  }
}

/** Every block of a box, lowest layer first. */
export function blocksOf(box: WorldBox): Vector3[] {
  const blocks: Vector3[] = [];
  for (let y = box.min.y; y <= box.max.y; y++) for (let x = box.min.x; x <= box.max.x; x++) for (let z = box.min.z; z <= box.max.z; z++) blocks.push({ x, y, z });
  return blocks;
}

/** An item to hand out, kept in its slot and named. */
export function item(id: string, options: { amount?: number; name?: string; lore?: string[]; canDestroy?: string[]; canPlaceOn?: string[]; free?: boolean } = {}): ItemStack {
  const stack = new ItemStack(id, options.amount ?? 1);
  if (!options.free) stack.lockMode = ItemLockMode.slot;
  if (options.name) stack.nameTag = options.name;
  if (options.lore) stack.setLore(options.lore);
  if (options.canDestroy) stack.setCanDestroy(options.canDestroy);
  if (options.canPlaceOn) stack.setCanPlaceOn(options.canPlaceOn);
  return stack;
}

/** Whether a body has fallen below the field's Kill Y (or `below` blocks under `floorY`). */
export function fellOut(field: Field, body: Entity, floorY?: number, below = 3): boolean {
  try {
    const y = body.location.y;
    if (field.killY !== undefined) return y < field.killY;
    return floorY !== undefined && y < floorY - below;
  } catch {
    return false;
  }
}

/** The lowest spawn's floor (the block under the first spawn). */
export function floorOf(spawns: readonly Spot[], field: Field): number {
  const first = spawns[0];
  return first ? Math.floor(first.y) - 1 : field.min.y;
}

/** Moves a player or bot to a spot, facing its way (a bot's speed is cleared). */
export function moveTo(who: Who, body: Entity | undefined, spot: Spot): void {
  if (!body) return;
  try {
    body.teleport({ x: spot.x, y: spot.y, z: spot.z }, spot.yaw !== undefined ? { rotation: { x: 0, y: spot.yaw } } : undefined);
    if (!who.player) body.clearVelocity();
  } catch {
    // gone
  }
}

/** A box's middle, standing on its top. */
export const middle = middleOf;

/** Which side each key is on. */
export function sideMap(sides: readonly (readonly Who[])[]): Map<string, number> {
  return new Map(sides.flatMap((side, index) => side.map((who) => [who.key, index] as const)));
}

/** Ticks since the server started (for cooldowns kept across ticks). */
/**
 * Sets someone's size by hundredths of normal (rounded to a quarter, 50 to 200): the entity event
 * blockparty:scale_<hundredths>, which bot.json has and the private players pack must have for
 * players (the event fails quietly without it, and nothing changes). Put back at the minigame's end
 * (a player's too by the runner's cleanup) and when a player joins during it.
 */
export function setScale(play: Play, who: Who, hundredths: number): void {
  const event = (value: number) => `blockparty:scale_${value}`;
  const apply = (value: number) => {
    try {
      const body = play.bodyOf(who);
      if (body?.isValid) body.triggerEvent(event(value));
    } catch {
      // gone, or no such event
    }
  };
  apply(Math.min(200, Math.max(50, Math.round(hundredths / 25) * 25)));
  play.scope.add(() => apply(100));
}

export function now(): number {
  return system.currentTick;
}

/** One of a list at random. */
export function pick<T>(list: readonly T[], random: () => number): T {
  return list[Math.floor(random() * list.length) % Math.max(1, list.length)];
}

/** A list shuffled. */
export function shuffled<T>(list: readonly T[], random: () => number): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** The look direction of a body (a bot's from its yaw, level). */
export function viewOf(body: Entity): Vector3 {
  try {
    if (isPlayer(body)) return body.getViewDirection();
    const yaw = (body.getRotation().y * Math.PI) / 180;
    return { x: -Math.sin(yaw), y: 0, z: Math.cos(yaw) };
  } catch {
    return { x: 0, y: 0, z: 1 };
  }
}

/** The angle in degrees between where a body looks and the way to a spot. */
export function lookAngle(body: Entity, at: Vector3): number {
  try {
    const eye = isPlayer(body) ? body.getHeadLocation() : { x: body.location.x, y: body.location.y + 1.6, z: body.location.z };
    const view = viewOf(body);
    const to = { x: at.x - eye.x, y: at.y - eye.y, z: at.z - eye.z };
    const length = Math.hypot(to.x, to.y, to.z) || 1;
    const dot = (view.x * to.x + view.y * to.y + view.z * to.z) / length;
    return (Math.acos(Math.max(-1, Math.min(1, dot))) * 180) / Math.PI;
  } catch {
    return 180;
  }
}

/** How far above or below a bot a foe can be and still be hit (the reach is measured level). */
const BOT_REACH_VERTICAL = 2;

/** Whether nothing solid stands between a bot's eyes and a foe's chest, as a mob needs to hit, and the foe isn't too far above or below. */
function clearBetween(play: Play, from: Entity, to: Entity): boolean {
  if (Math.abs(to.location.y - from.location.y) > BOT_REACH_VERTICAL) return false;
  try {
    const eye = { x: from.location.x, y: from.location.y + 1.6, z: from.location.z };
    const chest = { x: to.location.x, y: to.location.y + 1, z: to.location.z };
    const d = { x: chest.x - eye.x, y: chest.y - eye.y, z: chest.z - eye.z };
    const gap = Math.hypot(d.x, d.y, d.z);
    if (gap < 0.01) return true;
    return !play.dimension.getBlockFromRay(eye, { x: d.x / gap, y: d.y / gap, z: d.z / gap }, { maxDistance: gap, includeLiquidBlocks: false, includePassableBlocks: false });
  } catch {
    return true;
  }
}

/** A bot's red hurt flash and sound with no hearts lost (its damage sensor lets the side effects through, taking no damage). */
export function flash(body: Entity | undefined): void {
  try {
    body?.applyDamage(1, { cause: EntityDamageCause.override });
  } catch {
    // gone
  }
}

/** Ticks a player can't be hurt again by a bot after a bot's hit (vanilla's half second). */
const HURT_COOLDOWN = 10;
/** Ticks between a bot's hits. */
const BOT_HIT_EVERY = 12;
/** How close a bot gets to hit, level, and how far above or below it can reach (a foe in the air or on a ledge is out of reach). */
const BOT_REACH = 2.2;
const BOT_REACH_UP = 1.6;

/** Whether a foe is near enough for a bot's hit: within reach across and not far above or below, with nothing solid between. */
function inReach(play: Play, bot: Entity, foe: { gap: number; body: Entity }): boolean {
  return foe.gap <= BOT_REACH && Math.abs(foe.body.location.y - bot.location.y) <= BOT_REACH_UP && clearBetween(play, bot, foe.body);
}

/**
 * A bot fighter's tick: toward the nearest foe still in (or `toward`, a spot it holds, when the foe
 * is far), and a hit when one is in reach: a push of `strength`, every so often (botWait). Returns
 * the foe it hit, if it did.
 */
export function botBrawl(play: Play, who: Who, foes: readonly Who[], strength: number, lastHit: Map<string, number>, toward?: Vector3, speed = BOT_WALK): Who | undefined {
  const body = play.bodyOf(who);
  if (!body || isPlayer(body)) return undefined;
  const foe = nearestOf(play, body.location, foes.filter((one) => one.key !== who.key), who);
  if (foe && inReach(play, body, foe)) {
    botFace(body, foe.body.location);
    botStop(play, who);
    if (system.currentTick - (lastHit.get(who.key) ?? -999) >= botWait(play, BOT_HIT_EVERY)) {
      lastHit.set(who.key, system.currentTick);
      swingArm(body);
      if (!foe.who.player) flash(foe.body);
      play.push(foe.who, body.location, strength);
      hitSound(foe.body);
      return foe.who;
    }
    return undefined;
  }
  const target = toward && (!foe || foe.gap > 6) ? toward : foe?.body.location;
  // Chasing from a few blocks off, a bot sprints.
  const run = speed === BOT_WALK && foe && foe.gap > 3 ? BOT_RUN : speed;
  if (target) botChase(play, who, target, run, 0.6);
  return undefined;
}

/**
 * A bot running a course's tick: toward `target` at `speed` (a Medium bot's: botPace), hopping a gap
 * or a step ahead of it (the block under the spot a block ahead is air, or the block ahead is solid).
 * True once it's there.
 */
export function botRun(play: Play, who: Who, target: Vector3, speed = BOT_WALK, near = 0.5): boolean {
  // The old straight run hopped at anything ahead (bots stuck on hills, floating over them); routes go round and up.
  return botChase(play, who, target, speed, near);
}

/** Blocks with no ground to stand on and nothing to bump into: liquids, plants, rails, torches, signs, ladders. */
const WALK_THROUGH = /:moss_carpet$|water|lava|bubble_column|rail|_grass$|fern|flower|tulip|dandelion|poppy|orchid|allium|bluet|daisy|lily_of_the_valley|sapling|torch|redstone_wire|button|lever|sign|vine|ladder|pressure_plate|light_block|structure_void|web|snow_layer|deadbush|seagrass|kelp/;
const LIQUID = /water|lava|bubble_column/;

/** Whether a block (by id) is walked through: air, a liquid, a plant, a rail; "" (unloaded) too. */
export function walkThrough(id: string): boolean {
  return id === "" || id === "minecraft:air" || WALK_THROUGH.test(id);
}

/** Where under a body its feet are looked for ground (it's 0.6 across). */
const FEET = [
  [0, 0],
  [0.25, 0.25],
  [-0.25, 0.25],
  [0.25, -0.25],
  [-0.25, -0.25],
] as const;

/**
 * Whether a body stands on the ground: a player's isOnGround; a bot not on its way up, on the
 * ground by its isOnGround or with a block right under its feet.
 */
export function standing(body: Entity): boolean {
  try {
    if (isPlayer(body)) return body.isOnGround;
    if (body.getVelocity().y > 0.01) return false;
    const { x, y, z } = body.location;
    // isOnGround can stay set after the block under a bot is gone (it walked on air): it counts only with a block close under a foot.
    if (body.isOnGround) return FEET.some(([ox, oz]) => [0.2, 0.6].some((down) => !floorless(body.dimension, { x: x + ox, y: y - down, z: z + oz }, false)));
    if (y - Math.floor(y) > 0.06) return false;
    return FEET.some(([ox, oz]) => !floorless(body.dimension, { x: x + ox, y: y - 0.06, z: z + oz }, true));
  } catch {
    return false;
  }
}

setGroundTest(standing);

/**
 * Whether a block holds nobody up: air (or unloaded), an open fence gate (the user, 2026-12-17: bots
 * stood on Trap Master's opened gates), and with `through` what's walked through (plants, liquids).
 */
function floorless(dimension: Dimension, at: Vector3, through: boolean): boolean {
  const block = blockAt(dimension, at);
  const id = block?.typeId ?? "";
  if (id === "" || id === "minecraft:air") return true;
  // Water never holds anyone up, even with the engine still saying "on the ground" (the user, 2026-12-17: bots walked on water).
  if (LIQUID.test(id) || (through && walkThrough(id))) return true;
  if (!id.includes("fence_gate")) return false;
  try {
    return block?.permutation.getState("open_bit" as never) === true;
  } catch {
    return false;
  }
}

/** A jump's speed up (a player's, as hop() gives a bot), and gravity and drag on it each tick. */
const JUMP_UP = 0.42;
const GRAVITY = 0.08;
const DRAG = 0.98;

/**
 * Ticks a jump is in the air when it lands `dy` blocks over where it took off (under it when less
 * than 0), counting the tick it lands in; undefined when a jump doesn't get that high.
 */
export function jumpTicks(dy: number): number | undefined {
  if (dy > 1.2) return undefined;
  let y = 0;
  let vy = JUMP_UP;
  for (let tick = 1; tick <= 80; tick++) {
    y += vy;
    vy = (vy - GRAVITY) * DRAG;
    if (vy < 0 && y <= dy) return tick;
  }
  return undefined;
}

/**
 * A route jump's speed along at most, blocks a tick: a player's sprint jump, which clears a 4-block gap
 * (the user, 2026-12-17: Trap Master's bots couldn't, at a run's speed).
 */
export const BOT_JUMP = 0.38;

/** Bots in the air on a jump of botLeap's, by body id: each tick's step (the way and speed it jumped) and the tick it jumped. */
const flights = new Map<string, { x: number; z: number; at: number }>();

/** Each bot's upward speed when last looked at in the air, by body id, and the tick. */
const lastRise = new Map<string, { vy: number; at: number }>();

/**
 * Whether a bot in the air has just bounced (falling last tick, rising now): a slime block's bounce.
 * A bot's step keeps its upward speed (stepBot), so a bounce would carry it up and on as long as it
 * kept landing on slime; bots land on slime as a sneaking player does. Looked at each tick it's in the
 * air (a second look in a tick sees nothing new).
 */
function bounced(body: Entity): boolean {
  try {
    const vy = body.getVelocity().y;
    const last = lastRise.get(body.id);
    lastRise.set(body.id, { vy, at: system.currentTick });
    return last !== undefined && last.at === system.currentTick - 1 && last.vy < -0.15 && vy > 0.05;
  } catch {
    return false;
  }
}

/**
 * A bot on a jump of botLeap's keeps the way and speed it jumped at until it lands, as a player's
 * jump does. True while it's in the air (it has moved this tick); false once it's down, or when it
 * never jumped.
 */
export function botFlying(play: Play, who: Who): boolean {
  const body = play.bodyOf(who);
  if (!body || isPlayer(body)) return false;
  const flight = flights.get(body.id);
  if (!flight) return false;
  const age = system.currentTick - flight.at;
  const bounce = bounced(body);
  if ((age >= 3 && standing(body)) || age > 60 || play.pushed(who) || bounce) {
    flights.delete(body.id);
    if (bounce) moveBot(body, 0, 0, 0);
    return false;
  }
  stepBot(body, flight.x, flight.z);
  return true;
}

/**
 * A bot standing jumps to come down on `to` (where its feet land), as a player jumps: a jump's
 * height, at the speed that lands it there, then that way and speed until it's down (botFlying, each
 * tick after). No faster than `maxSpeed` (a sprint, whatever its level: anyone can sprint jump).
 * False when it isn't standing, or `to` is out of a jump's reach.
 */
export function botLeap(play: Play, who: Who, to: Vector3, maxSpeed = BOT_JUMP): boolean {
  const body = play.bodyOf(who);
  if (!body || isPlayer(body) || play.pushed(who) || !standing(body) || !canJump(body)) return false;
  const at = body.location;
  const ticks = jumpTicks(to.y - at.y);
  if (ticks === undefined) return false;
  const x = (to.x - at.x) / ticks;
  const z = (to.z - at.z) / ticks;
  if (Math.hypot(x, z) > maxSpeed * 1.001) return false;
  flights.set(body.id, { x, z, at: system.currentTick });
  stepBot(body, x, z, 1);
  return true;
}

/**
 * The ground at a column, by where a body's feet are: 1 a block up (with room over it), 0 level, -1
 * and -2 down; undefined for a gap (nothing, or water or lava, within 2 down), null for a wall.
 */
/** The blocks the bot routing now may stand on (botsStandOnly), set while botChase runs: any other ground is a gap to it. */
let standOn: RegExp | undefined;
/** Games whose bots may stand only on some blocks (botsStandOnly). */
const standOnly = new WeakMap<Play, RegExp>();

/**
 * This game's bots stand only on blocks matching `blocks` (the user, 2026-12-17, Paired Parkour: bots
 * pathed onto blacklisted blocks): their routes and straight walks treat any other ground as a gap.
 */
export function botsStandOnly(play: Play, blocks: RegExp): void {
  standOnly.set(play, blocks);
}

/**
 * What a bot never climbs or stands on: fences, walls and the custom pack's hedges and gates (a block
 * and a half tall: the user, 2026-12-17, Cook's bots jumped at them), doors, and barriers (the arena's
 * edge, which players can't see).
 */
const TALL = /fence|_wall$|hedge|gate|(?<!trap)door|border_block|barrier/;
/** Vanilla gates and doors a bot opens as it walks through (openGates): not iron, not trapdoors. */
const OPENABLE = /^minecraft:(?!iron_)\w*(fence_gate|(?<!trap)door)$/;

function groundLevel(dimension: Dimension, x: number, z: number, feet: number): number | null | undefined {
  const id = (dy: number) => blockId(dimension, { x, y: feet + dy, z });
  const level = id(0.5);
  if (!walkThrough(level) && !OPENABLE.test(level)) return !TALL.test(level) && walkThrough(id(1.5)) && walkThrough(id(2.5)) && (!standOn || standOn.test(level)) ? 1 : null;
  if (LIQUID.test(level)) return undefined;
  for (const down of [0, 1, 2]) {
    const under = id(-0.5 - down);
    if (under === "minecraft:barrier") return undefined;
    if (!walkThrough(under)) return standOn && !standOn.test(under) ? undefined : -down;
    if (LIQUID.test(under)) return undefined;
  }
  return undefined;
}

/**
 * Where a bot at `at` lands a jump the way (`wx`, `wz`): onto the first ground past the gap, toward
 * its middle (at least a little onto it, at most a block), within a jump's reach at `maxSpeed`.
 */
function landingAlong(dimension: Dimension, at: Vector3, wx: number, wz: number, maxSpeed: number): Vector3 | undefined {
  const reach = maxSpeed * (jumpTicks(-2) ?? 15);
  let first: { d: number; level: number } | undefined;
  let last = 0;
  for (let d = 0.5; d <= reach; d += 0.1) {
    const level = groundLevel(dimension, at.x + wx * d, at.z + wz * d, at.y);
    if (level === null) break;
    if (!first) {
      if (level !== undefined) first = { d, level };
      last = d;
      continue;
    }
    if (level !== first.level || d > first.d + 1.5) break;
    last = d;
  }
  if (!first) return undefined;
  const ticks = jumpTicks(first.level);
  if (ticks === undefined) return undefined;
  let aim = Math.max(first.d + 0.3, Math.min((first.d + last) / 2, first.d + 1));
  if (aim / ticks > maxSpeed) aim = first.d + 0.1;
  if (aim / ticks > maxSpeed) return undefined;
  return { x: at.x + wx * aim, y: at.y + first.level, z: at.z + wz * aim };
}

/**
 * A bot running a parkour course's tick, as a player runs one: toward `target` at `speed`, hopping
 * up steps and jumping gaps from block to block by a route (botChase), copying jumps players make,
 * and now and then falling short. True once it's within `near` of `target`.
 */
export function botParkour(play: Play, who: Who, target: Vector3, speed = BOT_WALK, near = 0.5): boolean {
  return botChase(play, who, target, speed, near);
}

/** Nodes a bot's route search looks at, and how far from the bot (blocks) it looks. */
const ROUTE_NODES = 500;
const ROUTE_RADIUS = 24;
/** Most route nodes that look for jumps at any angle, how far (blocks) they look, how far past its block's middle a bot takes off, and how far onto the landing block it aims. */
const ROUTE_CELL_JUMPS = 40;
const CELL_JUMP_REACH = 5;
const EDGE_TAKEOFF = 0.4;
const LAND_IN = 0.3;
/** Most gaps a search looks for a landing across (each is a scan of ground). */
const ROUTE_JUMP_SCANS = 150;
/** Ticks a bot goes without a new route search, and the longest it spends reaching one stop of a route. */
const ROUTE_EVERY = 20;
const STOP_TICKS = 40;
/** The odds a bot's route jump falls short (a weaker bot's more: botSlip), and how much of the jump it makes then. */
const MISS_ODDS = 0.12;
const MISS_SHARE = 0.6;
/** The eight ways a route goes. */
const ROUTE_WAYS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
] as const;

interface Stop extends Vector3 {
  /** Set when this stop is a jump's landing. */
  jump?: boolean;
  /** Set when the jump is one a player made (the landing is theirs, not found). */
  copy?: boolean;
}

/** A jump a player made: where they left the ground and where they came down. */
export interface Leap {
  from: Vector3;
  to: Vector3;
}
const learned = new WeakMap<Play, { at: number; seen: Map<string, { air: boolean; ground: Vector3; from?: Vector3 }>; leaps: Leap[] }>();
/** The most player jumps a game's bots remember, the furthest one they follow. */
const LEAPS_KEPT = 30;
const LEAP_MAX = 8;

/**
 * What the game's bots have seen its players jump (once a tick, whoever asks): each player's jumps
 * and drops, kept as take-off and landing spots so a bot at the same spot makes the same jump.
 */
function learnLeaps(play: Play): Leap[] {
  let memory = learned.get(play);
  if (!memory) learned.set(play, (memory = { at: -1, seen: new Map(), leaps: [] }));
  if (memory.at === system.currentTick) return memory.leaps;
  memory.at = system.currentTick;
  for (const who of play.inPlay()) {
    const player = who.player;
    if (!player) continue;
    try {
      const air = !player.isOnGround;
      const here = player.location;
      const seen = memory.seen.get(player.id);
      if (!seen) {
        memory.seen.set(player.id, { air, ground: { ...here } });
        continue;
      }
      if (!air) {
        const length = seen.from ? flat(seen.from, here) : 0;
        if (seen.air && seen.from && length > 1.5 && length <= LEAP_MAX && Math.abs(here.y - seen.from.y) <= 1.2) {
          memory.leaps.push({ from: seen.from, to: { ...here } });
          if (memory.leaps.length > LEAPS_KEPT) memory.leaps.shift();
        }
        seen.from = undefined;
        seen.ground = { ...here };
      } else if (!seen.air) seen.from = seen.ground;
      seen.air = air;
    } catch {
      // gone
    }
  }
  return memory.leaps;
}
/** Routes of bots chasing (botChase), by body id: what's left of it, the tick it was last looked for, and when the bot reached its stop. */
const routes = new Map<string, { stops: Stop[]; stamp: number }>();
const lastSearch = new Map<string, number>();

/** How much a bot's route may stray from the shortest: each step costs up to this share more, at random (so bots don't all take one course). */
const ROUTE_JITTER = 0.35;

/**
 * A route from `from` toward `goal` over the ground (A*): steps up a block, drops of up to 2, and
 * jumps over gaps onto the ground past them (landingAlong). When the goal can't be reached it goes as
 * near as the search got. Empty when it can't get any nearer. With `random`, each step costs a little
 * more at random, so bots after one spot each take a course of their own (the user, 2026-12-17).
 */
export function planRoute(dimension: Dimension, from: Vector3, goal: Vector3, leaps: readonly Leap[] = [], random?: () => number): Stop[] {
  interface Node {
    x: number;
    z: number;
    y: number;
    g: number;
    f: number;
    via?: Node;
    jump?: Vector3;
    copy?: boolean;
  }
  const seen = new Map<string, number | null | undefined>();
  const ground = (x: number, z: number, y: number) => {
    const k = `${x},${z},${y}`;
    if (!seen.has(k)) seen.set(k, groundLevel(dimension, x + 0.5, z + 0.5, y));
    return seen.get(k);
  };
  const key = (n: Node) => `${n.x},${n.z},${Math.round(n.y * 2)}`;
  const heuristic = (x: number, z: number, y: number) => Math.hypot(goal.x - x - 0.5, goal.z - z - 0.5) + Math.abs(goal.y - y) * 0.5;
  const start: Node = { x: Math.floor(from.x), z: Math.floor(from.z), y: from.y, g: 0, f: 0 };
  const open = [start];
  const cost = new Map([[key(start), 0]]);
  const closed = new Set<string>();
  let closest = start;
  let closestH = heuristic(start.x, start.z, start.y);
  let end: Node | undefined;
  let scans = 0;
  let cellJumps = 0;
  for (let used = 0; open.length > 0 && used < ROUTE_NODES; used++) {
    let at = 0;
    for (let i = 1; i < open.length; i++) if (open[i].f < open[at].f) at = i;
    const n = open.splice(at, 1)[0];
    if (closed.has(key(n))) continue;
    closed.add(key(n));
    const h = heuristic(n.x, n.z, n.y);
    if (Math.hypot(goal.x - n.x - 0.5, goal.z - n.z - 0.5) < 1 && Math.abs(goal.y - n.y) < 2) {
      end = n;
      break;
    }
    if (h < closestH) {
      closest = n;
      closestH = h;
    }
    const add = (x: number, z: number, y: number, step: number, jump?: Vector3, copy?: boolean) => {
      if (Math.hypot(x - start.x, z - start.z) > ROUTE_RADIUS) return;
      const next: Node = { x, z, y, g: n.g + step * (random ? 1 + random() * ROUTE_JITTER : 1), f: 0, via: n, jump, copy };
      const k = key(next);
      if (closed.has(k) || (cost.get(k) ?? Infinity) <= next.g) return;
      cost.set(k, next.g);
      next.f = next.g + heuristic(x, z, y);
      open.push(next);
    };
    for (const [dx, dz] of ROUTE_WAYS) {
      const diagonal = dx !== 0 && dz !== 0;
      const level = ground(n.x + dx, n.z + dz, n.y);
      if (typeof level === "number") {
        // A corner is cut only when both ways round it are level ground.
        if (diagonal && (ground(n.x + dx, n.z, n.y) !== 0 || ground(n.x, n.z + dz, n.y) !== 0)) continue;
        add(n.x + dx, n.z + dz, n.y + level, (diagonal ? 1.4 : 1) + (level === 1 ? 1 : 0) + (level < 0 ? 0.5 : 0));
      } else if (level === undefined && scans < ROUTE_JUMP_SCANS) {
        scans++;
        const long = Math.hypot(dx, dz);
        const to = landingAlong(dimension, { x: n.x + 0.5, y: n.y, z: n.z + 0.5 }, dx / long, dz / long, BOT_JUMP);
        if (to) add(Math.floor(to.x), Math.floor(to.z), to.y, 3 + Math.hypot(to.x - n.x - 0.5, to.z - n.z - 0.5), to);
      }
    }
    // Jumps at any angle onto any standable block within reach across a gap (the user, 2026-12-17: Trap
    // Master's pillars sit off the eight ways, so no jump was found), taking off from the block's edge.
    if (cellJumps < ROUTE_CELL_JUMPS && ROUTE_WAYS.some(([dx, dz]) => ground(n.x + dx, n.z + dz, n.y) === undefined)) {
      cellJumps++;
      for (let dx = -CELL_JUMP_REACH; dx <= CELL_JUMP_REACH; dx++) {
        for (let dz = -CELL_JUMP_REACH; dz <= CELL_JUMP_REACH; dz++) {
          const d = Math.hypot(dx, dz);
          if (d < 1.9 || d > CELL_JUMP_REACH) continue;
          const level = ground(n.x + dx, n.z + dz, n.y);
          if (typeof level !== "number") continue;
          const ticks = jumpTicks(level);
          // From the takeoff block's edge to just onto the landing one.
          if (ticks === undefined || (d - EDGE_TAKEOFF - LAND_IN) / ticks > BOT_JUMP) continue;
          // Nothing solid in the way at head height along the jump.
          let clear = true;
          for (const t of [0.25, 0.5, 0.75]) {
            const cx = n.x + 0.5 + dx * t;
            const cz = n.z + 0.5 + dz * t;
            if (!walkThrough(blockId(dimension, { x: cx, y: n.y + 1.5, z: cz })) || !walkThrough(blockId(dimension, { x: cx, y: n.y + Math.max(0, level) + 2.2, z: cz }))) clear = false;
          }
          if (!clear) continue;
          const landing = { x: n.x + dx + 0.5 - (dx / d) * LAND_IN, y: n.y + level, z: n.z + dz + 0.5 - (dz / d) * LAND_IN };
          add(n.x + dx, n.z + dz, n.y + level, 3 + d, landing, true);
        }
      }
    }
    // A jump a player made from about here (when a bot can make it).
    for (const leap of leaps) {
      if (Math.hypot(leap.from.x - n.x - 0.5, leap.from.z - n.z - 0.5) > 0.9 || Math.abs(leap.from.y - n.y) > 1) continue;
      const reach = flat(leap.from, leap.to);
      const ticks = jumpTicks(leap.to.y - leap.from.y);
      if (ticks !== undefined && reach / ticks <= BOT_JUMP) add(Math.floor(leap.to.x), Math.floor(leap.to.z), leap.to.y, 1 + reach / 2, leap.to, true);
    }
  }
  const stops: Stop[] = [];
  for (let n: Node | undefined = end ?? closest; n && n !== start; n = n.via) stops.unshift(n.jump ? { ...n.jump, jump: true, copy: n.copy } : { x: n.x + 0.5, y: n.y, z: n.z + 0.5 });
  return stops;
}

/** Games whose bots wade and swim across water on their way rather than jump round it (botsWade). */
const wading = new WeakSet<Play>();
/** How far ahead a wading bot looks for water on its way, blocks. */
const WADE_LOOK = 12;

/**
 * This game's bots go through water as players do (the user, 2026-12-17, Mini Survival Games: they
 * tried to jump over it and got stuck): water on the way ahead, they walk straight on, wading where
 * it's shallow and swimming over the top where it's deep (stepBot), never routing round it. Only for a
 * game whose water doesn't hurt.
 */
export function botsWade(play: Play): void {
  wading.add(play);
}

/** Whether there's water on the ground on the straight way from `at` toward `target` (up to WADE_LOOK blocks). */
function waterOnWay(dimension: Dimension, at: Vector3, target: Vector3): boolean {
  const gap = flat(at, target);
  const ux = (target.x - at.x) / gap;
  const uz = (target.z - at.z) / gap;
  for (let d = 0; d <= Math.min(gap, WADE_LOOK); d += 0.5) {
    const x = at.x + ux * d;
    const z = at.z + uz * d;
    for (const dy of [0, -1]) if (blockId(dimension, { x, y: at.y + dy, z }).includes("water")) return true;
  }
  return false;
}

/**
 * A bot after a spot (a player), as a player goes: straight while the way ahead is ground (hopping up
 * a block), and when a wall or a gap is in the way, along a route round it (planRoute), over steps
 * and jumps (sprinting, and now and then falling short: botSlip). With no better route it stands at a
 * gap (unless the spot is 2 or more lower: it drops) and pushes on at a wall. True once it's within
 * `near` of `target`.
 */
export function botChase(play: Play, who: Who, target: Vector3, speed = BOT_WALK, near = 0.3): boolean {
  standOn = standOnly.get(play);
  try {
    return chase(play, who, target, speed, near);
  } finally {
    standOn = undefined;
  }
}

function chase(play: Play, who: Who, target: Vector3, speed: number, near: number): boolean {
  learnLeaps(play);
  const body = play.bodyOf(who);
  if (!body || isPlayer(body) || play.pushed(who) || botFlying(play, who)) return false;
  openGates(play, body);
  const at = body.location;
  const gap = flat(at, target);
  if (gap <= near) {
    stepBot(body, 0, 0);
    routes.delete(body.id);
    return true;
  }
  if (wading.has(play) && waterOnWay(play.dimension, at, target)) {
    routes.delete(body.id);
    return walkStraight(play, who, target, speed, near);
  }
  // Stuck a while: the way a player went from here, copied.
  if (mimic(play, body, target, gap, walkPace(play, speed, gap))) {
    routes.delete(body.id);
    return false;
  }
  const tick = system.currentTick;
  let route = routes.get(body.id);
  // A route that's gone stale (it missed a jump, got stuck, was pushed) is dropped.
  if (route && (tick - route.stamp > STOP_TICKS || (standing(body) && Math.abs(route.stops[0].y - at.y) > 1.5))) route = undefined;
  if (!standing(body)) return walkStraight(play, who, route?.stops[0] ?? target, speed, near);
  let pace = walkPace(play, speed, gap);
  if (!route?.stops.length) {
    routes.delete(body.id);
    const ux = (target.x - at.x) / gap;
    const uz = (target.z - at.z) / gap;
    const front = groundLevel(play.dimension, at.x + ux * 0.55, at.z + uz * 0.55, at.y);
    const ahead = groundLevel(play.dimension, at.x + ux * (pace + 0.1), at.z + uz * (pace + 0.1), at.y);
    if (typeof front === "number" && (front === 1 || typeof ahead === "number")) {
      // A long way over level ground, it sprint jumps as players do (the user, 2026-12-17): at a run, hopping whenever it lands.
      const open = gap > SPRINT_JUMP_FROM && front === 0 && [1, 2, 3, 4].every((d) => groundLevel(play.dimension, at.x + ux * d, at.z + uz * d, at.y) === 0);
      stepBot(body, ux * Math.min(pace, gap), uz * Math.min(pace, gap), front === 1 ? 1 : 0);
      if (open && pace >= SPRINT_JUMP_PACE && play.random() < SPRINT_JUMP_ODDS) hop(body);
      return false;
    }
    // Water or lava ahead or about it: it wades on, as before routes (a route never goes through liquid).
    if (front === undefined && (LIQUID.test(blockId(play.dimension, { x: at.x + ux * 0.55, y: at.y + 0.5, z: at.z + uz * 0.55 })) || LIQUID.test(blockId(play.dimension, { x: at.x, y: at.y + 0.5, z: at.z })))) return walkStraight(play, who, target, speed, near);
    if (tick - (lastSearch.get(body.id) ?? -999) >= ROUTE_EVERY) {
      lastSearch.set(body.id, tick);
      const stops = planRoute(play.dimension, at, target, learnLeaps(play), play.random);
      if (stops.length) routes.set(body.id, (route = { stops, stamp: tick }));
    }
    if (!route) {
      // Nowhere to go: stand at a gap, push on at a wall, or drop to a spot far below.
      stepBot(body, front === undefined && target.y > at.y - 2 ? 0 : ux * pace, front === undefined && target.y > at.y - 2 ? 0 : uz * pace);
      return false;
    }
  }
  const stop = route.stops[0];
  if (stop.jump) {
    const sx = stop.x - at.x;
    const sz = stop.z - at.z;
    // First to the edge of its block, the way it jumps, as players do (a longer reach).
    const long = Math.hypot(sx, sz) || 1;
    const edge = { x: at.x + (sx / long) * 0.15, z: at.z + (sz / long) * 0.15 };
    const takeoff = { x: Math.floor(at.x) + 0.5 + (sx / long) * EDGE_TAKEOFF, z: Math.floor(at.z) + 0.5 + (sz / long) * EDGE_TAKEOFF };
    if (Math.hypot(takeoff.x - at.x, takeoff.z - at.z) > 0.12 && groundLevel(play.dimension, edge.x, edge.z, at.y) === 0 && Math.floor(edge.x) === Math.floor(at.x) && Math.floor(edge.z) === Math.floor(at.z)) {
      stepToward(body, { x: takeoff.x, y: at.y, z: takeoff.z }, Math.min(pace, 0.15), 0.05);
      route.stamp = tick;
      return false;
    }
    const way = Math.abs(sx) > Math.abs(sz) ? { x: Math.sign(sx), z: 0 } : { x: 0, z: Math.sign(sz) };
    let to = (stop.copy ? undefined : landingAlong(play.dimension, at, way.x, way.z, BOT_JUMP)) ?? stop;
    if (play.random() < botSlip(play, MISS_ODDS)) to = { x: at.x + (to.x - at.x) * MISS_SHARE, y: to.y, z: at.z + (to.z - at.z) * MISS_SHARE };
    if (botLeap(play, who, to)) route.stops.shift();
    else route.stops.length = 0;
  } else if (stepToward(body, stop, pace, 0.3)) {
    route.stops.shift();
  }
  if (!route.stops.length) routes.delete(body.id);
  else if (stop !== route.stops[0]) route.stamp = tick;
  return false;
}

/** A point of a player's recorded moves: where they were, and whether on the ground. */
export interface MovePoint {
  at: Vector3;
  ground: boolean;
}
/** A ground point is kept once a player's this far from the last; in the air every tick's is. The most kept per player. */
const MOVE_STEP = 0.25;
const MOVES_KEPT = 3000;
const recorded = new WeakMap<Play, { at: number; ways: Map<string, MovePoint[]> }>();

/**
 * Every player's moves this minigame, kept each tick (the runner calls it every tick from Go), for
 * bots to copy: where they walked, and every tick of each jump, so a bot replays a jump (a sprint jump,
 * a slime bounce) exactly as the player made it (the user, 2026-12-17: bots should mimic real players).
 */
export function recordMoves(play: Play): Map<string, MovePoint[]> {
  let memory = recorded.get(play);
  if (!memory) recorded.set(play, (memory = { at: -1, ways: new Map() }));
  if (memory.at === system.currentTick) return memory.ways;
  memory.at = system.currentTick;
  for (const who of play.inPlay()) {
    const player = who.player;
    if (!player) continue;
    try {
      const at = { ...player.location };
      const ground = player.isOnGround;
      let way = memory.ways.get(who.key);
      if (!way) memory.ways.set(who.key, (way = []));
      const last = way[way.length - 1];
      // A jump of more than a few blocks in one tick is a teleport (sent back): its own way from there.
      if (last && Math.hypot(at.x - last.at.x, at.y - last.at.y, at.z - last.at.z) > 3) way.length = 0;
      else if (last && ground && last.ground && Math.hypot(at.x - last.at.x, at.y - last.at.y, at.z - last.at.z) < MOVE_STEP) continue;
      way.push({ at, ground });
      if (way.length > MOVES_KEPT) way.splice(0, way.length - MOVES_KEPT);
    } catch {
      // gone
    }
  }
  return memory.ways;
}

/** One tick of a bot replaying recorded moves from `way[index]`: walking to ground points, flying through air ones as the player did. The next index, or -1 when it's lost the way. */
export function replayMoves(body: Entity, way: readonly MovePoint[], index: number, pace: number): number {
  const at = body.location;
  let i = index;
  // Ground points it's on or past are done.
  while (i < way.length && way[i].ground && flat(way[i].at, at) < 0.35 && Math.abs(way[i].at.y - at.y) < 0.7) i++;
  const next = way[i];
  if (!next) return way.length;
  if (Math.hypot(next.at.x - at.x, next.at.z - at.z) > 3 || Math.abs(next.at.y - at.y) > 2.5) return -1;
  if (next.ground) {
    stepToward(body, next.at, pace, 0.3);
    return i;
  }
  // A jump: it leaves from where the player left the ground, and each tick goes where they were.
  if (way[i - 1]?.ground && !standing(body)) return i;
  moveBot(body, next.at.x - at.x, next.at.y - at.y, next.at.z - at.z);
  return i + 1;
}

/** Bots copying a player's recorded moves now, by body id: whose, from where, to where, and since when on this point. */
const mimicking = new Map<string, { way: readonly MovePoint[]; index: number; end: number; since: number }>();
/** How long a bot goes without getting nearer its target before it looks for a player's way to copy, and its best gap so far. */
const MIMIC_AFTER = 40;
const progress = new Map<string, { best: number; at: number; target: Vector3 }>();
/** How much nearer a copied stretch must end than the bot is now (blocks), and how far on along a player's way it looks. */
const MIMIC_GAIN = 1.5;
const MIMIC_LOOK = 400;

/** A stretch of a player's recorded moves that starts where the bot stands and ends nearer `target`: the best one, or undefined. */
function stretchToCopy(play: Play, at: Vector3, target: Vector3): { way: readonly MovePoint[]; index: number; end: number } | undefined {
  const now = flat(at, target);
  let best: { way: readonly MovePoint[]; index: number; end: number; gain: number } | undefined;
  for (const way of recordMoves(play).values()) {
    for (let i = 0; i < way.length; i++) {
      const point = way[i];
      if (!point.ground || flat(point.at, at) > 1 || Math.abs(point.at.y - at.y) > 0.7) continue;
      for (let j = i + 1; j < Math.min(way.length, i + MIMIC_LOOK); j++) {
        if (!way[j].ground) continue;
        const gain = now - flat(way[j].at, target);
        if (gain >= MIMIC_GAIN && (!best || gain > best.gain)) best = { way, index: i, end: j, gain };
      }
    }
  }
  return best;
}

/**
 * Copying a player (chase calls it): a bot that's stopped getting nearer `target` replays the stretch of
 * a player's moves that took them from where it stands to nearer it. True while it's copying (this
 * tick's step is taken), false when there's nothing to copy.
 */
function mimic(play: Play, body: Entity, target: Vector3, gap: number, pace: number): boolean {
  const tick = system.currentTick;
  let copy = mimicking.get(body.id);
  if (!copy) {
    let seen = progress.get(body.id);
    if (!seen || flat(seen.target, target) > 1.5 || gap < seen.best - 0.5) progress.set(body.id, (seen = { best: gap, at: tick, target }));
    if (tick - seen.at < MIMIC_AFTER) return false;
    const found = stretchToCopy(play, body.location, target);
    progress.set(body.id, { best: gap, at: tick, target });
    if (!found) return false;
    mimicking.set(body.id, (copy = { ...found, since: tick }));
  }
  const index = replayMoves(body, copy.way, copy.index, pace);
  if (index !== copy.index) copy.since = tick;
  copy.index = index;
  if (index < 0 || index > copy.end || tick - copy.since > STOP_TICKS) {
    mimicking.delete(body.id);
    progress.set(body.id, { best: gap, at: tick, target });
    return index >= 0;
  }
  return true;
}

/** Ticks between the points kept of each player's way, how far apart they are at least, and the most kept for each. */
const TRAIL_EVERY = 3;
const TRAIL_STEP = 0.8;
const TRAIL_KEPT = 600;
/** How near a trail a bot must stand to take it up, and ticks it may spend on one point before it gives the trail up. */
const TRAIL_NEAR = 2;
const TRAIL_STUCK = 60;
const trailsSeen = new WeakMap<Play, { at: number; ways: Map<string, Vector3[]> }>();
const following = new WeakMap<Play, Map<string, { way: Vector3[]; index: number; since: number }>>();

/** Each player's way so far this game (where they stood, a point every TRAIL_STEP blocks), kept once a tick whoever asks. */
function learnTrails(play: Play): Map<string, Vector3[]> {
  let memory = trailsSeen.get(play);
  if (!memory) trailsSeen.set(play, (memory = { at: -1, ways: new Map() }));
  if (memory.at === system.currentTick) return memory.ways;
  memory.at = system.currentTick;
  if (system.currentTick % TRAIL_EVERY !== 0) return memory.ways;
  for (const who of play.inPlay()) {
    const player = who.player;
    if (!player) continue;
    try {
      if (!player.isOnGround) continue;
      let way = memory.ways.get(who.key);
      if (!way) memory.ways.set(who.key, (way = []));
      const here = { ...player.location };
      const last = way[way.length - 1];
      if (last && Math.hypot(here.x - last.x, here.y - last.y, here.z - last.z) < TRAIL_STEP) continue;
      way.push(here);
      if (way.length > TRAIL_KEPT) way.shift();
    } catch {
      // gone
    }
  }
  return memory.ways;
}

/**
 * A bot goes the way a player went (the user, 2026-12-17: Rising Lava's bots couldn't find the way
 * up; "mimic what real players do"): from a player's trail near it, on along it to where it gets
 * `better` (higher, by default) than where the bot stands, point to point by routes (botChase), with
 * the jumps players made there. Call it every tick (it keeps each game's trails); false when no
 * trail near it leads anywhere better, and the bot finds its own way.
 */
export function botFollowTrail(play: Play, who: Who, better: (at: Vector3, from: Vector3) => boolean = (at, from) => at.y > from.y + 1, speed = BOT_WALK): boolean {
  const ways = learnTrails(play);
  learnLeaps(play);
  const body = play.bodyOf(who);
  if (!body || isPlayer(body)) return false;
  let mine = following.get(play);
  if (!mine) following.set(play, (mine = new Map()));
  const at = body.location;
  let going = mine.get(who.key);
  if (going && (going.index >= going.way.length || system.currentTick - going.since > TRAIL_STUCK)) going = undefined;
  if (!going) {
    let best: { way: Vector3[]; index: number; gain: number } | undefined;
    for (const way of ways.values()) {
      for (let i = 0; i < way.length; i++) {
        const point = way[i];
        if (flat(point, at) > TRAIL_NEAR || Math.abs(point.y - at.y) > 1) continue;
        const ahead = way.slice(i + 1).findIndex((later) => better(later, at));
        if (ahead < 0) continue;
        // The shortest way on to somewhere better.
        if (!best || ahead < best.gain) best = { way, index: i + 1, gain: ahead };
      }
    }
    if (!best) {
      mine.delete(who.key);
      return false;
    }
    going = { way: best.way, index: best.index, since: system.currentTick };
    mine.set(who.key, going);
  }
  const point = going.way[going.index];
  if (flat(point, at) < 0.6 && Math.abs(point.y - at.y) < 0.8) {
    going.index++;
    going.since = system.currentTick;
    if (going.index >= going.way.length) return false;
  }
  botChase(play, who, going.way[going.index], speed, 0.4);
  return true;
}

/** Every block of these types in a box (the whole arena by default), found at once: the map's own blocks, not a marked region. */
export function findBlocks(play: Play, typeIds: readonly string[], box?: WorldBox): Vector3[] {
  const within = box ?? { min: play.field.min, max: { x: play.field.min.x + play.field.size[0] - 1, y: play.field.min.y + play.field.size[1] - 1, z: play.field.min.z + play.field.size[2] - 1 } };
  return blocksOfTypes(play.dimension, typeIds, within);
}

/**
 * Every block of these types in a box. One id this server doesn't know (a block the network's cut
 * blocks pack left out) fails the whole search, so then it's searched again with the known ones only.
 */
export function blocksOfTypes(dimension: Dimension, typeIds: readonly string[], within: WorldBox): Vector3[] {
  const search = (ids: string[]) => [...dimension.getBlocks(new BlockVolume(within.min, within.max), { includeTypes: ids }, false).getBlockLocationIterator()];
  try {
    return search([...typeIds]);
  } catch {
    try {
      const known = typeIds.filter((id) => BlockTypes.get(id) !== undefined);
      return known.length > 0 ? search(known) : [];
    } catch {
      return [];
    }
  }
}

/** Whether a block (by id) is ground a bot may stand on: solid, and not a barrier, fence or wall (the edges nobody climbs). */
function standable(id: string): boolean {
  return !walkThrough(id) && !TALL.test(id);
}

/**
 * Where feet stand on a column (x, z), from `top` down to `bottom`: on the highest standable block
 * with two free blocks over it (no liquid). Undefined when there's none.
 */
export function groundAt(dimension: Dimension, x: number, z: number, bottom: number, top: number): number | undefined {
  for (let y = Math.floor(top); y >= Math.floor(bottom); y--) {
    if (!standable(blockId(dimension, { x, y, z }))) continue;
    const over = blockId(dimension, { x, y: y + 1, z });
    if (walkThrough(over) && !LIQUID.test(over) && walkThrough(blockId(dimension, { x, y: y + 2, z }))) return y + 1;
  }
  return undefined;
}

/**
 * The highest ground within `radius` blocks of `from` (columns, from `up` blocks over its feet to
 * `down` under them), the nearest of equals: a hill's top, the next ledge up. A spot standing on it.
 */
export function highestGround(dimension: Dimension, from: Vector3, radius: number, up = 6, down = 2, within?: WorldBox): Vector3 | undefined {
  const feet = Math.floor(from.y);
  let best: { at: Vector3; y: number; gap: number } | undefined;
  for (let dx = -radius; dx <= radius; dx++) {
    for (let dz = -radius; dz <= radius; dz++) {
      const gap = Math.hypot(dx, dz);
      if (gap > radius) continue;
      const x = Math.floor(from.x) + dx;
      const z = Math.floor(from.z) + dz;
      if (within && (x < within.min.x || x > within.max.x || z < within.min.z || z > within.max.z)) continue;
      const y = groundAt(dimension, x, z, feet - down - 1, feet + up - 1);
      if (y === undefined) continue;
      if (!best || y > best.y || (y === best.y && gap < best.gap)) best = { at: { x: x + 0.5, y, z: z + 0.5 }, y, gap };
    }
  }
  return best?.at;
}

/** A hand item's hit on a bot, in half hearts (a bot's hearts are the script's: bots take no vanilla hits). */
function hitDamage(itemId: string | undefined): number {
  if (!itemId) return 1;
  const tier = ["wooden", "golden", "stone", "iron", "diamond", "netherite"].findIndex((name) => itemId.includes(name));
  if (itemId.endsWith("_sword")) return 4 + Math.max(0, tier - 1);
  if (itemId.endsWith("_axe")) return 5 + Math.max(0, tier - 1);
  if (itemId.includes("trident") || itemId.includes("mace")) return 8;
  return 1;
}

/**
 * Real damage for a minigame's players and bots (piece 13): players take vanilla's (Play.hits
 * "real", their down caught by the runner), bots keep hearts of the script's, hit by players (by
 * what they hold), arrows and the game. `down` is called once for anyone with none left.
 */
export class Hearts {
  private readonly play: Play;
  private readonly bots = new Map<string, number>();
  private readonly max = new Map<string, number>();
  private readonly lastHit = new Map<string, number>();
  /** When each player last took a bot's hit. */
  private readonly lastHurt = new Map<string, number>();

  constructor(play: Play, down: (who: Who, cause: string) => void, botHearts = 20) {
    this.play = play;
    for (const who of play.sides.flat()) if (!who.player) this.bots.set(who.key, botHearts);
    play.hits("real");
    play.onDown(down);
    const whoOf = (id: string) => play.sides.flat().find((who) => !who.player && play.bodyOf(who)?.id === id);
    const playerOf = (id: string) => play.sides.flat().find((who) => who.player?.id === id);
    const sideOf = sideMap(play.sides);
    const bot = (hitId: string, attackerId: string | undefined, amount: number, cause: string) => {
      const who = whoOf(hitId);
      if (!who || play.isOut(who)) return;
      const attacker = attackerId ? playerOf(attackerId) : undefined;
      if (attacker && sideOf.get(attacker.key) === sideOf.get(who.key) && attacker !== who) return;
      this.hurt(who, amount, undefined, cause, down);
    };
    play.scope.subscribe(world.afterEvents.entityHitEntity, ({ damagingEntity, hitEntity }) => {
      if (!isPlayer(damagingEntity) || isPlayer(hitEntity)) return;
      const held = damagingEntity.getComponent(EntityComponentTypes.Inventory)?.container?.getItem(damagingEntity.selectedSlotIndex)?.typeId;
      bot(hitEntity.id, damagingEntity.id, hitDamage(held), "entityAttack");
    });
    play.scope.subscribe(world.afterEvents.projectileHitEntity, (event) => {
      const hit = event.getEntityHit()?.entity;
      if (!hit || isPlayer(hit)) return;
      bot(hit.id, event.source?.id, 4, "projectile");
      const victim = whoOf(hit.id);
      const shooter = event.source && playerOf(event.source.id);
      if (victim && shooter) play.wronged(victim, shooter, WRONG.arrow);
    });
  }

  /** Someone's hearts now, in half hearts. */
  health(who: Who): number {
    if (!who.player) return this.bots.get(who.key) ?? 0;
    try {
      return who.player.getComponent(EntityComponentTypes.Health)?.currentValue ?? 0;
    } catch {
      return 0;
    }
  }

  /** Sets someone's most and current hearts (a raider's extra hearts; a player's by Health Boost, roughly). */
  setMax(who: Who, halfHearts: number): void {
    this.max.set(who.key, halfHearts);
    if (!who.player) {
      this.bots.set(who.key, halfHearts);
      return;
    }
    try {
      const boost = Math.max(0, Math.ceil((halfHearts - 20) / 4));
      if (boost > 0) who.player.addEffect("health_boost", 20 * 600, { amplifier: boost - 1, showParticles: false });
      who.player.getComponent(EntityComponentTypes.Health)?.resetToMaxValue();
    } catch {
      // gone
    }
  }

  /** Back to full. */
  heal(who: Who): void {
    if (!who.player) {
      this.bots.set(who.key, this.max.get(who.key) ?? 20);
      return;
    }
    try {
      who.player.getComponent(EntityComponentTypes.Health)?.resetToMaxValue();
    } catch {
      // gone
    }
  }

  /**
   * Hurts someone by `amount` half hearts: a player through vanilla's damage (their down comes from
   * the runner), a bot off its own hearts (`down` once none are left). `from` is who did it.
   */
  hurt(who: Who, amount: number, from?: Entity, cause = "entityAttack", down?: (who: Who, cause: string) => void): void {
    if (this.play.isOut(who)) return;
    if (who.player) {
      // A hit from a bot keeps vanilla's cooldown after a hit: several bots at once land one hit each half second, not all of them (the user, 2026-12-17).
      if (from && system.currentTick - (this.lastHurt.get(who.key) ?? -999) < HURT_COOLDOWN) return;
      if (from) this.lastHurt.set(who.key, system.currentTick);
      try {
        // A bot isn't a vanilla attacker: if the entity-attack hit isn't taken, the same damage goes in plainly.
        if (!who.player.applyDamage(amount, from ? { cause: EntityDamageCause.entityAttack, damagingEntity: from } : { cause: EntityDamageCause.override }) && from) who.player.applyDamage(amount, { cause: EntityDamageCause.override });
      } catch {
        // gone
      }
      return;
    }
    const left = (this.bots.get(who.key) ?? 0) - amount;
    this.bots.set(who.key, left);
    const body = this.play.bodyOf(who);
    flash(body);
    try {
      if (body) this.play.dimension.spawnParticle("minecraft:critical_hit_emitter", { x: body.location.x, y: body.location.y + 1, z: body.location.z });
    } catch {
      // unloaded
    }
    if (left <= 0) {
      this.bots.set(who.key, 0);
      down?.(who, cause);
    }
  }

  /** A bot's swing at the nearest foe in reach: `amount` half hearts and a push, every `every` ticks (a Medium bot's: botWait). True when it hit. */
  botSwing(who: Who, foes: readonly Who[], amount: number, down: (who: Who, cause: string) => void, every = 10): boolean {
    const body = this.play.bodyOf(who);
    if (!body || isPlayer(body)) return false;
    const foe = nearestOf(this.play, body.location, foes.filter((one) => one.key !== who.key), who);
    if (!foe || !inReach(this.play, body, foe)) return false;
    if (system.currentTick - (this.lastHit.get(who.key) ?? -999) < botWait(this.play, every)) return false;
    this.lastHit.set(who.key, system.currentTick);
    botFace(body, foe.body.location);
    swingArm(body);
    this.hurt(foe.who, amount, body, "entityAttack", down);
    // A player hit makes vanilla's sounds; a bot needs them played.
    if (!foe.who.player) hitSound(foe.body);
    this.play.push(foe.who, body.location, 0.6);
    return true;
  }
}

/** Armor by slot, as the minigames' files and code give it. */
export interface Armor {
  head?: string;
  chest?: string;
  legs?: string;
  feet?: string;
}

/** Someone puts on `armor`: a player's is taken back when the minigame ends, and a bot's body is made again on the board after it. */
export function wear(who: Who, armor: Armor): void {
  if (!who.player) {
    if (who.body.isValid && !isPlayer(who.body)) wearArmor(who.body, armor);
    return;
  }
  try {
    const equipment = who.player?.getComponent(EntityComponentTypes.Equippable);
    if (!equipment) return;
    const slots: [keyof Armor, EquipmentSlot][] = [
      ["head", EquipmentSlot.Head],
      ["chest", EquipmentSlot.Chest],
      ["legs", EquipmentSlot.Legs],
      ["feet", EquipmentSlot.Feet],
    ];
    for (const [key, slot] of slots) {
      const id = armor[key];
      if (id) equipment.setEquipment(slot, item(id));
    }
  } catch {
    // gone
  }
}

/**
 * A team's leather armor in its color, for wear(): the shared armor pack's pieces in the team's dye
 * (dyedLeather, from its § color), since a script can't dye vanilla leather; vanilla leather on a
 * server without the pack.
 */
export function teamLeather(teamColor: string): Armor {
  const dye = dyeName(teamColor);
  const piece = (name: LeatherPiece): string => {
    const id = dyedLeather(name, dye);
    try {
      new ItemStack(id);
      return id;
    } catch {
      return `minecraft:leather_${name}`;
    }
  };
  return { head: piece("helmet"), chest: piece("chestplate"), legs: piece("leggings"), feet: piece("boots") };
}

/** One of a list by weight. */
export function byWeight<T extends { weight?: number }>(list: readonly T[], random: () => number): T {
  const total = list.reduce((sum, each) => sum + Math.max(0, each.weight ?? 1), 0);
  let roll = random() * total;
  for (const each of list) {
    roll -= Math.max(0, each.weight ?? 1);
    if (roll < 0) return each;
  }
  return list[list.length - 1];
}

/**
 * Throws a projectile (a snowball by default) from `from` toward `to` at `speed` blocks a tick, its
 * owner `from` (so a hit counts as theirs), `error` blocks off at random. Gone with the minigame. A
 * bot throwing looks where it throws and swings its arm, as a player does (an arrow comes from
 * botShoot's draw instead).
 */
export function throwFrom(play: Play, from: Entity, to: Vector3, options: { type?: string; speed?: number; error?: number; lift?: number } = {}): Entity | undefined {
  if (from.typeId === BOT_ENTITY && options.type !== "minecraft:arrow") {
    lookAt(from, to);
    swingArm(from);
  }
  const eye = { x: from.location.x, y: from.location.y + 1.5, z: from.location.z };
  const ball = spawnIn(play, options.type ?? "minecraft:snowball", eye);
  if (!ball) return undefined;
  const error = options.error ?? 0;
  const aim = { x: to.x + (play.random() - 0.5) * error * 2 - eye.x, y: to.y + (play.random() - 0.5) * error - eye.y, z: to.z + (play.random() - 0.5) * error * 2 - eye.z };
  const length = Math.hypot(aim.x, aim.y, aim.z) || 1;
  const speed = options.speed ?? 1.5;
  // A lob: a little up for the drop over the distance.
  const lift = options.lift ?? Math.min(0.5, length * 0.012);
  try {
    const projectile = ball.getComponent(EntityComponentTypes.Projectile);
    if (projectile) {
      projectile.owner = from;
      projectile.shoot({ x: (aim.x / length) * speed, y: (aim.y / length) * speed + lift, z: (aim.z / length) * speed });
    }
  } catch {
    // gone
  }
  return ball;
}

/** A block a walk goes through: nothing in the way, or what a player walks through (a bot opens a gate: openGates). */
function walkable(id: string): boolean {
  return (walkThrough(id) && !id.includes("lava")) || id.includes("carpet") || OPENABLE.test(id) || CROP_PLANTS.test(id);
}
const CROP_PLANTS = /wheat|carrots|potatoes|beetroot|sweet_berry|cornflower/;

/** Sets a gate's or door's open state, a door's both halves. */
function setOpen(play: Play, cell: Vector3, open: boolean): void {
  for (const dy of [0, 1]) {
    const block = blockAt(play.dimension, { x: cell.x, y: cell.y + dy, z: cell.z });
    if (!block || !OPENABLE.test(block.typeId) || (dy === 1 && !block.typeId.endsWith("door"))) continue;
    try {
      block.setPermutation(block.permutation.withState("open_bit" as never, open as never));
    } catch {
      // no such state, or unloaded
    }
  }
}

/**
 * Fence gates and doors within reach of a bot swing open as it walks through, and shut behind it
 * (the user, 2026-12-17: Barnyard's gates, Cook's doors). Every bot walk (botChase, botWalkTo) calls it.
 */
export function openGates(play: Play, body: Entity): void {
  const at = body.location;
  for (let dx = -1; dx <= 1; dx++) {
    for (let dz = -1; dz <= 1; dz++) {
      const cell = { x: Math.floor(at.x) + dx, y: Math.floor(at.y), z: Math.floor(at.z) + dz };
      const block = blockAt(play.dimension, cell);
      if (!block || !OPENABLE.test(block.typeId)) continue;
      try {
        if (block.permutation.getState("open_bit" as never) === true) continue;
      } catch {
        continue;
      }
      setOpen(play, cell, true);
      play.dimension.playSound(sfx(block.typeId.endsWith("door") ? "random.door_open" : "open.fence_gate"), cell, { volume: 0.5 });
      play.scope.timeout(() => setOpen(play, cell, false), 40);
    }
  }
}

/** The four ways out of a floor cell. */
const SIDES: readonly (readonly [number, number])[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

/**
 * The shortest walk over a flat floor (a maze's): from `from` to `to`, through cells whose two
 * blocks a player stands in (at `standY` and over it) are free (air, water, carpet, a fence gate a bot
 * opens on its way, and the plants a player walks through), inside `box`'s footprint. A goal cell
 * that's a block (a cabinet, a crop's crate) is reached at its side. The cell middles to walk
 * through, the first after `from`, or [] when there's no way.
 */
export function walkPath(dimension: Dimension, box: WorldBox, standY: number, from: Vector3, to: Vector3, random?: () => number): Vector3[] {
  const x0 = box.min.x;
  const z0 = box.min.z;
  const w = box.max.x - x0 + 1;
  const d = box.max.z - z0 + 1;
  const open = (x: number, z: number) => {
    const a = blockId(dimension, { x: x0 + x, y: standY, z: z0 + z });
    const b = blockId(dimension, { x: x0 + x, y: standY + 1, z: z0 + z });
    return walkable(a) && walkable(b);
  };
  const sx = Math.floor(from.x) - x0;
  const sz = Math.floor(from.z) - z0;
  const tx = Math.floor(to.x) - x0;
  const tz = Math.floor(to.z) - z0;
  if (sx < 0 || sz < 0 || sx >= w || sz >= d) return [];
  const came = new Int32Array(w * d).fill(-1);
  const start = sx * d + sz;
  came[start] = start;
  const queue = [start];
  const goalOpen = tx >= 0 && tz >= 0 && tx < w && tz < d && open(tx, tz);
  /** Where the walk ends: the goal, or beside it when it's a block. */
  let end = tx * d + tz;
  for (let head = 0; head < queue.length; head++) {
    const at = queue[head];
    const x = Math.floor(at / d);
    const z = at % d;
    if (x === tx && z === tz) break;
    if (!goalOpen && Math.abs(x - tx) + Math.abs(z - tz) === 1) {
      end = at;
      break;
    }
    // In a random order with `random`: one of the shortest ways, a different one for each bot (the user, 2026-12-17).
    for (const [dx, dz] of random ? shuffled(SIDES, random) : SIDES) {
      const nx = x + dx;
      const nz = z + dz;
      if (nx < 0 || nz < 0 || nx >= w || nz >= d) continue;
      const next = nx * d + nz;
      if (came[next] >= 0 || !open(nx, nz)) continue;
      came[next] = at;
      queue.push(next);
    }
  }
  if (end < 0 || end >= w * d || came[end] < 0) return [];
  const path: Vector3[] = [];
  for (let at = end; at !== start; at = came[at]) path.push({ x: x0 + Math.floor(at / d) + 0.5, y: standY, z: z0 + (at % d) + 0.5 });
  return path.reverse();
}

/**
 * A bot walking a path to `to` (walkPath, worked out again every so often): one step this tick along
 * it at `speed` (a Medium bot's: botPace). True once it's there.
 */
export function botWalkTo(play: Play, who: Who, box: WorldBox, standY: number, to: Vector3, paths: Map<string, { path: Vector3[]; at: number }>, speed = BOT_WALK): boolean {
  const body = play.bodyOf(who);
  if (!body || isPlayer(body) || play.pushed(who)) return false;
  let plan = paths.get(who.key);
  if (!plan || system.currentTick - plan.at > 40 || plan.path.length === 0) {
    plan = { path: walkPath(play.dimension, box, standY, body.location, to, play.random), at: system.currentTick };
    paths.set(who.key, plan);
  }
  openGates(play, body);
  const next = plan.path[0];
  const step = walkPace(play, speed, flat(body.location, to));
  // No way over the floor: round what's in the way as a player would (botChase), not straight into it.
  if (!next) return botChase(play, who, to, speed, 0.4);
  if (stepToward(body, next, step, 0.25)) plan.path.shift();
  return plan.path.length === 0 && flat(body.location, to) < 0.6;
}
