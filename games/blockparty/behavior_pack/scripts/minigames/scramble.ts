// Item Scramble (FFA; docs/plans/block-party-minigames.md): each player starts in a plus of 4 chests
// of their own. An item is called, and everyone searches their chests, full of random items, for it:
// having it in your inventory is a find. Finds score by order, 3 for the first, then 2 and 1. A new
// item each round, the chests refilled. Most points after the rounds wins.
// Every player's chests hold the same items, shuffled; the called item is in exactly one of them.
// Every chest is full, all 27 slots (the user, 2026-12-16), each a different vanilla item, one of each
// (the user, 2026-12-17, in place of 2026-11-27's full stacks). The
// items are games/blockparty/minigames/scramble.json's first, then any other vanilla item (not
// Towers of Fortune's blacklist). The item called is any one of a round's items, at random, never the
// same twice in a game (the user, 2026-12-17: it was always one of a few). Players are kept inside their own ring.
// Each round starts the same for everyone (the user): back on their start spot, their inventory
// empty, and the item to find shown as a title, its name over "Find it in your chests" (no dialogue
// box, no line above the hotbar). The time left shows top left, the round in its own bubble top
// right. A find plays a pling for its player and shows "You found it!" to them alone.
// Bots open a chest every 2 to 3 seconds, finding the item when they open its chest: each one looked
// at, opened with a swing of the arm and the chest's sound, the item held up once it's found.
import { EntityComponentTypes, ItemStack, ItemTypes, type Vector3 } from "@minecraft/server";
import type { Who } from "../bots.ts";
import file from "../../../minigames/scramble.json";
import { blockAt, botArm, botHold, botLook, botStep, botWait, everyTick, flat, moveTo, onPlan, placesBy, setBlock, shuffled } from "./common.ts";
import { TOWER_BLACKLIST } from "./towers.ts";
import { inOrder, type MinigameDef, type Outcome, type Play, type Spot } from "./kit.ts";
import { sfx } from "../sounds.ts";

const CALLS: readonly string[] = file.calls;
const FILL: readonly string[] = file.fill;
/** Points for the first, second and third find (later finds score nothing). */
const FIND_POINTS = [3, 2, 1];
/** Ticks the item to find stays up as a title. */
const CALL_TICKS = 70;
/** The 4 chests around a spawn in a plus, as steps out (times the ring's distance), each facing the player. */
const RING = [
  { dx: 1, dz: 0, face: "west" },
  { dx: 0, dz: 1, face: "north" },
  { dx: -1, dz: 0, face: "east" },
  { dx: 0, dz: -1, face: "south" },
] as const;
/** Slots in a chest, and items across a player's chests: every slot full, all different (the called one included). */
const CHEST_SLOTS = 27;
const TOTAL_ITEMS = CHEST_SLOTS * RING.length;
/** Every other vanilla item, to fill up after scramble.json's fill list, found once. */
let extras: string[] | undefined;
function vanillaItems(): string[] {
  extras ??= ItemTypes.getAll()
    .map((type) => type.id)
    .filter((id) => id.startsWith("minecraft:") && !id.includes(".") && !TOWER_BLACKLIST.some((word) => id.includes(word)));
  return extras;
}

/** One of an item. */
function oneOf(id: string): ItemStack {
  return new ItemStack(id, 1);
}

function itemName(id: string): string {
  return id.replace("minecraft:", "").replace(/_/g, " ");
}

/** "Golden Carrot": an item's name for its title. */
function titleName(id: string): string {
  return itemName(id).replace(/\b\w/g, (letter) => letter.toUpperCase());
}

/** A chest's open and close sounds at `at`, as when a player looks in it for a moment. */
function openChestSound(play: Play, at: Vector3): void {
  try {
    play.dimension.playSound(sfx("random.chestopen"), at, { volume: 0.6 });
  } catch {
    // unloaded
  }
  play.scope.timeout(() => {
    try {
      play.dimension.playSound(sfx("random.chestclosed"), at, { volume: 0.6 });
    } catch {
      // unloaded
    }
  }, 16);
}

function holds(who: Who, id: string): boolean {
  try {
    const container = who.player?.getComponent(EntityComponentTypes.Inventory)?.container;
    if (!container) return false;
    for (let slot = 0; slot < container.size; slot++) if (container.getItem(slot)?.typeId === id) return true;
  } catch {
    // gone
  }
  return false;
}

/** A player's inventory emptied, what they carry on the cursor too. */
function emptyInventory(who: Who): void {
  try {
    who.player?.getComponent(EntityComponentTypes.Inventory)?.container?.clearAll();
    who.player?.getComponent(EntityComponentTypes.CursorInventory)?.clear();
  } catch {
    // gone
  }
}

export const SCRAMBLE: MinigameDef = {
  id: "scramble",
  name: "Item Scramble",
  kind: "ffa",
  rules: "Search your chests for the item called. The first to find it scores the most.",
  tutorial: [
    {
      objective: "An item is called: search your 4 chests for it and take it. The first to find it scores 3, then 2 and 1. A new item each round.",
    },
  ],
  ...onPlan("scramble"),
  spawns(field, sides) {
    return inOrder(field.spawns, sides);
  },
  async play(play: Play): Promise<Outcome> {
    const { field, scope, dimension } = play;
    const everyone = play.sides.flat();
    const rounds = play.setting("rounds");
    const roundTime = play.setting("roundTime") * 20;
    const ring = play.setting("ring");
    const points = new Map(everyone.map((who) => [who.key, 0]));
    const homes = new Map<string, Spot>(everyone.map((who, i) => [who.key, field.spawns[i] ?? field.spawns[0]]));
    const chestsOf = new Map<string, Vector3[]>();
    for (const who of everyone) {
      const home = homes.get(who.key)!;
      const base = { x: Math.floor(home.x), y: Math.floor(home.y), z: Math.floor(home.z) };
      chestsOf.set(
        who.key,
        RING.map(({ dx, dz }) => ({ x: base.x + dx * ring, y: base.y, z: base.z + dz * ring })),
      );
    }
    for (const chests of chestsOf.values()) chests.forEach((at, i) => setBlock(dimension, at, "minecraft:chest", { "minecraft:cardinal_direction": RING[i].face }));
    const empty = () => {
      for (const chests of chestsOf.values()) {
        for (const at of chests) {
          try {
            blockAt(dimension, at)?.getComponent("minecraft:inventory")?.container?.clearAll();
          } catch {
            // unloaded
          }
        }
      }
    };
    /** What's been called this game: never called again. */
    const called = new Set<string>();
    for (let round = 1; round <= rounds && !scope.disposed; round++) {
      play.rounds(round, rounds);
      // Everyone's chests the same: 108 different items dealt out across the 4 chests so every slot is
      // full (scramble.json's first, then other vanilla items), and the call any one of them.
      const listed = shuffled([...new Set([...CALLS, ...FILL])], play.random);
      const more = shuffled(vanillaItems().filter((id) => !listed.includes(id)), play.random);
      const items = shuffled([...listed, ...more].slice(0, TOTAL_ITEMS), play.random);
      // Any of them, not the first: the first always sat in the first chest's first slot (the user, 2026-12-17).
      const fresh = items.filter((id) => !called.has(id));
      const call = fresh[Math.floor(play.random() * fresh.length)] ?? items[0];
      called.add(call);
      const callChest = items.indexOf(call) % RING.length;
      empty();
      // Everyone starts the round alike: on their start spot, empty handed.
      for (const who of play.inPlay()) {
        emptyInventory(who);
        botHold(play, who, undefined);
        moveTo(who, play.bodyOf(who), homes.get(who.key)!);
      }
      const layout = items.map((id, i) => ({ chest: i % RING.length, slot: Math.floor(i / RING.length), id }));
      for (const chests of chestsOf.values()) {
        for (const { chest, slot, id } of layout) {
          try {
            blockAt(dimension, chests[chest])?.getComponent("minecraft:inventory")?.container?.setItem(slot, oneOf(id));
          } catch {
            // unloaded, or an item this server doesn't know
          }
        }
      }
      const found: string[] = [];
      const botOrder = new Map(everyone.filter((who) => !who.player).map((who) => [who.key, shuffled([0, 1, 2, 3], play.random)]));
      const botNext = new Map(everyone.filter((who) => !who.player).map((who) => [who.key, botWait(play, 40 + Math.floor(play.random() * 20))]));
      play.title(titleName(call), "Find it in your chests", CALL_TICKS);
      // Once the title goes, the item stays top right for anyone who missed it.
      scope.timeout(() => {
        for (const who of everyone) play.score(who, `Find: ${titleName(call)}`);
      }, CALL_TICKS);
      const score = (who: Who) => {
        found.push(who.key);
        points.set(who.key, (points.get(who.key) ?? 0) + (FIND_POINTS[found.length - 1] ?? 0));
        try {
          who.player?.playSound(sfx("note.pling"), { pitch: 1.5 });
        } catch {
          // gone
        }
        // Nobody else hears who found it (the user, 2026-12-17).
        play.title("§aYou found it!", "", 30, who);
      };
      await everyTick(play, roundTime, (tick) => {
        for (const who of play.inPlay()) {
          const body = play.bodyOf(who);
          const home = homes.get(who.key);
          if (!body || !home) continue;
          // Kept inside their own ring.
          if (flat(body.location, home) > ring + 1.5) moveTo(who, body, { ...home, yaw: undefined });
          if (found.includes(who.key)) continue;
          if (who.player) {
            if (tick % 5 === 0 && holds(who, call)) {
              score(who);
            }
            continue;
          }
          // A bot opens its next chest every 2 to 3 seconds (a Medium bot's: botWait).
          const order = botOrder.get(who.key)!;
          const chest = chestsOf.get(who.key)![order[0] ?? 0];
          botStep(play, who, { x: chest.x + 0.5, y: body.location.y, z: chest.z + 0.5 }, 0.2, 1.4);
          if (tick < (botNext.get(who.key) ?? 0)) continue;
          botNext.set(who.key, tick + botWait(play, 40 + Math.floor(play.random() * 20)));
          const opened = order.shift();
          const middle = { x: chest.x + 0.5, y: chest.y + 0.5, z: chest.z + 0.5 };
          botLook(play, who, middle);
          botArm(play, who);
          openChestSound(play, middle);
          if (opened === callChest) {
            botHold(play, who, call);
            score(who);
          }
        }
        if (tick % 5 === 0) play.clock(roundTime - tick);
        return found.length >= play.inPlay().length;
      });
      play.clock(undefined);
      for (const who of everyone) play.score(who, undefined);
      await scope.wait(30);
    }
    empty();
    return { places: placesBy(everyone.map((who) => who.key), (key) => points.get(key) ?? 0) };
  },
};
