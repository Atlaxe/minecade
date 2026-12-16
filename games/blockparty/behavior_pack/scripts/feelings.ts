// How Block Party's bots feel about the others at the table, over one game (the user, 2026-12-15).
// Each bot has an empathy of 1 to 10, dealt at random the first time it's asked for. Toward each
// other seat it keeps an animosity and a generosity, 0 to 100, both 0 at the start. Being wronged
// (picked for a rival item or a duel, bet against, hit in a minigame) raises its animosity toward
// whoever did it and lowers its generosity; a kindness (bet on) does the opposite. Empathy sets how
// much: a low-empathy bot holds grudges fast and shrugs off kindness, a high-empathy bot is slow to
// anger and warms up fast. A bot's regard for someone is generosity less animosity (-100 to 100), and
// its picks (choose) and its minigame foes (common.ts, foeOf) go by it.

export const EMPATHY_LEVELS = 10;
/** What each wrong and kindness is worth, in points as a middling empathy feels it. */
export const WRONG = { rivalPick: 15, duelPick: 10, betAgainst: 3, hit: 1, arrow: 2 } as const;
export const KINDNESS = { betOn: 8 } as const;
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
