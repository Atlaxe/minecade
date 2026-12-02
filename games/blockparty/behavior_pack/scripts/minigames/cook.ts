// Cook's Request (FFA, and 2v2 by its teams; tiled; docs/plans/block-party-minigames.md): a kitchen
// each (each team's in a 2v2), with a few interactables that give the ingredients. A villager asks
// for a dish and everyone races to make it: take what the crops, animals and pantry chests give,
// prepare and cook it with the kitchen's blocks, then hand the dish to the villager (a use on it, or
// coming up to it with the dish). Each request scores by order of delivery (3, 2, 1), nobody shown
// who's ahead; then the kitchen resets for the next. Most points after the requests wins. Recipes
// and the rest are games/blockparty/minigames/cook.json's.
// What to make is always in sight: the dish's name over the villager, its recipe on everyone's top
// right line, and every recipe (with where each ingredient comes from) in the Recipes book each
// player gets in their last hotbar slot.
// The interactables: crops (a use harvests one by hand, as does a break or a hit where those reach
// the script: its crop given, the crop back to seeds, grown again after the Regrow setting), animals
// at the Animal spots (vanilla's, held still: slowness past walking, no particles, and a teleport
// back when pushed; a hit gives its meat and it comes back later; a bucket milks a cow, a use on a
// chicken gives an egg; vanilla's own uses on them, feeding and milking, never happen), pantry
// chests (filled each request).
// The kitchen is the custom blocks pack's, run by this script: a use on one of its blocks is
// canceled before the pack's own right-click (a pot's handle, a stove lit) can change it, and the
// game does its own. Each station has the game's own invisible entity over it, its name tag saying
// what's in it: the cooking pot's (blockparty:pot_storage) is a container, opened with a use: put a
// recipe's ingredients in, and on a stove it cooks (smoke and flame, the stove lit, a bar on the name
// tag), the dish left in the pot with the buckets and bottles back (sparkles while it waits). A use
// on the pot's block itself puts what's in your hand in. The others' (blockparty:kitchen_station)
// take uses and hits: a skillet on a stove cooks one raw thing in 3 seconds, a use taking it off; the
// cutting board takes one thing to chop, and three hits (or uses) chop it into your inventory; the
// sink fills buckets and bottles; the trash bin throws away what's in your hand. Nothing drinks or
// eats meanwhile (milk, water bottles and honey are ingredients). Bots work their kitchen's chests,
// stations, animals and villager, and deliver after a time around a good player's.
import { BlockVolume, EntityComponentTypes, ItemLockMode, ItemStack, system, world, type Container, type Entity, type Player, type Vector3 } from "@minecraft/server";
import type { Who } from "../bots.ts";
import file from "../../../minigames/cook.json";
import { MARKUP } from "./arenas.ts";
import { blockAt, blockId, botArm, botHold, botLook, botStep, botWait, everyTick, flat, inside, item, onPlan, pick, placesBy, removeEntity, setBlock, sideMap, spawnIn, tilesOf, winnerBy } from "./common.ts";
import { type Field, type MinigameDef, type Outcome, type Play, type WorldBox } from "./kit.ts";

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
export const DISHES: readonly Dish[] = file.dishes;
const SKILLET: Readonly<Record<string, string>> = file.skillet;
const CHOP: readonly string[] = file.chop;
const CROPS: readonly { block: string; item: string; grown?: number }[] = file.crops;
const ANIMALS: Readonly<Record<string, string>> = file.animals;
const PANTRY: readonly string[] = file.pantry;
const DECOYS: readonly string[] = file.decoys;

const POT = "minecade:cooking_pot";
const SKILLET_BLOCK = "minecade:skillet";
const STOVE = "minecade:stove";
const BOARD = "minecade:cutting_board";
const SINK = "minecade:sink";
const TRASH = "minecade:trash_bin";
/** The kitchen's blocks: a use on one is the game's, never the blocks pack's own (a pot's handle, a stove lit). */
const KITCHEN = new Set([POT, SKILLET_BLOCK, STOVE, BOARD, SINK, TRASH]);
/** The game's own invisible entities over the stations: the pot's container, and the others'. */
const POT_STORAGE = "blockparty:pot_storage";
const STATION = "blockparty:kitchen_station";

type Kind = "pot" | "skillet" | "board" | "sink" | "trash";
const KINDS: Readonly<Record<string, Kind>> = { [POT]: "pot", [SKILLET_BLOCK]: "skillet", [BOARD]: "board", [SINK]: "sink", [TRASH]: "trash" };
/** What each station's name tag says when there's nothing on it. */
const TITLES: Readonly<Record<Kind, string>> = { pot: "Cooking pot", skillet: "Skillet", board: "Cutting board", sink: "Sink", trash: "Trash bin" };

/** Ticks the skillet cooks, and hits a chop takes. */
const SKILLET_TICKS = 60;
const CHOPS = 3;
const CHOPPED = "Chopped ";
/** Points by order of delivery. */
const DELIVERY = [3, 2, 1];
/** A dish this server has no item for (a kitchen food the blocks pack's cut left out) is this, named after it. */
const STAND_IN = "minecraft:pumpkin_pie";
/** How close (blocks, flat) to their villager a player carrying the dish hands it over. */
const SERVE_REACH = 2.5;
/** A player's uses closer together than this (ticks) count once: a held button repeats. */
const USE_GAP = 4;
/** How long the animals are held still (they're spawned again each request). */
const HELD_TICKS = 20 * 60 * 10;
/** What the pot gives back with its dish, for each bucket or bottle that went in. */
const EMPTIES: Readonly<Record<string, string>> = {
  "minecraft:milk_bucket": "minecraft:bucket",
  "minecraft:water_bucket": "minecraft:bucket",
  "minecraft:potion": "minecraft:glass_bottle",
  "minecraft:honey_bottle": "minecraft:glass_bottle",
};
/** The ingredients whose ids say them badly. */
const NAMES: Readonly<Record<string, string>> = {
  "minecraft:milk_bucket": "milk",
  "minecraft:potion": "water bottle",
  "minecraft:glistering_melon_slice": "glistering melon",
  "minecraft:melon_block": "melon",
  "minecraft:carrots": "carrot",
  "minecraft:potatoes": "potato",
};
/** Items a use may still use (read): the Recipes book. Everything else in hand is the kitchen's, never eaten or drunk. */
const BOOKS = new Set(["minecraft:written_book", "minecraft:writable_book", "minecraft:book"]);
/** A written book's page holds this many characters at most. */
const PAGE = 256;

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

/** A list's ingredients, each with how many, in their first order. */
function countsOf(from: readonly Ingredient[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const one of from) {
    const key = keyFor(one.id, one.chopped === true);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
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

/** What's in a list, for a name tag or a line: "2 chopped apples, sugar, wheat". */
function listOf(counts: ReadonlyMap<string, number>): string {
  return [...counts].map(([key, count]) => counted(nameOfKey(key), count)).join(", ");
}

/** A dish and its recipe, short, for everyone's top right line. */
export function recipeLine(dish: Dish): string {
  const where = dish.in === "pot" ? "" : " (crafting table)";
  return dish.from.length > 0 ? `${dish.name}${where}: ${listOf(countsOf(dish.from))}` : `${dish.name}${where}`;
}

/** Where an ingredient comes from, for the recipe book. */
function sourceOf(one: Ingredient): string {
  const where = (id: string): string => {
    if (id === "minecraft:milk_bucket") return "a cow, with a bucket";
    if (id === "minecraft:water_bucket") return "the sink, with a bucket";
    if (id === "minecraft:potion") return "the sink, with a bottle";
    if (id === "minecraft:egg") return "a chicken";
    const raw = Object.entries(SKILLET).find(([, cooked]) => cooked === id)?.[0];
    if (raw) return `the skillet, from ${nameOf(raw)} (${where(raw)})`;
    const animal = Object.entries(ANIMALS).find(([, meat]) => meat === id)?.[0];
    if (animal) return `a ${named(animal)}`;
    if (CROPS.some((crop) => crop.item === id)) return PANTRY.includes(id) ? "the crops or the pantry" : "the crops";
    return "the pantry";
  };
  return one.chopped ? `${where(one.id)}, then the cutting board` : where(one.id);
}

/** Lines packed into a book's pages, each page at most PAGE characters. */
function pagesOf(lines: readonly string[]): string[] {
  const pages: string[] = [];
  let page = "";
  for (const line of lines) {
    const next = page === "" ? line : `${page}\n${line}`;
    if (next.length <= PAGE) {
      page = next;
      continue;
    }
    if (page !== "") pages.push(page);
    page = line.slice(0, PAGE);
  }
  if (page !== "") pages.push(page);
  return pages;
}

/** How the kitchen works: the book's first page (or two). */
const KITCHEN_HELP = [
  "§lYour kitchen§r",
  "Pot: open it and put a recipe in. On a stove it cooks; take the dish out.",
  "Skillet: use it with raw food; on a stove it cooks.",
  `Cutting board: put food on it, then hit it ${CHOPS} times.`,
  "Sink: fills a bucket or a bottle.",
  "Trash bin: throws away what you hold.",
  "Crops: use one to harvest it.",
  "Animals: hit one for its meat. A bucket on a cow gives milk, a use on a chicken an egg.",
  "Villager: bring it the dish.",
];

/** The recipe book's pages: the kitchen, then each dish with where its ingredients come from. */
export function recipePages(): string[] {
  const pages = pagesOf(KITCHEN_HELP);
  for (const dish of DISHES) {
    const lines = [`§l${dish.name}§r`, dish.in === "pot" ? "In the pot, on a stove" : "At the crafting table", ""];
    const firsts = new Map<string, Ingredient>();
    for (const one of dish.from) {
      const key = keyFor(one.id, one.chopped === true);
      if (!firsts.has(key)) firsts.set(key, one);
    }
    for (const [key, count] of countsOf(dish.from)) {
      const one = firsts.get(key);
      if (one) lines.push(`- ${counted(nameOfKey(key), count)}: ${sourceOf(one)}`);
    }
    pages.push(...pagesOf(lines));
  }
  return pages.slice(0, 50);
}

/** The Recipes book: a signed book of recipePages, kept in its slot; a named book with the recipes as lore where books can't be written. */
function recipeBook(): ItemStack {
  try {
    const book = new ItemStack("minecraft:writable_book", 1);
    const pages = book.getComponent("minecraft:book");
    if (pages) {
      pages.setContents(recipePages());
      try {
        pages.signBook("Recipes", "Cook");
      } catch {
        // left unsigned: still readable
      }
      book.lockMode = ItemLockMode.slot;
      return book;
    }
  } catch {
    // no book pages on this server
  }
  return item("minecraft:book", { name: "Recipes", lore: DISHES.slice(0, 20).map((dish) => recipeLine(dish).slice(0, 50)) });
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

function inventoryOf(entity: Entity | undefined): Container | undefined {
  try {
    return entity?.isValid ? entity.getComponent(EntityComponentTypes.Inventory)?.container : undefined;
  } catch {
    return undefined;
  }
}

/** What a container holds, by ingredient key (chopped ones starred), with how many. */
function contentsOf(container: Container): Map<string, number> {
  const counts = new Map<string, number>();
  for (let slot = 0; slot < container.size; slot++) {
    const stack = container.getItem(slot);
    if (!stack) continue;
    const key = keyFor(stack.typeId, stack.nameTag?.startsWith(CHOPPED) === true);
    counts.set(key, (counts.get(key) ?? 0) + stack.amount);
  }
  return counts;
}

/** The item in a player's hand, and ways to take one of it, swap one for another, or drop it all. */
function hand(player: Player): { item: ItemStack | undefined; slot: number; take: () => void; swap: (id: string) => void; clear: () => void } {
  const container = player.getComponent(EntityComponentTypes.Inventory)?.container;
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
    slot,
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

function giveItem(player: Player, id: string, chopped = false): void {
  try {
    const stack = new ItemStack(id, 1);
    if (chopped) stack.nameTag = `${CHOPPED}${nameOf(id)}`;
    player.getComponent(EntityComponentTypes.Inventory)?.container?.addItem(stack);
  } catch {
    // an item this server doesn't know
  }
}

/** A cooking bar for a name tag: done of total, in ten marks. */
function bar(done: number, total: number): string {
  const filled = Math.max(0, Math.min(10, Math.round((done / Math.max(1, total)) * 10)));
  return `§6${"|".repeat(filled)}§8${"|".repeat(10 - filled)}§r`;
}

/** The animals a dish's ingredients come from (cows for milk and beef, chickens for eggs). */
function animalsFor(dish: Dish): string[] {
  const wanted = new Set<string>();
  for (const one of dish.from) {
    const raw = Object.entries(SKILLET).find(([, cooked]) => cooked === one.id)?.[0] ?? one.id;
    const animal = Object.entries(ANIMALS).find(([, meat]) => meat === raw)?.[0];
    if (animal) wanted.add(animal);
    if (one.id === "minecraft:milk_bucket") wanted.add("minecraft:cow");
    if (one.id === "minecraft:egg") wanted.add("minecraft:chicken");
  }
  const list = [...wanted];
  return list.length > 0 ? list : ["minecraft:cow", "minecraft:chicken"];
}

/** A kitchen block the game runs, and what's on it. */
interface Station {
  kind: Kind;
  /** Its block. */
  at: Vector3;
  /** The side whose kitchen it's in. */
  tile: number;
  /** The game's entity over it, and what its name tag says. */
  entity?: Entity;
  label?: string;
  /** No new entity before this tick (one failed to spawn). */
  retry?: number;
  /** The pot's: the dish cooking (from its mix, from when until when), or the dish done and waiting. */
  cooking?: { dish: Dish; mix: string; from: number; until: number };
  ready?: Dish;
  /** The skillet's: what's on it cooking (from when until when), or what's cooked and waiting. */
  raw?: string;
  from?: number;
  until?: number;
  done?: string;
  /** The board's: what's on it, and the chops so far. */
  item?: string;
  chops?: number;
}

export const COOK: MinigameDef = {
  id: "cook",
  name: "Cook's Request",
  kind: "ffa",
  rules: "Make the dish the villager asks for in your kitchen and hand it over. First served scores the most.",
  tutorial: [
    {
      objective:
        "The villager asks for a dish: its recipe is top right, and every recipe is in your Recipes book. Gather from the crops, animals and pantry, cook it in your kitchen (pot, skillet, cutting board) and bring it to the villager. First served scores the most.",
      controls: [
        { input: "use", what: "Harvest, open the pot, use the kitchen" },
        { input: "attack", what: "Chop on the board, take an animal's meat" },
        { input: "move", what: "Work your kitchen" },
      ],
    },
  ],
  ...onPlan("cook"),
  problem(field) {
    if (!field.points(MARKUP.villager)[0]) return "its arena map has no Villager";
    return field.points(MARKUP.pantry).length > 0 ? undefined : "its arena map has no Pantry";
  },
  spawns(field, sides) {
    const tiles = tilesOf(field);
    return sides.map((count, i) => (tiles[i] ?? tiles[0]).spawns.slice(0, count));
  },
  async play(play: Play): Promise<Outcome> {
    const { field, scope, dimension, sides } = play;
    const tiles = tilesOf(field);
    const kitchens: Field[] = sides.map((_, i) => tiles[i] ?? tiles[0]);
    const boxOf = (tile: Field): WorldBox => ({ min: tile.min, max: { x: tile.min.x + tile.size[0] - 1, y: tile.min.y + tile.size[1] - 1, z: tile.min.z + tile.size[2] - 1 } });
    const sideOf = sideMap(sides);
    const tileAt = (at: Vector3) => kitchens.findIndex((tile) => inside(boxOf(tile), at));
    const requests = play.setting("requests");
    const requestTime = play.setting("requestTime") * 20;
    const cookTime = play.setting("cookTime") * 20;
    const regrow = play.setting("regrow") * 20;
    const scores = sides.map(() => 0);
    /** The kitchens' stations by block, and by their entity's id. */
    const stations = new Map<string, Station>();
    const byEntity = new Map<string, Station>();
    /** Each stove's own lit state, to go back to when nothing cooks on it. */
    const stoves = new Map<string, string>();
    const growing = new Set<string>();
    const lastUse = new Map<string, number>();
    /** Each kitchen's animals: the entity, what it is, its spot. */
    const animals: { entity: Entity | undefined; type: string; spot: Vector3; tile: number; back?: number }[] = [];
    const villagers = kitchens.map((tile) => {
      const spot = tile.points(MARKUP.villager)[0];
      return spot ? spawnIn(play, "blockparty:villager", spot, spot.yaw, "") : undefined;
    });
    let dish: Dish = pick(DISHES, play.random);
    let delivered: number[] = [];
    let open = false;
    const whoIs = (player: Player): Who | undefined => sides.flat().find((one) => one.player?.id === player.id);
    const sideOfPlayer = (player: Player): number => {
      const who = whoIs(player);
      return who ? (sideOf.get(who.key) ?? -1) : -1;
    };
    const ownsTile = (who: Who, at: Vector3) => tileAt(at) === sideOf.get(who.key);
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
        dimension.playSound(id, middleOf(at, 0.5), { volume });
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

    // ---- The stations ----------------------------------------------------------------------
    const stationAt = (at: Vector3, typeId: string): Station | undefined => {
      const key = keyOf(at);
      const known = stations.get(key);
      if (known) return known;
      const kind = KINDS[typeId];
      const tile = tileAt(at);
      if (!kind || tile < 0) return undefined;
      const station: Station = { kind, at: { x: Math.floor(at.x), y: Math.floor(at.y), z: Math.floor(at.z) }, tile };
      stations.set(key, station);
      return station;
    };
    // Every kitchen block the kitchens hold, found once (a block the server doesn't know is skipped).
    kitchens.forEach((tile, t) => {
      if (kitchens.indexOf(tile) !== t) return;
      const box = boxOf(tile);
      for (const typeId of Object.keys(KINDS)) {
        try {
          const found = dimension.getBlocks(new BlockVolume(box.min, box.max), { includeTypes: [typeId] }, false);
          for (const at of found.getBlockLocationIterator()) stationAt(at, typeId);
        } catch {
          // not a block this server knows, or unloaded
        }
      }
    });
    /** A station's entity, spawned again if it's gone. */
    const ensure = (station: Station): Entity | undefined => {
      if (station.entity?.isValid) return station.entity;
      if (station.retry !== undefined && system.currentTick < station.retry) return undefined;
      const entity = spawnIn(play, station.kind === "pot" ? POT_STORAGE : STATION, middleOf(station.at), undefined, TITLES[station.kind]);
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
    const onStove = (station: Station) => blockId(dimension, { x: station.at.x, y: station.at.y - 1, z: station.at.z }) === STOVE;
    /** A station's stove lit while it cooks, else as the map had it. */
    const heat = (station: Station, on: boolean) => {
      const below = { x: station.at.x, y: station.at.y - 1, z: station.at.z };
      const block = blockAt(dimension, below);
      if (block?.typeId !== STOVE) return;
      try {
        const states = block.permutation.getAllStates();
        const key = keyOf(below);
        if (!stoves.has(key)) stoves.set(key, String(states["minecade:lit"] ?? "false"));
        const lit = on ? "true" : (stoves.get(key) ?? "false");
        if (String(states["minecade:lit"]) !== lit) setBlock(dimension, below, STOVE, { ...states, "minecade:lit": lit });
      } catch {
        // unloaded
      }
    };
    /** Done: a sound and a burst of sparkles over it. */
    const cue = (station: Station) => {
      sound("random.orb", station.at, 0.8);
      for (let i = 0; i < 6; i++) puff("minecraft:villager_happy", station.at, 0.9, 0.35);
    };
    /** Cooking: smoke over it and flame at its foot, now and then. */
    const sizzle = (station: Station, dy: number) => {
      puff("minecraft:basic_smoke_particle", station.at, dy, 0.2);
      puff("minecraft:basic_flame_particle", station.at, 0.05, 0.35);
    };
    /** A station's name tag, its particles and its timers, every few ticks. */
    const tickStation = (station: Station, now: number, tick: number) => {
      switch (station.kind) {
        case "pot": {
          const container = inventoryOf(ensure(station));
          if (!container) return;
          const counts = contentsOf(container);
          if (station.ready) {
            const dish = station.ready;
            const there = [...counts.keys()].some((key) => key === dish.id || key === STAND_IN);
            if (there) {
              if (tick % 20 === 0) puff("minecraft:villager_happy", station.at, 0.9, 0.3);
              return label(station, `${dish.name}\nReady`);
            }
            station.ready = undefined;
          }
          if (station.cooking) {
            const cooking = station.cooking;
            if (mixKey(counts) !== cooking.mix) {
              // Something taken out or put in: it stops.
              station.cooking = undefined;
              heat(station, false);
            } else if (now >= cooking.until) {
              const empties: string[] = [];
              for (const [key, count] of counts) for (let i = 0; i < count; i++) if (EMPTIES[key]) empties.push(EMPTIES[key]);
              container.clearAll();
              container.setItem(0, dishStack(cooking.dish));
              empties.forEach((id, i) => {
                try {
                  container.setItem(i + 1, new ItemStack(id, 1));
                } catch {
                  // full, or unknown
                }
              });
              station.cooking = undefined;
              station.ready = cooking.dish;
              heat(station, false);
              cue(station);
              return label(station, `${cooking.dish.name}\nReady`);
            } else {
              sizzle(station, 1.0);
              return label(station, `${cooking.dish.name}\n${bar(now - cooking.from, cooking.until - cooking.from)}`);
            }
          }
          const match = dishFor(counts);
          if (match && onStove(station)) {
            station.cooking = { dish: match, mix: mixKey(counts), from: now, until: now + cookTime };
            heat(station, true);
            sound("bubble.pop", station.at);
            return label(station, `${match.name}\n${bar(0, 1)}`);
          }
          const what = counts.size > 0 ? `\n${capital(listOf(counts))}` : "";
          return label(station, `${TITLES.pot}${what}${match ? "\nNeeds a stove" : ""}`);
        }
        case "skillet": {
          if (station.raw && station.until !== undefined) {
            if (now >= station.until) {
              station.done = SKILLET[station.raw];
              station.raw = station.until = station.from = undefined;
              heat(station, false);
              cue(station);
            } else {
              if (tick % 4 === 0) sizzle(station, 0.4);
              return label(station, `${capital(nameOf(station.raw))}\n${bar(now - (station.from ?? now), station.until - (station.from ?? now))}`);
            }
          }
          if (station.done) {
            if (tick % 20 === 0) puff("minecraft:villager_happy", station.at, 0.5, 0.3);
            return label(station, `${capital(nameOf(station.done))}\nReady`);
          }
          return label(station, TITLES.skillet);
        }
        case "board":
          return label(station, station.item ? `${capital(nameOf(station.item))}\nHit to chop: ${station.chops ?? 0} of ${CHOPS}` : TITLES.board);
        default:
          return label(station, TITLES[station.kind]);
      }
    };
    const chop = (who: Who, player: Player, station: Station) => {
      if (!station.item) return;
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
    /** A use on a station (its entity, or its block where the entity didn't catch it). */
    const useStation = (who: Who, player: Player, station: Station) => {
      const held = hand(player);
      const now = system.currentTick;
      switch (station.kind) {
        case "pot": {
          // Its block, not its container: what's in the hand goes in, one at a time.
          const container = inventoryOf(ensure(station));
          if (!held.item || !container) return play.tell(who, "Open the pot to put things in.", 40);
          if (held.item.lockMode !== ItemLockMode.none) return;
          const one = held.item.clone();
          one.amount = 1;
          if (container.addItem(one)) return play.tell(who, "The pot is full.", 40);
          held.take();
          sound("random.pop", station.at);
          break;
        }
        case "skillet": {
          if (station.done) {
            giveItem(player, station.done);
            station.done = undefined;
            sound("random.pop", station.at);
            break;
          }
          if (station.raw) return play.tell(who, "Still cooking.", 30);
          const cooked = held.item ? SKILLET[held.item.typeId] : undefined;
          if (!held.item || !cooked) return play.tell(who, "The skillet cooks raw meat, fish, potatoes and kelp.", 50);
          if (!onStove(station)) return play.tell(who, "The skillet needs a stove under it.", 40);
          station.raw = held.item.typeId;
          station.from = now;
          station.until = now + SKILLET_TICKS;
          held.take();
          heat(station, true);
          sound("block.campfire.crackle", station.at);
          break;
        }
        case "board": {
          if (station.item) return chop(who, player, station);
          if (!held.item || !CHOP.includes(held.item.typeId)) return play.tell(who, "The board chops carrots, apples, pumpkins and melon slices.", 50);
          if (held.item.nameTag?.startsWith(CHOPPED)) return play.tell(who, "That's chopped already.", 30);
          station.item = held.item.typeId;
          station.chops = 0;
          held.take();
          sound("random.pop", station.at);
          play.tell(who, "Hit the board to chop it.", 40);
          break;
        }
        case "sink": {
          if (held.item?.typeId === "minecraft:bucket") {
            held.swap("minecraft:water_bucket");
            sound("bucket.fill_water", station.at);
          } else if (held.item?.typeId === "minecraft:glass_bottle") {
            held.swap("minecraft:potion");
            sound("bottle.fill", station.at);
          } else play.tell(who, "The sink fills buckets and bottles.", 40);
          break;
        }
        case "trash": {
          if (!held.item) return play.tell(who, "Hold what you want to throw away.", 40);
          if (held.item.lockMode !== ItemLockMode.none) return play.tell(who, "You need that.", 30);
          held.clear();
          sound("random.fizz", station.at, 0.5);
          puff("minecraft:basic_smoke_particle", station.at, 1.0, 0.2);
          break;
        }
      }
      tickStation(station, system.currentTick, 1);
    };

    // ---- Crops -----------------------------------------------------------------------------
    // Harvested by hand: a use (or a break or hit, where they reach the script) gives the crop and sets
    // it back to seeds, grown again after the Regrow setting. A pumpkin or melon just waits as long.
    const harvest = (who: Who, player: Player, at: Vector3, crop: { block: string; item: string; grown?: number }) => {
      const key = keyOf(at);
      if (!open || !ownsTile(who, at)) return;
      if (growing.has(key)) return play.tell(who, "Growing back...", 20);
      giveItem(player, crop.item);
      sound("random.pop", at, 0.5);
      growing.add(key);
      if (crop.grown !== undefined) setBlock(dimension, at, crop.block, { growth: 0 });
      scope.timeout(
        () => {
          growing.delete(key);
          if (crop.grown !== undefined) setBlock(dimension, at, crop.block, { growth: crop.grown });
        },
        Math.max(1, regrow),
      );
    };
    const cropOf = (typeId: string) => CROPS.find((one) => one.block === typeId);
    scope.subscribeBefore(world.beforeEvents.playerBreakBlock, (event) => {
      event.cancel = true;
      const crop = cropOf(event.block.typeId);
      if (!crop) return;
      const at = { ...event.block.location };
      const player = event.player;
      system.run(() => {
        const who = whoIs(player);
        if (who && player.isValid) harvest(who, player, at, crop);
      });
    });
    scope.subscribe(world.afterEvents.entityHitBlock, ({ damagingEntity, hitBlock }) => {
      if (damagingEntity.typeId !== "minecraft:player") return;
      const player = damagingEntity as Player;
      const who = whoIs(player);
      if (!who) return;
      const crop = cropOf(hitBlock.typeId);
      if (crop) return harvest(who, player, hitBlock.location, crop);
      const station = hitBlock.typeId === BOARD ? stationAt(hitBlock.location, BOARD) : undefined;
      if (station && open && ownsTile(who, station.at)) chop(who, player, station);
    });

    // ---- Uses ------------------------------------------------------------------------------
    // A use on a kitchen block or a crop in a kitchen is the game's: canceled before the blocks pack
    // (or vanilla) does anything, then done here.
    scope.subscribeBefore(world.beforeEvents.playerInteractWithBlock, (event) => {
      const typeId = event.block.typeId;
      const crop = cropOf(typeId);
      if (!KITCHEN.has(typeId) && !crop) return;
      const at = { ...event.block.location };
      if (tileAt(at) < 0) return;
      event.cancel = true;
      if (!event.isFirstEvent || !open) return;
      const player = event.player;
      system.run(() => {
        const who = whoIs(player);
        if (!who || !player.isValid || !ownsTile(who, at)) return;
        if (crop) return harvest(who, player, at, crop);
        const station = stationAt(at, typeId);
        if (station) useStation(who, player, station);
      });
    });
    // A use on an entity: the pot's container opens (its own kitchen's, while a request is open); a
    // station, an animal or the villager is the game's.
    scope.subscribeBefore(world.beforeEvents.playerInteractWithEntity, (event) => {
      const { player, target } = event;
      const station = byEntity.get(target.id);
      if (station?.kind === "pot") {
        if (!open || sideOfPlayer(player) !== station.tile) event.cancel = true;
        return;
      }
      const animal = animals.find((one) => one.entity?.id === target.id);
      const villager = villagers.findIndex((one) => one?.id === target.id);
      if (!station && !animal && villager < 0) return;
      event.cancel = true;
      if (!open || !fresh(player)) return;
      system.run(() => {
        const who = whoIs(player);
        if (!who || !player.isValid) return;
        const side = sideOf.get(who.key) ?? -1;
        if (station) {
          if (station.tile === side) useStation(who, player, station);
          return;
        }
        if (villager >= 0) {
          if (villager === side && !serve(who, player)) play.tell(who, `The villager wants ${dish.name}.`, 40);
          return;
        }
        if (!animal || animal.tile !== side || !animal.entity?.isValid) return;
        const held = hand(player);
        if (animal.type === "minecraft:cow" && held.item?.typeId === "minecraft:bucket") {
          held.swap("minecraft:milk_bucket");
          sound("mob.cow.milk", animal.spot);
        } else if (animal.type === "minecraft:chicken") {
          giveItem(player, "minecraft:egg");
          sound("random.pop", animal.spot, 0.5);
        } else if (animal.type === "minecraft:cow") play.tell(who, "Use a bucket on the cow for milk.", 40);
        else play.tell(who, "Hit it for its meat.", 30);
      });
    });
    // Hits: the board chops; an animal gives its meat (and comes back later).
    scope.subscribe(world.afterEvents.entityHitEntity, ({ damagingEntity, hitEntity }) => {
      if (damagingEntity.typeId !== "minecraft:player") return;
      const player = damagingEntity as Player;
      const who = whoIs(player);
      if (!who || !open) return;
      const side = sideOf.get(who.key);
      const station = byEntity.get(hitEntity.id);
      if (station) {
        if (station.kind === "board" && station.tile === side) chop(who, player, station);
        return;
      }
      const animal = animals.find((one) => one.entity?.isValid && one.entity.id === hitEntity.id);
      if (!animal || side !== animal.tile) return;
      giveItem(player, ANIMALS[animal.type] ?? "minecraft:beef");
      removeEntity(animal.entity);
      animal.entity = undefined;
      animal.back = system.currentTick + regrow;
    });
    // Nothing in the kitchen is eaten or drunk (milk, water bottles and honey are ingredients); the book still reads.
    scope.subscribeBefore(world.beforeEvents.itemUse, (event) => {
      if (!BOOKS.has(event.itemStack.typeId) && whoIs(event.source)) event.cancel = true;
    });

    // ---- Serving ---------------------------------------------------------------------------
    const served = (side: number) => {
      delivered.push(side);
      scores[side] += DELIVERY[delivered.length - 1] ?? 0;
      for (const who of sides[side]) if (who.player) play.tell(who, `Served ${dish.name}!`, 60);
      const villager = villagers[side];
      if (villager?.isValid) {
        sound("random.levelup", villager.location, 0.6);
        for (let i = 0; i < 8; i++) puff("minecraft:villager_happy", villager.location, 1.6, 0.4);
      }
    };
    /** A player hands over the dish if they carry it (anywhere in their inventory). */
    const serve = (who: Who, player: Player): boolean => {
      const side = sideOf.get(who.key) ?? -1;
      if (side < 0 || delivered.includes(side)) return false;
      const container = player.getComponent(EntityComponentTypes.Inventory)?.container;
      if (!container) return false;
      for (let slot = 0; slot < container.size; slot++) {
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
    /** Players next to their villager with the dish hand it over. */
    const serveNear = () => {
      sides.forEach((side, s) => {
        if (delivered.includes(s)) return;
        const spot = kitchens[s].points(MARKUP.villager)[0];
        if (!spot) return;
        for (const who of side) {
          const body = who.player;
          if (!body?.isValid || flat(body.location, spot) > SERVE_REACH || Math.abs(body.location.y - spot.y) > 2) continue;
          if (serve(who, body)) return;
        }
      });
    };

    const reset = () => {
      for (const station of stations.values()) {
        station.cooking = station.ready = undefined;
        station.raw = station.from = station.until = station.done = station.item = undefined;
        station.chops = 0;
        heat(station, false);
        if (station.kind === "pot") inventoryOf(ensure(station))?.clearAll();
        tickStation(station, system.currentTick, 1);
      }
      for (const animal of animals) removeEntity(animal.entity);
      animals.length = 0;
      kitchens.forEach((tile, t) => {
        const types = animalsFor(dish);
        tile.points(MARKUP.animals).forEach((spot, i) => {
          const type = types[i % types.length];
          animals.push({ entity: hold(spawnIn(play, type, spot, spot.yaw)), type, spot, tile: t });
        });
        // The pantry: what the crops and animals don't give, and a few decoys.
        for (const spot of tile.points(MARKUP.pantry)) {
          setBlock(dimension, spot, "minecraft:chest");
          try {
            const container = blockAt(dimension, spot)?.getComponent("minecraft:inventory")?.container;
            container?.clearAll();
            const stock = [...PANTRY, ...PANTRY, pick(DECOYS, play.random), pick(DECOYS, play.random)];
            stock.forEach((id, slot) => container?.setItem(slot % (container.size ?? 27), new ItemStack(id, id.includes("bucket") || id.includes("bowl") || id.includes("bottle") ? 1 : 3)));
          } catch {
            // unloaded
          }
        }
      });
    };
    /**
     * An animal held still: vanilla's mobs have no switch for their AI, so slowness past any walking
     * (no particles) keeps it from wandering, and the tick loop teleports it back when it's pushed.
     */
    function hold(entity: Entity | undefined): Entity | undefined {
      try {
        entity?.addEffect("slowness", HELD_TICKS, { amplifier: 255, showParticles: false });
      } catch {
        // gone
      }
      return entity;
    }

    for (const who of sides.flat()) {
      play.give(who, item("minecraft:bucket", { free: true }), 0);
      play.give(who, item("minecraft:bowl", { free: true, amount: 2 }), 1);
      if (who.player) play.give(who, recipeBook(), 8);
    }
    for (let request = 1; request <= requests && !scope.disposed; request++) {
      dish = request === 1 ? dish : pick(DISHES, play.random);
      delivered = [];
      reset();
      open = true;
      // The dish over the villager and its recipe top right, all the time it's asked for.
      for (const villager of villagers) {
        try {
          if (villager?.isValid) villager.nameTag = dish.name;
        } catch {
          // gone
        }
      }
      play.status(recipeLine(dish));
      play.notice(`Request ${request}: ${dish.name}!\n${dish.in === "pot" ? "Cook it in the pot" : "Craft it at the crafting table"}`, 120);
      // An all-bot side's delivery time: a Medium bot's (botWait), so a slower level can miss a request.
      const botAt = new Map(sides.map((side, s) => [s, side.every((who) => !who.player) ? botWait(play, Math.floor(requestTime * (0.35 + play.random() * 0.45))) : -1]));
      // Meanwhile its bots work the kitchen, as players would: to a pantry chest, a station, an animal
      // or the villager, a look and a use there (a chest's sound at a chest), a moment, then the next.
      const jobs = new Map<string, { to: Vector3; chest: boolean; until?: number }>();
      for (const who of sides.flat()) if (!who.player) botHold(play, who, undefined);
      const nextJob = (s: number): { to: Vector3; chest: boolean } => {
        const tile = kitchens[s];
        const own = [...stations.values()].filter((station) => station.tile === s).map((station) => ({ to: middleOf(station.at), chest: false }));
        const places = [
          ...tile.points(MARKUP.pantry).map((at) => ({ to: at, chest: true })),
          ...own,
          ...tile.points(MARKUP.animals).map((at) => ({ to: at, chest: false })),
          ...tile.points(MARKUP.villager).map((at) => ({ to: at, chest: false })),
        ];
        return pick(places, play.random) ?? { to: tile.points(MARKUP.villager)[0], chest: false };
      };
      const work = (tick: number) => {
        sides.forEach((side, s) => {
          if ((botAt.get(s) ?? -1) < 0 || delivered.includes(s)) return;
          for (const who of side) {
            const body = play.bodyOf(who);
            if (!body) continue;
            let job = jobs.get(who.key);
            if (!job || (job.until !== undefined && tick >= job.until)) {
              job = nextJob(s);
              jobs.set(who.key, job);
            }
            if (job.until !== undefined) continue;
            if (!botStep(play, who, { x: job.to.x, y: body.location.y, z: job.to.z }, undefined, 1.4) && flat(body.location, job.to) > 1.5) continue;
            job.until = tick + botWait(play, 20 + Math.floor(play.random() * 25));
            botLook(play, who, job.to);
            botArm(play, who);
            if (job.chest) {
              try {
                dimension.playSound("random.chestopen", job.to, { volume: 0.6 });
              } catch {
                // unloaded
              }
            }
          }
        });
      };
      await everyTick(play, requestTime, (tick) => {
        work(tick);
        const now = system.currentTick;
        // The pots every 4 ticks (reading their containers), the rest every other tick.
        for (const station of stations.values()) if (station.kind === "pot" ? tick % 4 === 0 : tick % 2 === 0) tickStation(station, now, tick);
        for (const animal of animals) {
          if (!animal.entity && animal.back !== undefined && now >= animal.back) {
            animal.entity = hold(spawnIn(play, animal.type, animal.spot, (animal.spot as { yaw?: number }).yaw));
            animal.back = undefined;
          } else if (animal.entity?.isValid && Math.hypot(animal.entity.location.x - animal.spot.x, animal.entity.location.z - animal.spot.z) > 0.5) {
            try {
              animal.entity.teleport(animal.spot);
            } catch {
              // gone
            }
          }
        }
        if (tick % 5 === 0) {
          serveNear();
          play.clock(requestTime - tick);
        }
        // All-bot sides deliver at their time.
        for (const [side, at] of botAt) {
          if (at >= 0 && tick >= at && !delivered.includes(side)) {
            // The dish held up to the villager.
            const villager = kitchens[side].points(MARKUP.villager)[0];
            for (const who of sides[side]) {
              botHold(play, who, dish.id);
              if (villager) botLook(play, who, villager);
              botArm(play, who);
            }
            served(side);
          }
        }
        return delivered.length >= sides.length;
      });
      open = false;
      play.clock(undefined);
      await scope.wait(30);
    }
    play.status("");
    for (const station of stations.values()) heat(station, false);
    for (const animal of animals) removeEntity(animal.entity);
    if (sides.every((side) => side.length === 1)) return { places: placesBy(sides.map((side) => side[0].key), (key) => scores[sideOf.get(key) ?? 0]) };
    return { winner: winnerBy(scores) };
  },
};
