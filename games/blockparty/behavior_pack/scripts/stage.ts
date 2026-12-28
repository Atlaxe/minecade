// Block Party's stage (pass 6, docs/plans/block-party.md "Shots"; block-party-ui.md "Cameras"): the
// NPCs on the board and the shots everyone watches together.
//   - The cast: one entity per part (Chris at the podium, a Chris beside each Star, the Referee at a
//     duel), on the vanilla mob's model with no AI (npcs.ts's roles), placed, turned and taken away
//     by the game. A Chris who "falls in" drops from above with slow falling, so every client moves
//     it smoothly (a teleport each tick jitters).
//   - The user's asks (2026-11-18): the Referee at every Versus space and the Villager at every Shop
//     space stand there all game (residents); a seat and the NPC it talks with turn to each other;
//     the Star floats over its space, fading away as it's bought (its transfer flies from it); when
//     the Star moves on, a balloon carries Chris over to it (entrances.ts plans the flight; he moves
//     by his speed each tick, as bots do, so it's smooth); the Wandering Trader walks in with his
//     llamas on leads; the Witch comes and goes in a puff of smoke, the Enderman by teleporting; the
//     rest an item brings just appear (the user).
//   - The shots, for everyone at once: a cut, or a pan (the camera eases there). A line's camera in
//     the user's file (Pan, Cut, Stay) picks how a conversation's shot comes in; each moment has its
//     own default.
//   - The pre-game: the intro (the map's intro shots, or high shots round the board), the starting
//     podium (the map's lineup, Chris's spot and camera, or Start's corners with Chris on the next
//     space), the turn order reveal (the camera moves to each player in turn), and the Star reveal
//     (the camera pans to each Star's space as its Chris drops in beside it).
//   - The end (pass 8): everyone back on the pre-game podium behind a fade to black, the Allay
//     flying in and over to each bonus Star's winner (the camera easing to the two of them), and
//     round the players still tied to land on the one it picks; then the final podium, best first
//     (the map's Final podium, or the pre-game one in place order), its camera easing slowly in, and
//     the winner's orbit.
// While a cutscene is skipped (dialogue.ts) the shots and waits are left out, but everyone and
// everything still ends up where it belongs.
// Every shot of a cutscene on the board looks the way its space says (the user, 2026-11-23: lay,
// stage-layout.ts cutsceneWay): the space's own camera, else the board camera's way while it never
// turns, unless the space is free. Tuned in game (/boardcam, /spacecam), the shot on screen is laid
// again the new way (restage). The podiums and the intro keep the map's own cameras.
// A line's Speaker (its actions, moves.ts) is the part of its character's role last brought into a
// scene, put there or turned to a seat (speaker()): of the Chrises on the board, the one at this Star.
import { EasingType, world, type Dimension, type Entity, type Vector3 } from "@minecraft/server";
import { describeError, log, type Scope } from "@minecade/minigame-core";
import { boardBox, floorOf, type Space, type Vec3 } from "./board.ts";
import type { Who } from "./bots.ts";
import type { Dialogue } from "./dialogue.ts";
import { modelIndex, type DieDef } from "./dice.ts";
import { descentPlan, flightPlan, residentRole, traderLlamaSpots, type Flight } from "./entrances.ts";
import { forkShot } from "./fork.ts";
import { moment } from "./lines.ts";
import { portalRing, type Moves } from "./moves.ts";
import { NPC_ANIMATION } from "./npcs.ts";
import { clearCamera, eventCue, playCue, setFree, sfx } from "./sounds.ts";
import {
  SEAT_SHOT_TURNS,
  clearOf,
  besideSpace,
  cutsceneWay,
  faceShot,
  finalPodium,
  flightShot,
  hoverBefore,
  introAround,
  lightningShot,
  markerShot,
  nearestSpace,
  podiumFromMarkup,
  podiumOnStart,
  seatShot,
  seatWayShot,
  spaceShot,
  twoShot,
  yawFrom,
  type Marker,
  type Podium,
  type Shot,
  type ShotWay,
} from "./stage-layout.ts";

/** The map's podium and intro markup (Block Party's config, map.points). */
export interface StageMarkup {
  lineup: Marker[];
  chris?: Marker;
  podiumCamera?: Marker;
  intro: Marker[];
  /** The final podium (pass 8): its spots, 1st to 4th, Chris's spot there, and its camera. */
  final?: Marker[];
  finalChris?: Marker;
  finalCamera?: Marker;
}

export interface StageDeps {
  scope: Scope;
  dimension: Dimension;
  dialogue: Dialogue;
  spaces(): readonly Space[];
  markup(): StageMarkup;
  /** A seat's body put at `at` facing `yaw`: a player teleported (they can't walk off), a bot made again there. */
  put(who: Who, at: Vec3, yaw: number): void;
  /** Everyone's screen fades to black over `fadeIn` seconds, stays black `hold`, and lifts over `fadeOut`. */
  fade?(fadeIn: number, hold: number, fadeOut: number): void;
  /** Everyone back on Start, as the board loop places them. */
  toStart(who: Who): void;
  /** A seat turns where it stands to look at `toward` (an NPC it's talking with). */
  face?(who: Who, toward: Vec3): void;
  /** A shot of the stage's takes the camera from the board's own (board-camera.ts), its field of view eased back over `seconds` (a pan's). */
  cameraTaken?(seconds: number): void;
  /** The stage is done with the camera: true when the board's own takes it back (else everyone gets their own view). */
  cameraBack?(): boolean;
  /** Whether a shot of the stage's still has the camera (the board's own hasn't taken it back since, as it does after a minigame). */
  shotUp?(): boolean;
  /** The space a shot is on lights up (space-markers.ts); undefined when the shot is on something else. */
  select?(space: Space | undefined): void;
  /** The characters' moves (moves.ts): what move() plays. */
  moves?: Moves;
  /** Spots off the spaces that must stay loaded too (Golem Gardens' golems: their spots and walks). */
  held?(): readonly Vec3[];
  /** The board camera's way while it never turns (its yaw), else undefined: a cutscene's shots look that way too (lay). */
  boardWay?(): number | undefined;
  /**
   * Whether the Shop's Villager and the Versus Referee stand by their spaces all game (the map's
   * npcsStay setting, 1 by default), or come in a puff of smoke when someone lands there (0).
   */
  residentsStay?(): boolean;
}

/** How a shot comes in. */
export type Move = "Pan" | "Cut" | "Stay";

/** How a cutscene's shot was laid (Stage.lay): at which space, by what, and the space lit while it's on. */
interface Relay {
  space: Space | undefined;
  lay: (way: ShotWay | undefined) => Shot;
  lit?: Space;
}

const BOARD_AREA = "minecade:blockparty_board";
/** A pan's ease, in seconds. */
const PAN = 1.4;
/** How close to what a shot looks at something may stand without being in its way, and what never is. */
const CLEAR_MARGIN = 1.5;
const NOT_IN_THE_WAY: ReadonlySet<string> = new Set(["minecraft:item", "minecraft:xp_orb", "minecraft:arrow", "minecraft:snowball", "minecraft:egg"]);

/** How long a shot laid again takes to get to its new place (the camera tuned: restage), in seconds. */
const RETUNE_EASE = 0.6;
/** How high a Chris falls in from, and how long the fall is given before the game goes on. */
const DROP = 9;
const DROP_TICKS = 70;
/** The intro: each shot held, then eased to the next over this many seconds. */
const INTRO_HOLD = 30;
const INTRO_EASE = 3;

/** The Star over a Star's space: how high over the floor (over a piece's head), its properties, and how long its fade takes before it goes. */
const STAR_OVER = 2.5;
/** How high over a space the die lying there floats. */
const PICKUP_OVER = 0.6;
/** The part that is it. */
const PICKUP = "pickup";
const TURNING = "blockparty:turning";
const FADED = "blockparty:faded";
const STAR_FADE_TICKS = 20;
/** Chris's balloon (chris.json): the property that shows it, the time it takes to pop out, and the events that make him fly (no gravity, no collisions) and land again. */
const BALLOON = "blockparty:balloon";
const BALLOON_POP_TICKS = 14;
/** How high over his spot a Chris starts as he comes down under his balloon at a Star's reveal. */
const BALLOON_DROP = 10;
const FLY_EVENT = "blockparty:fly";
const LAND_EVENT = "blockparty:land";
/** The camera on a flight: how often it moves on, how far to the side and how far up. */
const CAMERA_EVERY = 2;
const FOLLOW_AWAY = 9;
const FOLLOW_UP = 3;
/**
 * Who comes and goes their own way (the user, 2026-11-18): the Witch in a puff of smoke, like a
 * magician (the pack's particle), wherever she stands (2026-11-23: her NPC spot too); the Enderman by
 * teleporting (his blink's portal particles). Everyone else an item or a space brings just appears,
 * except the Shop's Villager and a Versus Referee coming to a space without its NPC spot, who come in
 * smoke too (visit's `entrance`, 2026-11-23). Then the ticks the effect hides them before they're there.
 */
type Entrance = "smoke" | "teleport";
const ENTRANCES: Readonly<Record<string, Entrance>> = { witch: "smoke", enderman: "teleport" };
const SMOKE_PARTICLE = "blockparty:smoke_puff";
const ENTRANCE_HIDES = 3;
/** The Trader's llamas. */
const LLAMAS = 2;
/** A fork's camera turning from one way to another, in seconds. */
const FORK_PAN = 0.8;
/** A llama's coat (trader_llama.json): creamy, white, brown or gray. */
const COAT = "blockparty:coat";
/** A Villager's looks (villager.json, npcs.ts): the biome it's dressed for, its profession and its level, each an index. */
const VILLAGER_BIOME = "blockparty:biome";
const VILLAGER_PROFESSION = "blockparty:profession";
const VILLAGER_LEVEL = "blockparty:level";
/** The end's fades to black (seconds): in, held while everyone is put on a podium, and out on its camera. */
const END_FADE = { in: 0.6, hold: 1.2, out: 0.8 };
/** The end's Chris and Allay. */
const END_CHRIS = "chris:podium";
const ALLAY = "allay:end";
/** How high over its spot the Allay starts as it flies in, and how high its hops between players go over the higher end. */
const ALLAY_DROP = 14;
const ALLAY_HOP = 1;

export class Stage {
  private readonly deps: StageDeps;
  private readonly cast = new Map<string, Entity>();
  /** The way each part that came in a visit came (and goes), by key, when it isn't at once. */
  private readonly ways = new Map<string, Entrance>();
  /** Each part's role, by key. */
  private readonly roles = new Map<string, string>();
  /** The part of each role last brought into a scene (put there, or turned to a seat), by role: it speaks that character's lines. */
  private readonly lastOf = new Map<string, string>();
  /** The podium this game uses (the map's, or the one on Start). */
  private podiumNow: Podium | undefined;
  /** The Referee at the duel now (his key), if any: one who came, or the one standing at the Versus space. */
  private refereeNow: string | undefined;
  /** The last shot put up (shot), until clear. */
  private current: Shot | undefined;
  /** How the cutscene shot up now was laid (lay), to lay it again when the camera is tuned: its space, and the space lit while it's on. */
  private relay: Relay | undefined;
  /** How each shot lay() put up was laid, so backTo can lay it again. */
  private readonly laid = new WeakMap<Shot, Relay>();
  /** A space shown for /spacecam (showSpace), and the shot that was on screen before it (hideSpace goes back to it). */
  private showing: { relay: Relay; before: Shot | undefined } | undefined;

  constructor(deps: StageDeps) {
    this.deps = deps;
    deps.scope.add(() => {
      for (const key of [...this.cast.keys()]) this.remove(key);
      const manager = world.tickingAreaManager;
      if (manager.hasTickingArea(BOARD_AREA)) manager.removeTickingArea(BOARD_AREA);
    });
  }

  /** Keeps the whole board loaded, so NPCs can be placed (and fall) anywhere on it, however far from the players. */
  async loadBoard(): Promise<void> {
    const spaces = this.deps.spaces();
    if (spaces.length === 0) return;
    const box = boardBox(spaces);
    const manager = world.tickingAreaManager;
    try {
      if (manager.hasTickingArea(BOARD_AREA)) manager.removeTickingArea(BOARD_AREA);
      const markup = this.deps.markup();
      const markers = [...markup.lineup, ...(markup.final ?? []), ...[markup.chris, markup.podiumCamera, markup.finalChris, markup.finalCamera].filter((marker): marker is Marker => marker !== undefined)].map((marker) => marker.at);
      markers.push(...(this.deps.held?.() ?? []));
      const xs = [box.min[0], box.max[0], ...markers.map((at) => at[0])];
      const zs = [box.min[2], box.max[2], ...markers.map((at) => at[2])];
      await manager.createTickingArea(BOARD_AREA, {
        dimension: this.deps.dimension,
        from: { x: Math.min(...xs) - 8, y: box.min[1] - 8, z: Math.min(...zs) - 8 },
        to: { x: Math.max(...xs) + 8, y: box.max[1] + 16, z: Math.max(...zs) + 8 },
      });
    } catch (error) {
      log.warn(`blockparty: keeping the board loaded failed: ${describeError(error)}`);
    }
    // Loaded: the NPCs who stand at their spaces all game take their places.
    this.residents();
  }

  // ---- Shots ----------------------------------------------------------------------------------

  /** Everyone's camera to `shot`: eased there (Pan), at once (Cut), or left as it is (Stay). Nothing while a cutscene is skipped. */
  shot(shot: Shot, move: Move = "Cut", ease = PAN): void {
    if (move === "Stay") return;
    this.relay = undefined;
    // A new shot: no space is in it unless the caller says so (spaceShotOf).
    this.deps.select?.(undefined);
    if (this.deps.dialogue.skipping) return;
    this.current = shot;
    this.deps.cameraTaken?.(move === "Pan" ? ease : 0);
    const location = vec(shot.location);
    const easeOptions = move === "Pan" ? { easeOptions: { easeTime: ease, easeType: EasingType.InOutSine } } : {};
    for (const player of world.getAllPlayers()) {
      try {
        if (shot.rotation) setFree(player, { location, rotation: { x: shot.rotation.pitch, y: shot.rotation.yaw }, ...easeOptions });
        else setFree(player, { location, facingLocation: vec(shot.facing ?? shot.location), ...easeOptions });
      } catch {
        // gone
      }
    }
    // After the cameras moved, so it plays where the camera now is.
    playCue(eventCue(move === "Pan" ? "camera.pan" : "camera.cut"));
  }

  /** The board's own camera again (board-camera.ts) while the board game is on, else everyone's own view. */
  clear(): void {
    this.deps.select?.(undefined);
    this.current = undefined;
    this.relay = undefined;
    if (this.deps.cameraBack?.()) return;
    for (const player of world.getAllPlayers()) {
      try {
        clearCamera(player);
      } catch {
        // gone
      }
    }
  }

  /** Everyone sees through their own eyes, even while the board's camera would take over (the end of the game). */
  ownEyes(): void {
    for (const player of world.getAllPlayers()) {
      try {
        clearCamera(player);
      } catch {
        // gone
      }
    }
  }

  /** Which way a cutscene's shots at `space` look (cutsceneWay; none: the board's): the space's own camera, else the board camera's way while it never turns. */
  wayAt(space: Space | undefined): ShotWay | undefined {
    return cutsceneWay(space?.camera, this.deps.boardWay?.());
  }

  /**
   * A cutscene's shot at `space` (none: one of the board's, as the golems' swap): laid by `lay` the
   * way shots there look (wayAt; undefined, its own side), and laid again whenever the camera is
   * tuned (restage). `lit`: the space lit up while it's on.
   */
  lay(space: Space | undefined, lay: (way: ShotWay | undefined) => Shot, move: Move = "Cut", ease = PAN, lit?: Space): void {
    if (move === "Stay") return;
    // Swung round what it looks at when a wall or a mob is in the way (the user, 2026-12-02).
    const shot = clearOf(lay(this.wayAt(space)), (one) => this.obstructed(one));
    this.shot(shot, move, ease);
    if (lit) this.deps.select?.(lit);
    if (this.deps.dialogue.skipping) return;
    this.relay = { space, lay, ...(lit ? { lit } : {}) };
    this.laid.set(shot, this.relay);
  }

  /** The camera was tuned (/boardcam, /spacecam): the cutscene's shot on screen now is laid again the new way, eased there. */
  restage(): void {
    const relay = this.relay;
    if (!relay || !this.shotNow) return;
    this.lay(relay.space, relay.lay, "Pan", RETUNE_EASE, relay.lit);
    // Still the space /spacecam shows, laid again.
    if (this.showing?.relay === relay && this.relay) this.showing = { ...this.showing, relay: this.relay };
  }

  /** The space the cutscene's shot on screen now is at (/spacecam tunes it), if one is up. */
  get shotSpace(): Space | undefined {
    return this.shotNow ? this.relay?.space : undefined;
  }

  /** A space's shot, lit, for /spacecam: the camera eases there until hideSpace (or the game moves it on). */
  showSpace(space: Space): void {
    // Shown over one shown before: back goes to what was on screen before either.
    const before = this.showing && this.showing.relay === this.relay && this.shotNow ? this.showing.before : this.shotNow;
    this.lay(space, (way) => spaceShot(space, this.deps.spaces(), way), "Pan", PAN, space);
    this.showing = this.relay ? { relay: this.relay, before } : undefined;
  }

  /** Back from showSpace to the shot that was on screen before it (laid again), or the board's camera. False when no shown space is on screen. */
  hideSpace(): boolean {
    const showing = this.showing;
    this.showing = undefined;
    if (!showing || showing.relay !== this.relay || !this.shotNow) return false;
    this.backTo(showing.before);
    return true;
  }

  /** The space a seat stands on, for the way a shot of them looks. */
  private spaceAt(at: Vec3): Space | undefined {
    return nearestSpace(this.deps.spaces(), at);
  }

  /** The stage's shot on screen now, if one is (none while the board's own camera, or everyone's own view, has it). */
  get shotNow(): Shot | undefined {
    return this.current && (this.deps.shotUp?.() ?? true) ? this.current : undefined;
  }

  /** Back to `shot` (shotNow, kept from before a hand-over) at once (laid again, when it was laid, so tuning since shows), or to the board's own camera with none. */
  backTo(shot: Shot | undefined): void {
    const relay = shot ? this.laid.get(shot) : undefined;
    if (relay) this.lay(relay.space, relay.lay, "Cut", PAN, relay.lit);
    else if (shot) this.shot(shot, "Cut");
    else this.clear();
  }

  /** Whether a cutscene is being skipped (dialogue.ts): what's left of it shouldn't play. */
  get skipping(): boolean {
    return this.deps.dialogue.skipping;
  }

  /** How a moment's shot comes in: its camera in the user's file, else `fallback`. */
  moveFor(id: string, fallback: Move): Move {
    const camera = moment(id).camera;
    return camera === "Pan" || camera === "Cut" || camera === "Stay" ? camera : fallback;
  }

  // ---- The cast -----------------------------------------------------------------------------

  /** A part on stage (`key`), as the role's entity, at `at` facing `yaw`: placed, or moved there. */
  put(key: string, role: string, at: Vec3, yaw: number): Entity | undefined {
    let entity = this.cast.get(key);
    try {
      if (!entity?.isValid) {
        entity = this.deps.dimension.spawnEntity(`blockparty:${role}`, vec(at));
        this.cast.set(key, entity);
      } else entity.teleport(vec(at));
      entity.setRotation({ x: 0, y: yaw });
      this.roles.set(key, role);
      this.lastOf.set(role, key);
      return entity;
    } catch (error) {
      log.warn(`blockparty: putting ${role} on stage failed: ${describeError(error)}`);
      return undefined;
    }
  }

  /** A part drops in from above, slowly (none of the fall while a cutscene is skipped). */
  async fallIn(key: string, role: string, at: Vec3, yaw: number): Promise<void> {
    this.remove(key);
    if (this.deps.dialogue.skipping) {
      this.put(key, role, at, yaw);
      return;
    }
    const entity = this.put(key, role, [at[0], at[1] + DROP, at[2]], yaw);
    try {
      entity?.addEffect("slow_falling", DROP_TICKS + 60, { amplifier: 0, showParticles: false });
    } catch {
      // no effects on it: it just falls
    }
    await this.deps.dialogue.wait(DROP_TICKS);
    // Wherever the fall ended, it stands where it should.
    if (entity?.isValid) this.put(key, role, at, yaw);
  }

  get(key: string): Entity | undefined {
    const entity = this.cast.get(key);
    return entity?.isValid ? entity : undefined;
  }

  /**
   * Who speaks for `role` (a line's Speaker, or a character an action names): the part of it last
   * brought into a scene while it's still on stage, else any part of it on stage.
   */
  speaker(role: string): Entity | undefined {
    const last = this.lastOf.get(role);
    const entity = last ? this.get(last) : undefined;
    if (entity) return entity;
    for (const [key, part] of this.cast) if (this.roles.get(key) === role && part.isValid) return part;
    return undefined;
  }

  /** A part on stage drops in again from above where it stands, facing the same way (a line's Fall in). */
  async fallAgain(entity: Entity): Promise<void> {
    const key = [...this.cast].find(([, part]) => part === entity)?.[0];
    const role = key ? this.roles.get(key) : undefined;
    if (!key || !role || !entity.isValid) return;
    const at = arr(entity.location);
    await this.fallIn(key, role, at, entity.getRotation().y);
  }

  remove(key: string): void {
    const entity = this.cast.get(key);
    this.cast.delete(key);
    this.roles.delete(key);
    this.ways.delete(key);
    try {
      if (entity?.isValid) entity.remove();
    } catch {
      // gone
    }
  }

  /** Turns a part to face `toward` (it's the one in the scene now: it speaks its role's lines). */
  face(key: string, toward: Vec3): void {
    const entity = this.get(key);
    if (!entity) return;
    const role = this.roles.get(key);
    if (role) this.lastOf.set(role, key);
    try {
      entity.setRotation({ x: 0, y: yawFrom(arr(entity.location), toward) });
    } catch {
      // gone
    }
  }

  /**
   * Where an NPC who comes to a space stands: the map's NPC spot for it (the user, 2026-11-23), else
   * a spot beside it with ground under it and room to stand (the first one, if none has).
   */
  besideSpace(space: Space): Vec3 {
    if (space.npc) return [...space.npc.at];
    const spots = besideSpace(space, this.deps.spaces());
    for (const spot of spots) if (this.standable(spot)) return spot;
    return spots[0];
  }

  private standable(at: Vec3): boolean {
    try {
      const feet = { x: Math.floor(at[0]), y: Math.floor(at[1]), z: Math.floor(at[2]) };
      const ground = this.deps.dimension.getBlock({ ...feet, y: feet.y - 1 });
      const here = this.deps.dimension.getBlock(feet);
      const head = this.deps.dimension.getBlock({ ...feet, y: feet.y + 1 });
      return ground !== undefined && !ground.isAir && !ground.isLiquid && here?.isAir === true && head?.isAir === true;
    } catch {
      return false;
    }
  }

  // ---- The pre-game -------------------------------------------------------------------------

  /** The intro: the map's intro shots (or high ones round the board), the camera easing from each to the next. */
  async intro(): Promise<void> {
    const marked = this.deps.markup().intro;
    const spaces = this.deps.spaces();
    const middle = spaces.length > 0 ? centerOf(spaces) : undefined;
    const shots = marked.length > 0 ? marked.map((marker) => markerShot(marker, middle)) : introAround(spaces);
    for (let i = 0; i < shots.length && !this.deps.dialogue.skipping; i++) {
      this.shot(shots[i], i === 0 ? "Cut" : "Pan", INTRO_EASE);
      await this.deps.dialogue.wait((i === 0 ? 0 : INTRO_EASE * 20) + INTRO_HOLD);
    }
  }

  /** The starting podium: everyone in the lineup facing Chris, Chris at his spot, the podium camera (a cut). */
  async podium(seats: readonly Who[]): Promise<void> {
    const podium = this.podiumFor(seats.length);
    this.podiumNow = podium;
    const middle = lineupMiddle(podium);
    this.put("chris:podium", "chris", podium.chris, yawFrom(podium.chris, middle));
    seats.forEach((who, i) => this.deps.put(who, podium.lineup[i] ?? podium.lineup[0], yawFrom(podium.lineup[i] ?? podium.lineup[0], podium.chris)));
    this.shot(podium.camera, "Cut");
    await this.deps.scope.wait(2);
  }

  /** The podium camera again (a cut): after a skipped cutscene, which leaves the shots out. */
  podiumShot(): void {
    if (this.podiumNow) this.shot(this.podiumNow.camera, "Cut");
  }

  /** Chris in the middle of the podium camera's view (its spot, turned to him): his starting coins go out to everyone. */
  chrisShot(): void {
    const podium = this.podiumNow;
    if (podium) this.shot({ location: podium.camera.location, facing: [podium.chris[0], podium.chris[1] + 1.5, podium.chris[2]] }, "Pan", 1.2);
  }

  /** The order roll: everyone turns from Chris to face the camera's way. */
  turnToCamera(seats: readonly Who[]): void {
    const podium = this.podiumNow;
    if (!podium) return;
    const yaw = yawFrom(podium.chris, podium.camera.location);
    seats.forEach((who, i) => this.deps.put(who, podium.lineup[i] ?? podium.lineup[0], yaw));
  }

  /** The order reveal: the camera moves to the seat's spot in the lineup (never a cut), and Chris looks at them. */
  async reveal(seat: number): Promise<void> {
    const podium = this.podiumNow;
    if (!podium) return;
    const at = podium.lineup[seat] ?? podium.lineup[0];
    this.face("chris:podium", at);
    const yaw = yawFrom(podium.chris, podium.camera.location);
    this.shot(faceShot(at, yaw), "Pan", 1.2);
    await this.deps.dialogue.wait(26);
  }

  /** The Star reveal for one Star: the camera pans to its space, and its Chris drops in beside it. */
  async starReveal(space: Space): Promise<void> {
    this.spaceShotOf(space, this.moveFor("pregame.star", "Pan"));
    await this.deps.dialogue.wait(Math.round(PAN * 20));
    await this.starChris(space, true);
  }

  /** Off the podium: its Chris goes, everyone back on Start, everyone's own camera. */
  toBoard(seats: readonly Who[]): void {
    this.remove("chris:podium");
    for (const who of seats) this.deps.toStart(who);
    this.podiumNow = undefined;
    this.clear();
  }

  // ---- On the board -------------------------------------------------------------------------

  /**
   * The NPCs who stand at their spaces all game: the Referee at every Versus space and the Villager
   * at every Shop space, at the space's NPC spot when the map placed one, else beside it, while the
   * map's npcsStay setting is on (the user, 2026-11-27: a setting for always there, or coming in
   * with particles when landed on). With it off nobody stands there: the NPC comes in a puff of
   * smoke when a player lands there (at its NPC spot when placed), and goes the same way, as the
   * Witch does. Any missing are put back; with the setting off, any standing are taken away.
   */
  residents(): void {
    const stay = this.residentsStay();
    for (const space of this.deps.spaces()) {
      if (stay) this.resident(space);
      else if (residentRole(space.type)) this.remove(residentKey(space));
    }
  }

  private residentsStay(): boolean {
    return this.deps.residentsStay?.() ?? true;
  }

  /** The key of the NPC who stands at `space` all game, put there if it's missing; undefined for a space with none (no resident role, or the map's npcsStay setting off). */
  resident(space: Space): string | undefined {
    const role = residentRole(space.type);
    if (!role || !this.residentsStay()) return undefined;
    const key = residentKey(space);
    if (!this.get(key)) {
      const at = this.besideSpace(space);
      const entity = this.put(key, role, at, restingYaw(space, at));
      // A Shop's Villager as the map dresses it (biome, profession, level).
      if (entity && role === "villager") this.dress(entity, space);
    }
    return key;
  }

  /**
   * A seat on a resident's space (the Shop's Villager, the Versus Referee): the two turn to each
   * other and their shot comes in (the moment `lineId`'s camera, else `fallback`). Their key, or
   * undefined for a space with no resident.
   */
  async atResident(who: Who, space: Space | undefined, lineId: string, fallback: Move = "Cut"): Promise<string | undefined> {
    const key = space ? this.resident(space) : undefined;
    const part = key ? this.get(key) : undefined;
    if (!key || !part || !who.body.isValid) return undefined;
    const them = arr(who.body.location);
    const at = arr(part.location);
    this.face(key, them);
    this.deps.face?.(who, at);
    this.lay(space, (way) => twoShot(them, at, sideOf(who), way), this.moveFor(lineId, fallback));
    await this.deps.dialogue.wait(10);
    return key;
  }

  /** A resident turns back to its space (or the way its NPC spot faces) when its scene is over. */
  backToSpace(key: string): void {
    const space = this.deps.spaces().find((one) => residentKey(one) === key);
    const entity = this.get(key);
    if (!space || !entity) return;
    if (space.npc?.yaw === undefined) return this.face(key, space.at);
    try {
      entity.setRotation({ x: 0, y: space.npc.yaw });
    } catch {
      // gone
    }
  }

  /**
   * The Chris who stands by the Star on `space`: placed (coming down under his balloon when `drop`,
   * the Star reveal's: the user, as every later Star's Chris flies in), facing the space, and the
   * Star over the space.
   */
  async starChris(space: Space, drop: boolean): Promise<void> {
    const at = this.besideSpace(space);
    const yaw = restingYaw(space, at);
    if (drop) await this.balloonIn(starKey(space), at, yaw);
    else this.put(starKey(space), "chris", at, yaw);
    this.starModel(space);
  }

  /**
   * A Chris comes straight down to `at` under his balloon from BALLOON_DROP blocks up (no gravity, so
   * it's smooth), and the balloon pops as he lands. Skipped, he's simply there.
   */
  private async balloonIn(key: string, at: Vec3, yaw: number): Promise<void> {
    this.remove(key);
    if (this.deps.dialogue.skipping) {
      this.put(key, "chris", at, yaw);
      return;
    }
    const chris = this.put(key, "chris", [at[0], at[1] + BALLOON_DROP, at[2]], yaw);
    if (!chris) return;
    try {
      chris.setProperty(BALLOON, true);
      chris.triggerEvent(FLY_EVENT);
    } catch {
      // gone
    }
    playCue(eventCue("npc.chris.balloon"));
    await this.flyAlong(chris, descentPlan(arr(chris.location), at), at, [at[0] - Math.sin((yaw * Math.PI) / 180), at[1], at[2] + Math.cos((yaw * Math.PI) / 180)], false);
    try {
      if (chris.isValid) chris.triggerEvent(LAND_EVENT);
    } catch {
      // gone
    }
    this.pop(chris, at);
  }

  /** A Chris's balloon goes with a pop over `spot`. */
  private pop(chris: Entity, spot: Vec3): void {
    try {
      if (chris.isValid) chris.setProperty(BALLOON, false);
    } catch {
      // gone
    }
    playCue(eventCue("npc.chris.balloon-pop"));
    try {
      this.deps.dimension.spawnParticle("minecraft:critical_hit_emitter", { x: spot[0], y: spot[1] + 2.4, z: spot[2] });
    } catch {
      // unloaded
    }
  }

  /**
   * The Star over a Star's space (the user, 2026-11-18): its model, turning and bobbing, popping in
   * as it's put there. Nothing if it's there already.
   */
  starModel(space: Space): void {
    const key = starModelKey(space);
    if (this.get(key)) return;
    const model = this.put(key, "star", [space.at[0], floorOf(space) + STAR_OVER, space.at[2]], 0);
    try {
      model?.setProperty(TURNING, true);
    } catch {
      // gone
    }
  }

  /** The die lying on `space`, spinning over it, for the next seat to come by. */
  putPickup(space: Space, die: DieDef): void {
    const model = this.put(PICKUP, "die", [space.at[0], floorOf(space) + PICKUP_OVER, space.at[2]], 0);
    try {
      model?.setProperty("blockparty:die", modelIndex(die) ?? 0);
    } catch {
      // gone
    }
  }

  /** The die lying on the board, if there is one. */
  pickup(): Entity | undefined {
    return this.get(PICKUP);
  }

  removePickup(): void {
    this.remove(PICKUP);
  }

  /**
   * The Star over `space` is bought: it fades away (its client eases it out) and goes a moment
   * later. It's handed back meanwhile, so the bought Star's transfer can fly from it.
   */
  starTaken(space: Space): Entity | undefined {
    const key = starModelKey(space);
    const model = this.get(key);
    if (!model) return undefined;
    try {
      model.setProperty(FADED, true);
    } catch {
      // gone
    }
    this.cast.delete(key);
    this.roles.delete(key);
    this.deps.scope.timeout(() => {
      try {
        if (model.isValid) model.remove();
      } catch {
        // gone
      }
    }, STAR_FADE_TICKS);
    return model;
  }

  /** The Star over `space`, if it's there (the bought Star's transfer flies from it). */
  starModelAt(space: Space): Entity | undefined {
    return this.get(starModelKey(space));
  }

  /** A seat at the Star: Chris and they turn to each other, and the shot of the two comes in (the offer's camera, a pan by default). */
  async starVisit(who: Who, space: Space): Promise<void> {
    if (!this.get(starKey(space))) await this.starChris(space, false);
    const chris = this.get(starKey(space));
    if (!chris || !who.body.isValid) return;
    const them = arr(who.body.location);
    this.face(starKey(space), them);
    this.deps.face?.(who, arr(chris.location));
    const at = arr(chris.location);
    this.lay(space, (way) => twoShot(them, at, sideOf(who), way), this.moveFor("star.chris.offer", "Pan"));
    await this.deps.scope.wait(Math.round(PAN * 20));
  }

  /**
   * The Star flies on (the user, 2026-11-18): a balloon pops out of Chris and carries him up, over to
   * `to` and down beside it, the camera following him; there the balloon goes and the Star appears
   * over the space. Skipped (or with no Chris to fly), he's simply there.
   */
  async starMoved(from: Space, to: Space): Promise<void> {
    // The Star over `from` has faded as it was bought; gone now if it hasn't.
    this.starTaken(from);
    const chris = this.get(starKey(from));
    if (!chris || this.deps.dialogue.skipping) {
      this.remove(starKey(from));
      await this.starChris(to, false);
      return;
    }
    // He's the Chris at `to` from now on.
    this.cast.delete(starKey(from));
    this.roles.delete(starKey(from));
    this.cast.set(starKey(to), chris);
    this.roles.set(starKey(to), "chris");
    this.lastOf.set("chris", starKey(to));
    const spot = this.besideSpace(to);
    await this.balloonFlight(chris, spot, to.at, this.wayAt(to));
    if (chris.isValid) this.put(starKey(to), "chris", spot, yawFrom(spot, to.at));
    this.starModel(to);
    await this.deps.dialogue.wait(10);
  }

  /** Chris under his balloon from where he stands to `spot`, turned to `facing` as he lands; the camera follows him, along `along` when the cutscene looks one way. */
  private async balloonFlight(chris: Entity, spot: Vec3, facing: Vec3, along: ShotWay | undefined): Promise<void> {
    const from = arr(chris.location);
    const flight = flightPlan(from, spot);
    // The way across, for the camera's side (the same all flight, so it never swings round).
    const across = Math.hypot(spot[0] - from[0], spot[2] - from[2]) || 1;
    const way: [number, number] = [(spot[0] - from[0]) / across, (spot[2] - from[2]) / across];
    const property = (name: string, value: boolean) => {
      try {
        if (chris.isValid) chris.setProperty(name, value);
      } catch {
        // gone
      }
    };
    property(BALLOON, true);
    playCue(eventCue("npc.chris.balloon"));
    this.follow(chris, way, along, true);
    await this.deps.dialogue.wait(BALLOON_POP_TICKS);
    try {
      chris.triggerEvent(FLY_EVENT);
    } catch {
      // gone
    }
    for (let tick = 0; tick < flight.ticks && chris.isValid && !this.deps.dialogue.skipping && !this.deps.scope.disposed; tick++) {
      // Each tick it goes the way to where the flight is next (fixing any drift), no gravity, no collisions.
      const at = chris.location;
      const next = flight.at(tick + 1);
      try {
        chris.clearVelocity();
        chris.applyImpulse({ x: next[0] - at.x, y: next[1] - at.y, z: next[2] - at.z });
        if (Math.hypot(next[0] - at.x, next[2] - at.z) > 0.05) chris.setRotation({ x: 0, y: yawFrom([at.x, at.y, at.z], next) });
      } catch {
        // gone this tick
      }
      if (tick % CAMERA_EVERY === 0) this.follow(chris, way, along, false);
      await this.deps.scope.wait(1);
    }
    try {
      if (chris.isValid) {
        chris.clearVelocity();
        chris.triggerEvent(LAND_EVENT);
        chris.teleport(vec(spot), { rotation: { x: 0, y: yawFrom(spot, facing) } });
      }
    } catch {
      // gone
    }
    // Down: the balloon goes with a pop.
    this.pop(chris, spot);
  }

  /**
   * The camera beside `body`, off to the side of `way`, looking at it (or, along `along`, that way of
   * it): eased there when `first`, then gliding along each tick or two.
   */
  private follow(body: Entity, way: [number, number], along: ShotWay | undefined, first: boolean): void {
    if (this.deps.dialogue.skipping || !body.isValid) return;
    const at = body.location;
    const shot: Shot = along
      ? flightShot([at.x, at.y, at.z], along)
      : { location: [at.x - way[1] * FOLLOW_AWAY - way[0] * 2, at.y + FOLLOW_UP, at.z + way[0] * FOLLOW_AWAY - way[1] * 2], facing: [at.x, at.y + 1.2, at.z] };
    if (first) {
      this.shot(shot, "Pan", 1);
      return;
    }
    const easeOptions = { easeTime: (CAMERA_EVERY + 1) / 20, easeType: EasingType.Linear };
    for (const player of world.getAllPlayers()) {
      try {
        if (shot.rotation) setFree(player, { location: vec(shot.location), rotation: { x: shot.rotation.pitch, y: shot.rotation.yaw }, easeOptions });
        else setFree(player, { location: vec(shot.location), facingLocation: vec(shot.facing ?? shot.location), easeOptions });
      } catch {
        // gone
      }
    }
  }

  /**
   * The Referee comes to a duel: at a Versus space the one who stands there (its NPC spot placed),
   * else one comes to the lander's space, the two turned to each other and in shot (a cut by
   * default). `smoke`: it comes in a puff of smoke (a Versus space without its spot, the user,
   * 2026-11-23); the Dueling Glove's just appears (the user, 2026-11-18).
   */
  async referee(who: Who, space: Space | undefined, smoke = false): Promise<void> {
    if (!space || !who.body.isValid) return;
    const resident = await this.atResident(who, space, "versus.announce");
    if (resident) {
      this.refereeNow = resident;
      return;
    }
    await this.visit("referee", "referee", who, space, "versus.announce", "Cut", smoke ? "smoke" : undefined);
    this.refereeNow = "referee";
  }

  /** The duel's Referee is done: one who came goes (the way it came), one who stands at the space turns back to it. */
  refereeGone(): void {
    const key = this.refereeNow;
    this.refereeNow = undefined;
    if (key === "referee") this.leave("referee");
    else if (key) this.backToSpace(key);
  }

  /**
   * An NPC comes to a seat on its space (pass 7: the Witch at Chance Time, the Warden, the Enderman,
   * the Iron Golem, the Villager an item brings): `role`'s entity beside the space, the two turned
   * to each other, in shot (the moment `lineId`'s camera, else `fallback`). The Witch appears in a
   * puff of smoke, the Enderman teleports in (ENTRANCES); `entrance` gives another its way in (the
   * Shop's Villager and a Versus Referee coming to a space without its NPC spot: smoke). Gone with
   * leave(key), the way it came (or remove(key) for no exit at all). A Villager wears the looks of
   * the Shop it comes to.
   */
  async visit(key: string, role: string, who: Who, space: Space | undefined, lineId: string, fallback: Move = "Cut", entrance?: Entrance): Promise<Entity | undefined> {
    if (!space || !who.body.isValid) return undefined;
    const at = this.besideSpace(space);
    const them = arr(who.body.location);
    const way = entrance ?? ENTRANCES[role];
    if (way) this.ways.set(key, way);
    else this.ways.delete(key);
    const shown = this.deps.dialogue.skipping ? undefined : way;
    this.lay(space, (along) => twoShot(them, at, sideOf(who), along), this.moveFor(lineId, fallback));
    if (shown) {
      // The shot first, then the smoke or the portal's sparks, and out of them the NPC.
      await this.deps.dialogue.wait(4);
      this.effect(at, role, "appear", shown);
      await this.deps.dialogue.wait(ENTRANCE_HIDES);
    }
    const entity = this.put(key, role, at, yawFrom(at, them));
    if (entity && role === "villager") this.dress(entity, space);
    this.deps.face?.(who, at);
    await this.deps.dialogue.wait(shown ? 16 : 10);
    return entity;
  }

  /** A part leaves the stage the way it came: the Witch in a puff of smoke, the Enderman teleporting away, anyone else at once. */
  leave(key: string): void {
    const part = this.get(key);
    const role = this.roles.get(key);
    const way = this.ways.get(key) ?? (role ? ENTRANCES[role] : undefined);
    if (part && role && way && !this.deps.scope.disposed) this.effect(arr(part.location), role, "vanish", way);
    this.remove(key);
  }

  /** A Villager in the looks of `space` (a Shop's biome, profession and level, when the map sets them). */
  private dress(entity: Entity, space: Space): void {
    if (!space.villager) return;
    try {
      entity.setProperty(VILLAGER_BIOME, space.villager.biome);
      entity.setProperty(VILLAGER_PROFESSION, space.villager.profession);
      entity.setProperty(VILLAGER_LEVEL, space.villager.level);
    } catch (error) {
      log.warn(`blockparty: dressing the Villager failed: ${describeError(error)}`);
    }
  }

  /** A role's way in or out where it stands (`way`, else its own), with its sound (event npc.<role>.appear or .vanish): a puff of smoke, or a teleport's portal sparks. */
  private effect(at: Vec3, role: string, how: "appear" | "vanish", way: Entrance | undefined = ENTRANCES[role]): void {
    playCue(eventCue(`npc.${role.replace("_", "-")}.${how}`));
    if (way === "teleport") {
      portalRing(this.deps.dimension, vec(at));
      return;
    }
    try {
      for (const up of [0.2, 0.9, 1.6]) this.deps.dimension.spawnParticle(SMOKE_PARTICLE, { x: at[0], y: at[1] + up, z: at[2] });
    } catch {
      // unloaded
    }
  }

  /**
   * The Wandering Trader comes to `space` with his llamas: when `shown`, the camera cuts to the space
   * and he poofs in beside it in a puff of smoke with the trader's own reappearing sound (the user,
   * 2026-11-27: no walk in), his llamas in their own puffs a moment after, standing behind him away
   * from the space on either side (never on his spot); else (or skipped) they're simply there.
   */
  async traderArrives(key: string, space: Space, shown: boolean): Promise<void> {
    this.traderGone(key);
    const spot = this.besideSpace(space);
    const yaw = yawFrom(spot, space.at);
    const llamaSpots = traderLlamaSpots(spot, space.at);
    if (!shown || this.deps.dialogue.skipping) {
      const trader = this.put(key, "wandering_trader", spot, yaw);
      this.llamas(key, trader, llamaSpots, yaw);
      return;
    }
    this.lay(space, (way) => spaceShot(space, this.deps.spaces(), way), "Cut", PAN, space);
    await this.deps.dialogue.wait(12);
    this.poof(spot, "wandering_trader");
    await this.deps.dialogue.wait(ENTRANCE_HIDES);
    const trader = this.put(key, "wandering_trader", spot, yaw);
    if (!trader) return;
    await this.deps.dialogue.wait(6);
    for (const at of llamaSpots) this.poof(at);
    await this.deps.dialogue.wait(ENTRANCE_HIDES);
    this.llamas(key, trader, llamaSpots, yaw);
    await this.deps.dialogue.wait(10);
  }

  /** A puff of smoke where something appears, with `role`'s appear cue (or, unmapped, the Wandering Trader's own reappearing sound). */
  private poof(at: Vec3, role?: string): void {
    if (role && !playCue(eventCue(`npc.${role.replace("_", "-")}.appear`))) playSoundAt(this.deps.dimension, at, "mob.wanderingtrader.reappeared");
    try {
      for (const up of [0.2, 0.9, 1.6]) this.deps.dimension.spawnParticle(SMOKE_PARTICLE, { x: at[0], y: at[1] + up, z: at[2] });
    } catch {
      // unloaded
    }
  }

  /**
   * The Trader drinks an invisibility potion and vanishes (the user, 2026-12-04): when `space` is given
   * the camera cuts to him first; he raises the potion (his drink_a_potion clip, held at the lips) with
   * the trader's own drinking sound, then goes in a puff of smoke as traderGone does. Skipped: just gone.
   */
  async traderDrinks(key: string, space?: Space): Promise<void> {
    const trader = this.get(key);
    if (!trader || this.deps.dialogue.skipping) {
      this.traderGone(key);
      return;
    }
    if (space) {
      this.lay(space, (way) => spaceShot(space, this.deps.spaces(), way), "Cut", PAN, space);
      await this.deps.dialogue.wait(12);
    }
    this.act(key, "animation.blockparty.wandering_trader.drink_a_potion");
    await this.deps.dialogue.wait(8);
    if (!playCue(eventCue("npc.wandering-trader.drink"))) playSoundAt(this.deps.dimension, arr(trader.location), "mob.wanderingtrader.drink_potion");
    await this.deps.dialogue.wait(36);
    this.traderGone(key);
    await this.deps.dialogue.wait(10);
  }

  /** The Trader goes in a puff of smoke as he came, his llamas first (so their leads don't drop as items), and any lead that did drop near him. */
  traderGone(key: string): void {
    const trader = this.get(key);
    const at = trader?.location;
    for (let i = 0; i < LLAMAS; i++) {
      const llama = this.get(llamaKey(key, i));
      if (llama && !this.deps.scope.disposed) this.poof(arr(llama.location));
      this.remove(llamaKey(key, i));
    }
    if (at && !this.deps.scope.disposed) {
      this.poof(arr(at));
      if (!playCue(eventCue("npc.wandering-trader.vanish"))) playSoundAt(this.deps.dimension, arr(at), "mob.wanderingtrader.disappeared");
    }
    this.remove(key);
    if (!at) return;
    try {
      for (const item of this.deps.dimension.getEntities({ type: "minecraft:item", location: at, maxDistance: 12 })) {
        if (item.getComponent("minecraft:item")?.itemStack.typeId === "minecraft:lead") item.remove();
      }
    } catch {
      // unloaded
    }
  }

  /** The Trader's llamas at `spots` (traderLlamaSpots), facing the way he does, each on a lead to him. */
  private llamas(key: string, trader: Entity | undefined, spots: readonly Vec3[], yaw: number): Entity[] {
    const out: Entity[] = [];
    for (let i = 0; i < LLAMAS; i++) {
      const at = spots[i];
      if (!at) break;
      const llama = this.put(llamaKey(key, i), "trader_llama", at, yaw);
      if (!llama) continue;
      try {
        llama.setProperty(COAT, Math.floor(Math.random() * 4));
      } catch {
        // gone
      }
      try {
        if (trader?.isValid) llama.getComponent("minecraft:leashable")?.leashTo(trader);
      } catch (error) {
        log.warn(`blockparty: a llama's lead failed: ${describeError(error)}`);
      }
      out.push(llama);
    }
    return out;
  }

  /** A part already on stage (the Trader by his space) and a seat come to talk: they turn to each other, the two in shot (a pan by default). */
  async meet(key: string, who: Who, lineId: string, fallback: Move = "Pan"): Promise<void> {
    const part = this.get(key);
    if (!part || !who.body.isValid) return;
    const them = arr(who.body.location);
    this.face(key, them);
    this.deps.face?.(who, arr(part.location));
    const move = this.moveFor(lineId, fallback);
    const at = arr(part.location);
    this.lay(this.spaceAt(them), (way) => twoShot(them, at, sideOf(who), way), move);
    if (move === "Pan") await this.deps.dialogue.wait(Math.round(PAN * 20));
  }

  /**
   * A fork's way picked (dialogue.ts fork): everyone's camera eases round to look down it from
   * behind the fork, and its first space lights up.
   */
  forkView(fork: Space, heading: [number, number], way: readonly Space[]): void {
    this.lay(fork, (along) => forkShot(fork, heading, way, along), "Pan", FORK_PAN, way[0]);
  }

  /** The camera to a space (a pan by default, or the moment `lineId`'s camera), given time to get there. */
  async toSpace(space: Space, lineId: string, fallback: Move = "Pan"): Promise<void> {
    const move = this.moveFor(lineId, fallback);
    this.spaceShotOf(space, move);
    if (move === "Pan") await this.deps.dialogue.wait(Math.round(PAN * 20));
  }

  /** The shot of a space (spaceShot), the space lit up while the shot stays on it (a Stay keeps the shot there is). */
  private spaceShotOf(space: Space, move: Move): void {
    this.lay(space, (way) => spaceShot(space, this.deps.spaces(), way), move, PAN, space);
  }

  /** Two seats in one shot (an Ender Pearl's swap, Coin Swap): a cut by default. */
  async twoSeats(a: Who, b: Who, lineId: string, fallback: Move = "Cut"): Promise<void> {
    if (!a.body.isValid || !b.body.isValid) return;
    const [at, other] = [arr(a.body.location), arr(b.body.location)];
    this.lay(this.spaceAt(at), (way) => twoShot(at, other, sideOf(a), way), this.moveFor(lineId, fallback));
    await this.deps.dialogue.wait(10);
  }

  /**
   * A cut to one seat alone (a hand-over's, handovers.ts): in front of them the way they face, or as
   * near that as has room for the camera, the whole of them in shot with their head's count. When the
   * cutscene looks one way (wayAt), the camera is that way of them and they turn to face it. Nothing
   * while a cutscene is skipped.
   */
  onSeat(who: Who): void {
    if (!who.body.isValid || this.deps.dialogue.skipping) return;
    try {
      const at = arr(who.body.location);
      const yaw = who.body.getRotation().y;
      this.lay(
        this.spaceAt(at),
        (way) => {
          if (!way) {
            const shots = SEAT_SHOT_TURNS.map((turn) => seatShot(at, yaw + turn));
            return shots.find((shot) => this.roomFor(shot.location)) ?? shots[0];
          }
          const shot = seatWayShot(at, way);
          if (who.body.isValid) this.deps.face?.(who, shot.location);
          return shot;
        },
        "Cut",
      );
    } catch {
      // gone
    }
  }

  /** Whether a shot is spoiled: its camera is in a solid block, or a mob or player stands between it and what it looks at (the last 1.5 blocks, where its subjects are, don't count). */
  private obstructed(shot: Shot): boolean {
    const target = shot.facing ?? shot.look;
    if (!target) return false;
    try {
      const { dimension } = this.deps;
      const [x, y, z] = shot.location;
      if (!this.roomFor(shot.location)) return true;
      const d: Vec3 = [target[0] - x, target[1] - y, target[2] - z];
      const length = Math.hypot(...d);
      if (length <= CLEAR_MARGIN) return false;
      const hits = dimension.getEntitiesFromRay({ x, y, z }, { x: d[0] / length, y: d[1] / length, z: d[2] / length }, { maxDistance: length - CLEAR_MARGIN });
      return hits.some((hit) => !NOT_IN_THE_WAY.has(hit.entity.typeId));
    } catch {
      return false;
    }
  }

  /** Whether a camera has room at `at`: nothing but air or liquid where it is. */
  private roomFor(at: Vec3): boolean {
    try {
      const block = this.deps.dimension.getBlock({ x: Math.floor(at[0]), y: Math.floor(at[1]), z: Math.floor(at[2]) });
      return block === undefined || block.isAir || block.isLiquid;
    } catch {
      return true;
    }
  }

  /**
   * A Lightning Strike on a seat: the camera looks up from beside them, a flash of light and the
   * thunder's crack. No real bolt (it would set the board alight).
   */
  lightning(who: Who): void {
    if (!who.body.isValid) return;
    const at = who.body.location;
    const where: Vec3 = [at.x, at.y, at.z];
    if (!this.deps.dialogue.skipping) this.lay(this.spaceAt(where), (way) => (way ? lightningShot(where, way) : { location: [at.x + 3, at.y + 1, at.z + 3], facing: [at.x, at.y + 6, at.z] }), "Cut");
    try {
      for (let y = 0; y <= 12; y += 0.5) this.deps.dimension.spawnParticle("minecraft:electric_spark_particle", { x: at.x, y: at.y + y, z: at.z });
      this.deps.dimension.spawnParticle("minecraft:huge_explosion_emitter", { x: at.x, y: at.y + 1, z: at.z });
      for (const player of world.getAllPlayers()) player.playSound(sfx("ambient.weather.lightning.impact"), { volume: 0.8 });
    } catch {
      // unloaded
    }
  }

  /**
   * A part does one of its character's moves (`character` and `action` as the dialogue tool names
   * them: moves.ts), as a line's action would: the Warden's Emerge shows him once he's under way,
   * his Dig away hides him once he's down. `toward`: who it's about.
   */
  move(key: string, character: string, action: string, toward?: Entity): void {
    const entity = this.get(key);
    if (entity) this.deps.moves?.npc(entity, character, action, toward);
  }

  /** A part plays a vanilla animation (the Warden's roar, the golem's hit), held when `hold`. */
  act(key: string, animation: string, hold = false): void {
    const entity = this.get(key);
    if (!entity) return;
    try {
      entity.playAnimation(animation, { controller: NPC_ANIMATION, stopExpression: hold ? "0" : "q.any_animation_finished", blendOutTime: 0.2 });
    } catch (error) {
      log.warn(`blockparty: ${key}'s ${animation} failed: ${describeError(error)}`);
    }
  }

  // ---- The end of the game (pass 8) ---------------------------------------------------------

  /**
   * A fade to black for everyone, `work` done once it's black (everyone put somewhere new), and the
   * black lifting; resolves as it starts to lift. While a cutscene is skipped there's no fade: the
   * work is just done.
   */
  private async blackout(work: () => void): Promise<void> {
    if (this.deps.dialogue.skipping || !this.deps.fade) {
      work();
      await this.deps.scope.wait(2);
      return;
    }
    this.deps.fade(END_FADE.in, END_FADE.hold, END_FADE.out);
    await this.deps.scope.wait(Math.ceil(END_FADE.in * 20) + 1);
    work();
    await this.deps.scope.wait(Math.ceil(END_FADE.hold * 20));
  }

  /**
   * Everyone back on the pre-game podium for the bonus Stars (the end's lineup), in turn order, facing
   * the podium camera, with Chris at his spot behind them: behind a fade to black, the podium camera
   * as it lifts.
   */
  async endLineup(seats: readonly Who[]): Promise<void> {
    const podium = this.podiumFor(seats.length);
    this.podiumNow = podium;
    await this.blackout(() => {
      this.put(END_CHRIS, "chris", podium.chris, yawFrom(podium.chris, lineupMiddle(podium)));
      seats.forEach((who, i) => {
        const at = podium.lineup[i] ?? podium.lineup[0];
        this.deps.put(who, at, yawFrom(at, podium.camera.location));
      });
      this.shot(podium.camera, "Cut");
    });
  }

  /** The podium camera of the end's lineup again (after a two-shot), eased back to. */
  lineupShot(move: Move = "Pan"): void {
    if (this.podiumNow) this.shot(this.podiumNow.camera, move);
  }

  /** Where the Allay waits on the end's lineup: between Chris and the players, over their heads. */
  private allayHome(): Vec3 | undefined {
    const podium = this.podiumNow;
    if (!podium) return undefined;
    const middle = lineupMiddle(podium);
    return [podium.chris[0] + (middle[0] - podium.chris[0]) * 0.45, Math.max(podium.chris[1], middle[1]) + 2.2, podium.chris[2] + (middle[2] - podium.chris[2]) * 0.45];
  }

  /** The Allay (its entity), while it's on stage. */
  allay(): Entity | undefined {
    return this.get(ALLAY);
  }

  /** The Allay flies down from high over the end's lineup to wait over it (simply there while skipped). */
  async allayArrives(): Promise<void> {
    const home = this.allayHome();
    const podium = this.podiumNow;
    if (!home || !podium) return;
    const facing = podium.camera.location;
    if (this.deps.dialogue.skipping) {
      this.put(ALLAY, "allay", home, yawFrom(home, facing));
      return;
    }
    const allay = this.put(ALLAY, "allay", [home[0], home[1] + ALLAY_DROP, home[2]], yawFrom(home, facing));
    if (allay) await this.flyTo(allay, home, facing, 0);
  }

  /**
   * The Allay flies over to `who` and hovers in front of their head, the two turning to each other.
   * `close`: the camera eases to the two of them as it flies (a bonus Star, the tie's pick), else it
   * stays on the lineup (circling the tied).
   */
  async allayTo(who: Who, close: boolean): Promise<void> {
    const allay = this.get(ALLAY);
    if (!allay || !who.body.isValid) return;
    const them = arr(who.body.location);
    const camera = this.podiumNow?.camera.location ?? arr(allay.location);
    const spot = hoverBefore(them, camera);
    this.deps.face?.(who, spot);
    if (this.deps.dialogue.skipping) {
      this.put(ALLAY, "allay", spot, yawFrom(spot, camera));
      return;
    }
    const flight = flightPlan(arr(allay.location), spot, ALLAY_HOP);
    if (close) this.shot(twoShot(them, spot, sideOf(who)), "Pan", Math.max(1, flight.ticks / 20));
    await this.flyTo(allay, spot, camera, ALLAY_HOP);
  }

  /** The Allay goes back to wait over the end's lineup, and the camera eases back to it. */
  async allayBack(): Promise<void> {
    const allay = this.get(ALLAY);
    const home = this.allayHome();
    if (!allay || !home) return;
    this.lineupShot();
    if (this.deps.dialogue.skipping) {
      this.put(ALLAY, "allay", home, allay.getRotation().y);
      return;
    }
    await this.flyTo(allay, home, this.podiumNow?.camera.location ?? home, ALLAY_HOP);
  }

  /**
   * An NPC with no gravity flies to `spot` (the balloon flight's way: up `cruise` over the higher
   * end, across and down, eased), turning the way it goes, and faces `facing` once there.
   */
  private async flyTo(entity: Entity, spot: Vec3, facing: Vec3, cruise: number): Promise<void> {
    await this.flyAlong(entity, flightPlan(arr(entity.location), spot, cruise), spot, facing, true);
  }

  /**
   * An NPC with no gravity along `flight` to `spot`, a tick at a time (its speed set toward where the
   * flight is next, so clients see it smooth), turning the way it goes when `turn`, and facing
   * `facing` once there.
   */
  private async flyAlong(entity: Entity, flight: Flight, spot: Vec3, facing: Vec3, turn: boolean): Promise<void> {
    for (let tick = 0; tick < flight.ticks && entity.isValid && !this.deps.dialogue.skipping && !this.deps.scope.disposed; tick++) {
      const at = entity.location;
      const next = flight.at(tick + 1);
      try {
        entity.clearVelocity();
        entity.applyImpulse({ x: next[0] - at.x, y: next[1] - at.y, z: next[2] - at.z });
      } catch {
        // No impulse for it: a teleport each tick instead.
        try {
          entity.teleport(vec(next));
        } catch {
          // gone
        }
      }
      try {
        if (turn && Math.hypot(next[0] - at.x, next[2] - at.z) > 0.05) entity.setRotation({ x: 0, y: yawFrom([at.x, at.y, at.z], next) });
      } catch {
        // gone
      }
      await this.deps.scope.wait(1);
    }
    try {
      if (entity.isValid) {
        entity.clearVelocity();
        entity.teleport(vec(spot), { rotation: { x: 0, y: yawFrom(spot, facing) } });
      }
    } catch {
      // gone
    }
  }

  /**
   * The final podium (the plan's "Final podium, 1st on top"): behind a fade to black, everyone on it
   * best first (`places`, groups tied for a place standing side by side in order), Chris at his
   * spot, the Allay gone. The camera cuts to the podium's shot as the black lifts, looks at the
   * players and never moves (the Allay's flights use it as the lineup's camera).
   */
  async finalPodium(places: readonly (readonly Who[])[]): Promise<void> {
    const order = places.flatMap((group) => group);
    const markup = this.deps.markup();
    const pregame = this.podiumFor(order.length);
    const podium = finalPodium(markup.final ?? [], markup.finalChris, markup.finalCamera, order.length, pregame);
    this.podiumNow = { lineup: podium.spots, chris: podium.chris, camera: podium.camera };
    const middle = podium.spots.length > 0 ? lineupMiddle(this.podiumNow) : podium.chris;
    await this.blackout(() => {
      this.remove(ALLAY);
      this.put(END_CHRIS, "chris", podium.chris, yawFrom(podium.chris, middle));
      order.forEach((who, i) => this.deps.put(who, podium.spots[i] ?? podium.spots[0], podium.yaws[i] ?? podium.yaws[0] ?? 0));
      this.shot(podium.camera, "Cut");
    });
  }

  /** The screen fades to black for good: the game is over, and everyone goes back to the lobby behind it. */
  fadeOut(seconds: number, hold: number): void {
    this.deps.fade?.(seconds, hold, 0.5);
  }


  private podiumFor(seats: number): Podium {
    const markup = this.deps.markup();
    const marked = podiumFromMarkup(markup.lineup, markup.chris, markup.podiumCamera, seats);
    if (marked) return marked;
    const spaces = this.deps.spaces();
    return podiumOnStart(spaces[0], spaces);
  }
}

/** The Chris beside the Star on a space. */
function starKey(space: Space): string {
  return `chris:star:${space.index}`;
}

/** The Star over a Star's space. */
function starModelKey(space: Space): string {
  return `star:${space.index}`;
}

/** The NPC who stands at a space all game (the Referee at Versus, the Villager at the Shop). */
function residentKey(space: Space): string {
  return `resident:${space.index}`;
}

/** One of the Trader's llamas. */
function llamaKey(trader: string, index: number): string {
  return `${trader}:llama:${index}`;
}

/** Which side a two-shot looks from: the same side for a seat each time, so the screen doesn't flip. */
function sideOf(who: Who): 1 | -1 {
  let hash = 0;
  for (const char of who.key) hash = (hash * 31 + char.charCodeAt(0)) | 0;
  return hash % 2 === 0 ? 1 : -1;
}

function lineupMiddle(podium: Podium): Vec3 {
  const n = podium.lineup.length || 1;
  return [podium.lineup.reduce((sum, at) => sum + at[0], 0) / n, podium.lineup[0]?.[1] ?? podium.chris[1], podium.lineup.reduce((sum, at) => sum + at[2], 0) / n];
}

function centerOf(spaces: readonly Space[]): Vec3 {
  const box = boardBox(spaces);
  return [(box.min[0] + box.max[0]) / 2, box.min[1], (box.min[2] + box.max[2]) / 2];
}

/** The way an NPC standing at `at` by `space` faces while nobody's talking to it: its NPC spot's facing, else the space. */
export function restingYaw(space: Space, at: Vec3): number {
  return space.npc?.yaw ?? yawFrom(at, space.at);
}

/** A vanilla sound where something happens, for everyone near (quietly when the chunk is gone). */
function playSoundAt(dimension: Dimension, at: Vec3, sound: string): void {
  try {
    dimension.playSound(sfx(sound), vec(at), { volume: 1 });
  } catch {
    // unloaded
  }
}

function vec(at: Vec3): Vector3 {
  return { x: at[0], y: at[1], z: at[2] };
}

function arr(at: Vector3): Vec3 {
  return [at.x, at.y, at.z];
}
