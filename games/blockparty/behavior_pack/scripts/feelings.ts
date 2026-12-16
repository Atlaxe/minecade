// How Block Party's bots feel about the others at the table, over one game (the user, 2026-12-15).
// Each bot has an empathy of 1 to 10, dealt at random the first time it's asked for. Toward each
// other seat it keeps an animosity and a generosity, 0 to 100, both 0 at the start. Being wronged
// (picked for a rival item or a duel, bet against, hit in a minigame) raises its animosity toward
// whoever did it and lowers its generosity; a kindness (bet on) does the opposite. Empathy sets how
// much: a low-empathy bot holds grudges fast and shrugs off kindness, a high-empathy bot is slow to
// anger and warms up fast. A bot's regard for someone is generosity less animosity (-100 to 100), and
// its picks (choose) and its minigame foes (common.ts, nearestOf) go by it. Wronging a seat a bot holds
// a grudge against warms it to whoever did it (sided), and after each round how each player is doing
// on the board and in its minigame moves them (standings): pity for those behind by empathy, envy of
// those ahead by the lack of it. Bots duel and fight players, never each other, while a player's there.

export const EMPATHY_LEVELS = 10;
/** What each wrong and kindness is worth, in points as a middling empathy feels it. */
export const WRONG = { rivalPick: 15, duelPick: 10, betAgainst: 3, hit: 1, arrow: 2 } as const;
export const KINDNESS = { betOn: 8 } as const;
/** Generosity a bot gains toward someone who wrongs a seat it holds a grudge against (at least SIDED_FROM animosity). */
const SIDED = 4;
const SIDED_FROM = 40;
/** Most a round's standings move a bot (all pity at empathy 10, all envy at empathy 1). */
const PITY = 6;
const ENVY = 6;
/** How much a bot's own pick (the leader, the richest: what it picked before feelings) counts for, in regard points. */
const USUAL_PICK = 25;

export interface Feeling {
  animosity: number;
  generosity: number;
}

const clamp = (value: number) => Math.max(0, Math.min(100, value));

export class Feelings {
  private readonly random: () => number;
  private readonly empathy = new Map<string, number>();
  private readonly toward = new Map<string, Map<string, Feeling>>();

  constructor(random: () => number) {
    this.random = random;
  }

  /** A bot's empathy, 1 to 10. */
  empathyOf(bot: string): number {
    let level = this.empathy.get(bot);
    if (level === undefined) this.empathy.set(bot, (level = 1 + Math.floor(this.random() * EMPATHY_LEVELS)));
    return level;
  }

  /** How `bot` feels toward `other` now. */
  feeling(bot: string, other: string): Feeling {
    let theirs = this.toward.get(bot);
    if (!theirs) this.toward.set(bot, (theirs = new Map()));
    let feeling = theirs.get(other);
    if (!feeling) theirs.set(other, (feeling = { animosity: 0, generosity: 0 }));
    return feeling;
  }

  /** `by` wronged `bot`, `amount` points as a middling (5.5) empathy feels it. */
  wronged(bot: string, by: string, amount: number): void {
    if (bot === by) return;
    const harsh = (EMPATHY_LEVELS + 1 - this.empathyOf(bot)) / 5.5;
    const feeling = this.feeling(bot, by);
    feeling.animosity = clamp(feeling.animosity + amount * harsh);
    feeling.generosity = clamp(feeling.generosity - (amount * harsh) / 2);
  }

  /** `by` was kind to `bot`, `amount` points as a middling empathy feels it. */
  helped(bot: string, by: string, amount: number): void {
    if (bot === by) return;
    const warm = this.empathyOf(bot) / 5.5;
    const feeling = this.feeling(bot, by);
    feeling.generosity = clamp(feeling.generosity + amount * warm);
    feeling.animosity = clamp(feeling.animosity - (amount * warm) / 2);
  }

  /**
   * `by` wronged `victim` (a negative item, a Coin Swap): each of `bots` with a grudge against the
   * victim warms a little to `by` (the enemy of its enemy).
   */
  sided(victim: string, by: string, bots: readonly string[]): void {
    for (const bot of bots) {
      if (bot === victim || bot === by || (this.toward.get(bot)?.get(victim)?.animosity ?? 0) < SIDED_FROM) continue;
      const feeling = this.feeling(bot, by);
      feeling.generosity = clamp(feeling.generosity + SIDED);
    }
  }

  /**
   * After a round, how each player is doing (`trail`: 0 the best, 1 the worst, by key): each of `bots`
   * pities those doing badly (more generosity) by its empathy, and envies those doing well (more
   * animosity) by its lack of it. A cold bot hardly cares about the losers; a warm one hardly envies.
   */
  standings(bots: readonly string[], trail: ReadonlyMap<string, number>): void {
    for (const bot of bots) {
      const warmth = (this.empathyOf(bot) - 1) / (EMPATHY_LEVELS - 1);
      for (const [other, behind] of trail) {
        if (other === bot) continue;
        const feeling = this.feeling(bot, other);
        feeling.generosity = clamp(feeling.generosity + PITY * behind * warmth);
        feeling.animosity = clamp(feeling.animosity + ENVY * (1 - behind) * (1 - warmth));
      }
    }
  }

  /** Generosity less animosity: above 0 it likes them, below it holds a grudge. */
  regard(bot: string, other: string): number {
    const feeling = this.toward.get(bot)?.get(other);
    return feeling ? feeling.generosity - feeling.animosity : 0;
  }

  /**
   * Which of `candidates` (keys) a bot picks to wrong: its usual pick (`usual`, an index) unless a
   * grudge against someone else, or a liking for the usual one, outweighs it.
   */
  choose(bot: string, candidates: readonly string[], usual: number): number {
    let best = usual;
    let bestScore = -Infinity;
    candidates.forEach((other, i) => {
      const score = -this.regard(bot, other) + (i === usual ? USUAL_PICK : 0);
      if (score > bestScore) {
        best = i;
        bestScore = score;
      }
    });
    return best;
  }
}
