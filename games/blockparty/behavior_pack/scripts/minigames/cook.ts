// Country-Side Cooking (its id stays cook; FFA; docs/plans/block-party-minigames.md): one big farm and
// kitchen everyone shares. A villager asks for a dish and everyone races to make it from what the
// farm gives, then hands it over; each request scores by order of delivery (3, 2, 1), nobody shown
// who's ahead. Most points after the requests wins. Recipes and sources are
// games/blockparty/minigames/cook.json's.
// What to do is always in sight: the dish over the villager and top right, and the step papers
// filling the player's inventory (the 27 slots above the hotbar): a paper a step, the step they're
// on named yellow, a done step turned into a map named green. The step they're on sparkles for them
// alone (its crops, animals and blocks), and any step can be worked ahead.
// Only the hotbar holds things: the papers and locked fillers take every other slot, so nothing
// lands there. The inventory screen still opens (no script can stop it), only to read the papers.
// The farm: crops in the Crop fields (a use or a punch gives one, the crop back to its first stage
// and growing again over the Regrow setting; pumpkins and melons gone and back; sugar cane and the
// pond's kelp cut to their bottom block and growing back up), the Mushroom patch (back in 2 s),
// animals roaming from their spawns (pigs, rabbits, sheep and chickens punched for meat die and are
// back in 3 s; an empty hand on a chicken gives an egg, on a cow beef; a bucket on a cow milk),
// beehives (a bottle on a full one, its honey shown filling up again), apple and cocoa crates,
// cabinets (a use finds a bowl, a bucket or a bottle, restocked a while after), and the barrel by
// the pond (a fishing rod; a cast at the pond catches a fish, the next 5 s later).
// The kitchen, the custom blocks pack's blocks run by this script (a use on one is canceled before
// the pack's own right-click): stoves always lit; cooking pots private (each player's own contents
// in each pot, told to them alone, its smoke and sparkles shown to them alone; a mix that makes a
// dish cooks); skillets shared and shown (what's on one is drawn on it; cooked in 3 s, then burnt if
// nobody takes it in time, and anyone can take it); cutting boards shown the same way, cut with the
// wooden sword everyone gets; sinks fill buckets and bottles; trash cans take what's in hand.
// Dropped things are fair game for the mice (the game's silverfish), which eat them, bite now and
// then (a push) and die to one hit. Nothing is eaten or drunk. Bots walk the farm and the kitchen
// and deliver after a time around a good player's.
import { BlockVolume, EntityComponentTypes, ItemLockMode, ItemStack, system, world, type Entity, type Player, type Vector3 } from "@minecraft/server";
import type { Who } from "../bots.ts";
import file from "../../../minigames/cook.json";
import { MARKUP } from "./arenas.ts";
import { blockAt, blockId, botArm, botHold, botLook, botStep, botWait, everyTick, flat, inside, item, onPlan, pick, placesBy, removeEntity, setBlock, sideMap, spawnIn, winnerBy } from "./common.ts";
import { inOrder, type MinigameDef, type Outcome, type Play, type Spot, type WorldBox } from "./kit.ts";
import { sfx } from "../sounds.ts";

interface Ingredient {
  id: string;
  chopped?: boolean;
}
interface Dish {
  id: string;
  name: string;
  in: string;
  from: Ingredient[];
}
interface Crop {
  block: string;
  item: string;
  /** Its growth state when grown (wheat and the rest). */
  grown?: number;
  /** Sugar cane and kelp: cut back to the bottom block, growing back up. */
  column?: boolean;
  /** Mushrooms: back in MUSHROOM_TICKS. */
  quick?: boolean;
}
interface Animal {
  /** Its spawns' mark. */
  mark: string;
  /** A punch kills it and gives this. */
  punch?: string;
  /** A use with an empty hand gives this. */
  hand?: string;
  /** A use with a bucket gives this. */
  bucket?: string;
}
export const DISHES: readonly Dish[] = file.dishes;
const SKILLET: Readonly<Record<string, string>> = file.skillet;
const CHOP: readonly string[] = file.chop;
const CROPS: readonly Crop[] = file.crops;
const ANIMALS: Readonly<Record<string, Animal>> = file.animals;
const CABINET_ITEMS: readonly string[] = file.cabinets;
const CRATES: Readonly<Record<string, string>> = file.crates;
const FISH: readonly string[] = file.fish;

const POT = "minecade:cooking_pot";
const SKILLET_BLOCK = "minecade:skillet";
const STOVE = "minecade:stove";
const BOARD = "minecade:cutting_board";
const SINK = "minecade:sink";
const TRASH = "minecade:trash_bin";
/** The game's own invisible entity over each station: its name tag, a use or hit on it, and what's on it drawn (DISPLAY). */
const STATION = "blockparty:kitchen_station";
/** The mice: the game's silverfish (the servers play on Peaceful, which removes vanilla's). */
const MOUSE = "blockparty:silverfish";

type Kind = "pot" | "skillet" | "board" | "sink" | "trash";
/** The kitchen blocks the game runs wherever they stand in the arena, marked or not. */
const BLOCK_KINDS: Readonly<Record<string, Kind>> = { [POT]: "pot", [SKILLET_BLOCK]: "skillet", [BOARD]: "board", [SINK]: "sink", [TRASH]: "trash" };
/** The marks that make any block a station. */
const MARK_KINDS: Readonly<Record<string, Kind>> = { [MARKUP.pots]: "pot", [MARKUP.skillets]: "skillet", [MARKUP.boards]: "board", [MARKUP.sinks]: "sink", [MARKUP.trash]: "trash" };
/** What each station's name tag says when there's nothing on it. */
const TITLES: Readonly<Record<Kind, string>> = { pot: "Cooking pot", skillet: "Skillet", board: "Cutting board", sink: "Sink", trash: "Trash can" };
/**
 * What a skillet or cutting board can show on it, in the order of the station's textures
 * (resource_pack/entity/kitchen_station.entity.json): its blockparty:shows property is the index, 0
 * nothing. Chopped things never sit on a board (they go straight to the cutter).
 */
export const DISPLAY: readonly string[] = [
  "",
  "minecraft:carrot",
  "minecraft:apple",
  "minecraft:pumpkin",
  "minecraft:melon_slice",
  "minecraft:beef",
  "minecraft:cooked_beef",
  "minecraft:porkchop",
  "minecraft:cooked_porkchop",
  "minecraft:chicken",
  "minecraft:cooked_chicken",
  "minecraft:mutton",
  "minecraft:cooked_mutton",
  "minecraft:rabbit",
  "minecraft:cooked_rabbit",
  "minecraft:salmon",
  "minecraft:cooked_salmon",
  "minecraft:cod",
  "minecraft:cooked_cod",
  "minecraft:potato",
  "minecraft:baked_potato",
  "minecraft:kelp",
  "minecraft:dried_kelp",
  "minecraft:charcoal",
];

const SUGAR = "minecraft:sugar";
const CANE = "minecraft:sugar_cane";
const BREAD = "minecraft:bread";
const WHEAT = "minecraft:wheat";
const WATER_BUCKET = "minecraft:water_bucket";
const POTION = "minecraft:potion";
const HONEY = "minecraft:honey_bottle";
const BUCKET = "minecraft:bucket";
const BOTTLE = "minecraft:glass_bottle";
const ROD = "minecraft:fishing_rod";
const SWORD = "minecraft:wooden_sword";
/** Burnt food: charcoal named after what burnt (a stand-in for the user's art). */
const BURNT = "minecraft:charcoal";
/** A step paper, and a done step's map. */
const PAPER = "minecraft:paper";
const DONE = "minecraft:empty_map";
/** What fills the inventory slots the papers don't, so nothing but the hotbar holds things. */
const FILLER = "minecraft:light_gray_stained_glass_pane";
const HOTBAR = 9;
const INVENTORY = 36;

/** Ticks the skillet cooks, and hits a cut takes. */
const SKILLET_TICKS = 60;
const CHOPS = 3;
const CHOPPED = "Chopped ";
/** Points by order of delivery. */
const DELIVERY = [3, 2, 1];
/** A dish this server has no item for (a kitchen food the blocks pack's cut left out) is this, named after it. */
const STAND_IN = "minecraft:pumpkin_pie";
/** How close (blocks, flat) to the villager a player carrying the dish hands it over. */
const SERVE_REACH = 2.5;
/** A player's uses closer together than this (ticks) count once: a held button repeats. */
const USE_GAP = 4;
/** A punched animal is back after this (the user: 3 s). */
const RESPAWN = 60;
/** A picked mushroom is back after this (the user: a couple of seconds). */
const MUSHROOM_TICKS = 40;
/** A beehive fills again over this, a honey level at a time. */
const HIVE_TICKS = 100;
/** A searched cabinet restocks after this. */
const CABINET_TICKS = 100;
/** The next fish bites this long after a catch (the user: 5 s). */
const FISH_TICKS = 100;
/** A killed mouse is back after this; how far (blocks) one smells a dropped item, and its step (every other tick). */
const MOUSE_BACK = 200;
const MOUSE_SMELL = 10;
const MOUSE_STEP = 0.3;
/** A mouse next to someone bites at these odds a second, then waits; the push's strength. */
const BITE_REACH = 1.5;
const BITE_ODDS = 0.25;
const BITE_GAP = 60;
const BITE_PUSH = 0.8;
/** The step's sparkles: at most this many, the nearest. */
const SPARKLES = 8;
/** What the pot gives back with its dish, for each bucket or bottle that went in. */
const EMPTIES: Readonly<Record<string, string>> = {
  "minecraft:milk_bucket": BUCKET,
  "minecraft:water_bucket": BUCKET,
  "minecraft:potion": BOTTLE,
  "minecraft:honey_bottle": BOTTLE,
};
/** The ingredients whose ids say them badly. */
const NAMES: Readonly<Record<string, string>> = {
  "minecraft:milk_bucket": "milk",
  "minecraft:potion": "water bottle",
  "minecraft:melon_block": "melon",
  "minecraft:carrots": "carrot",
  "minecraft:potatoes": "potato",
};

function keyOf(at: Vector3): string {
  return `${Math.floor(at.x)},${Math.floor(at.y)},${Math.floor(at.z)}`;
}

function named(id: string): string {
  return id.replace(/^[a-z_]+:/, "").replace(/_block$/, "").replace(/_/g, " ");
}

function nameOf(id: string): string {
  return NAMES[id] ?? named(id);
}

function capital(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** "2 chopped apples", "3 milk", "sugar". */
function counted(name: string, count: number): string {
  if (count <= 1) return name;
  return `${count} ${/(s|milk|kelp|wheat|sugar|beef|mutton|salmon|cod)$/.test(name) ? name : `${name}s`}`;
}

/** An ingredient's key: its id, with a star when chopped. */
function keyFor(id: string, chopped: boolean): string {
  return `${id}${chopped ? "*" : ""}`;
}

function nameOfKey(key: string): string {
  return key.endsWith("*") ? `chopped ${nameOf(key.slice(0, -1))}` : nameOf(key);
}

/** Keys, each with how many, in their first order. */
function tally(keys: readonly string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1);
  return counts;
}

/** A list's ingredients, each with how many, in their first order. */
function countsOf(from: readonly Ingredient[]): Map<string, number> {
  return tally(from.map((one) => keyFor(one.id, one.chopped === true)));
}

/** A mix's key (any order): what a pot holds, or what a recipe takes. */
function mixKey(counts: ReadonlyMap<string, number>): string {
  return [...counts]
    .map(([key, count]) => `${key}x${count}`)
    .sort()
    .join(",");
}

/** The pot dish a mix makes, if any. */
export function dishFor(counts: ReadonlyMap<string, number>): Dish | undefined {
  if (counts.size === 0) return undefined;
  const mix = mixKey(counts);
  return DISHES.find((dish) => dish.in === "pot" && mixKey(countsOf(dish.from)) === mix);
}

/** What's in a list, for a line: "2 chopped apples, sugar, wheat". */
function listOf(counts: ReadonlyMap<string, number>): string {
  return [...counts].map(([key, count]) => counted(nameOfKey(key), count)).join(", ");
}

/** A dish and its recipe, short, for everyone's top right line. */
export function recipeLine(dish: Dish): string {
  const where = dish.in === "pot" ? "" : " (crafting table)";
  return dish.from.length > 0 ? `${dish.name}${where}: ${listOf(countsOf(dish.from))}` : `${dish.name}${where}`;
}

const rawOf = (id: string): string | undefined => Object.entries(SKILLET).find(([, cooked]) => cooked === id)?.[0];
const animalFor = (id: string): [string, Animal] | undefined => Object.entries(ANIMALS).find(([, animal]) => animal.punch === id || animal.hand === id || animal.bucket === id);

/** How to get an ingredient (its key), each line a step of the way, for its paper. */
export function howTo(key: string): string[] {
  if (key.endsWith("*")) return [...howTo(key.slice(0, -1)), "Cut it on a cutting board with your wooden sword"];
  const raw = rawOf(key);
  if (raw) return [...howTo(raw), `Cook it on a skillet; take it before it burns`];
  if (key === SUGAR) return [...howTo(CANE), "Craft it into sugar"];
  if (key === BREAD) return [...howTo(WHEAT), "Craft 3 wheat into bread"];
  if (key === WATER_BUCKET || key === POTION) return [...howTo(key === POTION ? BOTTLE : BUCKET), "Fill it at a sink"];
  if (key === HONEY) return [...howTo(BOTTLE), "Use it on a full beehive"];
  if (CABINET_ITEMS.includes(key)) return [`Search the cabinets for a ${nameOf(key)}`];
  if (FISH.includes(key)) return ["Take the fishing rod from the barrel", "Cast it at the pond"];
  if (Object.values(CRATES).includes(key)) return [`Take some from the ${nameOf(key)} crates`];
  const animal = animalFor(key);
  if (animal) {
    const [type, info] = animal;
    if (info.bucket === key) return [...howTo(BUCKET), `Use it on a ${named(type)}`];
    if (info.hand === key) return [`Use an empty hand on a ${named(type)}`];
    return [`Punch a ${named(type)}`];
  }
  const crop = CROPS.find((one) => one.item === key);
  if (crop) return [crop.quick ? "Pick it in the mushroom patch" : crop.block === "minecraft:kelp" ? "Cut it in the pond" : "Harvest it in the fields"];
  return [];
}

/** A step of a dish: an ingredient to get (its key, how many), cooking or crafting it, then serving it. */
export interface Step {
  key?: string;
  count: number;
  title: string;
  how: string[];
}

/** A dish's steps, each a paper: its ingredients, then cooking (or crafting) it, then the villager. */
export function stepsOf(dish: Dish): Step[] {
  const steps: Step[] = [...countsOf(dish.from)].map(([key, count]) => ({ key, count, title: `Get ${counted(nameOfKey(key), count)}`, how: howTo(key) }));
  steps.push(
    dish.in === "pot"
      ? { count: 0, title: "Cook it in a pot", how: ["Use a pot holding each thing", "Only you see what's in your pot", "An empty hand takes it out"] }
      : { count: 0, title: "Craft it", how: ["At a crafting table, from your hotbar"] },
  );
  steps.push({ count: 0, title: `Hand ${dish.name} to the villager`, how: ["Use the villager, or walk up to it"] });
  return steps;
}

/** A step's paper: pending white, the one you're on yellow, done a map named green. Locked in its slot. */
function paperOf(step: Step, index: number, state: "done" | "now" | "later"): ItemStack {
  const stack = new ItemStack(state === "done" ? DONE : PAPER, 1);
  stack.nameTag = `${state === "done" ? "§a" : state === "now" ? "§e" : "§f"}${index + 1}. ${step.title}${state === "done" ? " (done)" : ""}`;
  stack.setLore(step.how.map((line) => `§7${line}`));
  stack.lockMode = ItemLockMode.slot;
  return stack;
}

function fillerItem(): ItemStack {
  const stack = new ItemStack(FILLER, 1);
  stack.nameTag = "§7Hotbar only";
  stack.lockMode = ItemLockMode.slot;
  return stack;
}

/** A dish's item, or the stand-in named after it. */
function dishStack(dish: Dish): ItemStack {
  try {
    return new ItemStack(dish.id, 1);
  } catch {
    const stack = new ItemStack(STAND_IN, 1);
    stack.nameTag = dish.name;
    return stack;
  }
}

function isDish(stack: ItemStack, dish: Dish): boolean {
  return stack.typeId === dish.id || (stack.typeId === STAND_IN && stack.nameTag === dish.name);
}

function containerOf(player: Player) {
  try {
    return player.getComponent(EntityComponentTypes.Inventory)?.container;
  } catch {
    return undefined;
  }
}

/** The item in a player's hand, and ways to take one of it, swap one for another, or throw it all away. */
function hand(player: Player): { item: ItemStack | undefined; free: ItemStack | undefined; take: () => void; swap: (id: string) => void; clear: () => void } {
  const container = containerOf(player);
  const slot = player.selectedSlotIndex;
  const held = container?.getItem(slot);
  const take = () => {
    if (!container || !held) return;
    if (held.amount > 1) {
      held.amount -= 1;
      container.setItem(slot, held);
    } else container.setItem(slot, undefined);
  };
  return {
    item: held,
    // What the kitchen can take: never the sword or a paper.
    free: held && held.lockMode === ItemLockMode.none ? held : undefined,
    take,
    swap: (id) => {
      if (!container || !held) return;
      try {
        if (held.amount > 1) {
          take();
          giveItem(player, id);
        } else container.setItem(slot, new ItemStack(id, 1));
      } catch {
        // an item this server doesn't know
      }
    },
    clear: () => container?.setItem(slot, undefined),
  };
}

/** Straight into the player's hotbar; what doesn't fit drops at their feet (for the mice). */
function giveStack(player: Player, stack: ItemStack): void {
  try {
    const left = containerOf(player)?.addItem(stack);
    if (left) player.dimension.spawnItem(left, player.location);
  } catch {
    // gone
  }
}

function giveItem(player: Player, id: string, chopped = false): void {
  try {
    const stack = new ItemStack(id, 1);
    if (chopped) stack.nameTag = `${CHOPPED}${nameOf(id)}`;
    giveStack(player, stack);
  } catch {
    // an item this server doesn't know
  }
}

function giveKey(player: Player, key: string): void {
  giveItem(player, key.endsWith("*") ? key.slice(0, -1) : key, key.endsWith("*"));
}

/** What a player's hotbar holds, by ingredient key (chopped ones starred), with how many. */
function hotbarOf(player: Player): Map<string, number> {
  const counts = new Map<string, number>();
  const container = containerOf(player);
  if (!container) return counts;
  for (let slot = 0; slot < HOTBAR; slot++) {
    const stack = container.getItem(slot);
    if (!stack) continue;
    const key = keyFor(stack.typeId, stack.nameTag?.startsWith(CHOPPED) === true);
    counts.set(key, (counts.get(key) ?? 0) + stack.amount);
  }
  return counts;
}

/** A progress bar for a name tag: done of total, in ten marks. */
function bar(done: number, total: number): string {
  const filled = Math.max(0, Math.min(10, Math.round((done / Math.max(1, total)) * 10)));
  return `§6${"|".repeat(filled)}§8${"|".repeat(10 - filled)}§r`;
}

/** A kitchen block the game runs, and what's on it. */
interface Station {
  kind: Kind;
  at: Vector3;
  /** The game's entity over it, what its name tag says, and what it shows (DISPLAY's index). */
  entity?: Entity;
  label?: string;
  shows?: number;
  /** No new entity before this tick (one failed to spawn). */
  retry?: number;
  /** A skillet's: what's on it cooking (from when until when), what's cooked, when it burns, and whether it has. */
  raw?: string;
  from?: number;
  until?: number;
  done?: string;
  burnAt?: number;
  burnt?: boolean;
  /** A board's: what's on it, and the cuts so far. */
  item?: string;
  chops?: number;
}

/** A player's own contents of one pot: what went in, the dish cooking, or the dish done (the empties back with it). */
interface Pot {
  items: string[];
  cooking?: { dish: Dish; from: number; until: number };
  ready?: Dish;
}

/** A crop growing back: its block (a column's bottom one), its full growth or height, the stage shown. */
interface Regrowing {
  at: Vector3;
  crop: Crop;
  from: number;
  until: number;
  full: number;
  stage: number;
  /** A whole block's (pumpkin, melon, mushroom) own, put back when it's done. */
  id?: string;
  states?: Record<string, string | number | boolean>;
}

export const COOK: MinigameDef = {
  id: "cook",
  name: "Country-Side Cooking",
  kind: "ffa",
  rules: "Make the dish the villager asks for from the farm and the kitchen, and hand it over. First served scores the most.",
  tutorial: [
    {
      objective:
        "The villager asks for a dish. Your inventory holds its steps as papers; the step you're on sparkles. Gather from the farm, cook in the kitchen and bring the dish to the villager. Only your hotbar holds things. Throw away junk in a trash can: the mice eat what's dropped, and bite.",
      controls: [
        { input: "use", what: "Harvest, search cabinets, use the kitchen" },
        { input: "attack", what: "Punch animals and crops, cut with the sword" },
        { input: "move", what: "Work the farm and the kitchen" },
      ],
    },
  ],
  ...onPlan("cook"),
  problem(field) {
    if (!field.points(MARKUP.villager)[0]) return "its arena map has no Villager";
    if (field.points(MARKUP.cabinets).length === 0) return "its arena map has no Cabinets";
    return field.points(MARKUP.pots).length > 0 ? undefined : "its arena map has no Cooking pots";
  },
  spawns(field, sides) {
    return inOrder(field.spawns, sides);
  },
  async play(play: Play): Promise<Outcome> {
    const { field, scope, dimension, sides } = play;
    const box: WorldBox = { min: field.min, max: { x: field.min.x + field.size[0] - 1, y: field.min.y + field.size[1] - 1, z: field.min.z + field.size[2] - 1 } };
    const everyone = sides.flat();
    const sideOf = sideMap(sides);
    const requests = play.setting("requests");
    const requestTime = play.setting("requestTime") * 20;
    const cookTime = play.setting("cookTime") * 20;
    const regrow = play.setting("regrow") * 20;
    const burnTicks = play.setting("burnTime") * 20;
    const miceCount = play.setting("mice");
    const scores = sides.map(() => 0);
    const lastUse = new Map<string, number>();
    let open = false;
    const whoIs = (player: Player): Who | undefined => everyone.find((one) => one.player?.id === player.id);
    const whoByKey = (key: string): Who | undefined => everyone.find((one) => one.key === key);
    /** Whether a use now is a new one (a held button repeats). */
    const fresh = (player: Player): boolean => {
      const last = lastUse.get(player.id);
      if (last !== undefined && system.currentTick - last < USE_GAP) return false;
      lastUse.set(player.id, system.currentTick);
      return true;
    };
    const middleOf = (at: Vector3, dy = 0): Vector3 => ({ x: Math.floor(at.x) + 0.5, y: Math.floor(at.y) + dy, z: Math.floor(at.z) + 0.5 });
    const sound = (id: string, at: Vector3, volume = 0.7) => {
      try {
        dimension.playSound(sfx(id), middleOf(at, 0.5), { volume });
      } catch {
        // unloaded
      }
    };
    /** A particle over a block, `dy` up, somewhere within `spread` of its middle. */
    const puff = (id: string, at: Vector3, dy: number, spread = 0.25) => {
      try {
        const middle = middleOf(at, dy);
        dimension.spawnParticle(id, { x: middle.x + (Math.random() - 0.5) * spread * 2, y: middle.y, z: middle.z + (Math.random() - 0.5) * spread * 2 });
      } catch {
        // unloaded
      }
    };
    /** A particle only one player sees. */
    const mine = (player: Player, id: string, at: Vector3) => {
      try {
        player.spawnParticle(id, at);
      } catch {
        // gone
      }
    };
    const withState = (at: Vector3, name: string, value: string | number) => {
      try {
        const block = blockAt(dimension, at);
        if (block) block.setPermutation(block.permutation.withState(name as never, value as never));
      } catch {
        // no such state, or unloaded
      }
    };
    const scan = (typeId: string, within: WorldBox): Vector3[] => {
      try {
        return [...dimension.getBlocks(new BlockVolume(within.min, within.max), { includeTypes: [typeId] }, false).getBlockLocationIterator()];
      } catch {
        // not a block this server knows, or unloaded
        return [];
      }
    };

    // ---- The marks --------------------------------------------------------------------------
    /** A marked block: the mark's own block, or the one under it when the mark stands on top of it. */
    const markedBlock = (spot: Vector3): Vector3 => {
      const at = { x: Math.floor(spot.x), y: Math.floor(spot.y), z: Math.floor(spot.z) };
      return blockId(dimension, at) === "minecraft:air" ? { ...at, y: at.y - 1 } : at;
    };
    const marked = (name: string): Vector3[] => field.points(name).map(markedBlock);
    const byMark = new Map<string, string>();
    for (const name of [MARKUP.cabinets, MARKUP.appleCrates, MARKUP.cocoaCrates, MARKUP.hives, MARKUP.barrel, MARKUP.crafting]) for (const at of marked(name)) byMark.set(keyOf(at), name);
    const craftSpots = marked(MARKUP.crafting);
    const barrels = marked(MARKUP.barrel);
    const ponds = field.regions(MARKUP.pond);
    const villagerSpot = field.points(MARKUP.villager)[0];
    const villager = villagerSpot ? spawnIn(play, "blockparty:villager", villagerSpot, villagerSpot.yaw, "") : undefined;

    // ---- The stations -----------------------------------------------------------------------
    const stations = new Map<string, Station>();
    const byEntity = new Map<string, Station>();
    const addStation = (at: Vector3, kind: Kind) => {
      const key = keyOf(at);
      if (!stations.has(key)) stations.set(key, { kind, at: { x: Math.floor(at.x), y: Math.floor(at.y), z: Math.floor(at.z) } });
    };
    for (const [name, kind] of Object.entries(MARK_KINDS)) for (const at of marked(name)) addStation(at, kind);
    for (const [typeId, kind] of Object.entries(BLOCK_KINDS)) for (const at of scan(typeId, box)) addStation(at, kind);
    // Stoves are always lit (the user).
    for (const at of scan(STOVE, box)) withState(at, "minecade:lit", "true");
    const spotsOf = (kind: Kind): Vector3[] => [...stations.values()].filter((station) => station.kind === kind).map((station) => station.at);
    /** A station's entity, spawned again if it's gone. */
    const ensure = (station: Station): Entity | undefined => {
      if (station.entity?.isValid) return station.entity;
      if (station.retry !== undefined && system.currentTick < station.retry) return undefined;
      const entity = spawnIn(play, STATION, middleOf(station.at), undefined, TITLES[station.kind]);
      if (!entity) {
        station.retry = system.currentTick + 100;
        return undefined;
      }
      if (station.kind === "sink" || station.kind === "trash") {
        try {
          entity.triggerEvent("blockparty:tall");
        } catch {
          // stays short
        }
      }
      station.entity = entity;
      station.label = TITLES[station.kind];
      station.shows = 0;
      byEntity.set(entity.id, station);
      return entity;
    };
    const label = (station: Station, text: string) => {
      const entity = ensure(station);
      if (!entity || station.label === text) return;
      try {
        entity.nameTag = text;
        station.label = text;
      } catch {
        // gone
      }
    };
    /** What's drawn on a skillet or board, like an item frame's. */
    const show = (station: Station, id: string | undefined) => {
      const index = Math.max(0, DISPLAY.indexOf(id ?? ""));
      const entity = ensure(station);
      if (!entity || station.shows === index) return;
      try {
        entity.setProperty("blockparty:shows", index);
        station.shows = index;
      } catch {
        // gone
      }
    };
    /** Done: a sound and a burst of sparkles over it. */
    const cue = (station: Station) => {
      sound("random.orb", station.at, 0.8);
      for (let i = 0; i < 6; i++) puff("minecraft:villager_happy", station.at, 0.9, 0.35);
    };
    /** A station's name tag, what it shows, its particles and its timers, every other tick. */
    const tickStation = (station: Station, now: number, tick: number) => {
      switch (station.kind) {
        case "skillet": {
          if (station.raw && station.until !== undefined && now >= station.until) {
            station.done = SKILLET[station.raw];
            station.raw = station.until = station.from = undefined;
            station.burnAt = now + burnTicks;
            cue(station);
          }
          if (station.done && !station.burnt && now >= (station.burnAt ?? now)) {
            station.burnt = true;
            sound("random.fizz", station.at, 0.6);
          }
          show(station, station.burnt ? BURNT : (station.done ?? station.raw));
          if (station.raw) {
            if (tick % 4 === 0) puff("minecraft:basic_smoke_particle", station.at, 0.4, 0.2);
            return label(station, `${capital(nameOf(station.raw))}\n${bar(now - (station.from ?? now), (station.until ?? now) - (station.from ?? now))}`);
          }
          if (station.burnt) {
            if (tick % 10 === 0) puff("minecraft:basic_smoke_particle", station.at, 0.5, 0.2);
            return label(station, `Burnt ${nameOf(station.done ?? "")}\nTrash it`);
          }
          if (station.done) return label(station, `${capital(nameOf(station.done))}\nReady: take it before it burns`);
          return label(station, TITLES.skillet);
        }
        case "board":
          show(station, station.item);
          return label(station, station.item ? `${capital(nameOf(station.item))}\nCut with the sword: ${station.chops ?? 0} of ${CHOPS}` : TITLES.board);
        default:
          return label(station, TITLES[station.kind]);
      }
    };
    const clearStation = (station: Station) => {
      station.raw = station.from = station.until = station.done = station.burnAt = station.item = undefined;
      station.burnt = false;
      station.chops = 0;
    };
    const chop = (who: Who, player: Player, station: Station) => {
      if (!station.item) return;
      if (hand(player).item?.typeId !== SWORD) return play.tell(who, "Cut it with your wooden sword.", 40);
      station.chops = (station.chops ?? 0) + 1;
      sound("dig.wood", station.at);
      puff("minecraft:critical_hit_emitter", station.at, 0.3, 0.1);
      if (station.chops >= CHOPS) {
        const id = station.item;
        station.item = undefined;
        station.chops = 0;
        giveItem(player, id, true);
        play.tell(who, `${CHOPPED}${nameOf(id)}!`, 40);
      }
      tickStation(station, system.currentTick, 1);
    };

    // ---- The pots: each player's own --------------------------------------------------------
    const pots = new Map<string, Map<string, Pot>>();
    const potOf = (station: Station, who: Who): Pot => {
      const key = keyOf(station.at);
      let byWho = pots.get(key);
      if (!byWho) pots.set(key, (byWho = new Map()));
      let pot = byWho.get(who.key);
      if (!pot) byWho.set(who.key, (pot = { items: [] }));
      return pot;
    };
    const ownPots = (who: Who): Pot[] => [...pots.values()].flatMap((byWho) => byWho.get(who.key) ?? []);
    const usePot = (who: Who, player: Player, station: Station) => {
      const pot = potOf(station, who);
      const now = system.currentTick;
      if (pot.ready) {
        giveStack(player, dishStack(pot.ready));
        for (const key of pot.items) giveKey(player, key);
        play.tell(who, `You took the ${pot.ready.name} out.`, 40);
        pot.ready = undefined;
        pot.items = [];
        sound("random.pop", station.at);
        return;
      }
      if (pot.cooking) return play.tell(who, `Your ${pot.cooking.dish.name}: ${bar(now - pot.cooking.from, pot.cooking.until - pot.cooking.from)}`, 40);
      const held = hand(player);
      if (!held.free) {
        if (pot.items.length === 0) return play.tell(who, "Use the pot holding an ingredient. Only you see what's in yours.", 50);
        for (const key of pot.items) giveKey(player, key);
        pot.items = [];
        return play.tell(who, "You took everything back out of your pot.", 40);
      }
      if (pot.items.length >= 9) return play.tell(who, "Your pot is full. An empty hand takes it all out.", 40);
      pot.items.push(keyFor(held.free.typeId, held.free.nameTag?.startsWith(CHOPPED) === true));
      held.take();
      sound("random.pop", station.at);
      const match = dishFor(tally(pot.items));
      if (match) {
        pot.cooking = { dish: match, from: now, until: now + cookTime };
        sound("bubble.pop", station.at);
        return play.tell(who, `Your pot is cooking ${match.name}!`, 50);
      }
      play.tell(who, `Your pot: ${listOf(tally(pot.items))}`, 50);
    };
    const tickPots = (now: number, tick: number) => {
      for (const [key, byWho] of pots) {
        const station = stations.get(key);
        if (!station) continue;
        for (const [whoKey, pot] of byWho) {
          const who = whoByKey(whoKey);
          const player = who?.player;
          if (pot.cooking && now >= pot.cooking.until) {
            pot.ready = pot.cooking.dish;
            pot.items = pot.items.flatMap((item) => (EMPTIES[item] ? [EMPTIES[item]] : []));
            pot.cooking = undefined;
            if (who) play.tell(who, `Your ${pot.ready.name} is ready in the pot!`, 60);
            try {
              player?.playSound(sfx("random.orb"), { volume: 0.8 });
            } catch {
              // gone
            }
          }
          if (!player?.isValid) continue;
          if (pot.cooking) mine(player, "minecraft:basic_smoke_particle", middleOf(station.at, 1));
          else if (pot.ready && tick % 20 === 0) mine(player, "minecraft:villager_happy", middleOf(station.at, 1));
        }
      }
    };

    /** A use on a station (its entity, or its block where the entity didn't catch it). */
    const useStation = (who: Who, player: Player, station: Station) => {
      const held = hand(player);
      const now = system.currentTick;
      switch (station.kind) {
        case "pot":
          return usePot(who, player, station);
        case "skillet": {
          if (station.done) {
            if (station.burnt) {
              const burnt = new ItemStack(BURNT, 1);
              burnt.nameTag = `Burnt ${nameOf(station.done)}`;
              giveStack(player, burnt);
            } else giveItem(player, station.done);
            clearStation(station);
            sound("random.pop", station.at);
            break;
          }
          if (station.raw) return play.tell(who, "Still cooking. Stay close, or someone may take it!", 40);
          const cooked = held.free ? SKILLET[held.free.typeId] : undefined;
          if (!held.free || !cooked) return play.tell(who, "A skillet cooks raw meat, fish, potatoes and kelp.", 50);
          station.raw = held.free.typeId;
          station.from = now;
          station.until = now + SKILLET_TICKS;
          station.burnt = false;
          held.take();
          sound("block.campfire.crackle", station.at);
          break;
        }
        case "board": {
          if (station.item) return chop(who, player, station);
          if (!held.free || !CHOP.includes(held.free.typeId)) return play.tell(who, "A cutting board cuts carrots, apples, pumpkins and melon slices.", 50);
          if (held.free.nameTag?.startsWith(CHOPPED)) return play.tell(who, "That's cut already.", 30);
          station.item = held.free.typeId;
          station.chops = 0;
          held.take();
          sound("random.pop", station.at);
          play.tell(who, "Now cut it with your wooden sword.", 40);
          break;
        }
        case "sink": {
          if (held.item?.typeId === BUCKET) {
            held.swap(WATER_BUCKET);
            sound("bucket.fill_water", station.at);
          } else if (held.item?.typeId === BOTTLE) {
            held.swap(POTION);
            sound("bottle.fill", station.at);
          } else play.tell(who, "The sink fills buckets and bottles.", 40);
          break;
        }
        case "trash": {
          if (!held.free) return play.tell(who, "Hold what you want to throw away.", 40);
          held.clear();
          sound("random.fizz", station.at, 0.5);
          puff("minecraft:basic_smoke_particle", station.at, 1.0, 0.2);
          break;
        }
      }
      tickStation(station, system.currentTick, 1);
    };

    // ---- Crops ------------------------------------------------------------------------------
    // Any crop block in the arena is harvested by hand (a use, or a punch): one of it, then back to
    // its first stage, growing again. The marked boxes say where they are (sparkles, bots, the menu).
    const cropOf = (typeId: string) => CROPS.find((one) => one.block === typeId);
    const columnOf = (at: Vector3, block: string): { base: Vector3; height: number } => {
      let y = Math.floor(at.y);
      const x = Math.floor(at.x);
      const z = Math.floor(at.z);
      while (y > box.min.y && blockId(dimension, { x, y: y - 1, z }) === block) y--;
      const base = { x, y, z };
      let height = 1;
      while (blockId(dimension, { x, y: y + height, z }) === block) height++;
      return { base, height };
    };
    /** The crops the boxes hold, by the item they give (a column's bottom block), and each column's full height. */
    const cropSpots = new Map<string, Vector3[]>();
    const heights = new Map<string, number>();
    for (const name of [MARKUP.fields, MARKUP.mushrooms, MARKUP.pond]) {
      for (const region of field.regions(name)) {
        for (const crop of CROPS) {
          for (const at of scan(crop.block, region)) {
            if (crop.column) {
              if (blockId(dimension, { ...at, y: at.y - 1 }) === crop.block) continue;
              heights.set(keyOf(at), columnOf(at, crop.block).height);
            }
            cropSpots.set(crop.item, [...(cropSpots.get(crop.item) ?? []), at]);
          }
        }
      }
    }
    const regrowing = new Map<string, Regrowing>();
    /** Cuts a crop back; `player` (when it's a player's) gets one of it. */
    const harvest = (at: Vector3, crop: Crop, who?: Who, player?: Player): void => {
      const now = system.currentTick;
      let base = { x: Math.floor(at.x), y: Math.floor(at.y), z: Math.floor(at.z) };
      let height = 1;
      if (crop.column) ({ base, height } = columnOf(at, crop.block));
      const key = keyOf(base);
      const growing = () => {
        if (who) play.tell(who, "Growing back...", 20);
      };
      if (regrowing.has(key) || (crop.column && height <= 1)) return growing();
      const block = blockAt(dimension, base);
      if (!block) return;
      const entry: Regrowing = { at: base, crop, from: now, until: now + Math.max(20, crop.quick ? MUSHROOM_TICKS : regrow), full: 1, stage: 0 };
      if (crop.grown !== undefined) {
        if (Number(block.permutation.getAllStates()["growth"] ?? crop.grown) < crop.grown) return growing();
        entry.full = crop.grown;
        withState(base, "growth", 0);
      } else if (crop.column) {
        entry.full = Math.max(heights.get(key) ?? height, height);
        entry.stage = 1;
        // Top down, so nothing above a gap pops off as a dropped item.
        for (let y = height - 1; y >= 1; y--) setBlock(dimension, { ...base, y: base.y + y }, crop.block === "minecraft:kelp" ? "minecraft:water" : "minecraft:air");
      } else {
        entry.id = block.typeId;
        entry.states = block.permutation.getAllStates();
        setBlock(dimension, base, "minecraft:air");
      }
      regrowing.set(key, entry);
      if (player) giveItem(player, crop.item);
      sound("random.pop", base, 0.5);
    };
    const tickRegrow = (now: number) => {
      for (const [key, entry] of regrowing) {
        const done = now >= entry.until;
        const share = done ? 1 : (now - entry.from) / (entry.until - entry.from);
        if (entry.crop.grown !== undefined) {
          const stage = Math.floor(entry.full * share);
          if (stage !== entry.stage) withState(entry.at, "growth", (entry.stage = stage));
        } else if (entry.crop.column) {
          const stage = 1 + Math.floor((entry.full - 1) * share);
          for (let y = entry.stage; y < stage; y++) setBlock(dimension, { ...entry.at, y: entry.at.y + y }, entry.crop.block);
          entry.stage = Math.max(entry.stage, stage);
        } else if (done) setBlock(dimension, entry.at, entry.id ?? entry.crop.block, entry.states);
        if (done) regrowing.delete(key);
      }
    };

    // ---- Animals and mice -------------------------------------------------------------------
    /** The animals, free to roam from their spawns; one punched for meat is back there after RESPAWN. */
    const beasts: { type: string; spot: Spot; entity?: Entity; back?: number }[] = [];
    for (const [type, info] of Object.entries(ANIMALS)) for (const spot of field.points(info.mark)) beasts.push({ type, spot, entity: spawnIn(play, type, spot, spot.yaw) });
    const tickBeasts = (now: number) => {
      for (const beast of beasts) {
        if (beast.entity?.isValid) continue;
        beast.entity = undefined;
        beast.back ??= now + RESPAWN;
        if (now < beast.back) continue;
        beast.entity = spawnIn(play, beast.type, beast.spot, beast.spot.yaw);
        beast.back = undefined;
      }
    };
    const holes = field.points(MARKUP.mice);
    const mice: { entity?: Entity; back?: number; bit?: number }[] = holes.length > 0 ? Array.from({ length: miceCount }, (_, i) => ({ back: system.currentTick + i * 20 })) : [];
    /** The dropped items in the arena (refreshed now and then): the mice's food. */
    let loose: Entity[] = [];
    const findLoose = () => {
      try {
        const middle = { x: (box.min.x + box.max.x) / 2, y: (box.min.y + box.max.y) / 2, z: (box.min.z + box.max.z) / 2 };
        loose = dimension.getEntities({ type: "minecraft:item", location: middle, maxDistance: field.size[0] + field.size[1] + field.size[2] }).filter((one) => inside(box, one.location, 1));
      } catch {
        loose = [];
      }
    };
    const tickMice = (now: number) => {
      for (const mouse of mice) {
        const body = mouse.entity;
        if (!body?.isValid) {
          mouse.entity = undefined;
          mouse.back ??= now + MOUSE_BACK;
          if (now >= mouse.back) {
            mouse.entity = spawnIn(play, MOUSE, pick(holes, play.random));
            mouse.back = undefined;
          }
          continue;
        }
        const at = body.location;
        let food: Entity | undefined;
        let gap = MOUSE_SMELL;
        for (const one of loose) {
          if (!one.isValid || Math.abs(one.location.y - at.y) > 3) continue;
          const away = flat(at, one.location);
          if (away < gap) [food, gap] = [one, away];
        }
        if (!food) continue;
        if (gap < 0.8) {
          removeEntity(food);
          sound("random.eat", at, 0.6);
          continue;
        }
        const step = Math.min(MOUSE_STEP, gap) / gap;
        try {
          body.tryTeleport({ x: at.x + (food.location.x - at.x) * step, y: at.y, z: at.z + (food.location.z - at.z) * step }, { checkForBlocks: true, facingLocation: food.location });
        } catch {
          // gone
        }
      }
    };
    /** Now and then a mouse next to someone bites: a push. */
    const bite = (now: number) => {
      for (const mouse of mice) {
        const body = mouse.entity;
        if (!body?.isValid || now < (mouse.bit ?? 0) + BITE_GAP) continue;
        const victim = everyone.find((who) => {
          const target = play.bodyOf(who);
          return target && flat(target.location, body.location) <= BITE_REACH && Math.abs(target.location.y - body.location.y) <= 1.5;
        });
        if (!victim || play.random() >= BITE_ODDS) continue;
        mouse.bit = now;
        play.push(victim, body.location, BITE_PUSH);
        play.tell(victim, "A mouse bit you!", 30);
        sound("mob.silverfish.say", body.location);
      }
    };

    // ---- Cabinets, hives, crates, the barrel ------------------------------------------------
    const cabinets = new Map(marked(MARKUP.cabinets).map((at) => [keyOf(at), { at, item: pick(CABINET_ITEMS, play.random) as string | undefined, back: undefined as number | undefined }]));
    const hives = new Map(marked(MARKUP.hives).map((at) => [keyOf(at), { at, level: 5, next: 0 }]));
    for (const hive of hives.values()) withState(hive.at, "honey_level", 5);
    const fishAt = new Map<string, number>();
    const tickRestock = (now: number) => {
      for (const cabinet of cabinets.values()) {
        if (cabinet.item || now < (cabinet.back ?? 0)) continue;
        cabinet.item = pick(CABINET_ITEMS, play.random);
      }
      // A beehive's honey shows filling up again, a level at a time.
      for (const hive of hives.values()) {
        if (hive.level >= 5 || now < hive.next) continue;
        hive.level++;
        hive.next = now + HIVE_TICKS / 5;
        withState(hive.at, "honey_level", hive.level);
      }
    };
    const useMarked = (who: Who, player: Player, at: Vector3, mark: string) => {
      const now = system.currentTick;
      const key = keyOf(at);
      if (mark === MARKUP.cabinets) {
        const cabinet = cabinets.get(key);
        if (!cabinet) return;
        if (!cabinet.item) return play.tell(who, "Empty. It restocks soon.", 30);
        giveItem(player, cabinet.item);
        play.tell(who, `You found a ${nameOf(cabinet.item)}.`, 30);
        cabinet.item = undefined;
        cabinet.back = now + CABINET_TICKS;
        return sound("random.chestopen", at, 0.5);
      }
      if (mark === MARKUP.appleCrates || mark === MARKUP.cocoaCrates) {
        giveItem(player, CRATES[mark]);
        return sound("random.pop", at, 0.5);
      }
      if (mark === MARKUP.hives) {
        const hive = hives.get(key);
        if (!hive) return;
        if (hive.level < 5) return play.tell(who, `Not full yet (${hive.level} of 5).`, 30);
        const held = hand(player);
        if (held.item?.typeId !== BOTTLE) return play.tell(who, "Use a glass bottle on it (the cabinets have them).", 40);
        held.swap(HONEY);
        hive.level = 0;
        hive.next = now + HIVE_TICKS / 5;
        withState(at, "honey_level", 0);
        return sound("bottle.fill", at);
      }
      if (mark === MARKUP.barrel) {
        if (hotbarOf(player).has(ROD)) return play.tell(who, "Cast your fishing rod at the pond.", 40);
        giveItem(player, ROD);
        play.tell(who, "A fishing rod! Cast it at the pond.", 40);
        return sound("random.chestopen", at, 0.5);
      }
    };
    const fish = (who: Who, player: Player) => {
      const now = system.currentTick;
      const byPond = ponds.length > 0 ? ponds.some((pond) => inside(pond, player.location, 4)) : barrels.some((at) => flat(at, player.location) <= 8);
      if (!byPond) return play.tell(who, "Fish at the pond.", 30);
      const next = fishAt.get(player.id) ?? 0;
      if (now < next) return play.tell(who, `The next bite comes in ${Math.ceil((next - now) / 20)} s.`, 20);
      const caught = pick(FISH, play.random);
      giveItem(player, caught);
      fishAt.set(player.id, now + FISH_TICKS);
      sound("random.splash", player.location, 0.6);
      play.tell(who, `You caught a ${nameOf(caught)}!`, 40);
    };

    // ---- Events -----------------------------------------------------------------------------
    // A use on a crop, a station or a marked block in the arena is the game's: canceled before the
    // blocks pack (or vanilla) does anything, then done here. Crafting tables stay vanilla's.
    scope.subscribeBefore(world.beforeEvents.playerInteractWithBlock, (event) => {
      const at = { ...event.block.location };
      if (!inside(box, at)) return;
      const key = keyOf(at);
      const crop = cropOf(event.block.typeId);
      const mark = byMark.get(key);
      const station = stations.get(key);
      if ((!crop && !mark && !station) || mark === MARKUP.crafting) return;
      event.cancel = true;
      if (!event.isFirstEvent || !open) return;
      const player = event.player;
      system.run(() => {
        const who = whoIs(player);
        if (!who || !player.isValid) return;
        if (station) return useStation(who, player, station);
        if (crop) return harvest(at, crop, who, player);
        if (mark) useMarked(who, player, at, mark);
      });
    });
    // Nothing in the arena breaks; a crop broken (where a break reaches the script) is harvested.
    scope.subscribeBefore(world.beforeEvents.playerBreakBlock, (event) => {
      if (!inside(box, event.block.location)) return;
      event.cancel = true;
      const crop = cropOf(event.block.typeId);
      if (!crop || !open) return;
      const at = { ...event.block.location };
      const player = event.player;
      system.run(() => {
        const who = whoIs(player);
        if (who && player.isValid) harvest(at, crop, who, player);
      });
    });
    // A punch on a crop harvests it; on a cutting board, cuts.
    scope.subscribe(world.afterEvents.entityHitBlock, ({ damagingEntity, hitBlock }) => {
      if (damagingEntity.typeId !== "minecraft:player" || !open) return;
      const player = damagingEntity as Player;
      const who = whoIs(player);
      if (!who) return;
      const crop = cropOf(hitBlock.typeId);
      if (crop) return harvest(hitBlock.location, crop, who, player);
      const station = stations.get(keyOf(hitBlock.location));
      if (station?.kind === "board") chop(who, player, station);
    });
    // A use on an entity: a station's, an animal, a mouse or the villager is the game's.
    scope.subscribeBefore(world.beforeEvents.playerInteractWithEntity, (event) => {
      const { player, target } = event;
      const station = byEntity.get(target.id);
      const beast = beasts.find((one) => one.entity?.id === target.id);
      const isVillager = villager?.id === target.id;
      if (!station && !beast && !isVillager && target.typeId !== MOUSE) return;
      event.cancel = true;
      if (!open || !fresh(player)) return;
      system.run(() => {
        const who = whoIs(player);
        if (!who || !player.isValid) return;
        if (station) return useStation(who, player, station);
        if (isVillager) {
          if (!serve(who, player)) play.tell(who, `The villager wants ${dish.name}.`, 40);
          return;
        }
        if (!beast?.entity?.isValid) return;
        const info = ANIMALS[beast.type];
        const held = hand(player);
        if (info.bucket && held.item?.typeId === BUCKET) {
          held.swap(info.bucket);
          sound("mob.cow.milk", beast.entity.location);
        } else if (info.hand && !held.free) {
          giveItem(player, info.hand);
          sound("random.pop", beast.entity.location, 0.5);
        } else play.tell(who, info.punch ? "Punch it for its meat." : "Use a bucket on it for milk, or an empty hand.", 40);
      });
    });
    // Hits: a board cuts; an animal gives its meat and is back later; a mouse dies.
    scope.subscribe(world.afterEvents.entityHitEntity, ({ damagingEntity, hitEntity }) => {
      if (damagingEntity.typeId !== "minecraft:player" || !open) return;
      const player = damagingEntity as Player;
      const who = whoIs(player);
      if (!who) return;
      const station = byEntity.get(hitEntity.id);
      if (station) {
        if (station.kind === "board") chop(who, player, station);
        return;
      }
      if (hitEntity.typeId === MOUSE) {
        sound("mob.silverfish.kill", hitEntity.location);
        puff("minecraft:basic_smoke_particle", hitEntity.location, 0.3);
        return removeEntity(hitEntity);
      }
      const beast = beasts.find((one) => one.entity?.isValid && one.entity.id === hitEntity.id);
      if (!beast) return;
      const meat = ANIMALS[beast.type].punch;
      if (!meat) return play.tell(who, "Use a bucket on it for milk, or an empty hand.", 40);
      giveItem(player, meat);
      sound("random.pop", hitEntity.location, 0.6);
      puff("minecraft:basic_smoke_particle", hitEntity.location, 0.5, 0.4);
      removeEntity(beast.entity);
      beast.entity = undefined;
      beast.back = system.currentTick + RESPAWN;
    });
    // Nothing is eaten or drunk (milk, water bottles and honey are ingredients); the rod catches fish.
    scope.subscribeBefore(world.beforeEvents.itemUse, (event) => {
      if (!whoIs(event.source)) return;
      event.cancel = true;
      if (event.itemStack.typeId !== ROD || !open || !fresh(event.source)) return;
      const player = event.source;
      system.run(() => {
        const who = whoIs(player);
        if (who && player.isValid) fish(who, player);
      });
    });

    // ---- Serving ----------------------------------------------------------------------------
    let dish: Dish = DISHES[0];
    let steps: Step[] = [];
    let delivered: number[] = [];
    const served = (side: number) => {
      delivered.push(side);
      scores[side] += DELIVERY[delivered.length - 1] ?? 0;
      for (const who of sides[side]) if (who.player) play.tell(who, `Served ${dish.name}!`, 60);
      if (villager?.isValid) {
        sound("random.levelup", villager.location, 0.6);
        for (let i = 0; i < 8; i++) puff("minecraft:villager_happy", villager.location, 1.6, 0.4);
      }
    };
    /** A player hands over the dish if their hotbar holds it. */
    const serve = (who: Who, player: Player): boolean => {
      const side = sideOf.get(who.key) ?? -1;
      if (side < 0 || delivered.includes(side)) return false;
      const container = containerOf(player);
      if (!container) return false;
      for (let slot = 0; slot < HOTBAR; slot++) {
        const stack = container.getItem(slot);
        if (!stack || !isDish(stack, dish)) continue;
        if (stack.amount > 1) {
          stack.amount -= 1;
          container.setItem(slot, stack);
        } else container.setItem(slot, undefined);
        served(side);
        return true;
      }
      return false;
    };
    const serveNear = () => {
      if (!villagerSpot) return;
      for (const who of everyone) {
        const body = who.player;
        if (!body?.isValid || flat(body.location, villagerSpot) > SERVE_REACH || Math.abs(body.location.y - villagerSpot.y) > 2) continue;
        serve(who, body);
      }
    };

    // ---- The step papers, and the step's sparkles -------------------------------------------
    const laid = new Map<string, string>();
    /** Lays a player's papers (when a step changed) and returns the step they're on, with what they have. */
    const papers = (who: Who, player: Player): { now: number; have: Map<string, number> } => {
      const have = hotbarOf(player);
      for (const pot of ownPots(who)) for (const key of pot.items) have.set(key, (have.get(key) ?? 0) + 1);
      const container = containerOf(player);
      let inHand = false;
      for (let slot = 0; slot < HOTBAR && container; slot++) {
        const stack = container.getItem(slot);
        if (stack && isDish(stack, dish)) inHand = true;
      }
      const inPot = ownPots(who).some((pot) => pot.ready === dish || pot.cooking?.dish === dish);
      const done = delivered.includes(sideOf.get(who.key) ?? -1);
      const states = steps.map((step, i) => {
        if (done) return true;
        if (i === steps.length - 1) return false;
        if (inHand) return true;
        if (i === steps.length - 2) return inPot;
        return inPot || (have.get(step.key ?? "") ?? 0) >= step.count;
      });
      const now = states.indexOf(false);
      const signature = `${dish.id}:${states.map(Number).join("")}`;
      if (container && laid.get(who.key) !== signature) {
        laid.set(who.key, signature);
        for (let slot = HOTBAR; slot < INVENTORY; slot++) {
          const i = slot - HOTBAR;
          try {
            container.setItem(slot, i < steps.length ? paperOf(steps[i], i, states[i] ? "done" : i === now ? "now" : "later") : fillerItem());
          } catch {
            // an item this server doesn't know
          }
        }
      }
      return { now, have };
    };
    /** Over each block, where its sparkles go. */
    const blocks = (list: readonly Vector3[]): Vector3[] => list.map((at) => middleOf(at, 1.2));
    /** Where an ingredient comes from, by what the player already has: the next place to go. */
    const route = (key: string, have: ReadonlyMap<string, number>): Vector3[] => {
      const has = (id: string) => (have.get(id) ?? 0) > 0;
      const cabinetSpots = blocks([...cabinets.values()].map((one) => one.at));
      if (key.endsWith("*")) {
        const raw = key.slice(0, -1);
        return has(raw) ? blocks(spotsOf("board")) : route(raw, have);
      }
      const raw = rawOf(key);
      if (raw) return has(raw) ? blocks(spotsOf("skillet")) : route(raw, have);
      if (key === SUGAR) return has(CANE) ? blocks(craftSpots) : route(CANE, have);
      if (key === BREAD) return has(WHEAT) ? blocks(craftSpots) : route(WHEAT, have);
      if (key === WATER_BUCKET) return has(BUCKET) ? blocks(spotsOf("sink")) : cabinetSpots;
      if (key === POTION) return has(BOTTLE) ? blocks(spotsOf("sink")) : cabinetSpots;
      if (key === HONEY) return has(BOTTLE) ? blocks([...hives.values()].map((one) => one.at)) : cabinetSpots;
      if (CABINET_ITEMS.includes(key)) return cabinetSpots;
      if (FISH.includes(key)) return has(ROD) ? ponds.map((pond) => ({ x: (pond.min.x + pond.max.x + 1) / 2, y: pond.max.y + 1.2, z: (pond.min.z + pond.max.z + 1) / 2 })) : blocks(barrels);
      const crate = Object.keys(CRATES).find((mark) => CRATES[mark] === key);
      if (crate) return blocks(marked(crate));
      const animal = animalFor(key);
      if (animal) {
        if (animal[1].bucket === key && !has(BUCKET)) return cabinetSpots;
        return beasts.flatMap((beast) => (beast.type === animal[0] && beast.entity?.isValid ? [{ ...beast.entity.location, y: beast.entity.location.y + 1.4 }] : []));
      }
      return blocks(cropSpots.get(key) ?? []);
    };
    /** The step a player is on sparkles for them alone: its nearest places. */
    const sparkle = (player: Player, now: number, have: ReadonlyMap<string, number>) => {
      const step = steps[now];
      if (!step) return;
      const villagerTop = villager?.isValid ? [{ ...villager.location, y: villager.location.y + 2.2 }] : [];
      const targets = now === steps.length - 1 ? villagerTop : step.key === undefined ? blocks(dish.in === "pot" ? spotsOf("pot") : craftSpots) : route(step.key, have);
      const from = player.location;
      for (const at of [...targets].sort((a, b) => flat(a, from) - flat(b, from)).slice(0, SPARKLES)) mine(player, "minecraft:villager_happy", at);
    };

    // ---- The menu: only dishes the map can make ---------------------------------------------
    const canGet = (key: string): boolean => {
      if (key.endsWith("*")) return spotsOf("board").length > 0 && canGet(key.slice(0, -1));
      const raw = rawOf(key);
      if (raw) return spotsOf("skillet").length > 0 && canGet(raw);
      if (key === SUGAR || key === BREAD) return craftSpots.length > 0 && canGet(key === SUGAR ? CANE : WHEAT);
      if (key === WATER_BUCKET || key === POTION) return spotsOf("sink").length > 0 && canGet(key === POTION ? BOTTLE : BUCKET);
      if (key === HONEY) return hives.size > 0 && canGet(BOTTLE);
      if (CABINET_ITEMS.includes(key)) return cabinets.size > 0;
      if (FISH.includes(key)) return barrels.length > 0;
      const crate = Object.keys(CRATES).find((mark) => CRATES[mark] === key);
      if (crate) return field.points(crate).length > 0;
      const animal = animalFor(key);
      if (animal) return beasts.some((beast) => beast.type === animal[0]) && (animal[1].bucket !== key || canGet(BUCKET));
      return (cropSpots.get(key)?.length ?? 0) > 0;
    };
    const offered = DISHES.filter((one) => (one.in === "pot" ? spotsOf("pot").length > 0 : craftSpots.length > 0) && one.from.every((each) => canGet(keyFor(each.id, each.chopped === true))));
    const menu = offered.length > 0 ? offered : DISHES;

    // ---- Bots -------------------------------------------------------------------------------
    // They walk the farm and kitchen as players would: to a crop (harvesting it, so it grows back), an
    // animal, a cabinet, a crate or a station, a look and a swing there, a moment, then the next;
    // an all-bot side delivers at a time drawn around a good player's.
    const jobs = new Map<string, { to: Vector3; crop?: Crop; until?: number }>();
    const nextJob = (): { to: Vector3; crop?: Crop } => {
      const crops = [...cropSpots.entries()].flatMap(([id, list]) => list.map((at) => ({ to: at, crop: CROPS.find((one) => one.item === id) })));
      const places: { to: Vector3; crop?: Crop }[] = [
        ...crops,
        ...[...stations.values()].map((station) => ({ to: station.at })),
        ...[...cabinets.values()].map((one) => ({ to: one.at })),
        ...beasts.flatMap((beast) => (beast.entity?.isValid ? [{ to: { ...beast.entity.location } }] : [])),
      ];
      return pick(places, play.random) ?? { to: villagerSpot ?? field.spawns[0] };
    };
    const work = (tick: number, botAt: ReadonlyMap<number, number>) => {
      sides.forEach((side, s) => {
        if ((botAt.get(s) ?? -1) < 0 || delivered.includes(s)) return;
        for (const who of side) {
          const body = play.bodyOf(who);
          if (!body) continue;
          let job = jobs.get(who.key);
          if (!job || (job.until !== undefined && tick >= job.until)) {
            job = nextJob();
            jobs.set(who.key, job);
          }
          if (job.until !== undefined) continue;
          if (!botStep(play, who, { x: job.to.x + 0.5, y: body.location.y, z: job.to.z + 0.5 }, undefined, 1.4) && flat(body.location, job.to) > 1.8) continue;
          job.until = tick + botWait(play, 20 + Math.floor(play.random() * 25));
          botLook(play, who, job.to);
          botArm(play, who);
          if (job.crop && cropOf(blockId(dimension, job.to)) === job.crop) harvest(job.to, job.crop);
        }
      });
    };

    for (const who of everyone) play.give(who, item(SWORD), 0);
    for (let request = 1; request <= requests && !scope.disposed; request++) {
      dish = pick(menu, play.random);
      steps = stepsOf(dish);
      delivered = [];
      for (const station of stations.values()) {
        clearStation(station);
        tickStation(station, system.currentTick, 1);
      }
      pots.clear();
      laid.clear();
      open = true;
      try {
        if (villager?.isValid) villager.nameTag = dish.name;
      } catch {
        // gone
      }
      play.status(recipeLine(dish));
      play.notice(`Request ${request}: ${dish.name}!\nYour steps are papers in your inventory`, 120);
      // An all-bot side's delivery time: a Medium bot's (botWait), so a slower level can miss a request.
      const botAt = new Map(sides.map((side, s) => [s, side.every((who) => !who.player) ? botWait(play, Math.floor(requestTime * (0.35 + play.random() * 0.45))) : -1]));
      for (const who of everyone) if (!who.player) botHold(play, who, SWORD);
      await everyTick(play, requestTime, (tick) => {
        const now = system.currentTick;
        work(tick, botAt);
        if (tick % 2 === 0) {
          for (const station of stations.values()) tickStation(station, now, tick);
          tickMice(now);
        }
        if (tick % 5 === 0) {
          tickBeasts(now);
          serveNear();
          play.clock(requestTime - tick);
        }
        if (tick % 10 === 0) {
          findLoose();
          tickRegrow(now);
          tickRestock(now);
          tickPots(now, tick);
          for (const who of everyone) {
            const player = who.player;
            if (!player?.isValid) continue;
            const step = papers(who, player);
            sparkle(player, step.now, step.have);
          }
        }
        if (tick % 20 === 0) bite(now);
        // All-bot sides deliver at their time, the dish held up to the villager.
        for (const [side, at] of botAt) {
          if (at < 0 || tick < at || delivered.includes(side)) continue;
          for (const who of sides[side]) {
            botHold(play, who, dish.id);
            if (villagerSpot) botLook(play, who, villagerSpot);
            botArm(play, who);
          }
          served(side);
        }
        return delivered.length >= sides.length;
      });
      open = false;
      play.clock(undefined);
      await scope.wait(30);
    }
    play.status("");
    if (sides.every((side) => side.length === 1)) return { places: placesBy(sides.map((side) => side[0].key), (key) => scores[sideOf.get(key) ?? 0]) };
    return { winner: winnerBy(scores) };
  },
};
