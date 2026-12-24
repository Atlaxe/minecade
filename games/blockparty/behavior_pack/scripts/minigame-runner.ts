// Plays one minigame (docs/plans/block-party.md, "Minigame formats"; block-party-ui.md, "The
// minigame announcement" and "The minigame tutorial"), from the board and back:
//   1. The announcement: the board's camera rises and pulls back, a second later the star field
//      fades in over the view, its stars rushing out of the middle as if flying through them
//      (stars.ts), and on the stars "Minigame!", then the format under it, then the wheel: up to 6
//      of the format's minigames, the light stepping down them, slowing, until it lands on the pick
//      (screen-codes.ts, announceRows; the blockparty_announce component).
//   2. Behind the stars: the minigame's arena is laid where arenas go, and everyone is put on
//      its spawns, off their pieces. Its chunks start loading as soon as it's picked (the user,
//      2026-11-27: faster loads), and when they're in by the time the stars are fully up, it's laid
//      then, before "Minigame!" (a placement stalls the server: never while the wheel turns). The
//      players go first, then a moment later the bots, made again there
//      (bots.ts, respawn). The arena is one of the minigame's published arena maps (minigames/
//      arenas.ts), its structure placed fresh, turned a quarter when that's how it fits the board's
//      arena slot, with the arena's own time of day; or, while the minigame has none, its test
//      arena, laid in code (minigames/kit.ts). Anyone not playing (a duel's onlookers) watches from
//      the arena's spectator spawn, or over it.
//      Then the stars fade out as the camera eases down into the arena to its rules camera.
//   3. Through the arena map's Start view camera (or one over the arena), the tutorial panel over
//      the left third: the minigame's name, what to do and its controls (each side its own in a 1v3),
//      with the Ready strip bottom right, until everyone has jumped to say they're ready (bots after
//      a moment; the strip says how many are). Nobody moves till Go.
//   4. 3, 2, 1, Go, and the minigame plays (its play()). A player who's out watches as a spectator
//      from the spectator spawn; a bot floats there. Only while it plays do the players have
//      vanilla's hotbar (isPlaying; spike.ts shows it, the user's call).
//   5. The minigame podium (minigame-podium.ts; the user, 2026-11-18): a plain fade to black (no
//      stars, no camera move: the user, after their look), and behind it everyone who played stands
//      on the arena map's podium, best first (or on a stand-in podium laid in code, while the arena
//      marks none) and everyone's camera is put on the podium camera, still; the black lifts on
//      it. There the results come (what the loop pays,
//      settle()): who won in the dialogue box, the coins dropping in over heads or flying off them,
//      and the winners celebrating and those who came away with nothing sad, each holding their pose
//      (onPodium: the host's moves hold them). Then the way in backwards: everyone's camera rises
//      from the podium to high over the arena, the stars come, and behind them they're let go and
//      everyone is back on their pieces (the bots a moment after the players), the arena is
//      cleared, the board's time is back and the board's camera waits high over the board view;
//      the stars fade as it comes down into the board view.
// Nothing is a title but the countdown (the user, 2026-12-15: the minigame's name as the title, the count as
// the subtitle): the results are notices in the dialogue box with no speaker (dialogue.ts, notify; NOTICE for
// how long). The announcement's steps,
// the countdown and Go play the user's sound map's minigame.* events.
import { EasingType, EntityComponentTypes, type BlockPermutation, EquipmentSlot, GameMode, InputPermissionCategory, StructureRotation, StructureSaveMode, system, world, type Dimension, type Entity, type ItemStack, type Player, type Vector3 } from "@minecraft/server";
import { describeError, log, placeArena, turnedSize, turnsToFit, type ArenaMap, type Hit, type MapConfig, type QuarterTurns, type Scope } from "@minecade/minigame-core";
import { mapSettingValue } from "@minecade/minigame-core/config";
import { FADED_PROPERTY } from "./fade.ts";
import { hitSound, holdItem, isPlayer, stripBot, thinkTicks, type Who } from "./bots.ts";
import { WRONG } from "./feelings.ts";
import { botsIdle } from "./bot-life.ts";
import type { BotSkill } from "./bot-skill.ts";
import { line } from "./lines.ts";
import { podiumArrangement, podiumLayout, podiumOnMarks, podiumOrder, podiumPlaces, podiumProblem, podiumRanks, standInPodium, type PodiumCopy, type PodiumLayout } from "./minigame-podium.ts";
import { forcedOutcome, pickName, spinStart, wheelOf, type Format } from "./minigame-rules.ts";
import type { AnnounceScreen, TutorialScreen, TutorialSide } from "./screen-codes.ts";
import { clearCamera as forgetCamera, eventCue, playCue, playMusic, playRaw, setFree, stopMusic } from "./sounds.ts";
import { ARENAS, CAMERA_PATH, MARKUP, PODIUM_ID, TILED } from "./minigames/arenas.ts";
import { arenaSize, fill, mapField, NOTICE, type Field, type HitMode, type MinigameDef, type Outcome, type Play, type Spot, type WorldBox } from "./minigames/kit.ts";
import { recordMoves } from "./minigames/common.ts";

/** Where arenas go: the middle of the floor (the map's arena slot's, or far east of the board), and the slot's size across (x by z) when there is one. */
export interface ArenaPlace {
  middle: Vector3;
  slot?: [number, number];
}

export interface RunnerHost {
  scope: Scope;
  dimension: Dimension;
  arenaPlace(): ArenaPlace;
  /** The middle of the floor where the shared podium goes: away from the board and the arena. */
  podiumPlace(): Vector3;
  /** A minigame's published arena maps (the "arenas" server variable). */
  arenaMaps(id: string): readonly ArenaMap[];
  /** The star field fades in over everyone's view, its stars rushing past; resolves once it's fully up. */
  starsIn(): Promise<void>;
  /**
   * A move behind the star field: it fades in (unless it's up already), the work is done, then
   * `reveal` runs (the camera's way down into the new place) and it fades out over it.
   */
  behindStars(work: () => void | Promise<void>, reveal?: () => void): Promise<void>;
  /** Off the board (a player gets their movement back), and back on it (on their space; a bot made again there). */
  leaveBoard(who: Who): void;
  backToBoard(who: Who): void;
  /** A bot made again at `at` facing `yaw` (bots.ts, respawn); `who` gets the new body. */
  respawnBot(who: Who, at: Vector3, yaw: number): void;
  /** Lets a player or bot go from the pose they hold on the podium (moves.ts, release). */
  release(who: Who): void;
  /** A player or bot is out of the minigame (fell, was caught): the end's bonus Stars count it. */
  out?(who: Who): void;
  /**
   * The game's own words to everyone in the dialogue box with no speaker (no titles, the user's
   * call), for `ticks` or until the next notice; a line break starts a row.
   */
  notice(text: string, ticks?: number): void;
  /** A real title (name) with a subtitle for everyone, up `ticks` then fading: the countdown. */
  headline(title: string, subtitle: string, ticks: number): void;
  say(text: string): void;
  random(): number;
  /** How well the bots play (the lobby's Bots option; bot-skill.ts). */
  botSkill(): BotSkill;
  /** How a bot regards someone this game, and a wrong it remembers (feelings.ts); none outside a game. */
  regard?(bot: string, other: string): number;
  wronged?(bot: string, by: string, amount: number): void;
  /** The line top right for everyone, while a minigame is on (undefined: the board's again). */
  status(text: string | undefined): void;
  /** One player's own words top right for `ticks`, under their score (undefined: theirs go). */
  tell?(key: string, text: string | undefined, ticks: number): void;
  /** Words above one player's hotbar for `ticks`. */
  hint?(key: string, text: string, ticks: number): void;
  /** A round-based minigame's round top right, in its own bubble ("2 / 5"; undefined: none). */
  rounds?(count: { now: number; total: number } | undefined): void;
  /** The minigame's clock top left for everyone, in seconds (undefined: none). */
  clock?(secondsLeft: number | undefined): void;
  /** One player's own score top right until it changes (undefined: theirs goes). */
  score?(key: string, text: string | undefined): void;
  /** A title for everyone, or for the player `to` (a name) alone. */
  title?(text: string, subtitle: string, ticks: number, to?: string): void;
  /**
   * Into a minigame (block-party-ui.md, "The minigame announcement"): the board's camera rises and
   * pulls back over `seconds`, still aimed at the same point.
   */
  zoomOut?(seconds: number): void;
  /** Back on the board, behind the stars: the board's camera high over the board view, where zoomOut left it. */
  boardAbove?(): void;
  /** Then down into the board view over `seconds`, as the stars go. */
  boardIn?(seconds: number): void;
  /** The announcement on the stars (screen-codes.ts, announceRows), or undefined to take it away. */
  announce(screen: AnnounceScreen | undefined): void;
  /** The tutorial panel and its Ready strip, or undefined to take them away. */
  tutorial(screen: TutorialView | undefined): void;
}

/** The tutorial as it stands, and each player's own part of it (their action bar's codes): who's on the second side, who's ready. */
export interface TutorialView extends TutorialScreen {
  secondSide: ReadonlySet<string>;
  readyKeys: ReadonlySet<string>;
}

/**
 * What the loop makes of an outcome: the results to show over the arena, in the dialogue box for
 * everyone (short: one name, a team, a tie), and a second row under it when there's more to say.
 * The results screen then shows what each player got.
 */
export interface Results {
  title: string;
  /** A second row for everyone ("" or undefined for none). */
  subtitle?: string;
}
export type Settle = (outcome: Outcome) => Results;

/**
 * How a minigame is played besides its format: the announcement's format line in place of the
 * format's own, and `here` to start from the shot everyone sees now, with no zoom out of the board
 * (the end's tiebreaker, from the podium).
 */
export interface PlayOptions {
  label?: string;
  here?: boolean;
}

const ARENA_AREA = "minecade:blockparty_minigame";
const PODIUM_AREA = "minecade:blockparty_podium";
/** Seconds the camera takes to rise from the board (or the arena) as a minigame comes (or goes), and to ease down into the arena (or the board). */
const ZOOM_OUT = 3;
const EASE_IN = 2.5;
/** How fast the camera follows a map's camera path, in blocks a second, and the fewest seconds from one marker to the next. */
const PATH_SPEED = 10;
const PATH_STEP_MIN = 1;
/** Ticks the camera rises before the stars start to fade in over it (the user's spec: a second). */
const STARS_AFTER = 20;
/** How far over and behind the rules camera the ease down into the arena starts, in blocks. */
const EASE_IN_RISE = 18;
const EASE_IN_BACK = 14;
/** Ticks after the players are on the podium before the bots are made again beside them. */
const BOTS_AFTER_PODIUM = 10;
/** The fade to black from the end of a minigame to its podium, in seconds: in, held while everyone is put there, and out on the podium camera. */
const PODIUM_FADE = { in: 0.5, hold: (BOTS_AFTER_PODIUM + 8) / 20, out: 0.6 };
/** Ticks "Minigame!" is up alone, and then with the format under it, before the wheel. */
const HEADING_TICKS = 24;
const FORMAT_TICKS = 24;
/** The wheel's waits between steps, in ticks: quick, then slowing to the pick. */
const SPIN = [2, 2, 2, 2, 2, 2, 2, 3, 3, 3, 4, 4, 5, 6, 7, 9, 11];
/** Ticks the pick stays lit before the announcement goes. */
const LANDED_TICKS = 36;
/** Ticks the results stay up on the podium before everyone goes back: the coins land and the poses are struck. */
export const PODIUM_TICKS = 110;
/** How far over the arena onlookers and players who are out watch from, when its map has no spectator spawn. */
const WATCH_HEIGHT = 6;
/** Ticks after the players have moved before the bots are made again beside them (their screens are there by then). */
const BOTS_AFTER = 10;
const ROTATIONS: Record<QuarterTurns, StructureRotation> = { 0: StructureRotation.None, 1: StructureRotation.Rotate90, 2: StructureRotation.Rotate180, 3: StructureRotation.Rotate270 };

/** The arena a minigame is played on this time: where, its markup there, and the structure placed for it (none: its test arena), as many times as it's tiled, a copy's width apart. */
interface Laid {
  field: Field;
  structure?: { id: string; turns: QuarterTurns; map: string; copies: number; step: number };
  /** The arena map's config (its Game settings), when it's one. */
  config?: MapConfig;
}

/** The shared podium (minigame-podium.ts; blockparty-podium's map) laid away from the arena: where, its markup there, and the structure to place. */
interface SharedPodium {
  field: Field;
  structure: string;
  turns: QuarterTurns;
  map: string;
}

/** Ticks a pushed bot's own steps wait, so the push carries it. */
const PUSHED_TICKS = 10;
/** A push's force on a bot (blocks a tick away, and up), times its strength. */
const BOT_PUSH = { horizontal: 0.45, vertical: 0.32 };
/** The extra push on a player on top of vanilla's (applyKnockback's force), Sumo's measured numbers: horizontal times (strength - 0.5). */
const PLAYER_PUSH = { horizontal: 1, vertical: 0.4 };

/** A minigame on now: what it is, who's on which side, and the outcome /minigame win forced on it, with what ends its play() early. */
interface Running {
  def: MinigameDef;
  sides: Who[][];
  forced?: Outcome;
  force?: (outcome: Outcome) => void;
}

export function formatLabel(format: Format, sides: readonly (readonly Who[])[]): string {
  if (format === "2v2") return line("format.2v2");
  if (format === "1v3") return line("format.1v3", { count: sides[1]?.length ?? 3 });
  if (format === "battle") return line("format.battle");
  if (format === "duel") return line("format.duel");
  return line("format.ffa");
}

export class MinigameRunner {
  private readonly host: RunnerHost;
  private on = false;
  /** Players who haven't said they're ready yet (lowercased), while the tutorial shows. */
  private waiting: Set<string> | undefined;
  private readyCount = 0;
  private readyTotal = 0;
  /** The tutorial up now: what it says, who's on its second side, and the players voting. */
  private tutorialUp: { screen: Omit<TutorialScreen, "ready" | "total">; secondSide: ReadonlySet<string>; voters: readonly string[] } | undefined;
  /** Who's out this minigame, by key. */
  private readonly outs = new Set<string>();
  /** Who's playing it now, from Go until it ends (by key): they get the hotbar. */
  private readonly playing = new Set<string>();
  /** The minigame on now, from the roulette until its outcome is known (/minigame win's). */
  private current: Running | undefined;
  /** The results are on the podium: a mood played now is held. */
  private podiumUp = false;
  /** What a hit does in the minigame playing now (Play.hits), and how hard a push is. */
  private hitMode: HitMode = "none";
  private pushStrength = 1;
  /** The placed arena's dripleaves, as its structure has them: put back while it plays if they break. */
  private plants: { at: Vector3; permutation: BlockPermutation }[] = [];
  /** Who's on which side in the minigame on now, by key (teammates never hit each other). */
  private sideOf = new Map<string, number>();
  /** The minigame's handler for a lethal hit (Play.onDown), and for any hit with real damage (Play.onHurt). */
  private downHandler: ((who: Who, cause: string) => void) | undefined;
  private hurtHandler: ((victim: Who, damage: number, cause: string, attacker: Who | undefined) => number | "cancel" | void) | undefined;
  /** Everyone in the minigame on now, by key. */
  private whoByKey = new Map<string, Who>();
  /** When each pushed bot's steps may go on again (system tick), by key. */
  private readonly pushedUntil = new Map<string, number>();

  constructor(host: RunnerHost) {
    this.host = host;
  }

  /** Whether a minigame is on (the board waits). */
  get active(): boolean {
    return this.on;
  }

  /** Whether the results are on the podium now: winning and sad emotes played then are held till everyone goes back (the user). */
  get onPodium(): boolean {
    return this.podiumUp;
  }

  /** Whether the minigame playing now hurts for real (vanilla's hearts show). */
  get realDamage(): boolean {
    return this.hitMode === "real";
  }

  /** Whether `key` is playing a minigame now: from Go until it ends, out or not. */
  isPlaying(key: string): boolean {
    return this.playing.has(key);
  }

  /**
   * A hit on a player (the game's onDamage, inside a before-event: decide only): cancelled unless
   * the minigame playing now lets hits through (Play.hits), between two players in it on different
   * sides. A push keeps vanilla's knockback with no damage; real damage keeps every cause.
   */
  damage(hit: Hit): number | "cancel" | undefined {
    if (this.hitMode === "none" || !this.current) return "cancel";
    const victim = hit.victim.toLowerCase();
    if (!this.playing.has(victim) || this.outs.has(victim)) return "cancel";
    if (hit.attacker !== undefined) {
      const attacker = hit.attacker.toLowerCase();
      if (attacker !== victim && (!this.playing.has(attacker) || this.outs.has(attacker) || this.sideOf.get(attacker) === this.sideOf.get(victim))) return "cancel";
    }
    if (this.hitMode === "push") return hit.attacker !== undefined && (hit.cause === "entityAttack" || hit.cause === "projectile") ? 0 : "cancel";
    const who = this.whoByKey.get(victim);
    if (!who || !this.hurtHandler) return undefined;
    try {
      const verdict = this.hurtHandler(who, hit.damage, hit.cause, hit.attacker !== undefined ? this.whoByKey.get(hit.attacker.toLowerCase()) : undefined);
      return verdict === undefined ? undefined : verdict;
    } catch (error) {
      log.warn(`blockparty: a minigame's hurt failed: ${describeError(error)}`);
      return undefined;
    }
  }

  /** A player's lethal hit (the game's onDown): true when the minigame on now takes it (they're kept up at full health). */
  downed(name: string, cause: string): boolean {
    const who = this.whoByKey.get(name.toLowerCase());
    if (!who || !this.downHandler || this.outs.has(who.key) || !this.playing.has(who.key)) return false;
    heal(who.player);
    const handler = this.downHandler;
    system.run(() => {
      try {
        handler(who, cause);
      } catch (error) {
        log.warn(`blockparty: a minigame's down failed: ${describeError(error)}`);
      }
    });
    return true;
  }

  /** A player jumped: while the tutorial shows, that's their Ready. True when it was. */
  jumped(player: Player): boolean {
    if (!this.waiting) return false;
    if (this.waiting.delete(player.name.toLowerCase())) this.ready();
    return true;
  }

  /**
   * /minigame win (testing): ends the minigame on now with `typed` (a player or bot in it, or part
   * of their name: pickName) as its winner, their side in a team minigame. While it plays it stops at
   * once; before that (the roulette, the arena loading) it goes as far as the rules and stops there,
   * with no Ready vote or countdown. Either way the results and the coins come as they would have.
   * Says what went wrong, or undefined once it's done.
   */
  win(typed: string): string | undefined {
    const current = this.current;
    if (!current) return "No minigame is on.";
    if (current.forced) return `${current.def.name} is already ending.`;
    const everyone = current.sides.flat();
    const name = pickName(everyone.map((who) => who.name), typed);
    const who = everyone.find((one) => one.name === name);
    const outcome = who && forcedOutcome(current.def.kind, current.sides.map((side) => side.map((one) => one.key)), who.key);
    if (!who || !outcome) return `"${typed}" isn't one player in ${current.def.name}. Playing it: ${everyone.map((one) => one.name).join(", ")}.`;
    current.forced = outcome;
    current.force?.(outcome);
    const team = current.def.kind !== "ffa" && current.sides.find((side) => side.includes(who))!.length > 1;
    this.host.say(`${current.def.name} was skipped: ${who.name}${team ? "'s side" : ""} wins it (/minigame win).`);
    return undefined;
  }

  /**
   * Plays `def` in `format` with `sides` (watched by `onlookers`), the roulette going through `pool`.
   * `settle` turns the outcome into the results shown over the arena. Resolves with the outcome once
   * everyone is back on the board.
   */
  async play(format: Format, def: MinigameDef, sides: Who[][], pool: readonly MinigameDef[], onlookers: readonly Who[], settle: Settle, options: PlayOptions = {}): Promise<Outcome> {
    this.on = true;
    this.outs.clear();
    const current: Running = { def, sides };
    this.current = current;
    const everyone = sides.flat();
    const { dimension } = this.host;
    // Picked before the announcement, so a map that can't be played is named while the wheel spins.
    const tiled = TILED[def.id];
    const laid = this.lay(def, tiled === "player" ? everyone.length : tiled === "side" ? sides.length : 1);
    let field = laid.field;
    // Its chunks start loading now, while the camera rises and the stars come (faster loads, the user).
    let loaded = false;
    const loading = this.loadArena(laid.field).then(
      () => (loaded = true),
      (error: unknown) => log.warn(`blockparty: loading ${def.name}'s arena early failed: ${describeError(error)}`),
    );
    // The podium's chunks too, so it's there at once behind the fade after the minigame.
    const shared = this.layPodium();
    const sharedLoading = shared?.field && this.loadArena(shared.field, PODIUM_AREA).catch((error: unknown) => log.warn(`blockparty: loading the podium early failed: ${describeError(error)}`));
    /** The arena, once it's laid ahead of the move into it. */
    let ready: Field | undefined;
    let watchSpot = watchSpotOf(field);
    /** The map's camera path, when its Custom camera path setting is on (else the camera flies down into the arena). */
    let shots: Required<Spot>[] = [];
    const ownPath = settingsOf(def.id, laid.config)(CAMERA_PATH) !== 0;
    let boardTime: number | undefined;
    let prepared: unknown;
    let outcome: Outcome = { places: [] };
    const watching = [...everyone, ...onlookers];
    try {
      // The camera rises from the board, the stars come over it a second later, and the announcement plays on them.
      if (!options.here) {
        this.host.zoomOut?.(ZOOM_OUT);
        playCue(eventCue("minigame.zoom-out"));
        await this.host.scope.wait(STARS_AFTER);
      }
      await this.host.starsIn();
      // Loaded already: laid now, behind the full stars, before the announcement's wheel turns.
      if (loaded) ready = await this.layDown(def, laid, false);
      await this.announce(def, pool, format, sides, options.label);
      await this.host.behindStars(async () => {
        await loading;
        field = ready ?? (await this.layDown(def, laid, !loaded));
        prepared = def.prepare?.(field, dimension, this.host.random, settingsOf(def.id, laid.config));
        // A minigame watched through its own camera starts on it (MinigameDef.startView).
        const view = def.startView?.(field);
        // Else the map's camera path, its last in place of its Start view: what the controls screen shows (the user, 2026-12-17).
        shots = view || !ownPath ? [] : field.points(MARKUP.controlsCameras).flatMap((spot) => (spot.yaw !== undefined ? [{ x: spot.x, y: spot.y, z: spot.z, yaw: spot.yaw, pitch: spot.pitch ?? 0 }] : []));
        if (view) field = { ...field, camera: view };
        else if (shots.length > 0) field = { ...field, camera: shots[shots.length - 1] };
        watchSpot = watchSpotOf(field);
        const { min, size } = field;
        const middle = middleOf(field);
        if (field.time !== undefined) {
          boardTime = world.getTimeOfDay();
          world.setTimeOfDay(field.time);
        }
        const spawns = def.spawns(
          field,
          sides.map((side) => side.length),
        );
        const spotOf = (s: number, m: number): Spot => spawns[s]?.[m] ?? { x: middle.x, y: min.y + size[1], z: middle.z };
        const facing = (spot: Spot) => spot.yaw ?? yawToward(spot, middle);
        for (const who of everyone) this.host.leaveBoard(who);
        // The players first; the bots once the players' screens are there (bots.ts, respawn).
        sides.forEach((side, s) =>
          side.forEach((who, m) => {
            if (!who.player) return;
            const spot = spotOf(s, m);
            this.put(who.player, spot, facing(spot), GameMode.Adventure);
            setMoving(who.player, false);
          }),
        );
        for (const who of onlookers) if (who.player) this.put(who.player, watchSpot, watchSpot.yaw ?? yawToward(watchSpot, middle), GameMode.Spectator);
        // Behind the stars, high over the rules camera, or on the camera path's first marker; it moves as they go.
        if (shots[0]) for (const one of watching) setFree(one.player, { location: { x: shots[0].x, y: shots[0].y, z: shots[0].z }, rotation: { x: shots[0].pitch, y: shots[0].yaw } });
        else this.rulesCamera(watching, field, "above");
        // The music from here to the end, started once at every camera marker (or the rules camera) and every spawn, all in step:
        // it fades in as the camera comes and is there wherever the players play (the user, 2026-12-17).
        const heardAt: Vector3[] = shots.length > 0 ? [...shots] : [rulesCameraOf(field).location];
        sides.forEach((side, s) => side.forEach((_, m) => heardAt.push(spotOf(s, m))));
        stopMusic();
        playMusic("music.minigame", this.host.random, musicSpots(heardAt));
        await this.host.scope.wait(BOTS_AFTER);
        sides.forEach((side, s) =>
          side.forEach((who, m) => {
            if (who.player) return;
            const spot = spotOf(s, m);
            this.host.respawnBot(who, spot, facing(spot));
          }),
        );
        // A minigame nobody's seen in hides everyone from the first frame (the runner's cleanup and the board's respawn undo it).
        if (def.hideBodies) {
          for (const who of everyone) {
            try {
              who.body.addEffect("invisibility", 20 * 60 * 30, { showParticles: false });
              if (!who.player) who.body.setProperty(FADED_PROPERTY, true);
            } catch {
              // gone
            }
          }
        }
      }, () => {
        if (shots[0]) this.followPath(watching, shots);
        else this.rulesCamera(watching, field, "ease");
        playCue(eventCue("minigame.zoom-in"));
      });
      // The tutorial and its Ready strip through the ready vote (the countdown comes after).
      await this.readyVote(everyone, current, def, sides);
      // A minigame watched through its own camera keeps it from the rules on: nobody sees their own eyes first (the user, 2026-12-17).
      if (!def.startView) {
        const settings = settingsOf(def.id, laid.config);
        for (const who of [...everyone, ...onlookers]) {
          // A side with its own camera (Labyrinth's hunter) is on it from the countdown, never its eyes first (the user, 2026-12-17).
          const side = sides.findIndex((one) => one.includes(who));
          const own = side >= 0 ? def.ownView?.(field, side, settings) : undefined;
          if (own && who.player) setFree(who.player, { location: { x: own.x, y: own.y, z: own.z }, rotation: { x: own.pitch, y: own.yaw } });
          else clearCamera(who.player);
        }
      }
      for (const count of ["3", "2", "1"]) {
        if (current.forced) break;
        // The count in grey under the name (the user, 2026-12-17).
        this.host.headline(def.name, `§7${count}`, NOTICE.count + 5);
        playCue(eventCue("minigame.countdown"));
        await this.host.scope.wait(20);
      }
      if (current.forced) outcome = current.forced;
      else {
        // Go is the countdown's subtitle, never the dialogue box (the user, 2026-12-17); a minigame whose own start says so has none.
        if (!def.quietStart) this.host.headline(def.name, `§a${line("minigame.go")}`, NOTICE.count + 10);
        playCue(eventCue("minigame.go"));
        for (const who of everyone) if (who.player) setMoving(who.player, true);
        for (const who of everyone) this.playing.add(who.key);
        // Vanilla's hotbar from Go: empty, for what the minigame hands out.
        for (const who of everyone) emptyHands(who.player);
        const scope = this.host.scope.child(`minigame ${def.id}`);
        this.hitMode = "none";
        this.pushStrength = 1;
        this.downHandler = undefined;
        this.hurtHandler = undefined;
        this.pushedUntil.clear();
        this.sideOf = new Map(sides.flatMap((side, index) => side.map((who) => [who.key, index] as const)));
        this.whoByKey = new Map(everyone.map((who) => [who.key, who]));
        const settings = settingsOf(def.id, laid.config);
        this.watchPushes(scope);
        /** The bots holding something now: one holds what a player would have in hand, its first item or its first slot's. */
        const botsHolding = new Set<string>();
        const play: Play = {
          prepared,
          scope,
          dimension,
          field,
          sides,
          random: this.host.random,
          skill: this.host.botSkill(),
          regard: (who, other) => (who.player ? 0 : (this.host.regard?.(who.key, other.key) ?? 0)),
          wronged: (victim, by, amount) => {
            if (!victim.player) this.host.wronged?.(victim.key, by.key, amount);
          },
          inPlay: () => everyone.filter((who) => !this.outs.has(who.key) && this.bodyOf(who) !== undefined),
          out: (who) => this.takeOut(who, watchSpot),
          finish: (who) => this.takeOut(who, watchSpot, false),
          isOut: (who) => this.outs.has(who.key),
          bodyOf: (who) => this.bodyOf(who),
          freeze: (who, ticks) => {
            if (!who.player) return;
            setMoving(who.player, false);
            scope.timeout(() => who.player && setMoving(who.player, true), ticks);
          },
          // No dialogue box in a minigame (the user, 2026-12-17): its words are a title, the first row, and a subtitle, the rest.
          notice: (text, ticks) => {
            const [title, ...rest] = text.split("\n");
            this.host.title?.(title, rest.join("  "), ticks ?? NOTICE.show);
          },
          say: (text) => this.host.say(text),
          status: (text) => this.host.status(text === "" ? undefined : text),
          clock: (ticksLeft) => this.host.clock?.(ticksLeft === undefined ? undefined : Math.max(0, ticksLeft) / 20),
          score: (who, text) => {
            if (who.player) this.host.score?.(who.key, text);
          },
          title: (text, subtitle, ticks, who) => {
            if (who && !who.player) return;
            this.host.title?.(text, subtitle ?? "", ticks ?? NOTICE.show, who?.player?.name);
          },
          setting: settings,
          // One player's words go above their hotbar, keeping the top right to the bare minimum (the user, 2026-12-17).
          tell: (who, text, ticks) => who.player && this.host.hint?.(who.key, text, ticks ?? NOTICE.show),
          hint: (who, text, ticks) => who.player && this.host.hint?.(who.key, text, ticks),
          rounds: (now, total) => this.host.rounds?.(now === undefined || total === undefined ? undefined : { now, total }),
          hits: (mode, strength = 1) => {
            this.hitMode = mode;
            this.pushStrength = strength;
          },
          onDown: (handler) => (this.downHandler = handler),
          onHurt: (handler) => (this.hurtHandler = handler),
          pushed: (who) => (this.pushedUntil.get(who.key) ?? 0) > system.currentTick,
          push: (who, from, strength) => this.push(who, from, strength),
          give: (who, item, slot) => {
            if (who.player) return give(who.player, item, slot);
            const body = this.bodyOf(who);
            if (!body || isPlayer(body) || (slot !== 0 && botsHolding.has(who.key))) return;
            botsHolding.add(who.key);
            holdItem(body, item.typeId);
          },
        };
        // Bots standing still look round and bob now and then, as players do, unless the minigame reads where they look.
        if (def.botsIdle !== false) botsIdle(scope, everyone, (who) => this.bodyOf(who), this.host.random);
        // Players who are out stay over the arena: a spectator flying past its box is put back at its edge.
        scope.interval(() => {
          for (const who of everyone) if (who.player && this.outs.has(who.key)) keepInside(who.player, field);
        }, 5);
        // No block drops anything in Block Party (the user, 2026-12-17: Minecart Dodge's dripleaves dropped again and again).
        world.gameRules.doTileDrops = false;
        // Nothing wears out in a minigame (the user, 2026-12-17): the script API has no unbreakable, so a damaged tool or armor piece is mended.
        scope.interval(() => {
          for (const who of everyone) if (who.player) mendAll(who.player);
        }, 10);
        // Every player's moves, every tick, for bots to copy (common.ts recordMoves).
        scope.interval(() => recordMoves(play), 1);
        // What the map dropped as it was laid (a flower on stone) never gets picked up (the user, 2026-12-17): swept till a moment after Go.
        this.sweepDrops(field);
        // A dripleaf that breaks while it plays (a log moving beside it) comes back as it was.
        if (this.plants.length > 0) {
          const plants = this.plants;
          scope.interval(() => {
            for (const { at, permutation } of plants) {
              try {
                const block = dimension.getBlock(at);
                if (block && block.typeId !== permutation.type.id && !block.typeId.includes("log")) block.setPermutation(permutation);
              } catch {
                // unloaded
              }
            }
          }, 20);
        }
        scope.timeout(() => this.sweepDrops(field), 20);
        scope.timeout(() => this.sweepDrops(field), 60);
        // Nobody picks up an arrow shot at them: one that lands goes.
        scope.subscribe(world.afterEvents.projectileHitBlock, ({ projectile }) => {
          try {
            if (projectile.isValid && projectile.typeId === "minecraft:arrow") projectile.remove();
          } catch {
            // gone
          }
        });
        try {
          // /minigame win ends it early: its scope goes below, which stops its waits for good.
          outcome = await Promise.race([def.play(play), new Promise<Outcome>((resolve) => (current.force = resolve))]);
        } catch (error) {
          log.warn(`blockparty: ${def.name} failed: ${describeError(error)}`);
          this.host.say(`${def.name} failed: ${describeError(error)}. Nobody wins it.`);
          outcome = def.kind === "ffa" ? { places: [everyone.map((who) => who.key)] } : { winner: undefined };
        } finally {
          scope.dispose();
          this.playing.clear();
          this.hitMode = "none";
          this.downHandler = undefined;
          this.hurtHandler = undefined;
          this.pushedUntil.clear();
          // Whatever it handed out goes, and everyone is whole again.
          for (const who of everyone) {
            emptyAll(who.player);
            heal(who.player);
            if (who.player) this.host.tell?.(who.key, undefined, 0);
            if (who.player) this.host.score?.(who.key, undefined);
          }
          this.host.clock?.(undefined);
          this.host.rounds?.(undefined);
        }
      }
      // The music ends as the minigame cuts to its podium (the user, 2026-12-17).
      stopMusic();
      if (this.current === current) this.current = undefined;
      for (const who of everyone) if (who.player) setMoving(who.player, false);
      this.host.status(undefined);
      playCue(eventCue("minigame.over"));
      // Everyone sees how it ended for a moment before the fade (the user: 2 seconds).
      await this.host.scope.wait(OVER_HOLD);
      // A fade to black, and everyone who played onto the podium, best first, the camera still on it as
      // the black lifts; then the results there: the coins come and the moods played now are held.
      const apart = await this.toPodium(def, field, sides, outcome, onlookers, shared, sharedLoading);
      this.podiumUp = true;
      const results = settle(outcome);
      playCue(eventCue("minigame.win"));
      this.host.notice([results.title, results.subtitle ?? ""].filter((text) => text !== "").join("\n"), PODIUM_TICKS);
      await this.host.scope.wait(PODIUM_TICKS);
      // The way in backwards: the camera rises over the arena, the stars come over it, and the board's
      // camera comes down into the board view as they go. From the podium structure away from the
      // arena it only fades, the camera still (the user, 2026-12-24).
      if (!apart) this.rulesCamera(watching, field, "rise");
      playRaw("portal.travel", 0.5);
      if (!apart) await this.host.scope.wait(STARS_AFTER);
      await this.host.behindStars(async () => {
        this.podiumUp = false;
        for (const who of everyone) this.host.release(who);
        // The players first; the bots that played once the players' screens are back (onlookers never left).
        for (const who of watching) {
          if (!who.player) continue;
          if (who.player.isValid) {
            setMoving(who.player, true);
            clearCamera(who.player);
            // Seen again on the board, even when the minigame ended before its play (hideBodies).
            who.player.removeEffect("invisibility");
            if (who.player.getGameMode() !== GameMode.Adventure) who.player.setGameMode(GameMode.Adventure);
          }
          this.host.backToBoard(who);
        }
        await this.host.scope.wait(BOTS_AFTER);
        for (const who of everyone) if (!who.player) this.host.backToBoard(who);
        this.clearArena(field);
        if (shared) this.clearArena(shared.field, PODIUM_AREA);
        if (boardTime !== undefined) world.setTimeOfDay(boardTime);
        boardTime = undefined;
        this.host.boardAbove?.();
      }, () => this.host.boardIn?.(EASE_IN));
    } finally {
      this.on = false;
      this.podiumUp = false;
      this.dropArea(PODIUM_AREA);
      this.host.announce(undefined);
      this.closeTutorial();
      if (this.current === current) this.current = undefined;
      this.playing.clear();
      this.waiting = undefined;
      this.host.status(undefined);
      this.host.clock?.(undefined);
      if (boardTime !== undefined) world.setTimeOfDay(boardTime);
    }
    return outcome;
  }

  /**
   * Lays the arena behind the loading screen: loads its chunks (unless `load` is false: they're in
   * already), then places its map's structure, or lays its test arena. A structure that won't place
   * is named in chat and the test arena stands in. Resolves with the field that was laid.
   */
  private async layDown(def: MinigameDef, laid: Laid, load = true): Promise<Field> {
    const { dimension } = this.host;
    this.plants = [];
    if (load) await this.loadArena(laid.field);
    const { structure } = laid;
    if (structure) {
      try {
        for (let copy = 0; copy < structure.copies; copy++) {
          const min = { x: laid.field.min.x + copy * structure.step, y: laid.field.min.y, z: laid.field.min.z };
          world.structureManager.place(structure.id, dimension, min, { rotation: ROTATIONS[structure.turns], includeEntities: false });
        }
        log.info(`blockparty: ${def.name} on its arena map ${structure.map}${structure.turns > 0 ? `, turned ${structure.turns * 90} degrees to fit the arena slot` : ""}`);
        this.wallIn(laid.field);
        for (let copy = 0; copy < structure.copies; copy++) this.restorePlants(structure.id, { x: laid.field.min.x + copy * structure.step, y: laid.field.min.y, z: laid.field.min.z }, structure.turns, def.leafCarpets);
        return laid.field;
      } catch (error) {
        log.warn(`blockparty: placing ${def.name}'s arena map ${structure.map} failed: ${describeError(error)}`);
        this.host.say(`${def.name}'s arena map ${structure.map} couldn't be placed (${describeError(error)}), so its test arena stands in.`);
        this.clearArena(laid.field);
        const test = this.testLaid(def);
        await this.loadArena(test.field);
        def.build(dimension, test.field.min, this.host.random);
        this.wallIn(test.field);
        return test.field;
      }
    }
    def.build(dimension, laid.field.min, this.host.random);
    this.wallIn(laid.field);
    return laid.field;
  }

  /** A shell of barrier blocks one block outside the arena's box, so no player, mob or fluid ever leaves it. */
  private wallIn(field: Field): void {
    const { min, size } = field;
    const lo = { x: min.x - 1, y: min.y - 1, z: min.z - 1 };
    const hi = { x: min.x + size[0], y: min.y + size[1], z: min.z + size[2] };
    const barrier = "minecraft:barrier";
    const { dimension } = this.host;
    try {
      fill(dimension, lo, { x: hi.x, y: lo.y, z: hi.z }, barrier);
      fill(dimension, { x: lo.x, y: hi.y, z: lo.z }, hi, barrier);
      fill(dimension, lo, { x: lo.x, y: hi.y, z: hi.z }, barrier);
      fill(dimension, { x: hi.x, y: lo.y, z: lo.z }, hi, barrier);
      fill(dimension, lo, { x: hi.x, y: hi.y, z: lo.z }, barrier);
      fill(dimension, { x: lo.x, y: lo.y, z: hi.z }, hi, barrier);
    } catch (error) {
      log.warn(`blockparty: walling in the minigame's arena failed: ${describeError(error)}`);
    }
  }

  /** The minigame's test arena, centered where arenas go. */
  private testLaid(def: MinigameDef): Laid {
    const { middle } = this.host.arenaPlace();
    const min = { x: Math.floor(middle.x - def.size[0] / 2), y: Math.floor(middle.y), z: Math.floor(middle.z - def.size[2] / 2) };
    return { field: def.testField(min) };
  }

  /**
   * Where `def` is played this time: one of its arena maps (at random, when there are more), its
   * Arena box centered where arenas go, turned a quarter when only that fits the arena slot; or its
   * test arena, while it has no arena map, or none it can be played on (it says why).
   */
  private lay(def: MinigameDef, copies = 1): Laid {
    const place = this.host.arenaPlace();
    const maps = this.host.arenaMaps(def.id);
    const arena = maps.length > 0 ? maps[Math.floor(this.host.random() * maps.length)] : undefined;
    const size = arena && arenaSize(arena.config);
    if (arena && size) {
      // A tiled arena's copies go side by side east, never turned (piece 9).
      const tiles = Math.max(1, Math.min(4, copies));
      const turns: QuarterTurns = tiles > 1 ? 0 : place.slot ? (turnsToFit(size, place.slot) ?? 0) : 0;
      const turned = turnedSize(size, turns);
      const across = turned[0] * tiles;
      const min = { x: Math.floor(place.middle.x - across / 2), y: Math.floor(place.middle.y), z: Math.floor(place.middle.z - turned[2] / 2) };
      const copyAt = (copy: number) => mapField(arena.config, placeArena(arena.config, [min.x + copy * turned[0], min.y, min.z], turns));
      const first = copyAt(0);
      const field: Field = tiles > 1 ? { ...first, size: [across, turned[1], turned[2]], tiles: Array.from({ length: tiles }, (_, copy) => copyAt(copy)) } : first;
      const problem = world.structureManager.get(arena.structure) ? def.problem?.(field) : `its structure ${arena.structure} isn't on this server`;
      if (!problem) return { field, structure: { id: arena.structure, turns, map: arena.map, copies: tiles, step: turned[0] }, config: arena.config };
      log.warn(`blockparty: ${def.name}'s arena map ${arena.map} can't be played: ${problem}`);
      this.host.say(`${def.name}'s arena map ${arena.map} can't be played (${problem}), so its test arena stands in.`);
    }
    return this.testLaid(def);
  }

  /**
   * The announcement on the stars (block-party-ui.md, "The minigame announcement"): "Minigame!"; the
   * format under it; then the wheel of the format's minigames (up to 6, the pick among them), the
   * light stepping down it, slowing, until it lands on the pick. Then the wheel and the titles go,
   * the stars staying for the move into the arena.
   */
  private async announce(def: MinigameDef, pool: readonly MinigameDef[], format: Format, sides: readonly (readonly Who[])[], labelled?: string): Promise<void> {
    const { host } = this;
    host.announce({});
    playCue(eventCue("minigame.title"));
    await host.scope.wait(HEADING_TICKS);
    const label = labelled ?? formatLabel(format, sides);
    host.announce({ format: label });
    playCue(eventCue("minigame.format"));
    await host.scope.wait(FORMAT_TICKS);
    const names = wheelOf(
      pool.map((minigame) => minigame.name),
      def.name,
      host.random,
    );
    const pick = names.indexOf(def.name);
    let at = spinStart(names.length, pick, SPIN.length);
    for (const wait of SPIN) {
      host.announce({ format: label, wheel: { names, at, landed: false } });
      playCue(eventCue("minigame.wheel-tick"));
      at = (at + 1) % names.length;
      await host.scope.wait(wait);
    }
    host.announce({ format: label, wheel: { names, at: pick, landed: true } });
    playCue(eventCue("minigame.wheel-land"));
    await host.scope.wait(LANDED_TICKS);
    host.announce(undefined);
  }

  /** Loads the arena's chunks (or the podium's: `area`). */
  private async loadArena(field: Field, area = ARENA_AREA): Promise<void> {
    const { min, size } = field;
    const manager = world.tickingAreaManager;
    if (manager.hasTickingArea(area)) manager.removeTickingArea(area);
    // CLEAR_AROUND more each way: the barrier wall stands just outside the box, and the clearing goes round it.
    await manager.createTickingArea(area, { dimension: this.host.dimension, from: { x: min.x - CLEAR_AROUND, y: min.y - 1, z: min.z - CLEAR_AROUND }, to: { x: min.x + size[0] + CLEAR_AROUND, y: min.y + size[1], z: min.z + size[2] + CLEAR_AROUND } });
  }

  /** Clears the arena's box and its barrier wall, and what is left lying or standing in it, so the next one is laid on nothing. */
  private clearArena(field: Field, area = ARENA_AREA): void {
    const { min, size } = field;
    const { dimension } = this.host;
    try {
      const lo = { x: min.x - 1, y: min.y - 1, z: min.z - 1 };
      const hi = { x: min.x + size[0], y: min.y + size[1], z: min.z + size[2] };
      fill(dimension, lo, hi, "minecraft:air");
      // And CLEAR_AROUND blocks round it, from its top to the world's bottom: water or lava that got out kept draining there (the user, 2026-12-17).
      const bottom = dimension.heightRange.min;
      const ring = [
        [min.x - CLEAR_AROUND, min.z - CLEAR_AROUND, min.x + size[0] - 1 + CLEAR_AROUND, min.z - 1],
        [min.x - CLEAR_AROUND, min.z + size[2], min.x + size[0] - 1 + CLEAR_AROUND, min.z + size[2] - 1 + CLEAR_AROUND],
        [min.x - CLEAR_AROUND, min.z, min.x - 1, min.z + size[2] - 1],
        [min.x + size[0], min.z, min.x + size[0] - 1 + CLEAR_AROUND, min.z + size[2] - 1],
        [min.x, min.z, min.x + size[0] - 1, min.z + size[2] - 1],
      ];
      ring.forEach(([x0, z0, x1, z1], i) => {
        try {
          // The last is under the box itself.
          fill(dimension, { x: x0, y: bottom, z: z0 }, { x: x1, y: i === 4 ? lo.y : hi.y, z: z1 }, "minecraft:air");
        } catch (error) {
          log.warn(`blockparty: clearing round the minigame's arena failed: ${describeError(error)}`);
        }
      });
      for (const entity of this.host.dimension.getEntities({ location: lo, volume: { x: hi.x - lo.x + 1, y: hi.y - lo.y + 1, z: hi.z - lo.z + 1 } })) {
        if (entity.typeId !== "minecraft:player" && !entity.typeId.startsWith("blockparty:")) entity.remove();
      }
      this.dropArea(area);
    } catch (error) {
      log.warn(`blockparty: clearing the minigame's arena failed: ${describeError(error)}`);
    }
  }

  /**
   * The plants a placed arena map broke as it went down (the user, 2026-12-17: Minecart Dodge's
   * dripleaves; a flower on stone) put back from its structure, over a few ticks behind the stars.
   * Its dripleaves are kept (this.plants) and put back again while the minigame plays. `carpets` of
   * the big leaves with nothing on them get a moss carpet (MinigameDef.leafCarpets).
   */
  private restorePlants(id: string, min: Vector3, turns: QuarterTurns, carpets = 0): void {
    const structure = world.structureManager.get(id);
    if (!structure) return;
    const { x: sx, y: sy, z: sz } = structure.size;
    const turn = (u: number, w: number): [number, number] => (turns === 1 ? [sz - w, u] : turns === 2 ? [sx - u, sz - w] : turns === 3 ? [w, sx - u] : [u, w]);
    const { dimension } = this.host;
    const plants = this.plants;
    const { random } = this.host;
    system.runJob(
      (function* () {
        for (let x = 0; x < sx; x++) {
          for (let y = 0; y < sy; y++) {
            for (let z = 0; z < sz; z++) {
              const permutation = structure.getBlockPermutation({ x, y, z });
              if (!permutation || !FRAGILE.test(permutation.type.id)) continue;
              const [u, w] = turn(x + 0.5, z + 0.5);
              const at = { x: min.x + Math.floor(u), y: min.y + y, z: min.z + Math.floor(w) };
              if (permutation.type.id.includes("dripleaf")) {
                plants.push({ at, permutation });
                // A dripleaf only lives on soil: the map's stand on stone and tuff, so every update broke them (the user, 2026-12-17). The block under the stalk becomes clay.
                if (y === 0 || !structure.getBlockPermutation({ x, y: y - 1, z })?.type.id.includes("dripleaf")) {
                  try {
                    const under = dimension.getBlock({ x: at.x, y: at.y - 1, z: at.z });
                    if (under && !DRIPLEAF_SOIL.test(under.typeId)) under.setType("minecraft:clay");
                  } catch {
                    // unloaded or below the world
                  }
                }
              }
              try {
                const block = dimension.getBlock(at);
                if (block && block.typeId !== permutation.type.id) block.setPermutation(permutation);
                if (carpets > 0 && permutation.type.id === "minecraft:big_dripleaf" && permutation.getState("big_dripleaf_head") && random() < carpets) {
                  const over = block?.above();
                  const light = over?.typeId.includes("light_block");
                  if (over && (over.isAir || light)) {
                    // The map's hidden light there moves up a block, so the lane stays as bright.
                    const higher = light ? over.above() : undefined;
                    if (higher?.isAir) higher.setPermutation(over.permutation);
                    over.setType("minecraft:moss_carpet");
                    plants.push({ at: over.location, permutation: over.permutation });
                  }
                }
              } catch {
                // unloaded
              }
            }
            yield;
          }
        }
      })(),
    );
  }

  /** Item entities lying in the arena go (what laying it dropped). */
  private sweepDrops(field: Field): void {
    const { min, size } = field;
    try {
      for (const entity of this.host.dimension.getEntities({ type: "minecraft:item", location: min, volume: { x: size[0], y: size[1], z: size[2] } })) entity.remove();
    } catch {
      // unloaded
    }
  }

  /** Lets go of a ticking area's chunks. */
  private dropArea(area: string): void {
    try {
      const manager = world.tickingAreaManager;
      if (manager.hasTickingArea(area)) manager.removeTickingArea(area);
    } catch {
      // gone with the server
    }
  }

  /** Puts a player at `spot` facing `yaw`, in `mode`. */
  private put(player: Player, spot: Vector3, yaw: number, mode: GameMode): void {
    try {
      if (player.getGameMode() !== mode) player.setGameMode(mode);
      player.teleport({ x: spot.x, y: spot.y, z: spot.z }, { rotation: { x: 0, y: yaw } });
    } catch (error) {
      log.warn(`blockparty: putting someone in the arena failed: ${describeError(error)}`);
    }
  }

  /**
   * From the end of a minigame to its podium: a plain fade to black (the user: no stars and no camera
   * move here, the star transition comes after the podium), and behind it everyone who played onto
   * the minigame podium, best first (ties side by side): the arena map's Minigame podium, or a
   * stand-in laid in code facing the rules camera while it marks none; the players first, the bots a
   * moment after. The arena map's own marks get the podium structure's podiums, one each for the place
   * of who stands there (podiumOnMarks). Everyone (onlookers too) is put on the podium camera, still,
   * and the black lifts on it. Resolves once it has: true on the podium structure, away from the arena.
   */
  private async toPodium(def: MinigameDef, field: Field, sides: readonly Who[][], outcome: Outcome, onlookers: readonly Who[], shared?: SharedPodium, sharedLoading?: Promise<unknown>): Promise<boolean> {
    const everyone = sides.flat();
    const byKey = new Map(everyone.map((who) => [who.key, who]));
    const places = podiumPlaces(sides.map((side) => side.map((who) => who.key)), outcome);
    const standing = podiumOrder(places).flatMap((key) => {
      const who = byKey.get(key);
      return who ? [who] : [];
    });
    const { location } = rulesCameraOf(field);
    const middle = middleOf(field);
    // The stand-in's floor is the minigame's: where its first spawn stands, less a block.
    const first = def.spawns(field, sides.map((side) => side.length)).flat()[0];
    const floor = Math.floor((first?.y ?? field.min.y + 1) - 1);
    const standIn = standInPodium(middle, floor, yawToward(middle, location), standing.length);
    // The arena's own marked podium when the map has one (its checkmark), else the shared podium, else the stand-in.
    let layout = podiumLayout(field, standing.length, standIn.spots, location);
    const ranks = podiumRanks(places).slice(0, standing.length);
    const onMarks = shared && layout.marked ? podiumOnMarks(shared.field, layout.spots, ranks) : undefined;
    const arranged = shared && !layout.marked ? podiumArrangement(shared.field, ranks) : undefined;
    const copies: PodiumCopy[] = onMarks?.copies ?? arranged?.swaps.map(({ place, from, to }) => ({ place, from, at: to.min, turns: 0 })) ?? [];
    let apart = false;
    const watching = [...everyone, ...onlookers];
    for (const who of watching) {
      try {
        who.player?.camera.fade({ fadeTime: { fadeInTime: PODIUM_FADE.in, holdTime: PODIUM_FADE.hold, fadeOutTime: PODIUM_FADE.out }, fadeColor: { red: 0, green: 0, blue: 0 } });
      } catch {
        // gone
      }
    }
    // Fully black: everyone onto the podium, and the camera on it.
    await this.host.scope.wait(Math.ceil(PODIUM_FADE.in * 20) + 1);
    const placed = shared !== undefined && (await this.placePodium(shared, sharedLoading, copies, arranged?.swaps.map(({ to }) => to)));
    if (placed && onMarks) {
      layout = podiumLayout({ ...field, points: (name) => (name === MARKUP.podium ? onMarks.spots : field.points(name)) }, standing.length, standIn.spots, location);
    } else if (placed && shared && arranged) {
      apart = true;
      // Each player's spot is on the podium of their place; ties share one.
      layout = podiumLayout({ ...shared.field, points: (name) => (name === MARKUP.podium ? arranged.spots : shared.field.points(name)) }, standing.length, standIn.spots, location);
    } else {
      // The podium failed (named in chat): the arena's own podium, or the stand-in in the arena.
      if (!layout.marked) {
        try {
          for (const { at, block } of standIn.blocks) fill(this.host.dimension, at, at, block);
        } catch (error) {
          log.warn(`blockparty: laying the stand-in podium failed: ${describeError(error)}`);
        }
      }
    }
    standing.forEach((who, place) => {
      const spot = layout.spots[place];
      if (!spot || !who.player?.isValid) return;
      this.put(who.player, spot, spot.yaw, GameMode.Adventure);
      setMoving(who.player, false);
    });
    this.podiumCamera(watching, layout);
    await this.host.scope.wait(BOTS_AFTER_PODIUM);
    standing.forEach((who, place) => {
      const spot = layout.spots[place];
      if (spot && !who.player) this.host.respawnBot(who, spot, spot.yaw);
    });
    // The rest of the hold, then the black lifts on the podium.
    await this.host.scope.wait(Math.max(0, Math.ceil(PODIUM_FADE.hold * 20) - BOTS_AFTER_PODIUM) + Math.ceil(PODIUM_FADE.out * 20 * 0.5));
    return apart;
  }

  /**
   * The shared podium laid where the host says (one of blockparty-podium's published maps, never turned;
   * it's no part of the board or the arena), or undefined: none published, or one that can't be used (the
   * reason is named in chat), and the arena's own marked podium or the stand-in plays instead.
   */
  private layPodium(): SharedPodium | undefined {
    const maps = this.host.arenaMaps(PODIUM_ID);
    const arena = maps.length > 0 ? maps[Math.floor(this.host.random() * maps.length)] : undefined;
    const size = arena && arenaSize(arena.config);
    if (!arena || !size) return undefined;
    const middle = this.host.podiumPlace();
    const turns: QuarterTurns = 0;
    const min: [number, number, number] = [Math.floor(middle.x - size[0] / 2), Math.floor(middle.y), Math.floor(middle.z - size[2] / 2)];
    const field = mapField(arena.config, placeArena(arena.config, min, turns));
    const problem = world.structureManager.get(arena.structure) ? podiumProblem(field) : `its structure ${arena.structure} isn't on this server`;
    if (problem) {
      log.warn(`blockparty: the podium map ${arena.map} can't be used: ${problem}`);
      this.host.say(`The podium map ${arena.map} can't be used (${problem}), so the results play on the arena's own podium.`);
      return undefined;
    }
    return { field, structure: arena.structure, turns, map: arena.map };
  }

  /**
   * Behind the black: the shared podium is placed, away from the arena, then each player's slot (or
   * the arena map's own mark) gets the podium for their place: every place's box is saved first, the
   * slots changing (`clear`) are emptied, and each copy puts a saved one down. True when it's done; false (named in chat) when it failed.
   */
  private async placePodium(shared: SharedPodium, loading: Promise<unknown> | undefined, copies: readonly PodiumCopy[], clear: readonly WorldBox[] = []): Promise<boolean> {
    const { dimension } = this.host;
    const manager = world.structureManager;
    const saved = new Map<number, string>();
    try {
      await loading;
      manager.place(shared.structure, dimension, shared.field.min, { rotation: ROTATIONS[shared.turns], includeEntities: false });
      this.wallIn(shared.field);
      for (const { place, from } of copies) {
        if (saved.has(place)) continue;
        const id = `minecade:blockparty_podium_${place}`;
        manager.createFromWorld(id, dimension, from.min, from.max, { saveMode: StructureSaveMode.Memory, includeEntities: false, includeBlocks: true });
        saved.set(place, id);
      }
      for (const box of clear) fill(dimension, box.min, box.max, "minecraft:air");
      for (const { place, at, turns } of copies) manager.place(saved.get(place)!, dimension, at, { rotation: ROTATIONS[turns], includeEntities: false });
      return true;
    } catch (error) {
      log.warn(`blockparty: placing the podium map ${shared.map} failed: ${describeError(error)}`);
      this.host.say(`The podium map ${shared.map} couldn't be placed (${describeError(error)}), so the results play on a stand-in podium.`);
      return false;
    } finally {
      for (const id of saved.values()) {
        try {
          manager.delete(id);
        } catch {
          // gone already
        }
      }
    }
  }

  /** The podium camera, still: its map's Podium camera, or a shot in front of the spots the way they face. */
  private podiumCamera(who: readonly Who[], layout: PodiumLayout): void {
    const { shot } = layout;
    for (const one of who) {
      try {
        if (shot.rotation) setFree(one.player, { location: shot.location, rotation: shot.rotation });
        else if (shot.facing) setFree(one.player, { location: shot.location, facingLocation: shot.facing });
      } catch {
        // gone
      }
    }
  }

  /**
   * The map's camera path (its Custom camera path setting), as the stars fade: from the first marker
   * through each to the last at PATH_SPEED, one unbroken move (easing in at the first, out at the
   * last), then it stays on the last while the controls show. It stops when the controls go.
   */
  private followPath(who: readonly Who[], shots: readonly Required<Spot>[]): void {
    const last = shots.length - 2;
    let at = 0;
    shots.slice(1).forEach((shot, i) => {
      const from = shots[i];
      const seconds = Math.max(PATH_STEP_MIN, Math.hypot(shot.x - from.x, shot.y - from.y, shot.z - from.z) / PATH_SPEED);
      const easeType = last === 0 ? EasingType.InOutSine : i === 0 ? EasingType.InSine : i === last ? EasingType.OutSine : EasingType.Linear;
      this.host.scope.timeout(() => {
        if (!this.waiting) return;
        for (const one of who) {
          try {
            setFree(one.player, { location: { x: shot.x, y: shot.y, z: shot.z }, rotation: { x: shot.pitch, y: shot.yaw }, easeOptions: { easeTime: seconds, easeType } });
          } catch {
            // gone
          }
        }
      }, Math.round(at * 20));
      at += seconds;
    });
  }

  /**
   * The rules camera: the arena map's Start view, else over the arena, behind its near side, looking
   * at its middle. "above": where the ease down into it starts, high over it and further back, at
   * once (behind the stars); "ease": down into it from there (block-party-ui.md, "The minigame
   * announcement": the camera eases down into the arena to its rules camera); "rise": up from each
   * player's own view to "above", as the minigame ends (the way in backwards).
   */
  private rulesCamera(who: readonly Who[], field: Field, step: "above" | "ease" | "rise"): void {
    const { camera } = field;
    const { location, middle } = rulesCameraOf(field);
    // Back along the way it looks, and up.
    const away = { x: location.x - middle.x, z: location.z - middle.z };
    const length = Math.hypot(away.x, away.z) || 1;
    const above = { x: location.x + (away.x / length) * EASE_IN_BACK, y: location.y + EASE_IN_RISE, z: location.z + (away.z / length) * EASE_IN_BACK };
    for (const one of who) {
      try {
        if (step === "above") setFree(one.player, { location: above, facingLocation: middle });
        else if (step === "rise") setFree(one.player, { location: above, facingLocation: middle, easeOptions: { easeTime: ZOOM_OUT, easeType: EasingType.InOutSine } });
        else if (camera) setFree(one.player, { location, rotation: { x: camera.pitch, y: camera.yaw }, easeOptions: { easeTime: EASE_IN, easeType: EasingType.InOutSine } });
        else setFree(one.player, { location, facingLocation: middle, easeOptions: { easeTime: EASE_IN, easeType: EasingType.InOutSine } });
      } catch {
        // gone
      }
    }
  }

  /**
   * The tutorial panel (block-party-ui.md, "The minigame tutorial") with its Ready strip, until every
   * player has jumped and every bot has had its moment, or /minigame win ends the minigame. Each
   * side sees its own objective and controls when its minigame gives the second side its own (a
   * 1v3's trio); a minigame with no tutorial shows its rules.
   */
  private async readyVote(everyone: readonly Who[], current: Running, def: MinigameDef, sides: readonly (readonly Who[])[]): Promise<void> {
    const players = everyone.filter((who) => who.player?.isValid);
    const bots = everyone.filter((who) => !who.player);
    const own: readonly TutorialSide[] = def.tutorial && def.tutorial.length > 0 ? def.tutorial : [{ objective: def.rules }];
    const twoSides = own.length > 1 && sides.length > 1;
    this.tutorialUp = {
      screen: { name: def.name, sides: twoSides ? own.slice(0, 2) : own.slice(0, 1) },
      secondSide: new Set(twoSides ? sides.slice(1).flatMap((side) => side.map((who) => who.key)) : []),
      voters: players.map((who) => who.key),
    };
    this.waiting = new Set(players.map((who) => who.key));
    this.readyTotal = everyone.length;
    this.readyCount = 0;
    this.ready(0);
    let botsLeft = bots.length;
    bots.forEach((_, i) =>
      this.host.scope.timeout(() => {
        botsLeft--;
        // Not once the vote is over (a minigame ended early): the count would come back over its results.
        if (this.waiting) this.ready();
      }, thinkTicks(this.host.random, 20 + i * 10, 50 + i * 10)),
    );
    while ((this.waiting.size > 0 || botsLeft > 0) && !current.forced) {
      // A player who left isn't waited for.
      for (const key of [...this.waiting]) if (!world.getAllPlayers().some((player) => player.name.toLowerCase() === key)) this.waiting.delete(key);
      await this.host.scope.wait(2);
    }
    this.waiting = undefined;
    if (!current.forced) playCue(eventCue("vote.done"));
    this.closeTutorial();
  }

  /** Someone's ready (or, with 0, just the count again): the tutorial's Ready strip shows it. */
  private ready(add = 1): void {
    this.readyCount += add;
    if (add > 0) playRaw("random.click", 0.8, 1.2);
    const up = this.tutorialUp;
    if (!up) return;
    const waiting = this.waiting;
    this.host.tutorial({
      ...up.screen,
      ready: Math.min(this.readyCount, this.readyTotal),
      total: this.readyTotal,
      secondSide: up.secondSide,
      readyKeys: new Set(up.voters.filter((key) => !waiting?.has(key))),
    });
  }

  /** The tutorial and its Ready strip go. */
  private closeTutorial(): void {
    if (!this.tutorialUp) return;
    this.tutorialUp = undefined;
    this.host.tutorial(undefined);
  }

  /**
   * Off the field: a player watches from the spectator spawn (or over the arena) as a spectator, and
   * a bot floats there too, each a little apart (it's made again on the board after).
   */
  private takeOut(who: Who, watchSpot: Spot, beaten = true): void {
    if (this.outs.has(who.key)) return;
    const apart = this.outs.size;
    this.outs.add(who.key);
    if (beaten) {
      this.host.out?.(who);
      playCue(eventCue("minigame.out"));
    }
    const body = this.bodyOf(who);
    if (!body) return;
    const spot = { x: watchSpot.x, y: watchSpot.y, z: watchSpot.z };
    try {
      if (isPlayer(body)) {
        // Nothing in hand or on: an invisible player still shows what they hold and wear (the user, 2026-12-17).
        emptyAll(body);
        body.setGameMode(GameMode.Spectator);
        // Out of sight of those still playing (a spectator already has no collision).
        body.addEffect("invisibility", 20 * 60 * 30, { showParticles: false });
        body.teleport(spot, watchSpot.yaw !== undefined ? { rotation: { x: watchSpot.pitch ?? 0, y: watchSpot.yaw } } : undefined);
      } else {
        body.triggerEvent("blockparty:float");
        stripBot(body);
        // Out of sight, as a spectator player is: faded out (bot.json's render controller) and no shadow.
        body.setProperty(FADED_PROPERTY, true);
        body.addEffect("invisibility", 20 * 60 * 30, { showParticles: false });
        body.teleport({ x: spot.x + ((apart % 3) - 1) * 1.2, y: spot.y, z: spot.z + Math.floor(apart / 3) * 1.2 });
        body.clearVelocity();
      }
    } catch (error) {
      log.warn(`blockparty: taking ${who.name} out failed: ${describeError(error)}`);
    }
  }

  /**
   * While hits push or are real (Play.hits): a player's hit on a bot in the minigame pushes the bot away
   * by script (bots take no hits), and a hit on a player gets a push on top of vanilla's when the
   * minigame pushes harder than vanilla.
   */
  private watchPushes(scope: Scope): void {
    scope.subscribe(world.afterEvents.entityHitEntity, ({ damagingEntity, hitEntity }) => {
      if ((this.hitMode !== "push" && this.hitMode !== "real") || isPlayer(hitEntity) || !isPlayer(damagingEntity)) return;
      const attacker = damagingEntity.name.toLowerCase();
      const victim = [...this.whoByKey.values()].find((who) => this.bodyOf(who)?.id === hitEntity.id);
      if (!victim || !this.playing.has(attacker) || this.outs.has(attacker) || this.outs.has(victim.key) || this.sideOf.get(attacker) === this.sideOf.get(victim.key)) return;
      hitSound(hitEntity);
      this.host.wronged?.(victim.key, attacker, WRONG.hit);
      this.push(victim, damagingEntity.location, this.hitMode === "real" ? 1 : this.pushStrength);
    });
    // An arrow (or snowball) from a player knocks a bot back as it would a mob (the user, 2026-12-17: Kit Brawl).
    scope.subscribe(world.afterEvents.projectileHitEntity, (event) => {
      if (this.hitMode !== "push" && this.hitMode !== "real") return;
      const hit = event.getEntityHit()?.entity;
      const source = event.source;
      if (!hit || !source || isPlayer(hit) || !isPlayer(source)) return;
      const attacker = source.name.toLowerCase();
      const victim = [...this.whoByKey.values()].find((who) => this.bodyOf(who)?.id === hit.id);
      if (!victim || !this.playing.has(attacker) || this.outs.has(attacker) || this.outs.has(victim.key) || this.sideOf.get(attacker) === this.sideOf.get(victim.key)) return;
      // Away the way it flew: from a little behind where it struck.
      const { x, z } = event.hitVector;
      this.push(victim, { x: event.location.x - x, y: event.location.y, z: event.location.z - z }, this.hitMode === "real" ? 1 : this.pushStrength);
    });
    scope.subscribe(world.afterEvents.entityHurt, ({ hurtEntity, damageSource }) => {
      if (this.hitMode !== "push" || this.pushStrength <= 1 || damageSource.cause !== "entityAttack" || damageSource.damagingProjectile) return;
      const attacker = damageSource.damagingEntity;
      if (!attacker || !isPlayer(hurtEntity) || !this.whoByKey.has(hurtEntity.name.toLowerCase())) return;
      const away = flatAway(attacker.location, hurtEntity.location);
      const horizontal = PLAYER_PUSH.horizontal * (this.pushStrength - 0.5);
      try {
        hurtEntity.applyKnockback({ x: away.x * horizontal, z: away.z * horizontal }, PLAYER_PUSH.vertical);
      } catch {
        // gone
      }
    });
  }

  /** Pushes `who` away from `from`, `strength` times a hit's push: a player by knockback, a bot by script (its own steps wait meanwhile). */
  push(who: Who, from: Vector3, strength = 1): void {
    const body = this.bodyOf(who);
    if (!body) return;
    const away = flatAway(from, body.location);
    try {
      if (isPlayer(body)) body.applyKnockback({ x: away.x * strength, z: away.z * strength }, 0.4);
      else {
        // Up only from the ground: a hit on a bot already flying keeps its own rise (never above a hop), or hits chain it into the sky.
        const rise = body.isOnGround ? BOT_PUSH.vertical : Math.min(body.getVelocity().y, 0.1);
        const force = BOT_PUSH.horizontal * Math.min(strength, 3);
        body.clearVelocity();
        body.applyImpulse({ x: away.x * force, y: rise, z: away.z * force });
        this.pushedUntil.set(who.key, system.currentTick + PUSHED_TICKS);
      }
    } catch {
      // gone
    }
  }

  private bodyOf(who: Who): Entity | undefined {
    try {
      return who.body.isValid ? who.body : undefined;
    } catch {
      return undefined;
    }
  }
}

/** Blocks round an arena's box cleared with it, from its top down to the world's bottom. */
const CLEAR_AROUND = 5;

/** Plants a placed structure can break as it goes down (restorePlants): never crops, which minigames harvest. */
const FRAGILE = /dripleaf|flower|tulip|dandelion|poppy|orchid|allium|bluet|daisy|lily_of_the_valley|sapling|_grass$|fern|deadbush|azalea|mushroom|lily_pad|sea_pickle|torch|lantern|carpet|rail/;

/** What a dripleaf can stand on. */
const DRIPLEAF_SOIL = /dirt|grass_block|podzol|mycelium|moss_block|clay|farmland|mud/;

/** Ticks between a minigame's end and the fade to its podium. */
const OVER_HOLD = 40;

/** Puts a player back inside the arena's box (its edge, a little in) when they've flown out of it. */
function keepInside(player: Player, field: Field): void {
  try {
    const { x, y, z } = player.location;
    const clamp = (value: number, lo: number, size: number) => Math.min(lo + size - 0.5, Math.max(lo + 0.5, value));
    // Up to the default watch spot over the box (watchSpotOf), not just its top.
    const to = { x: clamp(x, field.min.x, field.size[0]), y: clamp(y, field.min.y, field.size[1] + WATCH_HEIGHT + 1), z: clamp(z, field.min.z, field.size[2]) };
    if (to.x !== x || to.y !== y || to.z !== z) player.teleport(to);
  } catch {
    // gone
  }
}

/** The level direction from `from` to `to` (a unit), any way when they're on top of each other. */
function flatAway(from: Vector3, to: Vector3): { x: number; z: number } {
  const x = to.x - from.x;
  const z = to.z - from.z;
  const length = Math.hypot(x, z);
  return length < 0.01 ? { x: 1, z: 0 } : { x: x / length, z: z / length };
}

/** An arena's middle, on its floor. */
/** Music spots closer than this to one kept already add nothing: the near copy is full within 3 blocks, silent past 26. */
const MUSIC_APART = 10;
/** The most spots one song plays from at once (each is a sound playing for every player). */
const MUSIC_SPOTS = 12;

/** The places music starts from: the first of any close together, at most MUSIC_SPOTS, as plain points. */
function musicSpots(places: readonly Vector3[]): Vector3[] {
  const kept: Vector3[] = [];
  for (const { x, y, z } of places) {
    if (kept.length >= MUSIC_SPOTS) break;
    if (kept.every((one) => Math.hypot(one.x - x, one.y - y, one.z - z) >= MUSIC_APART)) kept.push({ x, y, z });
  }
  return kept;
}

function middleOf(field: Field): Vector3 {
  return { x: field.min.x + field.size[0] / 2, y: field.min.y, z: field.min.z + field.size[2] / 2 };
}

/** Where the rules camera stands (the arena map's Start view, else over the arena behind its near side), and the arena's middle it looks at when it has no facing of its own. */
function rulesCameraOf(field: Field): { location: Vector3; middle: Vector3 } {
  const { min, size, camera } = field;
  const middle = { x: min.x + size[0] / 2, y: min.y + 1, z: min.z + size[2] / 2 };
  const location = camera ? { x: camera.x, y: camera.y, z: camera.z } : { x: middle.x, y: min.y + size[1] + 10, z: min.z - Math.max(8, size[2] * 0.4) };
  return { location, middle };
}

/** Where players who are out watch from: the arena map's spectator spawn, else over the arena's middle. */
function watchSpotOf(field: Field): Spot {
  const middle = middleOf(field);
  return field.watch ?? { x: middle.x, y: field.min.y + field.size[1] + WATCH_HEIGHT, z: middle.z };
}

/** The yaw from `from` toward `to`. */
function yawToward(from: Vector3, to: Vector3): number {
  return (Math.atan2(-(to.x - from.x), to.z - from.z) * 180) / Math.PI;
}

/** A player can walk (and jump) or not; a jump still comes through to the script either way. */
function setMoving(player: Player, moving: boolean): void {
  try {
    if (!player.isValid) return;
    player.inputPermissions.setPermissionCategory(InputPermissionCategory.Movement, moving);
  } catch {
    // gone
  }
}

/** A minigame's Game setting reader: the arena map's value when it fits, else the setting's default (arenas.ts), else 0. */
function settingsOf(id: string, config: MapConfig | undefined): (key: string) => number {
  const settings = ARENAS.find((arena) => arena.id === id)?.map?.settings ?? {};
  return (key) => {
    const setting = settings[key];
    if (!setting) return 0;
    return config ? mapSettingValue(setting, config, key) : setting.default;
  };
}

/** A player's inventory, if they're still here. */
function containerOf(player: Player | undefined) {
  try {
    return player?.isValid ? player.getComponent(EntityComponentTypes.Inventory)?.container : undefined;
  } catch {
    return undefined;
  }
}

const ARMOR_SLOTS = [EquipmentSlot.Head, EquipmentSlot.Chest, EquipmentSlot.Legs, EquipmentSlot.Feet, EquipmentSlot.Offhand];

/** Every damaged item a player has back to new; an undamaged one is left alone (setting it again would stop a bow mid-draw). */
function mendAll(player: Player): void {
  const mended = (item: ItemStack | undefined): ItemStack | undefined => {
    const durability = item?.getComponent("minecraft:durability");
    if (!item || !durability || durability.damage === 0) return undefined;
    durability.damage = 0;
    return item;
  };
  try {
    if (!player.isValid) return;
    const container = containerOf(player);
    for (let slot = 0; container && slot < container.size; slot++) {
      const item = mended(container.getItem(slot));
      if (item) container.setItem(slot, item);
    }
    const equipment = player.getComponent(EntityComponentTypes.Equippable);
    for (const slot of ARMOR_SLOTS) {
      const item = mended(equipment?.getEquipment(slot));
      if (item) equipment?.setEquipment(slot, item);
    }
  } catch {
    // gone
  }
}

/** A player's hotbar emptied (the board's standings items go while they play). */
function emptyHands(player: Player | undefined): void {
  const container = containerOf(player);
  if (!container) return;
  for (let slot = 0; slot < 9; slot++) container.setItem(slot, undefined);
}

/** Everything a minigame handed a player taken back: the whole inventory, their armor and off hand, and its effects. */
function emptyAll(player: Player | undefined): void {
  const container = containerOf(player);
  if (!container || !player) return;
  try {
    container.clearAll();
    // And what's held on the cursor of an open inventory.
    player.getComponent(EntityComponentTypes.CursorInventory)?.clear();
    const equipment = player.getComponent(EntityComponentTypes.Equippable);
    for (const slot of [EquipmentSlot.Head, EquipmentSlot.Chest, EquipmentSlot.Legs, EquipmentSlot.Feet, EquipmentSlot.Offhand]) equipment?.setEquipment(slot, undefined);
    for (const effect of player.getEffects()) player.removeEffect(effect.typeId);
    // Size back to normal (the players pack's event; none without it).
    try {
      player.triggerEvent("blockparty:scale_100");
    } catch {
      // no such event
    }
    player.extinguishFire();
  } catch {
    // gone
  }
}

/** A player back to full health. */
function heal(player: Player | undefined): void {
  try {
    if (!player?.isValid) return;
    player.getComponent(EntityComponentTypes.Health)?.resetToMaxValue();
  } catch {
    // gone
  }
}

/** A player handed `item` into `slot`, or the first empty hotbar slot. */
function give(player: Player | undefined, item: ItemStack, slot?: number): void {
  const container = containerOf(player);
  if (!container) return;
  if (slot !== undefined) {
    container.setItem(slot, item);
    return;
  }
  for (let each = 0; each < 9; each++) {
    if (container.getItem(each) === undefined) {
      container.setItem(each, item);
      return;
    }
  }
  container.addItem(item);
}

function clearCamera(player: Player | undefined): void {
  try {
    if (player?.isValid) forgetCamera(player);
  } catch {
    // gone
  }
}
