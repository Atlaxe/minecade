// Montecarlo (FFA; docs/plans/block-party-minigames.md): a run of hallways, each ending in a
// wall of doors, all shut at the start: one (or two) lead on to the next hallway, the walls behind
// the right ones (the Door passages marks) cleared when the game lays it so the way on is open. Through the last
// hallway's right door is the Finish. A player who gets through a door just keeps walking; a wrong
// door sends them back to their checkpoint, the start of the hallway they reached through their last
// right door (the user, 2026-12-17), every door left as it was (a right door opened stays open). Fastest through wins; at time the rest place by
// hallways passed, then by who got there first. Each player runs their own corridor of the map (the
// user, 2026-12-17: the map has one for each, so it's no longer tiled), with its own right doors at
// random, more of them early: 3 in 4 of the first wall's doors are right, half the second's, a quarter
// from the third on (the user, 2026-12-17); a wall of doors always keeps at least one wrong door and
// one right one, and a door with no Door passage near it to clear is never a right one. A map with one
// course of hallways one after another still plays as before, everyone on it.
// The doors are the map's own (the user, 2026-12-17: any wood, found in or round each Doors mark), or
// oak doors hung where a doorway has none (the test arena's): open one and a right door stays open, so
// you walk through and on to the next hallway; a wrong one has a creeper or a skeleton between it and
// its passage that "kills" you (the creeper blows, the skeleton shoots: a red flash, a shove) and
// you're back at the start, the mob gone and the door left open. The mobs are the game's own
// (blockparty:creeper, blockparty:skeleton: the servers play on Peaceful, where vanilla ones are gone
// as they spawn), harmless, gone once they've struck; the blast and the shot are the script's. The
// time left shows top left. Bots walk up to a door they
// haven't tried in this hallway and open it.
import { BlockPermutation, MolangVariableMap, type Dimension, type Entity, type Vector3 } from "@minecraft/server";
import { MARKUP } from "./arenas.ts";
import { BOT_WALK, blockAt, botArm, botFace, botStep, everyTick, inside, moveTo, onPlan, onlyBotsLeft, placesBy, removeEntity, shuffled, spawnIn, tilesOf, yawToward } from "./common.ts";
import { fill, inOrder, middleOf, type Field, type MinigameDef, type Outcome, type Play, type Spot, type WorldBox } from "./kit.ts";
import { sfx } from "../sounds.ts";

const DOOR = "minecraft:wooden_door";
const CREEPER = "blockparty:creeper";
const SKELETON = "blockparty:skeleton";
/** The share of a wall's doors that are right: the first wall's, the second's, and every one after (the user, 2026-12-17). */
const RIGHT_SHARES = [0.75, 0.5];
const RIGHT_SHARE_LATER = 0.25;
/** How far a right door's Door passage may be from it (blocks, middle to middle). */
const PASSAGE_NEAR = 4;

/** A wall's right doors at random: its share of them, at least one, never all. */
function pickRight(doors: Door[][], random: () => number): Set<Door> {
  const right = new Set<Door>();
  doors.forEach((group, wall) => {
    const count = Math.max(1, Math.min(group.length - 1, Math.round(group.length * (RIGHT_SHARES[wall] ?? RIGHT_SHARE_LATER))));
    for (const door of shuffled(group, random).slice(0, count)) right.add(door);
  });
  return right;
}

/** Ticks from a wrong door opening to its mob striking. */
const STRIKE = 14;

interface Door {
  /** The space just behind it (the Doors mark), and the doorway's lower blocks, one a column. */
  region: WorldBox;
  cells: Vector3[];
  /** Where to stand to open it (a block before the doorway), and where its mob stands (behind it). */
  front: Vector3;
  behind: Vector3;
  /** The way through it, as a door's facing. */
  facing: string;
}

interface Course {
  hallways: WorldBox[];
  starts: Spot[];
  /** Each hallway's doors, and which of them lead on. */
  doors: Door[][];
  right: Set<Door>;
  finish: WorldBox;
  /** Walls to clear behind the right doors. */
  passages: WorldBox[];
}

/** A Doors mark's door: its doorway is the block before it, toward its hallway's start. */
function doorOf(region: WorldBox, start: Vector3): Door {
  const cx = (region.min.x + region.max.x + 1) / 2;
  const cz = (region.min.z + region.max.z + 1) / 2;
  const alongX = Math.abs(start.x - cx) > Math.abs(start.z - cz);
  const back = Math.sign(alongX ? start.x - cx : start.z - cz) || -1;
  const sx = alongX ? back : 0;
  const sz = alongX ? 0 : back;
  const cells: Vector3[] = [];
  for (let x = region.min.x + sx; x <= region.max.x + sx; x++) for (let z = region.min.z + sz; z <= region.max.z + sz; z++) cells.push({ x, y: region.min.y, z });
  return {
    region,
    cells,
    front: { x: cx + sx * 2, y: region.min.y, z: cz + sz * 2 },
    behind: { x: cx, y: region.min.y, z: cz },
    facing: alongX ? (back < 0 ? "east" : "west") : back < 0 ? "south" : "north",
  };
}

/** Each hallway's doors on a field (the Doors marks inside each Hallways box). */
function doorsOf(field: Field): Door[][] {
  const starts = field.points(MARKUP.hallwayStarts);
  const all = field.regions(MARKUP.doors);
  const halls = field.regions(MARKUP.hallways);
  // A door belongs to the hallway whose middle is nearest (a mark just outside a box still counts).
  const gap = (hall: WorldBox, box: WorldBox) => Math.hypot(middleOf(hall).x - middleOf(box).x, middleOf(hall).z - middleOf(box).z);
  return halls.map((hall, h) => all.filter((box) => halls.every((other) => gap(hall, box) <= gap(other, box))).map((box) => doorOf(box, starts[h] ?? middleOf(hall))));
}

/** A door block of any wood (never a trapdoor). */
function isDoor(id: string | undefined): boolean {
  return !!id && id.endsWith("door") && !id.includes("trapdoor");
}

/**
 * The map's own doors for a Doors mark (the user, 2026-12-17: doors come with the map): the lower
 * door blocks in its box or a block round it, nearest its doorway first. Kept as the door's cells
 * when it has any (nothing is hung then); its mob stands between it and the nearest Door passage.
 */
function useMapDoor(dimension: Dimension, door: Door, passages: readonly WorldBox[]): void {
  const found: Vector3[] = [];
  const { min, max } = door.region;
  for (let x = min.x - 1; x <= max.x + 1; x++) {
    for (let z = min.z - 1; z <= max.z + 1; z++) {
      for (let y = min.y - 1; y <= max.y; y++) {
        const block = blockAt(dimension, { x, y, z });
        if (isDoor(block?.typeId) && block?.permutation.getState("upper_block_bit") === false) found.push({ x, y, z });
      }
    }
  }
  if (found.length > 0) door.cells = found;
  const at = middleOf(door.region);
  const passage = [...passages].sort((a, b) => Math.hypot(middleOf(a).x - at.x, middleOf(a).z - at.z) - Math.hypot(middleOf(b).x - at.x, middleOf(b).z - at.z))[0];
  if (passage && Math.hypot(middleOf(passage).x - at.x, middleOf(passage).z - at.z) < 6) {
    const p = middleOf(passage);
    door.behind = { x: (at.x + p.x) / 2, y: door.region.min.y, z: (at.z + p.z) / 2 };
  }
}

/** Hangs a shut oak door in each of a door's doorway columns that's open two blocks high (the test arena's). */
function hang(dimension: Dimension, door: Door): void {
  for (const cell of door.cells) {
    try {
      const lower = blockAt(dimension, cell);
      const upper = blockAt(dimension, { x: cell.x, y: cell.y + 1, z: cell.z });
      if (lower?.typeId !== "minecraft:air" || upper?.typeId !== "minecraft:air") continue;
      const states = { "minecraft:cardinal_direction": door.facing, open_bit: false, door_hinge_bit: false };
      lower.setPermutation(BlockPermutation.resolve(DOOR, { ...states, upper_block_bit: false }));
      upper.setPermutation(BlockPermutation.resolve(DOOR, { ...states, upper_block_bit: true }));
    } catch {
      // unloaded
    }
  }
}

/** Whether a door is open (its lower block says so). */
function isOpen(dimension: Dimension, door: Door): boolean {
  return door.cells.some((cell) => blockAt(dimension, cell)?.permutation.getState("open_bit") === true);
}

/** Opens or shuts a door, both halves. */
function setOpen(dimension: Dimension, door: Door, open: boolean): void {
  for (const cell of door.cells) {
    for (const dy of [0, 1]) {
      try {
        const block = blockAt(dimension, { x: cell.x, y: cell.y + dy, z: cell.z });
        if (isDoor(block?.typeId)) block!.setPermutation(block!.permutation.withState("open_bit", open));
      } catch {
        // unloaded
      }
    }
  }
}

function courseOf(field: Field, random: () => number): Course | undefined {
  const hallways = field.regions(MARKUP.hallways);
  const starts = field.points(MARKUP.hallwayStarts);
  const finish = field.regions(MARKUP.finish)[0];
  if (hallways.length === 0 || !finish) return undefined;
  const doors = doorsOf(field);
  const right = pickRight(doors, random);
  return { hallways, starts, doors, right, finish, passages: field.regions(MARKUP.passages) };
}

/**
 * A player's own corridor on a map built with one for each player (the user, 2026-12-17: no tiling):
 * the Hallways box their spawn stands in, its doors in walls across it (doors at the same distance
 * along it), passed nearest the start first. Each stretch between walls is a hallway of the course,
 * the last leading to the Finish. Undefined when the spawn stands in no hallway, or it has no doors.
 */
function corridorOf(field: Field, spawn: Vector3, random: () => number): Course | undefined {
  const corridor = field.regions(MARKUP.hallways).find((box) => inside(box, spawn, 0.5));
  const finish = field.regions(MARKUP.finish)[0];
  if (!corridor || !finish) return undefined;
  const alongX = corridor.max.x - corridor.min.x > corridor.max.z - corridor.min.z;
  const along = (v: Vector3) => (alongX ? v.x : v.z);
  const start = field.points(MARKUP.hallwayStarts).find((spot) => inside(corridor, spot, 0.5)) ?? { ...spawn };
  const doorBoxes = field.regions(MARKUP.doors).filter((box) => inside(corridor, middleOf(box), 0.5));
  if (doorBoxes.length === 0) return undefined;
  const dir = Math.sign(along(middleOf(doorBoxes[0])) - along(start)) || 1;
  const rows = [...new Set(doorBoxes.map((box) => along(box.min)))].sort((a, b) => (a - b) * dir);
  const edge = dir > 0 ? along(corridor.min) : along(corridor.max);
  const far = dir > 0 ? along(corridor.max) : along(corridor.min);
  const stretch = (from: number, to: number): WorldBox => {
    const lo = Math.min(from, to);
    const hi = Math.max(from, to);
    return alongX ? { min: { ...corridor.min, x: lo }, max: { ...corridor.max, x: hi } } : { min: { ...corridor.min, z: lo }, max: { ...corridor.max, z: hi } };
  };
  // Each hallway runs from just past the wall before it to just short of its own wall; the last on to the corridor's end.
  const hallways = [...rows.map((row, i) => stretch(i === 0 ? edge : rows[i - 1] + dir, row - dir)), stretch(rows[rows.length - 1] + dir, far)];
  const starts: Spot[] = [start, ...hallways.slice(1).map((box) => ({ ...middleOf(box), y: start.y }))];
  const doors = [...rows.map((row) => doorBoxes.filter((box) => along(box.min) === row).map((box) => doorOf(box, start))), []];
  const right = pickRight(doors, random);
  return { hallways, starts, doors, right, finish, passages: field.regions(MARKUP.passages).filter((box) => inside(corridor, middleOf(box), 0.5)) };
}

/**
 * Clears the wall behind each right door: the nearest Door passage not already taken, so the way on is
 * open. A right door with no passage near it is made a wrong one (its way on would stay walled), unless
 * it's its wall's last right door.
 */
function openPassages(dimension: Dimension, course: Course): void {
  const free = [...course.passages];
  const gap = (box: WorldBox, at: Vector3) => Math.hypot(middleOf(box).x - at.x, middleOf(box).z - at.z);
  for (const group of course.doors) {
    for (const door of group) {
      if (!course.right.has(door)) continue;
      const at = middleOf(door.region);
      free.sort((a, b) => gap(a, at) - gap(b, at));
      const passage = free[0];
      if ((!passage || gap(passage, at) > PASSAGE_NEAR) && group.filter((one) => course.right.has(one)).length > 1) {
        course.right.delete(door);
        continue;
      }
      if (!passage) continue;
      free.shift();
      fill(dimension, passage.min, passage.max, "minecraft:air");
    }
  }
}

const PLAN = onPlan("montecarlo");

export const MONTECARLO: MinigameDef = {
  id: "montecarlo",
  name: "Montecarlo",
  kind: "ffa",
  rules: "Open a door at the end of each hallway: the right one leads on, a wrong one has a mob behind it that sends you back. Fastest through wins.",
  tutorial: [
    {
      objective: "Each hallway ends in doors: one leads on, the others hide a creeper or a skeleton that sends you back to the hallway's start. Remember which you tried. Fastest through wins.",
    },
  ],
  ...PLAN,
  // The test arena's doorways get their doors as it's laid.
  build(dimension, min, random) {
    PLAN.build(dimension, min, random);
    for (const tile of tilesOf(PLAN.testField(min))) for (const door of doorsOf(tile).flat()) hang(dimension, door);
  },
  problem(field) {
    if (field.regions(MARKUP.hallways).length === 0) return "its arena map has no Hallways";
    if (field.points(MARKUP.hallwayStarts).length < field.regions(MARKUP.hallways).length) return "its arena map needs a Hallway start for each hallway";
    return field.regions(MARKUP.finish)[0] ? undefined : "its arena map has no Finish";
  },
  spawns(field, sides) {
    const tiles = tilesOf(field);
    return tiles.length > 1 ? sides.map((count, i) => (tiles[i] ?? tiles[0]).spawns.slice(0, count)) : inOrder(field.spawns, sides);
  },
  async play(play: Play): Promise<Outcome> {
    const { field, dimension } = play;
    const everyone = play.sides.flat();
    const tiles = tilesOf(field);
    const total = play.setting("playTime") * 20;
    const backAfter = play.setting("backAfter") * 2;
    // Each player's own corridor when the map has one for each (its spawn's), else the course of hallways one after another.
    const spawnAt = inOrder(field.spawns, everyone.map(() => 1)).flat();
    const courses = new Map(everyone.map((who, i) => [who.key, (tiles.length === 1 && spawnAt[i] ? corridorOf(field, spawnAt[i], play.random) : undefined) ?? courseOf(tiles[i] ?? tiles[0], play.random)]));
    // The map's own doors are used as they are; a doorway with none (the test arena's) gets an oak door.
    for (const course of courses.values()) {
      for (const door of course?.doors.flat() ?? []) {
        useMapDoor(dimension, door, course?.passages ?? []);
        hang(dimension, door);
        setOpen(dimension, door, false);
      }
      if (course) openPassages(dimension, course);
    }
    /** Wrong doors that have struck: left open after, and never strike again by being open. */
    const sprung = new Set<Door>();
    /** The furthest hallway each has reached, and the one they stand in now. */
    const hall = new Map(everyone.map((who) => [who.key, 0]));
    const here = new Map(everyone.map((who) => [who.key, 0]));
    const reachedAt = new Map(everyone.map((who) => [who.key, 0]));
    const finished: string[] = [];
    /** A wrong door's way back: when it happens. */
    const goingBack = new Map<string, number>();
    const tried = new Map(everyone.map((who) => [who.key, new Set<Door>()]));
    /** The door each bot is headed for. */
    const aim = new Map<string, Door>();
    const back = STRIKE + Math.max(10, backAfter);
    /** A wrong door: its mob behind it strikes, the door shuts, and they're back at the hallway's start. */
    const strike = (who: (typeof everyone)[number], body: Entity, door: Door, tick: number) => {
      goingBack.set(who.key, tick + back);
      aim.delete(who.key);
      play.freeze(who, back);
      play.tell(who, "Wrong door!", 30);
      const creeper = play.random() < 0.5;
      const mob = spawnIn(play, creeper ? CREEPER : SKELETON, door.behind, yawToward(door.behind, body.location));
      try {
        if (creeper) {
          mob?.setProperty("blockparty:lit", true);
          dimension.playSound(sfx("random.fuse"), door.behind);
        } else {
          mob?.runCommand("replaceitem entity @s slot.weapon.mainhand 0 minecraft:bow");
          dimension.playSound(sfx("mob.skeleton.say"), door.behind);
        }
      } catch {
        // gone
      }
      play.scope.timeout(() => {
        const at = mob?.isValid ? mob.location : door.behind;
        try {
          if (creeper) {
            dimension.spawnParticle("minecraft:huge_explosion_emitter", { x: at.x, y: at.y + 1, z: at.z });
            dimension.playSound(sfx("random.explode"), at);
          } else {
            dimension.playSound(sfx("random.bow"), at);
            // The vanilla puff reads the size of the mob it came from; a script spawn has to give it.
            const size = new MolangVariableMap();
            size.setVector3("variable.aabb", { x: 0.3, y: 0.5, z: 0.3 });
            dimension.spawnParticle("minecraft:death_explosion_emitter", { x: at.x, y: at.y + 1, z: at.z }, size);
          }
        } catch {
          // unloaded
        }
        // The mob goes at once (it never wanders), and the door stays open (the user, 2026-12-17).
        removeEntity(mob);
        const hit = play.bodyOf(who);
        if (!hit) return;
        play.push(who, at, 1.5);
        try {
          dimension.playSound(sfx("game.player.hurt"), hit.location);
          dimension.spawnParticle("minecraft:critical_hit_emitter", { x: hit.location.x, y: hit.location.y + 1, z: hit.location.z });
          who.player?.camera.fade({ fadeColor: { red: 0.55, green: 0, blue: 0 }, fadeTime: { fadeInTime: 0.1, holdTime: (back - STRIKE) / 20, fadeOutTime: 0.5 } });
        } catch {
          // gone
        }
      }, STRIKE);
    };
    await everyTick(play, total, (tick) => {
      if (tick % 5 === 0) play.clock(total - tick);
      for (const who of play.inPlay()) {
        if (finished.includes(who.key)) continue;
        const body = play.bodyOf(who);
        const course = courses.get(who.key);
        if (!body || !course) continue;
        // Where they are now: the hallway they stand in (walking on through a right door just moves it on).
        const inHall = course.hallways.findIndex((box) => inside(box, body.location, 0.3));
        if (inHall >= 0 && inHall !== here.get(who.key)) {
          here.set(who.key, inHall);
          aim.delete(who.key);
        }
        const h = here.get(who.key) ?? 0;
        if (h > (hall.get(who.key) ?? 0)) {
          hall.set(who.key, h);
          reachedAt.set(who.key, tick);
          play.tell(who, "§aRight door!", 30);
        }
        const backAt = goingBack.get(who.key);
        if (backAt !== undefined) {
          if (tick >= backAt) {
            goingBack.delete(who.key);
            // Back to their checkpoint: the start of the hallway they're in (a wrong door "killed" them); every door stays as it was.
            aim.delete(who.key);
            const start = course.starts[here.get(who.key) ?? 0] ?? course.starts[0];
            if (start) moveTo(who, body, start);
          }
          continue;
        }
        if (inside(course.finish, body.location, 0.3)) {
          finished.push(who.key);
          play.title("§aYou made it!", "", 50, who);
          continue;
        }
        const doors = course.doors[h] ?? [];
        // A wrong door opened strikes at once; walking into the space behind a door decides it too
        // (a right door's leads on; a doorway with no door in it, a wrong one, strikes).
        const opened = doors.find((door) => !course.right.has(door) && !sprung.has(door) && isOpen(dimension, door));
        const entered = doors.find((door) => inside(door.region, body.location, 0.1));
        // A right door entered just carries on through: no move (the next hallway becomes their checkpoint).
        const wrong = opened ?? (entered && !course.right.has(entered) ? entered : undefined);
        if (wrong) {
          tried.get(who.key)?.add(wrong);
          sprung.add(wrong);
          strike(who, body, wrong, tick);
          continue;
        }
        if (who.player) continue;
        // A bot: to a door it hasn't tried here, opened with a swing; through it when it's the right one.
        let door = aim.get(who.key);
        if (!door) {
          const known = doors.find((one) => course.right.has(one) && isOpen(dimension, one));
          const untried = doors.filter((one) => !tried.get(who.key)?.has(one));
          door = known ?? untried[Math.floor(play.random() * untried.length)] ?? doors[0];
          if (door) aim.set(who.key, door);
        }
        if (!door) continue;
        if (course.right.has(door) && isOpen(dimension, door)) {
          // Through the opened door and on to the next hallway (or the finish).
          const next = course.starts[h + 1] ?? middleOf(course.finish);
          if (!botStep(play, who, door.behind, BOT_WALK, 0.6) || inside(door.region, body.location, 0.1)) botStep(play, who, next, BOT_WALK, 0.5);
        }
        else if (botStep(play, who, door.front, BOT_WALK, 0.3)) {
          botFace(body, door.behind);
          botArm(play, who);
          setOpen(dimension, door, true);
        }
      }
      return finished.length >= play.inPlay().length || onlyBotsLeft(play, everyone, finished);
    });
    const rest = everyone.map((who) => who.key).filter((key) => !finished.includes(key));
    // The rest: more hallways passed first, then who got to theirs sooner.
    return { places: [...finished.map((key) => [key]), ...placesBy(rest, (key) => (hall.get(key) ?? 0) * 100000 - (reachedAt.get(key) ?? 0))] };
  },
};
