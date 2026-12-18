// Block Party's sound cues (docs/plans/block-party-ui.md, "Sounds"), from games/blockparty/sounds.json,
// which the user's dialogue editor writes (its Sounds view; install it, never edit it by hand): each
// cue is a list of sounds, one picked at random each time, with its volume, pitch and delay.
//   voice:<character>   a character's voice: one for every sentence they say in the dialogue box
//   line:<id>           a line's own sound, played as it starts in place of the voice
//   event:<id>          a game event (the dialogue box opening, its buttons, a vote, ...); the
//                       music.* ones are background music (playMusic below)
//   action:<owner>/<action>  a player's or an NPC's action (pass 10)
// Everyone hears every cue (the view is shared). A cue with no sounds is silent.
import { system, world, type Player, type Vector3 } from "@minecraft/server";
import soundMap from "../../sounds.json";

export interface CuePlay {
  sound: string;
  volume: number;
  pitch: number;
  /** Seconds before it plays. */
  delay: number;
  /** Music only: the fade between tracks, in seconds. */
  fade?: number;
  /** Music only: whether the track repeats. */
  loop?: boolean;
}

const MAP = soundMap as { cues?: Record<string, CuePlay[]>; modes?: Record<string, string> };
const CUES: Readonly<Record<string, readonly CuePlay[]>> = MAP.cues ?? {};
const MODES: Readonly<Record<string, string>> = MAP.modes ?? {};

export const voiceCue = (character: string) => `voice:${character}`;
export const lineCue = (id: string) => `line:${id}`;
export const eventCue = (id: string) => `event:${id}`;

/**
 * A vanilla sound's Block Party copy: the Environment slider at full base volume
 * (tools/blockparty/sfx-sounds.ts writes them). Music (record.*) keeps its own, the Jukebox slider.
 */
export const sfx = (sound: string) => (sound.startsWith("record.") || sound.startsWith("blockparty.") ? sound : `blockparty.sfx.${sound}`);

/** Cues with no sound of their own borrow another's until the user's sound map fills them. */
const BORROWS: Readonly<Record<string, string>> = {
  "event:minigame.wheel-tick": "event:menu.step",
  "event:minigame.wheel-land": "event:menu.select",
};
const cueOf = (key: string) => CUES[key] ?? CUES[BORROWS[key] ?? ""];

/** Whether a cue has any sound. */
export function hasCue(key: string): boolean {
  return (cueOf(key)?.length ?? 0) > 0;
}

// Where each player's free camera sits: sounds play there (SOUND_AT), since the client listens from
// its camera, not its body (the user, 2026-12-16: cues were heard only while the board camera was
// near their own piece). An earlier guess had it the other way, but those cues were also near silent
// for another reason (vanilla base volumes, sfx-sounds.ts). While the camera eases, a sound plays
// where it is along the way. With no free camera a sound plays at the player.
const SOUND_AT: "player" | "camera" = "camera";
const cameras = new Map<string, { at: Vector3; from?: Vector3; start: number; until: number }>();

/** `player.camera.setCamera("minecraft:free", options)`, remembering where the camera is for sounds. */
export function setFree<T extends { location?: Vector3; easeOptions?: { easeTime?: number } }>(player: Player | undefined, options: T): void {
  if (!player) return;
  const before = hearAt(player);
  (player.camera as unknown as { setCamera(preset: string, options: T): void }).setCamera("minecraft:free", options);
  if (!options.location) return;
  const ease = options.easeOptions?.easeTime ?? 0;
  cameras.set(player.id, {
    at: { x: options.location.x, y: options.location.y, z: options.location.z },
    from: ease > 0 ? before : undefined,
    start: system.currentTick,
    until: system.currentTick + Math.round(ease * 20),
  });
}

/** `player.camera.clear()`: sounds play at the player again. */
export function clearCamera(player: Player): void {
  cameras.delete(player.id);
  player.camera.clear();
}

function hearAt(player: Player): Vector3 | undefined {
  if (SOUND_AT === "player") return undefined;
  const camera = cameras.get(player.id);
  if (!camera) return undefined;
  if (!camera.from || system.currentTick >= camera.until) return camera.at;
  // shortcut: straight-line progress, not the ease's own curve; close enough for a sound.
  const t = (system.currentTick - camera.start) / (camera.until - camera.start);
  const { from, at } = camera;
  return { x: from.x + (at.x - from.x) * t, y: from.y + (at.y - from.y) * t, z: from.z + (at.z - from.z) * t };
}

/** Plays a sound that isn't one of the cues (the user's sound map) to everyone, at their cameras. */
export function playRaw(sound: string, volume = 1, pitch = 1): void {
  for (const player of world.getAllPlayers()) {
    try {
      player.playSound(sfx(sound), { volume, pitch, location: hearAt(player) });
    } catch {
      // gone
    }
  }
}

/**
 * Cue volumes are scaled up (never past 1): the music played at full strength and drowned the
 * ticks and results sounds (the user, 2026-12-15). shortcut: a guess at the cause, unheard; lower it if cues turn harsh.
 */
const SFX_BOOST = 2;

/** One of a cue's sounds, at random; undefined when it has none. */
export function pickCue(key: string, random: () => number = Math.random): CuePlay | undefined {
  const plays = cueOf(key);
  if (!plays || plays.length === 0) return undefined;
  return plays[Math.min(plays.length - 1, Math.floor(random() * plays.length))];
}

/** Plays one of a cue's sounds to everyone, each at their camera (or where they stand). False when the cue has none. */
export function playCue(key: string, random: () => number = Math.random, layers = 1): boolean {
  const play = pickCue(key, random);
  if (!play) return false;
  const sound = () => {
    for (const player of world.getAllPlayers()) {
      try {
        // Volume is capped at 1, so extra loudness is the same sound layered (dialogue voices, 2026-12-15).
        for (let i = 0; i < layers; i++) player.playSound(sfx(play.sound), { volume: Math.min(1, play.volume * SFX_BOOST), pitch: play.pitch, location: hearAt(player) });
      } catch {
        // gone, or a sound this client hasn't got
      }
    }
  };
  if (play.delay > 0) system.runTimeout(sound, Math.round(play.delay * 20));
  else sound();
  return true;
}

// Music plays as record sounds (record.*), which the client mixes in its Jukebox/Note Blocks volume, not
// its Music one (world.playMusic, which also did nothing for these). The game can't ask a sound's length,
// so each track's is listed here to start the next one. shortcut: lengths are approximate, a custom
// track not listed counts as DEFAULT_SECONDS; no fade (the old track is stopped, the next starts).
const DISC_SECONDS: Readonly<Record<string, number>> = {
  cat: 185, chirp: 185, far: 174, lava_chicken: 135, mall: 197, otherside: 195, stal: 150, wait: 238, ward: 251,
};
const DEFAULT_SECONDS = 180;
/**
 * A disc's Block Party copy (tools/blockparty/sfx-sounds.ts), heard at full volume 1000 blocks from where it
 * started: a playing sound can't follow the camera, and vanilla discs stop at 64 blocks whatever the volume,
 * so the board camera lost the music (2026-12-17).
 */
const track = (sound: string) => sound.replace(/^record\./, "blockparty.record.");
/** A disc's short-range copy, full within 3 blocks and silent past 26: music that fades in as a camera flies to it. */
const nearTrack = (sound: string) => sound.replace(/^record\./, "blockparty.record_near.");
/** Rounds of a shuffled music cue that are queued at once. */
const SHUFFLE_ROUNDS = 6;
/** The music cue playing now, so asking for it again doesn't restart it. */
let musicNow: string | undefined;
let musicToken = 0;
let heard: string | undefined;

function shuffled<T>(list: readonly T[], random: () => number): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * Background music for a phase (`music.board`, ...), for everyone, replacing what plays. One sound plays
 * (looping unless it says not to); a "shuffle" cue plays all of its sounds in a random order, again and
 * again. The same music asked for twice keeps playing; a cue with no sounds changes nothing. Given places,
 * it plays in its short-range copy at every one on the same tick, all in step, so a camera flying in hears
 * it fade in and a player anywhere near one hears the one song (the user, 2026-12-17).
 */
export function playMusic(id: string, random: () => number = Math.random, places?: readonly Vector3[]): void {
  const key = eventCue(id);
  const plays = CUES[key];
  if (!plays || plays.length === 0 || musicNow === key) return;
  stopMusic();
  musicNow = key;
  const token = musicToken;
  const queue = MODES[key] === "shuffle" && plays.length > 1
    ? Array.from({ length: SHUFFLE_ROUNDS }, () => shuffled(plays, random)).flat()
    : [plays[Math.min(plays.length - 1, Math.floor(random() * plays.length))]];
  const loopOne = queue.length === 1 && queue[0].loop !== false;
  let at = 0;
  const step = (): void => {
    if (token !== musicToken) return;
    const play = loopOne ? queue[0] : queue[at++];
    if (!play) return;
    heard = places ? nearTrack(play.sound) : track(play.sound);
    for (const player of world.getAllPlayers()) {
      for (const location of places ?? [hearAt(player)]) {
        try {
          player.playSound(heard, { volume: play.volume, pitch: play.pitch, location });
        } catch {
          // gone, or a track this client hasn't got
        }
      }
    }
    system.runTimeout(step, Math.round((DISC_SECONDS[play.sound.replace("record.", "")] ?? DEFAULT_SECONDS) * 20 / (play.pitch || 1)));
  };
  step();
}

/** Ends the background music (the game is over, or other music starts). */
export function stopMusic(): void {
  musicNow = undefined;
  musicToken++;
  if (!heard) return;
  try {
    world.getDimension("overworld").runCommand(`stopsound @a ${heard}`);
  } catch {
    // nothing was playing
  }
  heard = undefined;
}
