// Simon Says (FFA; docs/plans/block-party-minigames.md). Each player faces a station of 4 colors (built
// in the map by the user, terracotta: red, blue, yellow and green). The game doesn't know where they
// are: it reads the block a player hits (the user, 2026-12-15) and takes its color from its type. Commands come one at a time above the hotbar
// (the user, 2026-12-17: the title showed as a black square), the command's number top right, each with an answer time that shortens as it goes: hit a color, stand on a
// color (when every station has each color on its floor), jump, sneak, spin around, look up, look
// down. A hit color lights up, it and the same color's blocks touching it turning to concrete till the
// command is over, and doing what Simon says plays a pling as it's done. A command that starts with "Simon says" must be done; one without it must not be (the
// user, 2026-11-27, in place of the plan's Do the Opposite and its "Don't" commands). Getting one
// wrong costs a life: everyone starts with 3 (the Lives setting), shown top right as a colored number,
// green, then yellow, then red at the last. Out at none. Last one in wins; the rest place by when
// they went out.
// What a player did is read the ways that hold for every device: a jump or a sneak is a press of the
// button (and, for "Simon says", already holding it counts); a hit on a color is a swing while looking
// at it (playerSwingStart, so Adventure mode can't hide it), a hit on the block, or a use on it; a
// look up or down is the head past 50 degrees; a spin is a turn of 270 degrees or more one way. A
// press in the first moments of a command is the last command's, and never counts against a player.
// Bots do what Simon says about 85% of the time and fall for a command without it about 15% (a Medium
// bot; the lobby's level moves both).
import { ButtonState, InputButton, world, type Entity, type Player, type Vector3 } from "@minecraft/server";
import type { Who } from "../bots.ts";
import { BOT_WALK, blockId, botArm, botCrouch, botJump, botLook, botOdds, botSlip, botStep, botWait, everyTick, isPlayer, onPlan, pick, placesByOut, setBlock } from "./common.ts";
import { inOrder, type MinigameDef, type Outcome, type Play, type Spot } from "./kit.ts";
import { sfx } from "../sounds.ts";

const COLORS = [
  { id: "red", name: "red", off: "minecraft:red_terracotta", on: "minecraft:red_concrete" },
  { id: "blue", name: "blue", off: "minecraft:blue_terracotta", on: "minecraft:blue_concrete" },
  { id: "yellow", name: "yellow", off: "minecraft:yellow_terracotta", on: "minecraft:yellow_concrete" },
  { id: "green", name: "green", off: "minecraft:lime_terracotta", on: "minecraft:lime_concrete" },
] as const;

type Action = "hit" | "stand" | "jump" | "sneak" | "spin" | "lookUp" | "lookDown";
const ACTIONS: readonly Action[] = ["hit", "stand", "jump", "sneak", "spin", "lookUp", "lookDown"];

/** A command: what to do (a color to hit), and whether Simon says it. */
interface Command {
  action: Action;
  color: number;
  simon: boolean;
}

const WORDS: Record<Exclude<Action, "hit" | "stand">, string> = {
  jump: "jump",
  sneak: "sneak",
  spin: "spin around",
  lookUp: "look up",
  lookDown: "look down",
};

/** Ticks at a command's start whose presses are the last command's (no one reacts that fast). */
const REACT = 4;
/** Degrees past level that count as looking up or down, and the turn that counts as a spin. */
const LOOK_PITCH = 50;
const SPIN = 270;
/** A spin's answer time is at least this, in ticks. */
const SPIN_TIME = 50;
/** Ticks between commands. */
const BETWEEN = 20;
/** How far a swing reaches a color. */
const REACH = 6;
/** The share of commands that call a color to hit. */
const HIT_SHARE = 0.34;
/** The most blocks one hit lights (a station's patch of one color). */
const LIGHT_MOST = 64;
/** A stand command's answer time is at least this, in ticks (a walk across the station). */
const STAND_TIME = 50;
/** How often a bot does what Simon says, and does a command he didn't say (a Medium bot's: botOdds, botSlip). */
const BOT_RIGHT = 0.85;
const BOT_FOOLED = 0.15;

function words(command: Command): string {
  const what = command.action === "hit" ? `hit ${COLORS[command.color].name}` : command.action === "stand" ? `stand on ${COLORS[command.color].name}` : WORDS[command.action];
  return command.simon ? `Simon says ${what}!` : `${what.charAt(0).toUpperCase()}${what.slice(1)}!`;
}

/** "Lives §a3": green while there are 3 or more, yellow at 2, red at the last. */
function livesText(lives: number): string {
  const color = lives >= 3 ? "§a" : lives === 2 ? "§e" : "§c";
  return `Lives ${color}${lives}`;
}

/** Blocks that never count as a hit (parts of a station that aren't a color). */
const IGNORED = new Set(["minecraft:barrier", "minecraft:chiseled_quartz_block"]);

/** What a player did during a command's answer time. */
interface Done {
  /** The first color hit, and every color hit. */
  hit?: number;
  hits: Set<number>;
  /** Every color stood on after the first moments, and the one stood on when the command came. */
  stood: Set<number>;
  stoodAtStart?: number;
  /** Whether the pling for doing it has played. */
  plinged: boolean;
  jumped: boolean;
  sneaked: boolean;
  /** Degrees turned (one way positive), and the last yaw read. */
  turned: number;
  lastYaw?: number;
  lookedUp: boolean;
  lookedDown: boolean;
  /** Whether they were looking up or down already when the command came. */
  upAtStart: boolean;
  downAtStart: boolean;
}

function fresh(): Done {
  return { hits: new Set(), stood: new Set(), plinged: false, jumped: false, sneaked: false, turned: 0, lookedUp: false, lookedDown: false, upAtStart: false, downAtStart: false };
}

/** Whether they did the command's action. */
function did(command: Command, done: Done): boolean {
  switch (command.action) {
    case "hit":
      // Simon's: the first color hit is the one; without him, any hit on it.
      return command.simon ? done.hit === command.color : done.hits.has(command.color);
    case "stand":
      // Without Simon, standing on it only counts when it's new.
      return done.stood.has(command.color) && (command.simon || done.stoodAtStart !== command.color);
    case "jump":
      return done.jumped;
    case "sneak":
      return done.sneaked;
    case "spin":
      return Math.abs(done.turned) >= SPIN;
    case "lookUp":
      // Without Simon, looking up only counts when it's new.
      return done.lookedUp && (command.simon || !done.upAtStart);
    case "lookDown":
      return done.lookedDown && (command.simon || !done.downAtStart);
  }
}

/** Why an answer was wrong, for the player alone. */
function wrongWords(command: Command, done: Done): string {
  if (!command.simon) return "Simon didn't say!";
  if (command.action === "hit" && done.hit !== undefined) return "Wrong color!";
  if (command.action === "stand" && done.stood.size > 0) return "Wrong color!";
  return "Too slow!";
}

export const SIMON: MinigameDef = {
  id: "simon",
  name: "Simon Says",
  kind: "ffa",
  // Its bots act out their answers with their heads (look up, look down, spin): no idle glances.
  botsIdle: false,
  rules: "Do it only when Simon says. A wrong move costs a life.",
  tutorial: [
    {
      objective: "Do what a command says only when it starts with \"Simon says\": hit a color, stand on a color, jump, sneak, spin around, look up or down. Without \"Simon says\", don't do it. A wrong move costs one of your 3 lives.",
      controls: [
        { input: "attack", what: "Hit the color it calls" },
        { input: "jump", what: "Jump when Simon says" },
        { input: "sneak", what: "Sneak when Simon says" },
      ],
    },
  ],
  ...onPlan("simon"),
  spawns(field, sides) {
    return inOrder(field.spawns, sides);
  },
  async play(play: Play): Promise<Outcome> {
    const { field, dimension, scope } = play;
    const everyone = play.sides.flat();
    const lives = new Map(everyone.map((who) => [who.key, Math.max(1, play.setting("hearts"))]));
    for (const who of everyone) play.score(who, livesText(lives.get(who.key) ?? 1));
    const outAt = new Map<string, number>();
    const done = new Map(everyone.map((who) => [who.key, fresh()]));
    /** Whether a command is being answered now, and the tick of its answer time. */
    let open = false;
    let tickNow = 0;
    /** Blocks lit this command (concrete now, terracotta again when it's over). */
    const lit: { at: Vector3; color: number }[] = [];
    /** Lights a hit color: the block and the same color's blocks touching it, as one patch. */
    const light = (from: Vector3, color: number) => {
      const start = { x: Math.floor(from.x), y: Math.floor(from.y), z: Math.floor(from.z) };
      const seen = new Set<string>();
      const queue = [start];
      while (queue.length > 0 && seen.size < LIGHT_MOST) {
        const at = queue.shift()!;
        const key = `${at.x},${at.y},${at.z}`;
        if (seen.has(key) || blockId(dimension, at) !== COLORS[color].off) continue;
        seen.add(key);
        setBlock(dimension, at, COLORS[color].on);
        lit.push({ at, color });
        for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) queue.push({ x: at.x + dx, y: at.y + dy, z: at.z + dz });
      }
    };
    const unlight = () => {
      for (const { at, color } of lit.splice(0)) if (blockId(dimension, at) === COLORS[color].on) setBlock(dimension, at, COLORS[color].off);
    };
    scope.add(unlight);
    /** The color under someone's feet, or -1. */
    const colorUnder = (at: Vector3) => {
      const id = blockId(dimension, { x: at.x, y: at.y - 0.5, z: at.z });
      return COLORS.findIndex((one) => one.off === id || one.on === id);
    };
    // A stand command only when every station has every color on its floor.
    const standable = field.spawns.slice(0, everyone.length).every((spawn) => COLORS.every((_, color) => nearestFloor(play, spawn, color) !== undefined));
    const whoOf = (player: Player) => everyone.find((one) => one.player?.id === player.id);
    // A hit on any block (barrier and chiseled quartz aside): its color is its type's.
    const hitColor = (player: Player, at: Vector3 | undefined) => {
      if (!open || !at) return;
      const who = whoOf(player);
      const record = who && done.get(who.key);
      if (!record) return;
      const id = blockId(dimension, at);
      if (!id || IGNORED.has(id)) return;
      const color = COLORS.findIndex((one) => one.off === id || one.on === id);
      record.hit ??= color;
      record.hits.add(color);
      if (color >= 0) light(at, color);
    };
    // A swing while looking at a color counts as hitting it: Adventure mode stops a block being hit, never the swing.
    scope.subscribe(world.afterEvents.playerSwingStart, ({ player }) => {
      if (!open) return;
      try {
        hitColor(player, player.getBlockFromViewDirection({ maxDistance: REACH })?.block.location);
      } catch {
        // gone
      }
    });
    scope.subscribe(world.afterEvents.entityHitBlock, ({ damagingEntity, hitBlock }) => {
      if (isPlayer(damagingEntity)) hitColor(damagingEntity, hitBlock.location);
    });
    scope.subscribe(world.afterEvents.playerInteractWithBlock, ({ player, block, isFirstEvent }) => {
      if (isFirstEvent) hitColor(player, block.location);
    });
    // A jump or a sneak is a press of its button, once the command has had time to be read.
    scope.subscribe(world.afterEvents.playerButtonInput, ({ player, button, newButtonState }) => {
      if (!open || tickNow < REACT || newButtonState !== ButtonState.Pressed) return;
      const who = whoOf(player);
      const record = who && done.get(who.key);
      if (!record) return;
      if (button === InputButton.Jump) record.jumped = true;
      if (button === InputButton.Sneak) record.sneaked = true;
    });
    const commands = play.setting("commands");
    const first = play.setting("firstWindow") * 2;
    const last = play.setting("lastWindow") * 2;
    const notSimon = play.setting("dontShare") / 100;
    let previous: Action | undefined;
    for (let n = 0; n < commands && !scope.disposed; n++) {
      if (everyone.length > 1 ? play.inPlay().length <= 1 : play.inPlay().length === 0) break;
      // A color to hit about a third of the time (the user saw none called), the other actions never twice running.
      const action: Action = play.random() < HIT_SHARE ? "hit" : pick(
        ACTIONS.filter((one) => one !== previous && one !== "hit" && (standable || one !== "stand")),
        play.random,
      );
      previous = action;
      const command: Command = { action, color: Math.floor(play.random() * COLORS.length), simon: play.random() >= notSimon };
      const shortest = Math.round(first - ((first - last) * n) / Math.max(1, commands - 1));
      const window = action === "spin" ? Math.max(shortest, SPIN_TIME) : action === "stand" ? Math.max(shortest, STAND_TIME) : shortest;
      for (const who of everyone) done.set(who.key, fresh());
      // Above the hotbar (the user, 2026-12-17: the title showed a big black square); the round in its own bubble.
      for (const who of everyone) play.hint(who, words(command), window + 10);
      play.rounds(n + 1, commands);
      // Each bot's answer at its moment (a Medium bot's: botOdds, botSlip and botWait), always inside the answer time.
      const botDoes = new Map(everyone.filter((who) => !who.player).map((who) => [who.key, command.simon ? play.random() < botOdds(play, BOT_RIGHT) : play.random() < botSlip(play, BOT_FOOLED)]));
      const botAt = new Map(everyone.filter((who) => !who.player).map((who) => [who.key, Math.min(window - 1, botWait(play, 6 + Math.floor(play.random() * Math.max(1, window - 14))))]));
      open = true;
      await everyTick(play, window, (tick) => {
        tickNow = tick;
        for (const who of play.inPlay()) {
          const record = done.get(who.key)!;
          const body = play.bodyOf(who);
          if (!body) continue;
          const under = colorUnder(body.location);
          if (tick === 0 && under >= 0) record.stoodAtStart = under;
          if (tick >= REACT && under >= 0) record.stood.add(under);
          // Doing what Simon says: a pling the moment it's done.
          if (command.simon && !record.plinged && did(command, record)) {
            record.plinged = true;
            try {
              who.player?.playSound(sfx("note.pling"), { pitch: 1.4 });
            } catch {
              // gone
            }
          }
          if (isPlayer(body)) {
            watch(body, record, tick, command.simon);
            continue;
          }
          // A bot: does it (or not) at its moment.
          if (tick !== botAt.get(who.key) || !botDoes.get(who.key)) continue;
          botAct(play, who, body, record, command, light);
        }
      });
      open = false;
      unlight();
      // Judge: doing what Simon didn't say, or not doing what he did, costs a life.
      for (const who of play.inPlay()) {
        const record = done.get(who.key)!;
        if (did(command, record) === command.simon) continue;
        const left = (lives.get(who.key) ?? 1) - 1;
        lives.set(who.key, left);
        try {
          who.player?.playSound(sfx("note.bass"));
        } catch {
          // gone
        }
        if (left <= 0) {
          outAt.set(who.key, n);
          play.score(who, undefined);
          play.tell(who, "Out of lives!");
          play.out(who);
        } else {
          play.score(who, livesText(left));
          play.tell(who, wrongWords(command, record), 30);
        }
      }
      await scope.wait(BETWEEN);
    }
    return { places: placesByOut(everyone.map((who) => who.key), outAt, (key) => lives.get(key) ?? 0) };
  },
};

/** A player's tick in an answer time: their turn, their look, and (for Simon's) a held jump or sneak. */
function watch(player: Player, record: Done, tick: number, simon: boolean): void {
  try {
    const rotation = player.getRotation();
    if (record.lastYaw !== undefined) {
      let step = rotation.y - record.lastYaw;
      if (step > 180) step -= 360;
      if (step < -180) step += 360;
      record.turned += step;
    }
    record.lastYaw = rotation.y;
    const up = rotation.x < -LOOK_PITCH;
    const down = rotation.x > LOOK_PITCH;
    if (tick === 0) {
      record.upAtStart = up;
      record.downAtStart = down;
    }
    if (up) record.lookedUp = true;
    if (down) record.lookedDown = true;
    // Doing what Simon says may be holding it already; without him only a new press counts (playerButtonInput).
    if (simon && player.isJumping) record.jumped = true;
    if (simon && player.isSneaking) record.sneaked = true;
  } catch {
    // gone
  }
}

/** The middle of the nearest block of a color (off or lit) within REACH of `from`, or undefined. */
function nearestColor(play: Play, from: Vector3, color: number): Vector3 | undefined {
  const ids = new Set<string>([COLORS[color].off, COLORS[color].on]);
  let best: { at: Vector3; gap: number } | undefined;
  for (let dx = -REACH; dx <= REACH; dx++) {
    for (let dy = -2; dy <= 3; dy++) {
      for (let dz = -REACH; dz <= REACH; dz++) {
        const at = { x: Math.floor(from.x) + dx, y: Math.floor(from.y) + dy, z: Math.floor(from.z) + dz };
        if (!ids.has(blockId(play.dimension, at))) continue;
        const gap = Math.hypot(dx, dy, dz);
        if (!best || gap < best.gap) best = { at: { x: at.x + 0.5, y: at.y + 0.5, z: at.z + 0.5 }, gap };
      }
    }
  }
  return best?.at;
}

/** The middle of the nearest floor block of a color (one with room to stand over it) within REACH of `from`, at standing height. */
function nearestFloor(play: Play, from: Vector3, color: number): Vector3 | undefined {
  const ids = new Set<string>([COLORS[color].off, COLORS[color].on]);
  let best: { at: Vector3; gap: number } | undefined;
  for (let dx = -REACH; dx <= REACH; dx++) {
    for (let dy = -2; dy <= 1; dy++) {
      for (let dz = -REACH; dz <= REACH; dz++) {
        const at = { x: Math.floor(from.x) + dx, y: Math.floor(from.y) + dy, z: Math.floor(from.z) + dz };
        if (!ids.has(blockId(play.dimension, at))) continue;
        const above = blockId(play.dimension, { x: at.x, y: at.y + 1, z: at.z });
        const head = blockId(play.dimension, { x: at.x, y: at.y + 2, z: at.z });
        if (above !== "minecraft:air" || head !== "minecraft:air") continue;
        const gap = Math.hypot(dx, dy, dz);
        if (!best || gap < best.gap) best = { at: { x: at.x + 0.5, y: at.y + 1, z: at.z + 0.5 }, gap };
      }
    }
  }
  return best?.at;
}

/** Ticks a bot holds a crouch or a look up or down for, and spins over. */
const ACT_HOLD = 14;
const SPIN_TICKS = 10;

/** A bot does the command's action the way a player does it: a hit with a swing, a jump, a crouch, a spin, a look up or down. */
function botAct(play: Play, who: Who, body: Entity, record: Done, command: Command, light?: (at: Vector3, color: number) => void): void {
  const { scope } = play;
  const turnBy = (pitch: number, yawStep: number, ticks: number) => {
    for (let t = 1; t <= ticks; t++) {
      scope.timeout(() => {
        try {
          if (!body.isValid) return;
          const { y } = body.getRotation();
          body.setRotation({ x: pitch, y: y + yawStep });
        } catch {
          // gone
        }
      }, t);
    }
  };
  switch (command.action) {
    case "hit": {
      // Simon's color, or (fooled) the called one; now and then the wrong one when Simon says it.
      const color = command.simon && play.random() > botOdds(play, 0.95) ? (command.color + 1) % COLORS.length : command.color;
      record.hit ??= color;
      record.hits.add(color);
      // It looks at the nearest block of that color on its station first, as a player aims a hit.
      const block = nearestColor(play, body.location, color);
      if (block) botLook(play, who, block);
      botArm(play, who);
      if (block && light) light(block, color);
      return;
    }
    case "stand": {
      // It walks to the nearest floor block of the color and stops on it.
      const floor = nearestFloor(play, body.location, command.color);
      if (!floor) return;
      for (let t = 1; t <= STAND_TIME; t++) scope.timeout(() => botStep(play, who, floor, BOT_WALK, 0.25), t);
      return;
    }
    case "jump":
      record.jumped = true;
      botJump(body);
      return;
    case "sneak":
      record.sneaked = true;
      botCrouch(play, who, true);
      scope.timeout(() => botCrouch(play, who, false), ACT_HOLD);
      return;
    case "spin":
      record.turned = 360;
      turnBy(0, 360 / SPIN_TICKS, SPIN_TICKS);
      return;
    case "lookUp":
    case "lookDown":
      if (command.action === "lookUp") record.lookedUp = true;
      else record.lookedDown = true;
      turnBy(command.action === "lookUp" ? -80 : 80, 0, 1);
      scope.timeout(() => turnBy(0, 0, 1), ACT_HOLD);
      return;
  }
}
