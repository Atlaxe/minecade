// Labyrinth (1v3; docs/plans/block-party-minigames.md): a maze with walls 2 blocks tall. The trio
// start at one side and must reach the Exit; the hunter chases them with a camera high over their own
// head that sees over every wall, and catches a runner with a hit (out). A runner who gets out watches
// the rest (play.finish). The trio win once every runner still free has got out, at least one of them
// (the user, 2026-11-27: so a caught runner, a bot's too, doesn't lose it for the others); the hunter
// wins by catching them all, or when time runs out with a runner still inside. The time left shows top
// left. The game builds a random maze in the Maze box each time (a map with Maze off keeps its own).
// Bots: the hunter takes the maze's shortest way to the nearest runner; runners take it to the exit.
import { world, type Vector3 } from "@minecraft/server";
import type { Who } from "../bots.ts";
import { MARKUP } from "./arenas.ts";
import { BOT_RUN, BOT_WALK, botArm, botLook, botWalkTo, everyTick, flat, isPlayer, onPlan, setBlock, shuffled } from "./common.ts";
import { middleOf, over, type MinigameDef, type Outcome, type Play, type WorldBox } from "./kit.ts";
import { setFree } from "../sounds.ts";

const WALL = "minecraft:stone_bricks";
/** How close a bot hunter gets to catch. */
const CATCH = 1.4;

/** Lays a random maze in a box (cells on even steps from its corner, walls between), two blocks tall from its floor. */
function buildMaze(play: Play, box: WorldBox): void {
  const w = box.max.x - box.min.x + 1;
  const d = box.max.z - box.min.z + 1;
  const y0 = box.min.y;
  const cw = Math.floor((w + 1) / 2);
  const cd = Math.floor((d + 1) / 2);
  const open = new Uint8Array(w * d);
  const seen = new Uint8Array(cw * cd);
  const stack: [number, number][] = [[0, 0]];
  seen[0] = 1;
  open[0] = 1;
  while (stack.length > 0) {
    const [cx, cz] = stack[stack.length - 1];
    const next = shuffled(
      [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const,
      play.random,
    ).find(([dx, dz]) => cx + dx >= 0 && cz + dz >= 0 && cx + dx < cw && cz + dz < cd && !seen[(cx + dx) * cd + cz + dz]);
    if (!next) {
      stack.pop();
      continue;
    }
    const [dx, dz] = next;
    const nx = cx + dx;
    const nz = cz + dz;
    seen[nx * cd + nz] = 1;
    // The cell and the wall between it and the last one open.
    open[nx * 2 * d + nz * 2] = 1;
    open[(cx * 2 + dx) * d + (cz * 2 + dz)] = 1;
    stack.push([nx, nz]);
  }
  for (let x = 0; x < w; x++) {
    for (let z = 0; z < d; z++) {
      const block = open[x * d + z] ? "minecraft:air" : WALL;
      setBlock(play.dimension, { x: box.min.x + x, y: y0, z: box.min.z + z }, block);
      setBlock(play.dimension, { x: box.min.x + x, y: y0 + 1, z: box.min.z + z }, block);
    }
  }
}

/** Clears a spot (two tall) and its four neighbors, so it joins the maze. */
function clearAround(play: Play, at: Vector3, y0: number): void {
  for (const [dx, dz] of [
    [0, 0],
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ]) {
    for (const dy of [0, 1]) setBlock(play.dimension, { x: Math.floor(at.x) + dx, y: y0 + dy, z: Math.floor(at.z) + dz }, "minecraft:air");
  }
}

export const LABYRINTH: MinigameDef = {
  id: "labyrinth",
  name: "Labyrinth",
  kind: "1v3",
  rules: "Runners: out of the maze before time, everyone not caught. Hunter: catch them all, or keep one in till time.",
  tutorial: [
    {
      objective: "You see the maze from high over your head. Catch the runners with a hit: catch them all, or keep one inside till time, and you win.",
      controls: [
        { input: "move", what: "Chase them; you see over the walls" },
        { input: "attack", what: "Catch" },
      ],
    },
    {
      objective: "Find the way out of the maze before time; the hunter sees over the walls. Once everyone not caught is out, you win.",
      controls: [
        { input: "move", what: "Find the exit" },
        { input: "sprint", what: "Run" },
      ],
    },
  ],
  ...onPlan("labyrinth"),
  problem(field) {
    if (!field.regions(MARKUP.exit)[0]) return "its arena map has no Exit";
    return field.points(MARKUP.hunter)[0] ? undefined : "its arena map has no Hunter spawn";
  },
  spawns(field, sides) {
    return [field.points(MARKUP.hunter).slice(0, sides[0] ?? 1), field.points(MARKUP.runners).slice(0, sides[1] ?? 0)];
  },
  async play(play: Play): Promise<Outcome> {
    const { field, scope, sides } = play;
    const [hunters, runners] = sides;
    const hunter = hunters[0];
    const exit = field.regions(MARKUP.exit)[0];
    const goal = middleOf(exit);
    const maze = field.regions(MARKUP.maze)[0];
    const total = play.setting("playTime") * 20;
    const headStart = play.setting("headStart") * 20;
    const height = play.setting("cameraHeight");
    const standY = Math.floor(field.points(MARKUP.runners)[0]?.y ?? field.min.y + 1);
    if (maze) {
      buildMaze(play, maze);
      for (const spot of [...field.points(MARKUP.hunter), ...field.points(MARKUP.runners)]) clearAround(play, spot, maze.min.y);
      for (let x = exit.min.x; x <= exit.max.x; x++) for (let z = exit.min.z; z <= exit.max.z; z++) clearAround(play, { x, y: 0, z }, maze.min.y);
    }
    const area: WorldBox = maze ?? { min: field.min, max: { x: field.min.x + field.size[0] - 1, y: field.min.y, z: field.min.z + field.size[2] - 1 } };
    const out = new Set<string>();
    const free = new Set<string>();
    /** Runners still in the maze: neither caught nor out of it (one who left the game isn't). */
    const inside = () => runners.filter((who) => !out.has(who.key) && !free.has(who.key) && play.bodyOf(who) !== undefined).length;
    const catchRunner = (who: Who) => {
      if (out.has(who.key) || free.has(who.key)) return;
      out.add(who.key);
      play.out(who);
      play.dimension.playSound("game.player.hurt", play.bodyOf(who)?.location ?? goal, { volume: 1 });
      play.say(`${hunter.name} caught ${who.name}.`);
    };
    scope.subscribe(world.afterEvents.entityHitEntity, ({ damagingEntity, hitEntity }) => {
      if (!isPlayer(damagingEntity) || play.bodyOf(hunter)?.id !== damagingEntity.id) return;
      const who = runners.find((one) => play.bodyOf(one)?.id === hitEntity.id);
      if (who) catchRunner(who);
    });
    play.freeze(hunter, headStart);
    const paths = new Map<string, { path: Vector3[]; at: number }>();
    play.notice("Run! Everyone not caught must get out.");
    play.dimension.playSound("note.bell", goal, { volume: 1.2 });
    await everyTick(play, total, (tick) => {
      // The hunter's camera, high over their head.
      const hunterBody = play.bodyOf(hunter);
      if (hunterBody && hunter.player && tick % 2 === 0) {
        try {
          const at = hunterBody.location;
          setFree(hunter.player, { location: { x: at.x, y: at.y + height, z: at.z - height * 0.35 }, facingLocation: { x: at.x, y: at.y, z: at.z }, easeOptions: { easeTime: 0.12 } });
        } catch {
          // gone
        }
      }
      for (const who of runners) {
        if (out.has(who.key) || free.has(who.key)) continue;
        const body = play.bodyOf(who);
        if (!body) continue;
        if (over(exit, body.location, 1, 3)) {
          free.add(who.key);
          play.say(`${who.name} got out.`);
          play.dimension.playSound("random.levelup", body.location, { volume: 0.8 });
          play.finish(who);
          continue;
        }
        if (!isPlayer(body)) botWalkTo(play, who, area, standY, goal, paths, BOT_WALK * 0.95);
      }
      if (hunterBody && !isPlayer(hunterBody) && tick >= headStart) {
        const prey = runners.filter((who) => !out.has(who.key) && !free.has(who.key)).map((who) => ({ who, body: play.bodyOf(who) })).filter((one) => one.body).sort((a, b) => flat(a.body!.location, hunterBody.location) - flat(b.body!.location, hunterBody.location))[0];
        if (prey?.body) {
          if (flat(prey.body.location, hunterBody.location) < CATCH) {
            botLook(play, hunter, prey.body.location, true);
            botArm(play, hunter);
            catchRunner(prey.who);
          }
          else botWalkTo(play, hunter, area, standY, prey.body.location, paths, BOT_RUN * 0.9);
        }
      }
      if (tick % 5 === 0) play.clock(total - tick);
      return out.size >= runners.length || (free.size > 0 && inside() === 0);
    });
    return { winner: free.size > 0 && inside() === 0 ? 1 : 0 };
  },
};
