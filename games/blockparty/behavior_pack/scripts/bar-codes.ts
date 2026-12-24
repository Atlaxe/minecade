// The codes Block Party's own HUD reads from the action bar (pure, so tools/assets/blockparty-hud-ui.ts
// generates the pack's JSON UI from the same lists): formatting codes, which never render, after the
// core's HUD mark (hudLine's codes). The pack's ui/blockparty_hud.json shows a control for every
// code, each left out unless its code is in the line.
//   - The star field (stars.ts): the minigame announcement's stars rushing past over everything but
//     the dialogue box, at one of STAR_LEVELS strengths (STARS_CODE and the level's digit), stepped
//     up and down to fade, and its frame (STARS_FRAME_CODE and the frame in two hex digits), stepped
//     every tick like a gif.
//   - A player's own results screen (STANDINGS_CODE): the standings, shown to them alone after a
//     drop (ui/hud_screen.json's bp_standings).
//   - The minigame tutorial's per-player parts (the blockparty_tutorial component reads them): the
//     second side's objective and controls for a player on it (SIDE_TWO_CODE), and "Ready!" for a
//     player who has jumped (READY_CODE).
// The core's own action bar codes (minigame-core hud.ts) use §k with a, b, c, e, g, h, i, j, l, m,
// n, p, q, s, t and u, but its clock and count show only with their last places' (§k§a, §k§u).
// Block Party's own are §k with d, f, o, v, w, x, y, z and 2.
// The line is never empty, even with nothing to show (KEEP_UP): every Block Party screen rides the
// action bar's panel, which goes when the line does. The board sends no text of its own (the user
// took the round and totals line away, 2026-11-18); a minigame's status line still shows.
// The hotbar is vanilla's, shown only in minigames (the user's call); the board's controls are the
// board menu and the item panel (board-ui.ts), and nothing is in a player's hands on the board.

export const STARS_CODE = "§k§d";
/** Not §k§g, the core clock's first place (its digit checks would match the frame). */
export const STARS_FRAME_CODE = "§k§x";
export const STANDINGS_CODE = "§k§f";
/**
 * The player holds use toward a skip vote (dialogue.ts, holdStep): their dialogue box's skip strip
 * says "Skipping..." in place of everyone's words, its dots lit as far as the step's digit after it
 * (holdingCode; the user, 2026-11-18). The sidebar is everyone's, so this per-player difference rides
 * the action bar. It was §k§e, the core's "Capture the flag!" bubble (minigame-core hud.ts, FLAG_CODE),
 * which showed whenever a player held sneak to skip. The core's codes are §k with a, b, c, e, g, h,
 * i, j, l, m, n, p, q, s, t and u.
 */
export const HOLDING_CODE = "§k§v";
/** The minigame tutorial's second side is this player's (a 1v3's trio, a 2v2's Blue). */
export const SIDE_TWO_CODE = "§k§y";
/** This player has said they're ready for the minigame (a punch, since the user's evening look). */
export const READY_CODE = "§k§z";
/**
 * A minigame's clock top left (the user, 2026-11-27: the time left in every timed minigame shows top
 * left, never on the status line): CLOCK_CODE, then each place's code (minutes, seconds' tens,
 * seconds) with its digit after it, CLOCK_URGENT first in the last CLOCK_URGENT_SECONDS. Not the
 * core's clock codes (minigame-core hud.ts), which the core pack draws top right.
 */
export const CLOCK_CODE = "§k§o";
export const CLOCK_PLACES = ["§k§o§1", "§k§o§2", "§k§o§3"] as const;
export const CLOCK_URGENT = "§k§o§0";
export const CLOCK_URGENT_SECONDS = 10;
/** A code alone, so a line with nothing else in it is still marked and keeps the panel up. */
export const KEEP_UP = "§r";
/** On a line with no words of its own, so the core pack draws no empty action bar box for it (hud_screen.json, mc_actionbar_plain). */
export const NO_WORDS_CODE = "§k§w";
/**
 * First in a minigame's hint: its words show twice the size (hud_screen.json, bp_big_words; the user,
 * 2026-12-24: Quiz Floor's question). The §r ends the code's own §k, so the words after it read.
 */
export const BIG_WORDS = "§k§2§r";
export const STAR_LEVELS = 8;
/** The star field's frames, one a tick, round and round (written in two hex digits). */
export const STAR_FRAMES = 64;
export const HOTBAR_SIZE = 9;

/** A player holding use toward a skip vote, `step` of the way (0 to 3), or nothing when they aren't (undefined). */
export function holdingCode(step: number | undefined): string {
  return step === undefined ? "" : `${HOLDING_CODE}§${Math.max(0, Math.min(3, Math.floor(step)))}`;
}

/**
 * A minigame's clock, `secondsLeft` (rounded up; 9:59 at most): "§k§o§k§o§1§1§k§o§2§0§k§o§3§5" is
 * 1:05, CLOCK_URGENT after CLOCK_CODE in the last seconds. Nothing for undefined.
 */
export function clockCode(secondsLeft: number | undefined): string {
  if (secondsLeft === undefined) return "";
  const whole = Math.min(9 * 60 + 59, Math.max(0, Math.ceil(secondsLeft)));
  const digits = [Math.floor(whole / 60), Math.floor((whole % 60) / 10), whole % 10];
  return `${CLOCK_CODE}${whole <= CLOCK_URGENT_SECONDS ? CLOCK_URGENT : ""}${CLOCK_PLACES.map((place, index) => `${place}§${digits[index]}`).join("")}`;
}

const HEX = "0123456789abcdef";

/** The star field's frame code (0 to STAR_FRAMES - 1; others wrap round). */
export function frameCode(frame: number): string {
  const at = ((Math.round(frame) % STAR_FRAMES) + STAR_FRAMES) % STAR_FRAMES;
  return `${STARS_FRAME_CODE}§${HEX[at >> 4]}§${HEX[at & 15]}`;
}

/** The star field at `level` (1 to STAR_LEVELS), or nothing at 0, at `frame`. */
export function starsCode(level: number, frame = 0): string {
  if (level <= 0) return "";
  return `${STARS_CODE}§${Math.min(level, STAR_LEVELS)}${frameCode(frame)}`;
}
