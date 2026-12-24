// Labyrinth (1v3; docs/plans/block-party-minigames.md): a maze, 56 x 36 blocks, walls of birch leaves
// 1 block thick and 3 tall, corridors 2 blocks wide, with loops and shortcuts (labyrinth-maze.ts). The
// trio start in one corner and must reach the Exit, the opposite corner; the hunter starts in the
// middle and chases them with a camera high over their own head that sees over every wall (about half
// the maze at the default height), and catches a runner with a hit (out). A hunter player's walking
// is the camera's way, as a top-down game's (W is up the screen, D is right), and they face where
// they go (the user, 2026-12-17): their own walking is held and the script moves them. A runner who gets out watches the rest (play.finish). The trio
// win once every runner still free has got out, at least one of them (the user, 2026-11-27: so a
// caught runner, a bot's too, doesn't lose it for the others); the hunter wins by catching them all,
// or when time runs out with a runner still inside. The time left shows top left. Two portal rooms
// (a crying obsidian pad, in the left and the right part of the maze) take whoever steps on one to
// the other (the real nether portal block would send them to the Nether). The whole maze is built
// inside the "Maze area" box before the rules show, random each time. The hunter catches by touch.
// Bots: runners don't know the maze: they guess their way cell by cell (labyrinth-maze.ts, guessStep:
// the ways they've tried least, leaning toward the exit, each its own course, the user, 2026-12-17),
// and a portal only when they step on one; the hunter wanders, heads for where it last saw a runner, a random junction or a
// portal, and chases straight only when it sees one (a clear line within SIGHT blocks).
import { InputPermissionCategory, world, type Vector3 } from "@minecraft/server";
import { yawGap, type Who } from "../bots.ts";
import { MARKUP } from "./arenas.ts";
import { BOT_RUN, BOT_WALK, botArm, botLook, botPace, everyTick, flat, isPlayer, onPlan, onlyBotsLeft, setBlock, stepToward } from "./common.ts";
import { over, viewToward, type Field, type MinigameDef, type Outcome, type Play, type Spot, type WorldBox } from "./kit.ts";
import { setFree, sfx } from "../sounds.ts";
import { cellCenter, cellIndex, cellOf, clearLine, generateMaze, guessStep, layoutFor, pickPortals, route, solidAt, wanderGoal, type Layout, type Maze } from "./labyrinth-maze.ts";

const WALL = "minecraft:birch_leaves";
const PAD = "minecraft:crying_obsidian";
const EXIT_FLOOR = "minecraft:gold_block";
/** How close a bot hunter gets to catch. */
const CATCH = 1.4;
/** How far a bot hunter sees a runner, with nothing in the way. */
const SIGHT = 12;
/** How close to a portal pad's middle takes you through, and how long before the next trip. */
const PAD_REACH = 1.1;
const PAD_COOLDOWN = 80;
/** A hunter player's push each tick, and the smallest stick push that moves them (0.28 played very slow, the user, 2026-12-17). */
const HUNTER_SPEED = 0.42;
const PUSHED = 0.2;

type Cell = [number, number];

interface Geometry {
  layout: Layout;
  /** The footprint's corner (the lowest x and z), the floor's y and the y players stand at. */
  fx: number;
  fz: number;
  floorY: number;
  standY: number;
}

function geometryOf(field: Field): Geometry | undefined {
  const area = field.regions(MARKUP.maze)[0];
  if (!area) return undefined;
  const layout = layoutFor(area.max.x - area.min.x + 1, area.max.z - area.min.z + 1);
  return layout ? { layout, fx: area.min.x + layout.x0, fz: area.min.z + layout.z0, floorY: area.min.y - 1, standY: area.min.y } : undefined;
}

/** A cell's first block, as the world's corner of its 2 x 2. */
function cellBox(g: Geometry, [c, r]: Cell): WorldBox {
  const x = g.fx + g.layout.ox + 3 * c + 1;
  const z = g.fz + g.layout.oz + 3 * r + 1;
  return { min: { x, y: g.floorY, z }, max: { x: x + 1, y: g.floorY, z: z + 1 } };
}

/** A cell's middle in the world, at standing height. */
function worldCenter(g: Geometry, [c, r]: Cell): Vector3 {
  const [x, z] = cellCenter(g.layout, c, r);
  return { x: g.fx + x, y: g.standY, z: g.fz + z };
}

const sameCell = (a: Cell, b: Cell) => a[0] === b[0] && a[1] === b[1];

/** The maze built before the rules (MinigameDef.prepare). */
interface Built {
  maze: Maze;
  portals: ReturnType<typeof pickPortals>;
}

/** The hunter's camera spot: high over them, a little behind (north), looking down at them. */
const overHead = (at: Vector3, height: number): Vector3 => ({ x: at.x, y: at.y + height, z: at.z - height * 0.35 });

export const LABYRINTH: MinigameDef = {
  id: "labyrinth",
  name: "Labyrinth",
  kind: "1v3",
  rules: "Runners: out of the maze before time, everyone not caught. Hunter: catch them all, or keep one in till time.",
  tutorial: [
    {
      objective: "You see the maze from high over your head. Catch the runners with a hit: catch them all, or keep one inside till time, and you win. The purple pads take you from one end to the other.",
      controls: [
        { input: "attack", what: "Catch" },
      ],
    },
    {
      objective: "Find the way out of the maze before time; the hunter sees over the walls. The exit is the gold corner. Purple pads carry you across the maze. Once everyone not caught is out, you win.",
    },
  ],
  ...onPlan("labyrinth"),
  problem(field) {
    return geometryOf(field) ? undefined : "its arena map has no Maze area of at least 56 x 36 blocks (either way around)";
  },
  spawns(field, sides) {
    const g = geometryOf(field);
    if (!g) return [[], []];
    const { layout } = g;
    const spot = (x: number, z: number): Spot => ({ x: g.fx + x + 0.5, y: g.standY, z: g.fz + z + 0.5, yaw: 0 });
    // The runners in the first cell's 2 x 2, the hunter in the middle cell's.
    const hunter = [spot(layout.ox + 3 * Math.floor(layout.cols / 2) + 1, layout.oz + 3 * Math.floor(layout.rows / 2) + 1)];
    const runners = [spot(layout.ox + 1, layout.oz + 1), spot(layout.ox + 2, layout.oz + 1), spot(layout.ox + 1, layout.oz + 2)];
    return [hunter.slice(0, sides[0] ?? 1), runners.slice(0, sides[1] ?? 0)];
  },
  // The maze is built before the rules show (the user, 2026-12-17: not as the game starts).
  prepare(field, dimension, random, setting): Built | undefined {
    const g = geometryOf(field);
    if (!g) return undefined;
    const { layout, standY } = g;
    const maze: Maze = generateMaze(layout.cols, layout.rows, random, setting("shortcuts") / 100);
    const portals = pickPortals(maze, random);
    const wallHeight = setting("wallHeight");
    for (let x = 0; x < layout.fw; x++) {
      for (let z = 0; z < layout.fd; z++) {
        if (!solidAt(layout, maze, x, z)) continue;
        for (let dy = 0; dy < wallHeight; dy++) setBlock(dimension, { x: g.fx + x, y: standY + dy, z: g.fz + z }, WALL, { persistent_bit: true, update_bit: false });
      }
    }
    const paint = (box: WorldBox, block: string) => {
      for (let x = box.min.x; x <= box.max.x; x++) for (let z = box.min.z; z <= box.max.z; z++) setBlock(dimension, { x, y: box.min.y, z }, block);
    };
    paint(cellBox(g, [layout.cols - 1, layout.rows - 1]), EXIT_FLOOR);
    for (const cell of portals) paint(cellBox(g, cell), PAD);
    return { maze, portals };
  },
  // The hunter's camera from the countdown on, never their eyes first (the user, 2026-12-17).
  ownView(field, side, setting) {
    const spot = side === 0 ? LABYRINTH.spawns(field, [1, 0])[0]?.[0] : undefined;
    if (!spot) return undefined;
    const height = setting("cameraHeight");
    return viewToward(overHead(spot, height), spot);
  },
  async play(play: Play): Promise<Outcome> {
    const { field, scope, sides } = play;
    const [hunters, runners] = sides;
    const hunter = hunters[0];
    const g = geometryOf(field);
    const built = play.prepared as Built | undefined;
    if (!g || !built) return { winner: 0 };
    const { maze, portals } = built;
    const { layout } = g;
    const total = play.setting("playTime") * 20;
    const headStart = play.setting("headStart") * 20;
    const height = play.setting("cameraHeight");
    const { standY } = g;
    const exitCell: Cell = [layout.cols - 1, layout.rows - 1];
    const exit = cellBox(g, exitCell);
    const goal = worldCenter(g, exitCell);
    const pads = portals.map((cell) => worldCenter(g, cell));
    // Mouse look never turns the hunter's body: the script faces it where it goes (the user, 2026-12-17).
    if (hunter.player) {
      const player = hunter.player;
      try {
        player.inputPermissions.setPermissionCategory(InputPermissionCategory.Camera, false);
      } catch {
        // gone
      }
      scope.add(() => {
        try {
          player.inputPermissions.setPermissionCategory(InputPermissionCategory.Camera, true);
        } catch {
          // gone
        }
      });
    }

    const out = new Set<string>();
    const free = new Set<string>();
    /** Runners still in the maze: neither caught nor out of it (one who left the game isn't). */
    const inside = () => runners.filter((who) => !out.has(who.key) && !free.has(who.key) && play.bodyOf(who) !== undefined).length;
    const catchRunner = (who: Who) => {
      if (out.has(who.key) || free.has(who.key)) return;
      out.add(who.key);
      play.out(who);
      play.dimension.playSound(sfx("game.player.hurt"), play.bodyOf(who)?.location ?? goal, { volume: 1 });
      play.say(`${hunter.name} caught ${who.name}.`);
    };
    scope.subscribe(world.afterEvents.entityHitEntity, ({ damagingEntity, hitEntity }) => {
      if (!isPlayer(damagingEntity) || play.bodyOf(hunter)?.id !== damagingEntity.id) return;
      const who = runners.find((one) => play.bodyOf(one)?.id === hitEntity.id);
      if (who) catchRunner(who);
    });

    // Bots: a route is a list of cells; a bot drops the ones behind it as it goes (a portal skips some).
    const here = (at: Vector3): Cell => cellOf(layout, at.x - g.fx, at.z - g.fz);
    const plans = new Map<string, { path: Cell[]; at: number; seen?: Cell }>();
    const tastes = new Map<string, Map<number, number>>();
    /** Each runner bot's visits to each cell (cellIndex), for its guesses. */
    const guesses = new Map<string, Map<number, number>>();
    /** A bot's own taste in routes: each way between two cells costs a little more or less to it. */
    const costFor = (key: string, spread: number) => {
      let taste = tastes.get(key);
      if (!taste) tastes.set(key, (taste = new Map()));
      return (a: number, b: number) => {
        const edge = Math.min(a, b) * 1000 + Math.max(a, b);
        let extra = taste.get(edge);
        if (extra === undefined) taste.set(edge, (extra = play.random() * spread));
        return 1 + extra;
      };
    };
    /** One step along the plan's route; true once it has run out. */
    const walk = (who: Who, speed: number): boolean => {
      const body = play.bodyOf(who);
      const plan = plans.get(who.key);
      if (!body || !plan || isPlayer(body) || play.pushed(who)) return false;
      const cur = here(body.location);
      const index = plan.path.findIndex((cell) => sameCell(cell, cur));
      if (index > 0) plan.path.splice(0, index);
      if (plan.path.length < 2) return true;
      const next = plan.path[1];
      const there = worldCenter(g, next);
      const mine = worldCenter(g, cur);
      const linked = Math.abs(next[0] - cur[0]) + Math.abs(next[1] - cur[1]) === 1;
      const aim = !linked || (flat(body.location, mine) > 0.6 && !clearLine(layout, maze, [body.location.x - g.fx, body.location.z - g.fz], [there.x - g.fx, there.z - g.fz])) ? mine : there;
      stepToward(body, { x: aim.x, y: body.location.y, z: aim.z }, botPace(play, speed), 0.25);
      return false;
    };
    let tickNow = 0;
    let botsLeft = false;
    const stale = (who: Who, body: Vector3, maxAge: number): boolean => {
      const plan = plans.get(who.key);
      return !plan || plan.path.length < 2 || tickNow - plan.at > maxAge || !plan.path.some((cell) => sameCell(cell, here(body)));
    };

    const cooldown = new Map<string, number>();
    play.freeze(hunter, headStart);
    play.notice("Run!\nFind the gold exit");
    play.dimension.playSound(sfx("note.bell"), goal, { volume: 1.2 });
    /** Where a hunter player last went: their body keeps facing it while they stand. */
    let facing: number | undefined;
    await everyTick(play, total, (tick) => {
      tickNow = tick;
      // The hunter's camera, high over their head.
      const hunterBody = play.bodyOf(hunter);
      // A hunter that runs into a runner catches them, a player too (the user, 2026-12-17).
      if (hunterBody && tick >= headStart) {
        for (const who of runners) {
          const body = play.bodyOf(who);
          if (body && !out.has(who.key) && !free.has(who.key) && flat(body.location, hunterBody.location) < CATCH && Math.abs(body.location.y - hunterBody.location.y) < 1.5) {
            if (!isPlayer(hunterBody)) {
              botLook(play, hunter, body.location, true);
              botArm(play, hunter);
            }
            catchRunner(who);
          }
        }
      }
      // Past the head start the hunter player's walking is the script's: the camera looks south (+z), so W is +z and D is -x.
      if (hunter.player && tick === headStart + 1) play.freeze(hunter, total);
      if (hunter.player && tick > headStart) {
        try {
          const vector = hunter.player.inputInfo.getMovementVector();
          if (Math.hypot(vector.x, vector.y) >= PUSHED) {
            const length = Math.hypot(vector.x, vector.y);
            const way = { x: vector.x / length, z: vector.y / length };
            hunter.player.applyKnockback({ x: way.x * HUNTER_SPEED, z: way.z * HUNTER_SPEED }, hunter.player.getVelocity().y);
            facing = (Math.atan2(-way.x, way.z) * 180) / Math.PI;
          }
          // setRotation never turns a player: a teleport where they are does, only when the way changed (the user, 2026-12-17: the body didn't face the way they walked; the push comes again next tick).
          // The camera lock (mouse look off) seems to keep the client from taking a turn too (the user, 2026-12-17: still walking backwards): it's let go for the turn and back on 2 ticks later.
          if (facing !== undefined && Math.abs(yawGap(hunter.player.getRotation().y, facing)) > 3) {
            const player = hunter.player;
            player.inputPermissions.setPermissionCategory(InputPermissionCategory.Camera, true);
            player.teleport(player.location, { rotation: { x: 0, y: facing } });
            scope.timeout(() => {
              try {
                player.inputPermissions.setPermissionCategory(InputPermissionCategory.Camera, false);
              } catch {
                // gone
              }
            }, 2);
          }
        } catch {
          // gone
        }
      }
      if (hunterBody && hunter.player && tick % 2 === 0) {
        try {
          const at = hunterBody.location;
          setFree(hunter.player, { location: overHead(at, height), facingLocation: { x: at.x, y: at.y, z: at.z }, easeOptions: { easeTime: 0.12 } });
        } catch {
          // gone
        }
      }
      // The portal pads: a glow, and a trip to the other one for whoever steps on one.
      if (tick % 5 === 0) {
        for (const pad of pads) {
          try {
            play.dimension.spawnParticle("minecraft:basic_portal_particle", { x: pad.x + (play.random() - 0.5) * 1.6, y: standY + 0.2 + play.random() * 1.6, z: pad.z + (play.random() - 0.5) * 1.6 });
          } catch {
            // not loaded
          }
        }
      }
      for (const who of [hunter, ...runners]) {
        if (out.has(who.key) || free.has(who.key) || (cooldown.get(who.key) ?? 0) > tick) continue;
        const body = play.bodyOf(who);
        if (!body) continue;
        const from = pads.findIndex((pad) => flat(body.location, pad) < PAD_REACH);
        if (from < 0 || Math.abs(body.location.y - standY) > 1.5) continue;
        const to = pads[1 - from];
        try {
          play.dimension.playSound(sfx("mob.endermen.portal"), body.location, { volume: 0.6 });
          body.teleport({ x: to.x, y: body.location.y, z: to.z });
          play.dimension.playSound(sfx("mob.endermen.portal"), to, { volume: 0.6 });
          for (let i = 0; i < 12; i++) play.dimension.spawnParticle("minecraft:basic_portal_particle", { x: to.x + (play.random() - 0.5), y: standY + play.random() * 2, z: to.z + (play.random() - 0.5) });
        } catch {
          // gone
        }
        cooldown.set(who.key, tick + PAD_COOLDOWN);
      }
      for (const who of runners) {
        if (out.has(who.key) || free.has(who.key)) continue;
        const body = play.bodyOf(who);
        if (!body) continue;
        if (over(exit, body.location, 1, 3)) {
          free.add(who.key);
          play.say(`${who.name} got out.`);
          play.dimension.playSound(sfx("random.levelup"), body.location, { volume: 0.8 });
          play.finish(who);
          continue;
        }
        if (isPlayer(body)) continue;
        // A guess at each cell it comes to: on to a neighbor, the least tried first.
        if (stale(who, body.location, 200)) {
          const cell = here(body.location);
          let visits = guesses.get(who.key);
          if (!visits) guesses.set(who.key, (visits = new Map()));
          const index = cellIndex(maze, cell[0], cell[1]);
          visits.set(index, (visits.get(index) ?? 0) + 1);
          plans.set(who.key, { path: [cell, guessStep(maze, cell, exitCell, visits, play.random)], at: tick });
        }
        if (walk(who, BOT_WALK * 0.95) && sameCell(here(body.location), exitCell)) stepToward(body, goal, botPace(play, BOT_WALK), 0.4);
      }
      if (hunterBody && !isPlayer(hunterBody) && tick >= headStart) {
        const prey = runners
          .filter((who) => !out.has(who.key) && !free.has(who.key))
          .map((who) => ({ who, body: play.bodyOf(who) }))
          .filter((one) => one.body)
          .sort((a, b) => flat(a.body!.location, hunterBody.location) - flat(b.body!.location, hunterBody.location));
        {
          const at = here(hunterBody.location);
          const seen = prey.find((one) => flat(one.body!.location, hunterBody.location) <= SIGHT && clearLine(layout, maze, [hunterBody.location.x - g.fx, hunterBody.location.z - g.fz], [one.body!.location.x - g.fx, one.body!.location.z - g.fz]));
          let plan = plans.get(hunter.key);
          if (seen?.body) {
            // In sight: straight after it (the shortest way), worked out again every half second.
            const cell = here(seen.body.location);
            if (!plan || tick - plan.at >= 10) plan = { path: route(maze, at, cell, () => 1), at: tick, seen: cell };
            else plan.seen = cell;
            plans.set(hunter.key, plan);
            walk(hunter, BOT_RUN);
          } else {
            // Not in sight: where it last saw one, else a random junction or a portal, by a route of its own.
            if (!plan || plan.path.length < 2 || tick - plan.at > 400 || !plan.path.some((cell) => sameCell(cell, at))) {
              const lastSeen = plan?.seen && !sameCell(plan.seen, at) ? plan.seen : undefined;
              const target = wanderGoal(maze, play.random, lastSeen, [portals[0], portals[1]], at);
              plan = { path: route(maze, at, target, costFor(hunter.key, 1), [portals[0], portals[1]], 1 + play.random() * 3), at: tick };
              plans.set(hunter.key, plan);
            }
            walk(hunter, BOT_RUN * 0.8);
          }
        }
      }
      if (tick % 5 === 0) play.clock(total - tick);
      // Every player got out and only bots are left, the hunter too: the trio have won.
      botsLeft = onlyBotsLeft(play, [hunter, ...runners], [...free]);
      return botsLeft || out.size >= runners.length || (free.size > 0 && inside() === 0);
    });
    return { winner: free.size > 0 && (botsLeft || inside() === 0) ? 1 : 0 };
  },
};
