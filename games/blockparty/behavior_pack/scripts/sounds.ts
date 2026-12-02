// Block Party's sound cues (docs/plans/block-party-ui.md, "Sounds"), from games/blockparty/sounds.json,
// which the user's dialogue editor writes (its Sounds view; install it, never edit it by hand): each
// cue is a list of sounds, one picked at random each time, with its volume, pitch and delay.
//   voice:<character>   a character's voice: one for every sentence they say in the dialogue box
//   line:<id>           a line's own sound, played as it starts in place of the voice
//   event:<id>          a game event (the dialogue box opening, its buttons, a vote, ...); the
//                       music.* ones are background music (playMusic below)
//   action:<owner>/<action>  a player's or an NPC's action (pass 10)
// Everyone hears every cue (the view is shared). A cue with no sounds is silent.
import { system, world } from "@minecraft/server";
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

/** Whether a cue has any sound. */
export function hasCue(key: string): boolean {
  return (CUES[key]?.length ?? 0) > 0;
}

/** One of a cue's sounds, at random; undefined when it has none. */
export function pickCue(key: string, random: () => number = Math.random): CuePlay | undefined {
  const plays = CUES[key];
  if (!plays || plays.length === 0) return undefined;
  return plays[Math.min(plays.length - 1, Math.floor(random() * plays.length))];
}

/** Plays one of a cue's sounds to everyone (each hears it where they are). False when the cue has none. */
export function playCue(key: string, random: () => number = Math.random): boolean {
  const play = pickCue(key, random);
  if (!play) return false;
  const sound = () => {
    for (const player of world.getAllPlayers()) {
      try {
        player.playSound(play.sound, { volume: play.volume, pitch: play.pitch });
      } catch {
        // gone, or a sound this client hasn't got
      }
    }
  };
  if (play.delay > 0) system.runTimeout(sound, Math.round(play.delay * 20));
  else sound();
  return true;
}

/** Rounds of a shuffled music cue that are queued at once. shortcut: the queue ends after this many rounds, when music runs longer than a game, queue again from a timer. */
const SHUFFLE_ROUNDS = 6;
/** The music cue playing now, so asking for it again doesn't restart it. */
let musicNow: string | undefined;

function shuffled<T>(list: readonly T[], random: () => number): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * Background music for a phase (`music.board`, ...), for everyone, replacing what plays, with the
 * cue's fade. One sound plays (looping if it says so); a "shuffle" cue plays all of its sounds in a
 * random order, again and again. The same music asked for twice keeps playing; a cue with no sounds
 * changes nothing.
 */
export function playMusic(id: string, random: () => number = Math.random): void {
  const key = eventCue(id);
  const plays = CUES[key];
  if (!plays || plays.length === 0 || musicNow === key) return;
  musicNow = key;
  try {
    const first = (play: CuePlay, loop: boolean) => ({ fade: play.fade ?? 2, loop, volume: play.volume });
    if (MODES[key] === "shuffle" && plays.length > 1) {
      const order = Array.from({ length: SHUFFLE_ROUNDS }, () => shuffled(plays, random)).flat();
      world.playMusic(order[0].sound, first(order[0], false));
      for (const play of order.slice(1)) world.queueMusic(play.sound, first(play, false));
    } else {
      const play = plays[Math.min(plays.length - 1, Math.floor(random() * plays.length))];
      world.playMusic(play.sound, first(play, play.loop !== false));
    }
  } catch {
    // a track this client hasn't got
  }
}

/** Ends the background music (the game is over). */
export function stopMusic(): void {
  musicNow = undefined;
  try {
    world.stopMusic();
  } catch {
    // nothing was playing
  }
}
