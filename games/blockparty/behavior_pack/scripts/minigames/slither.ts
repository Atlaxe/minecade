// Slither (FFA, and 2v2 by its teams; docs/plans/block-party-minigames.md): everyone starts on a
// small patch of their own color and grows it by walking: the floor block under you takes your color
// when it's unpainted and next to (side by side, not corner to corner) a block already yours. Nobody
// paints over anyone else. Most blocks at time wins; it ends early when nobody can grow. The time left
// shows top left, and each player sees their own color's count top right (a team's, in a 2v2).
// Bots play it like a snake game: a block at a time, each step onto unpainted floor from their own
// color (never back over their own, which grows nothing), choosing the way by the open floor it leads
// to, so they keep clear of walls, others' colors and dead ends; a Medium bot also weighs the floor it
// can reach before anyone else, a Hard bot mostly that, so it cuts the others off; an Easy bot often
// just picks a way. With no unpainted floor next to it, a bot walks the shortest way to the nearest
// edge of its color that can still grow.
import type { Vector3 } from "@minecraft/server";
import { MARKUP } from "./arenas.ts";
import { BOT_WALK, botSlip, botStep, everyTick, onPlan, placesBy, setBlock, winnerBy } from "./common.ts";
import { inOrder, type MinigameDef, type Outcome, type Play } from "./kit.ts";
import { sfx } from "../sounds.ts";

const STEPS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;
/** How much a bot weighs the floor it can reach first (cutting the others off) against the open floor a way leads to, by its level. */
const CUT_OFF = { easy: 0, medium: 0.5, hard: 2 } as const;

const COLORS = [
  { block: "minecraft:red_concrete", name: "§cRed" },
  { block: "minecraft:blue_concrete", name: "§9Blue" },
  { block: "minecraft:lime_concrete", name: "§aGreen" },
  { block: "minecraft:yellow_concrete", name: "§eYellow" },
] as const;
const WHITE = "minecraft:white_concrete";

export const SLITHER: MinigameDef = {
  id: "slither",
  name: "Slither",
  kind: "ffa",
  rules: "Grow your color by walking from its edge. Nobody paints over anyone. Most floor wins.",
  tutorial: [
    {
      objective: "Walk to grow your color: a block takes it when it's next to one already yours. Nobody paints over anyone, so cut the others off. Most floor wins.",
      controls: [
        { input: "move", what: "Grow your color from its edge" },
        { input: "sprint", what: "Run" },
      ],
    },
  ],
  ...onPlan("slither"),
  problem(field) {
    return field.regions(MARKUP.floor)[0] ? undefined : "its arena map has no Floor box";
  },
  spawns(field, sides) {
    return inOrder(field.spawns, sides);
  },
  async play(play: Play): Promise<Outcome> {
    const { field, dimension, sides } = play;
    const floor = field.regions(MARKUP.floor)[0];
    const x0 = floor.min.x;
    const z0 = floor.min.z;
    const y = floor.min.y;
    const width = floor.max.x - x0 + 1;
    const depth = floor.max.z - z0 + 1;
    const total = play.setting("playTime") * 20;
    const patch = play.setting("startPatch");
    /** Each block's side (x * depth + z), -1 unpainted. */
    const owner = new Int8Array(width * depth).fill(-1);
    const counts = sides.map(() => 0);
    const sideOf = new Map(sides.flatMap((side, index) => side.map((who) => [who.key, index] as const)));
    const paint = (fx: number, fz: number, side: number) => {
      owner[fx * depth + fz] = side;
      counts[side]++;
      setBlock(dimension, { x: x0 + fx, y, z: z0 + fz }, COLORS[side % COLORS.length].block);
    };
    // The floor white, then each player's starting patch around where they stand.
    for (let fx = 0; fx < width; fx++) for (let fz = 0; fz < depth; fz++) setBlock(dimension, { x: x0 + fx, y, z: z0 + fz }, WHITE);
    sides.forEach((side, index) =>
      side.forEach((who) => {
        const body = play.bodyOf(who);
        if (!body) return;
        const cx = Math.floor(body.location.x) - x0;
        const cz = Math.floor(body.location.z) - z0;
        for (let dx = 0; dx < patch; dx++) {
          for (let dz = 0; dz < patch; dz++) {
            const fx = cx + dx - Math.floor(patch / 2);
            const fz = cz + dz - Math.floor(patch / 2);
            if (fx >= 0 && fz >= 0 && fx < width && fz < depth && owner[fx * depth + fz] < 0) paint(fx, fz, index);
          }
        }
      }),
    );
    const next = (fx: number, fz: number, side: number) =>
      [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ].some(([dx, dz]) => {
        const nx = fx + dx;
        const nz = fz + dz;
        return nx >= 0 && nz >= 0 && nx < width && nz < depth && owner[nx * depth + nz] === side;
      });
    const canGrow = () => {
      for (let fx = 0; fx < width; fx++) for (let fz = 0; fz < depth; fz++) if (owner[fx * depth + fz] < 0 && sides.some((_, side) => next(fx, fz, side))) return true;
      return false;
    };
    const cellOf = (at: Vector3): number | undefined => {
      const fx = Math.floor(at.x) - x0;
      const fz = Math.floor(at.z) - z0;
      return fx >= 0 && fz >= 0 && fx < width && fz < depth ? fx * depth + fz : undefined;
    };
    const neighbors = (cell: number) =>
      STEPS.flatMap(([dx, dz]) => {
        const nx = Math.floor(cell / depth) + dx;
        const nz = (cell % depth) + dz;
        return nx >= 0 && nz >= 0 && nx < width && nz < depth ? [nx * depth + nz] : [];
      });
    /** Steps from `from` (cells) to every cell, through unpainted floor only, or every floor with `any`; -1 out of reach. */
    const distances = (from: readonly number[], any = false): Int16Array => {
      const far = new Int16Array(width * depth).fill(-1);
      const queue = [...from];
      for (const cell of from) far[cell] = 0;
      for (let head = 0; head < queue.length; head++) {
        const cell = queue[head];
        for (const near of neighbors(cell)) {
          if (far[near] >= 0 || (!any && owner[near] >= 0)) continue;
          far[near] = far[cell] + 1;
          queue.push(near);
        }
      }
      return far;
    };
    /** Each bot's next block to step onto, and the way there when it's walking back to its color's edge. */
    const plans = new Map<string, number[]>();
    const cutOff = CUT_OFF[play.skill.level];
    /** A bot's next steps: onto the best unpainted block beside it, when it's standing on its color; else the shortest way to its color's nearest edge that can grow. */
    const planFor = (side: number, here: number): number[] => {
      const ways = owner[here] === side ? neighbors(here).filter((cell) => owner[cell] < 0) : [];
      if (ways.length > 0) {
        if (ways.length === 1 || play.random() < botSlip(play, 0.08)) return [ways[Math.floor(play.random() * ways.length)]];
        // Where the others could get to first: from where they stand, through unpainted floor.
        const others = play.inPlay().flatMap((one) => {
          const body = play.bodyOf(one);
          const cell = body && sideOf.get(one.key) !== side ? cellOf(body.location) : undefined;
          return cell === undefined ? [] : [cell];
        });
        const theirs = cutOff > 0 && others.length > 0 ? distances(others, true) : undefined;
        let best: { cell: number; score: number } | undefined;
        for (const cell of ways) {
          const mine = distances([cell]);
          let open = 0;
          let first = 0;
          for (let i = 0; i < mine.length; i++) {
            if (mine[i] < 0) continue;
            open++;
            if (theirs && (theirs[i] < 0 || mine[i] < theirs[i])) first++;
          }
          const score = Math.min(open, 120) + first * cutOff + play.random() * 3;
          if (!best || score > best.score) best = { cell, score };
        }
        return best ? [best.cell] : [];
      }
      // Walking back: the nearest unpainted block next to its color, by the shortest way over any floor.
      const far = distances([here], true);
      let goal = -1;
      for (let cell = 0; cell < owner.length; cell++) {
        if (owner[cell] >= 0 || !next(Math.floor(cell / depth), cell % depth, side) || far[cell] < 0) continue;
        if (goal < 0 || far[cell] < far[goal]) goal = cell;
      }
      if (goal < 0) return [];
      const way: number[] = [];
      for (let cell = goal; cell !== here; ) {
        way.unshift(cell);
        cell = neighbors(cell).find((near) => far[near] === far[cell] - 1) ?? here;
      }
      return way;
    };
    play.notice(sides.map((side, index) => `${COLORS[index % COLORS.length].name}§r ${side.map((who) => who.name).join(" and ")}`).join("   "));
    const shown = sides.map(() => -1);
    const lastSound = new Map<string, number>();
    for (const who of sides.flat()) who.player?.playSound(sfx("note.pling"), { volume: 0.7, pitch: 1.2 });
    await everyTick(play, total, (tick) => {
      for (const who of play.inPlay()) {
        const body = play.bodyOf(who);
        const side = sideOf.get(who.key);
        if (!body || side === undefined) continue;
        const here = cellOf(body.location);
        if (here !== undefined && Math.abs(body.location.y - (y + 1)) < 1.2 && owner[here] < 0 && next(Math.floor(here / depth), here % depth, side)) {
          paint(Math.floor(here / depth), here % depth, side);
          if (who.player && tick - (lastSound.get(who.key) ?? -99) >= 10) {
            lastSound.set(who.key, tick);
            who.player.playSound(sfx("dig.cloth"), { volume: 0.5, pitch: 1 + side * 0.1 });
          }
        }
        if (who.player || here === undefined) continue;
        // A bot: on to its next block; a new plan once it's there, or when someone painted the one it was after.
        let plan = plans.get(who.key) ?? [];
        while (plan[0] === here) plan.shift();
        const stale = plan.length === 0 || (plan.length === 1 && owner[plan[0]] >= 0);
        if (stale) plans.set(who.key, (plan = planFor(side, here)));
        const step = plan[0];
        if (step === undefined) continue;
        botStep(play, who, { x: x0 + Math.floor(step / depth) + 0.5, y: y + 1, z: z0 + (step % depth) + 0.5 }, BOT_WALK, 0.3);
      }
      if (tick % 5 === 0) {
        play.clock(total - tick);
        sides.forEach((side, index) => {
          if (shown[index] === counts[index]) return;
          shown[index] = counts[index];
          for (const who of side) play.score(who, `${COLORS[index % COLORS.length].name}§r ${counts[index]}`);
        });
      }
      return tick % 20 === 0 && tick > 0 && !canGrow();
    });
    if (sides.every((side) => side.length === 1)) return { places: placesBy(sides.map((side) => side[0].key), (key) => counts[sideOf.get(key) ?? 0]) };
    return { winner: winnerBy(counts) };
  },
};
