// Mini Survival Games (FFA, and 2v2 by its teams; docs/plans/block-party-minigames.md): everyone
// starts on a pedestal around a stash of chests in the middle, more chests around the arena. On Go,
// grab gear and fight; real damage, after a few moments when nobody can hurt anyone. Later the border
// closes in toward the middle (a square, shown as walls of particles round everyone near it, the user
// 2026-12-16, and fire on the ground along it that moves in with it, the old line put out: the user,
// 2026-12-17; fire doesn't spread or burn out while it plays), and outside it costs a heart a second.
// Bots wade and swim through water rather than jump over it (common.ts, botsWade). Last one standing wins; at time
// the rest place by hearts left. The game scans the arena for every container already in the map (chest,
// trapped chest, copper chests, barrel, shulker boxes) and fills it from
// games/blockparty/minigames/survival.json (the ones near the middle get the better loot). Bots go to the
// nearest chest not yet opened (and get its best weapon's hit), then fight the nearest player. The
// clock top left counts down the no-fighting moments (the line top right says so meanwhile), then the
// game's time; the border's start is said in the dialogue box, and anyone outside it is told so.
// Nothing shows who's left (the user, 2026-11-27: nobody sees who's winning).
import { type Container, type Dimension, ItemStack, world, type Vector3 } from "@minecraft/server";
import type { Who } from "../bots.ts";
import file from "../../../minigames/survival.json";
import { blockAt, blockId, botHold, botsWade, botStep, byWeight, everyTick, flat, Hearts, isPlayer, nearestOf, onPlan, placesByOut, setBlock, sideMap } from "./common.ts";
import { inOrder, type MinigameDef, type Outcome, type Play, type Spot } from "./kit.ts";
import { sfx } from "../sounds.ts";

type Loot = { id: string; amount?: number; weight?: number };
const MIDDLE: readonly Loot[] = file.middle;
const OUTER: readonly Loot[] = file.outer;
/** Ticks between the border's particles, and between its hurts. */
const BORDER_SHOW = 5;
const BORDER_HURT = 20;
/** The border's walls: drawn this far along each side from each player, from this far under their feet to over their head, a particle each this many blocks. */
const WALL_REACH = 12;
const WALL_BELOW = 1;
const WALL_ABOVE = 4;
const WALL_STEP = 1;
const WALL_PARTICLE = "minecraft:basic_flame_particle";
const FIRE = "minecraft:fire";
/** Ticks between putting the border's fire back where it went out (stamped out, rained on). */
const FIRE_KEEP = 20;
/** What fire goes in place of rather than on top of: plants and thin things on the ground. */
const THIN = /grass|fern|flower|bush|sapling|tulip|dandelion|poppy|orchid|allium|bluet|daisy|lily|rose|peony|lilac|petals|vine|snow_layer|carpet|dead_bush|mushroom/;
/** Every vanilla container a map builder places: chests, copper chests (any wear, waxed), barrels, shulker boxes. Not ender chests (shared). */
const CONTAINER = /^minecraft:(?:chest|trapped_chest|barrel|(?:waxed_)?(?:(?:exposed|weathered|oxidized)_)?copper_chest|(?:\w+_)?shulker_box)$/;

/** A bot's best weapon from what it took from chests (what it holds), and its hit with it in half hearts: vanilla's (the user, 2026-12-17: bare hands hit as hard as a sword). */
const WEAPONS: readonly [RegExp, number][] = [
  [/netherite_sword$/, 8],
  [/diamond_sword$|netherite_axe$/, 7],
  [/iron_sword$|diamond_axe$/, 6],
  [/stone_sword$|iron_axe$/, 5],
  [/wooden_sword$|golden_sword$|stone_axe$/, 4],
  [/wooden_axe$|golden_axe$/, 3],
];
function bestWeapon(loot: readonly string[]): { id?: string; hit: number } {
  for (const [weapon, hit] of WEAPONS) {
    const id = loot.find((one) => weapon.test(one));
    if (id) return { id, hit };
  }
  return { hit: 1 };
}

export const SURVIVAL: MinigameDef = {
  id: "survival",
  name: "Mini Survival Games",
  kind: "ffa",
  rules: "Grab gear from the chests and fight. Outside the closing border hurts. Last one standing wins.",
  tutorial: [
    {
      objective: "Grab gear from the chests, then fight: nobody can be hurt for the first moments. Later the border closes in, and outside it hurts. Last one standing wins.",
    },
  ],
  ...onPlan("survival"),
  spawns(field, sides) {
    return inOrder(field.spawns, sides);
  },
  async play(play: Play): Promise<Outcome> {
    const { field, scope, dimension, sides } = play;
    const everyone = sides.flat();
    const sideOf = sideMap(sides);
    const total = play.setting("playTime") * 20;
    const grace = play.setting("grace") * 20;
    const borderStart = play.setting("borderStart") * 20;
    const borderEnd = play.setting("borderEnd") / 2;
    const middle = { x: field.min.x + field.size[0] / 2, y: field.min.y, z: field.min.z + field.size[2] / 2 };
    const startRadius = Math.max(field.size[0], field.size[2]) / 2 + 1;
    const perChest = file.perChest;
    const outAt = new Map<string, number>();
    let tick = 0;
    const out = (who: Who, why: string) => {
      if (play.isOut(who)) return;
      outAt.set(who.key, tick);
      play.out(who);
      const at = play.bodyOf(who)?.location;
      if (at) dimension.playSound(sfx("game.player.die"), at, { volume: 1 });
      play.say(`${who.name} ${why}.`);
    };
    const hearts = new Hearts(play, (who) => out(who, "is out"));
    play.hits("none");
    botsWade(play);
    // The border's fire stays where it's put: no spreading, no burning out.
    const fireTick = world.gameRules.doFireTick;
    world.gameRules.doFireTick = false;
    const fire = new BorderFire(dimension, field.min, field.size);
    scope.add(() => {
      fire.clear();
      world.gameRules.doFireTick = fireTick;
    });
    // The chests, filled: every container already in the map. Those within half the arena's radius of the middle get the better loot.
    // shortcut: scans the whole arena box on Go in one tick, fine for a 100-block arena, split over ticks if it ever hitches.
    const chests: { at: Spot; loot: string[]; opened: boolean }[] = [];
    const found: { at: Spot; container: Container }[] = [];
    for (let x = 0; x < field.size[0]; x++) {
      for (let y = 0; y < field.size[1]; y++) {
        for (let z = 0; z < field.size[2]; z++) {
          const at = { x: field.min.x + x, y: field.min.y + y, z: field.min.z + z };
          try {
            const block = blockAt(dimension, at);
            const container = block && CONTAINER.test(block.typeId) ? block.getComponent("minecraft:inventory")?.container : undefined;
            if (container) found.push({ at, container });
          } catch {
            // unloaded
          }
        }
      }
    }
    for (const { container } of found) container.clearAll();
    for (const { at, container } of found) {
      // The other half of a double chest shares this container, already stocked.
      if (container.emptySlotsCount < container.size) continue;
      const loot: string[] = [];
      const pool = flat(at, middle) < startRadius / 2 ? MIDDLE : OUTER;
      for (let i = 0; i < perChest; i++) {
        const pick = byWeight(pool, play.random);
        loot.push(pick.id);
        container.setItem(Math.floor(play.random() * container.size), new ItemStack(pick.id, pick.amount ?? 1));
      }
      chests.push({ at, loot, opened: false });
    }
    const botLoot = new Map<string, string[]>();
    const foesOf = (who: Who) => play.inPlay().filter((one) => sideOf.get(one.key) !== sideOf.get(who.key));
    const sidesLeft = () => new Set(play.inPlay().map((who) => sideOf.get(who.key))).size;
    if (grace > 0) {
      play.notice(`Grab loot!\nNo fighting for ${Math.round(grace / 20)} s`);
    }
    await everyTick(play, total, (t) => {
      tick = t;
      if (t === grace) {
        play.hits("real");
        if (grace > 0) {
          play.notice("§cFight!");
          dimension.playSound(sfx("note.bell"), middle, { volume: 1.5 });
        }
      }
      if (t === borderStart && borderStart > 0) {
        // A title, not the dialogue box (the user, 2026-12-17).
        play.title("§cBorder closing!", "", 60);
        dimension.playSound(sfx("note.bass"), middle, { volume: 1.5 });
      }
      // The border: from the arena's edge to its end size, over the time after it starts closing.
      const radius = t < borderStart ? startRadius : startRadius - ((startRadius - borderEnd) * Math.min(1, (t - borderStart) / Math.max(1, total - borderStart)));
      if (t >= borderStart && t % BORDER_SHOW === 0) showBorder(play, middle, radius);
      if (t >= borderStart && borderStart > 0) fire.at(middle, radius, t % FIRE_KEEP === 0);
      for (const who of play.inPlay()) {
        const body = play.bodyOf(who);
        if (!body) continue;
        if (t >= borderStart && t % BORDER_HURT === 0 && square(body.location, middle) > radius) {
          hearts.hurt(who, 2, undefined, "border", (one) => out(one, "was caught by the border"));
          play.tell(who, "§cOutside the border!", BORDER_HURT + 5);
        }
        if (isPlayer(body)) continue;
        // A bot: chests first, then the fight (always back inside the border).
        const loot = botLoot.get(who.key) ?? [];
        const weapon = bestWeapon(loot);
        botHold(play, who, weapon.id);
        if (t >= grace && hearts.botSwing(who, foesOf(who), weapon.hit, (one) => out(one, "is out"))) continue;
        const chest = loot.length < perChest * 2 ? nearestChest(chests, body.location) : undefined;
        if (chest && t < grace + 200) {
          if (botStep(play, who, chest.at, 0.22, 1.3)) {
            chest.opened = true;
            botLoot.set(who.key, [...loot, ...chest.loot]);
          }
          continue;
        }
        const foe = nearestOf(play, body.location, foesOf(who), who);
        const target: Vector3 = square(body.location, middle) > radius - 1 ? middle : (foe?.body.location ?? middle);
        botStep(play, who, target, 0.22, 1.8);
      }
      if (t % 5 === 0) play.clock(t < grace ? grace - t : total - t);
      return everyone.length > 1 ? sidesLeft() <= 1 : play.inPlay().length === 0;
    });
    // The chests go with the arena; empty them so nothing spills.
    for (const chest of chests) {
      try {
        blockAt(dimension, chest.at)?.getComponent("minecraft:inventory")?.container?.clearAll();
      } catch {
        // unloaded
      }
    }
    if (sides.every((side) => side.length === 1)) return { places: placesByOut(everyone.map((who) => who.key), outAt, (key) => hearts.health(everyone.find((who) => who.key === key)!)) };
    const left = sides.map((side) => side.filter((who) => !play.isOut(who)).reduce((sum, who) => sum + 100 + hearts.health(who), 0));
    return { winner: left[0] === left[1] ? undefined : left[0] > left[1] ? 0 : 1 };
  },
};

/** How far out a spot is on the square border: the farther of its x and z from the middle. */
function square(at: Vector3, middle: Vector3): number {
  return Math.max(Math.abs(at.x - middle.x), Math.abs(at.z - middle.z));
}

/**
 * The border as walls: each of its 4 sides a sheet of particles, drawn where someone still in is near
 * it (WALL_REACH along it, from under their feet to over their head), so it reads as a wall closing in.
 */
function showBorder(play: Play, middle: Vector3, radius: number): void {
  const sides = [
    { x: middle.x - radius, alongX: false },
    { x: middle.x + radius, alongX: false },
    { z: middle.z - radius, alongX: true },
    { z: middle.z + radius, alongX: true },
  ];
  for (const who of play.inPlay()) {
    const at = play.bodyOf(who)?.location;
    if (!at) continue;
    for (const side of sides) {
      const fixed = side.alongX ? side.z! : side.x!;
      // Too far from this side to see it: nothing drawn for them.
      if (Math.abs((side.alongX ? at.z : at.x) - fixed) > WALL_REACH) continue;
      const center = side.alongX ? at.x : at.z;
      const lo = Math.max(center - WALL_REACH, (side.alongX ? middle.x : middle.z) - radius);
      const hi = Math.min(center + WALL_REACH, (side.alongX ? middle.x : middle.z) + radius);
      for (let along = lo; along <= hi; along += WALL_STEP) {
        for (let y = at.y - WALL_BELOW; y <= at.y + WALL_ABOVE; y += WALL_STEP) {
          try {
            play.dimension.spawnParticle(WALL_PARTICLE, side.alongX ? { x: along, y, z: fixed } : { x: fixed, y, z: along });
          } catch {
            // unloaded
          }
        }
      }
    }
  }
}

/**
 * Fire on the ground along the border's square: lit where the border is now, the line before put out as
 * it moves in. The ground under each block of the line is the highest block in the arena there.
 */
class BorderFire {
  /** The line lit now (keys of the fire's spots), and its spots. */
  private lit = new Map<string, Vector3>();
  private radius = -1;
  /** Each column's fire spot (or none), found once. */
  private readonly spots = new Map<string, Vector3 | null>();

  private readonly dimension: Dimension;
  private readonly min: Vector3;
  private readonly size: readonly number[];

  constructor(dimension: Dimension, min: Vector3, size: readonly number[]) {
    this.dimension = dimension;
    this.min = min;
    this.size = size;
  }

  /** The fire for a border `radius` round `middle`: moved when the border's moved a block, else relit where it went out when `keep`. */
  at(middle: Vector3, radius: number, keep: boolean): void {
    const r = Math.floor(radius);
    if (r === this.radius) {
      if (keep) for (const spot of this.lit.values()) if (blockId(this.dimension, spot) !== FIRE) setBlock(this.dimension, spot, FIRE);
      return;
    }
    this.radius = r;
    const next = new Map<string, Vector3>();
    const lo = { x: Math.floor(middle.x - r), z: Math.floor(middle.z - r) };
    const hi = { x: Math.floor(middle.x + r), z: Math.floor(middle.z + r) };
    for (let x = lo.x; x <= hi.x; x++) {
      for (let z = lo.z; z <= hi.z; z++) {
        if (x !== lo.x && x !== hi.x && z !== lo.z && z !== hi.z) continue;
        const spot = this.spotOf(x, z);
        if (spot) next.set(`${x},${z}`, spot);
      }
    }
    for (const [key, spot] of this.lit) if (!next.has(key) && blockId(this.dimension, spot) === FIRE) setBlock(this.dimension, spot, "minecraft:air");
    for (const spot of next.values()) setBlock(this.dimension, spot, FIRE);
    this.lit = next;
  }

  /** Puts the whole line out. */
  clear(): void {
    for (const spot of this.lit.values()) if (blockId(this.dimension, spot) === FIRE) setBlock(this.dimension, spot, "minecraft:air");
    this.lit.clear();
  }

  /** Where fire goes in a column: over its highest solid block in the arena (or in place of a plant on it); none over water, lava or nothing. */
  private spotOf(x: number, z: number): Vector3 | undefined {
    const key = `${x},${z}`;
    if (this.spots.has(key)) return this.spots.get(key) ?? undefined;
    let found: Vector3 | undefined;
    const inArena = x >= this.min.x && x < this.min.x + this.size[0] && z >= this.min.z && z < this.min.z + this.size[2];
    for (let y = this.min.y + this.size[1] - 1; inArena && y >= this.min.y; y--) {
      const id = blockId(this.dimension, { x, y, z });
      if (id === "" || id === "minecraft:air" || id.includes("leaves")) continue;
      if (/water|lava/.test(id)) break;
      if (THIN.test(id)) continue;
      const above = { x, y: y + 1, z };
      const over = blockId(this.dimension, above);
      if (over === "minecraft:air" || THIN.test(over)) found = above;
      break;
    }
    this.spots.set(key, found ?? null);
    return found;
  }
}

function nearestChest(chests: { at: Spot; opened: boolean; loot: string[] }[], from: Vector3) {
  let best: { at: Spot; opened: boolean; loot: string[] } | undefined;
  let gap = Infinity;
  for (const chest of chests) {
    if (chest.opened) continue;
    const d = flat(chest.at, from);
    if (d < gap) {
      gap = d;
      best = chest;
    }
  }
  return best;
}
