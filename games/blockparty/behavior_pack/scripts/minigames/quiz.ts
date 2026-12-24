// Quiz Floor (FFA; docs/plans/block-party-minigames.md): a question shows above the hotbar and its 4
// answers float as big words in their pad's color 4 blocks over each of 4 colored pads (the user,
// 2026-12-17: no dialogue box, no icons). Each pad's
// color is its type in the editor (regions answers.red and so on), so the game's colors are the map's;
// an older map's four untyped pads go in that order. At most 5 questions. There is no lock in: when the
// time (8 seconds, a second shorter every question) is up, the pad under a player is their answer.
// A wrong answer, or no pad, is out and answers no more. The right pad lights up. Last ones in win; if
// everyone left would be wrong, nobody goes out that round. The questions are the user's,
// games/blockparty/minigames/quiz.json. Bots are right about 60% of the time and walk to a pad.
// The answer time shows top left.
import { TextPrimitive, world, type RGBA } from "@minecraft/server";
import file from "../../../minigames/quiz.json";
import { BIG_WORDS } from "../bar-codes.ts";
import { MARKUP, QUIZ_PADS } from "./arenas.ts";
import { BOT_WALK, blockId, blocksOf, botOdds, botStep, botWait, everyTick, onPlan, placesByOut, setBlock, shuffled, spotIn } from "./common.ts";
import { inOrder, middleOf, over, type Field, type MinigameDef, type Outcome, type Play, type WorldBox } from "./kit.ts";
import { sfx } from "../sounds.ts";

export const QUESTIONS: readonly { question: string; answers: string[]; right: number }[] = file.questions;
/** Each pad's color for its answer's words. */
const PAD_COLORS: Record<(typeof QUIZ_PADS)[number]["id"], RGBA> = {
  red: { red: 1, green: 0.33, blue: 0.33, alpha: 1 },
  blue: { red: 0.4, green: 0.6, blue: 1, alpha: 1 },
  yellow: { red: 1, green: 1, blue: 0.33, alpha: 1 },
  green: { red: 0.33, green: 1, blue: 0.33, alpha: 1 },
};
/** How far over its pad an answer floats, and its size (a name tag's is 1 and can't change; the user, 2026-12-24: bigger). */
const LABEL_HEIGHT = 4;
const LABEL_SCALE = 3;
/** The most letters a line of the question has, so its big words fit any screen. */
const QUESTION_LINE = 26;

/** A question in lines of at most QUESTION_LINE letters (a longer word has its own). */
export function wrapped(text: string): string {
  const lines: string[] = [];
  for (const word of text.split(" ")) {
    const last = lines.at(-1);
    if (last !== undefined && last.length + 1 + word.length <= QUESTION_LINE) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  return lines.join("\n");
}

/** The 4 pads in answer order: each color's own typed box, else an older map's untyped pads in order. */
function padsOf(field: Field): WorldBox[] | undefined {
  const typed = QUIZ_PADS.map((pad) => field.regions(`${MARKUP.answers}.${pad.id}`)[0]);
  if (typed.every((box) => box !== undefined)) return typed as WorldBox[];
  const plain = field.regions(MARKUP.answers);
  return plain.length >= 4 ? plain.slice(0, 4) : undefined;
}
/** Ticks the right pad stays lit. */
const REVEAL = 50;
/** Most questions, and the shortest answer time, in seconds. */
const MOST_QUESTIONS = 5;
const SHORTEST = 3;

export const QUIZ: MinigameDef = {
  id: "quiz",
  name: "Quiz Floor",
  kind: "ffa",
  rules: "Stand on the pad of the right answer when time is up. A wrong answer is out.",
  tutorial: [
    {
      objective: "A question comes with 4 answers, one floating over each colored pad. When time is up, the pad you stand on is your answer. Wrong is out.",
    },
  ],
  ...onPlan("quiz"),
  problem(field) {
    return padsOf(field) ? undefined : "its arena map needs an Answer pad of each color";
  },
  spawns(field, sides) {
    return inOrder(field.spawns, sides);
  },
  async play(play: Play): Promise<Outcome> {
    const { field, scope, dimension } = play;
    const pads = padsOf(field) ?? [];
    const everyone = play.sides.flat();
    const firstTime = play.setting("answerTime");
    const count = Math.min(play.setting("questions"), MOST_QUESTIONS, QUESTIONS.length);
    const outAt = new Map<string, number>();
    const padOf = (who: (typeof everyone)[number]) => {
      const body = play.bodyOf(who);
      return body ? pads.findIndex((pad) => over(pad, body.location, 1, 3)) : -1;
    };
    const shown = new Set<TextPrimitive>();
    const hide = (label: TextPrimitive) => {
      if (shown.delete(label)) label.remove();
    };
    // Ended early (/minigame win), the words still go.
    scope.add(() => [...shown].forEach(hide));
    let round = 0;
    for (const q of shuffled(QUESTIONS, play.random).slice(0, count)) {
      if (scope.disposed || (everyone.length > 1 && play.inPlay().length <= 1)) break;
      round++;
      play.rounds(round, count);
      const answerTime = Math.max(SHORTEST, firstTime - (round - 1)) * 20;
      for (const who of play.inPlay()) who.player?.playSound(sfx("note.pling"), { volume: 0.7 });
      // No dialogue box (the user, 2026-12-17): the question above each player's hotbar, each answer in its pad's color over its middle, no icons.
      for (const who of everyone) play.hint(who, `${BIG_WORDS}${wrapped(q.question)}`, answerTime + 10);
      const labels = pads.map((pad, i) => {
        const label = new TextPrimitive({ ...middleOf(pad), y: pad.min.y + 1 + LABEL_HEIGHT }, q.answers[i]);
        label.color = PAD_COLORS[QUIZ_PADS[i].id];
        label.scale = LABEL_SCALE;
        world.primitiveShapesManager.addText(label, dimension);
        shown.add(label);
        return label;
      });
      const botPlan = new Map(play.inPlay().filter((who) => !who.player).map((who) => [who.key, play.random() < botOdds(play, 0.6) ? q.right : Math.floor(play.random() * 4)]));
      const botSpot = new Map([...botPlan].map(([key, pad]) => [key, spotIn(pads[pad], play.random, 1)]));
      const start = botWait(play, 40 + Math.floor(play.random() * 40));
      await everyTick(play, answerTime, (tick) => {
        if (tick >= start) {
          for (const who of play.inPlay()) {
            const spot = botSpot.get(who.key);
            if (!who.player && spot) botStep(play, who, spot, BOT_WALK, 0.6);
          }
        }
        if (tick % 5 === 0) play.clock(answerTime - tick);
      });
      play.clock(undefined);
      // Whatever is under a player is their answer. Everyone wrong at once stays in.
      const right = play.inPlay().filter((who) => padOf(who) === q.right);
      const wrong = play.inPlay().filter((who) => padOf(who) !== q.right);
      for (const who of right) who.player?.playSound(sfx("random.orb"), { volume: 1 });
      if (right.length > 0) {
        for (const who of wrong) {
          who.player?.playSound(sfx("note.bass"), { volume: 1 });
          outAt.set(who.key, round);
          play.out(who);
        }
      }
      // The right pad lights up.
      const lit = pads[q.right];
      const floor = blocksOf({ min: lit.min, max: { ...lit.max, y: lit.min.y } });
      const before = floor.map((at) => blockId(dimension, at));
      for (const at of floor) setBlock(dimension, at, "minecraft:sea_lantern");
      // Only the right answer's label stays up while its pad is lit.
      labels.forEach((label, i) => i !== q.right && hide(label));
      await scope.wait(REVEAL);
      for (const label of labels) hide(label);
      floor.forEach((at, i) => setBlock(dimension, at, before[i] || "minecraft:white_concrete"));
    }
    return { places: placesByOut(everyone.map((who) => who.key), outAt) };
  },
};
