// Towers of Fortune (FFA; docs/plans/block-party-minigames.md): everyone starts on top of a pillar,
// far apart. Every few seconds everyone gets ONE random item, amount 1, from every item the game
// knows except towers.json's blacklist (command blocks, barriers and the like). Build,
// bridge and fight; real damage, and a fall (Kill Y) is out. Last one standing wins; at time the
// rest place by hearts left. Plays in Survival, so everything places and breaks; what's spawned or
// dropped in the arena goes with it. The time shows top left; nothing shows who's left (the user,
// 2026-11-27). Only vanilla items (minecraft: ids), never Minecade's own blocks (the user, 2026-12-16).
// Bots get the same random items: they bridge toward the nearest player with the blocks they got,
// throw what throws, fight with a weapon they got, and hit in reach.
import { BlockTypes, EntityComponentTypes, GameMode, ItemStack, ItemTypes, type Vector3 } from "@minecraft/server";
import type { Who } from "../bots.ts";
import file from "../../../minigames/towers.json";
import { BOT_WALK, blockId, botArm, botCrouch, botHold, botLook, botStep, botWait, byWeight, everyTick, fellOut, floorOf, Hearts, isPlayer, nearestOf, onPlan, placesByOut, setBlock, throwFrom, walkThrough } from "./common.ts";
import { inOrder, type MinigameDef, type Outcome, type Play } from "./kit.ts";
import { sfx } from "../sounds.ts";

/** Words an item's id must not contain to be given out (towers.json). */
export const TOWER_BLACKLIST: readonly string[] = file.blacklist;
/** Every item the game knows that the blacklist allows, found once. */
let pool: string[] | undefined;
function itemPool(): string[] {
  pool ??= ItemTypes.getAll()
    .map((type) => type.id)
    .filter((id) => id.startsWith("minecraft:") && !id.includes(".") && !TOWER_BLACKLIST.some((word) => id.includes(word)));
  return pool;
}
/** Each kind of item's share of what's given (towers.json: blocks half the time, the user, 2026-12-17), and how an item's kind is told. */
const SHARES: Readonly<Record<Kind, number>> = file.shares;
type Kind = "blocks" | "weapons" | "armor" | "food" | "other";
const WEAPON = /_sword$|_axe$|^minecraft:bow$|crossbow|trident|mace|arrow$|_spear$/;
const ARMOR = /_helmet$|_chestplate$|_leggings$|_boots$|^minecraft:shield$|turtle_helmet|elytra/;
const FOOD = /apple|bread|beef|porkchop|chicken|mutton|rabbit|cod$|salmon|potato|carrot|beetroot|melon_slice|cookie|pie$|stew|soup|berries|honey_bottle|dried_kelp|tropical_fish|chorus_fruit/;
function kindOf(id: string): Kind {
  if (WEAPON.test(id)) return "weapons";
  if (ARMOR.test(id)) return "armor";
  if (FOOD.test(id)) return "food";
  return BlockTypes.get(id) !== undefined ? "blocks" : "other";
}
/** One item: a kind by its share, then any of that kind. */
function pickItem(random: () => number): string | undefined {
  const all = itemPool();
  const kinds = (Object.keys(SHARES) as Kind[]).filter((kind) => all.some((id) => kindOf(id) === kind));
  const kind = byWeight(kinds.map((name) => ({ name, weight: SHARES[name] })), random).name;
  const of = all.filter((id) => kindOf(id) === kind);
  return of[Math.floor(random() * of.length)];
}
/** Ticks between a bot's bridge blocks, and its throws (each a Medium bot's: botWait). */
const BOT_BRIDGE = 16;
const BOT_THROW = 30;
/** Items a bot throws at a foe, as the projectile each makes. */
const THROWN: Readonly<Record<string, string>> = { "minecraft:snowball": "minecraft:snowball", "minecraft:egg": "minecraft:egg", "minecraft:splash_potion": "minecraft:splash_potion", "minecraft:wind_charge": "minecraft:wind_charge_projectile" };
/** Blocks a bot won't bridge with: they fall, are thin, or open something. */
const NOT_BRIDGE = /sand|gravel|powder|anvil|slab|door|bed$|sign|carpet|plate|button|banner|head|skull|pot$|candle|torch|rail|chest|stairs|fence|wall|pane|bars|leaves|scaffolding|ladder|shulker|lantern|chain|cake|egg|tnt|ice$/;

/**
 * Full cubes that stand on nothing: a bot bridges only with these (the user, 2026-12-17: bots put
 * flowers and other blocks that need ground under them in mid air). The script can't ask whether a
 * block may be placed there, so it's a list of kinds.
 */
const FULL_CUBE = /_planks$|_log$|_wood$|_stem$|_hyphae$|stone|cobble|brick|concrete$|terracotta|wool$|_block$|dirt$|deepslate|andesite|diorite|granite|tuff|calcite|basalt|blackstone|netherrack|obsidian|glass$|quartz|prismarine|purpur|^minecraft:mud$|clay$|_ore$|copper$|_copper$|copper_grate|bookshelf|pumpkin$|^minecraft:melon_block$|sponge|glowstone|sea_lantern|shroomlight|nylium|bone_block|crafting_table|furnace|smoker|loom|barrel|note_block|jukebox|target|packed_ice|blue_ice|^minecraft:snow$|redstone_lamp|lodestone|podzol|mycelium|grass_block|^minecraft:ice$/;
/** Of those, what still isn't a full cube or stands only on ground. */
const NOT_CUBE = /grindstone|stonecutter|pointed|redstone$|redstone_wire|button|pressure_plate|_slab|_stairs|_wall$|lever|torch|bars|pane|door|carpet|sign|stand/;

/** Whether a bot can bridge with an item: a full block that stays where it's put. */
function bridgeBlock(id: string): boolean {
  return BlockTypes.get(id) !== undefined && !walkThrough(id) && !NOT_BRIDGE.test(id) && FULL_CUBE.test(id) && !NOT_CUBE.test(id);
}

export const TOWERS: MinigameDef = {
  id: "towers",
  name: "Towers of Fortune",
  kind: "ffa",
  rules: "A random item every few seconds. Build, bridge and fight. A fall is out.",
  tutorial: [
    {
      objective: "Everyone gets a random item every few seconds. Build, bridge over and fight: a fall or no hearts is out. Last one standing wins.",
    },
  ],
  ...onPlan("towers"),
  spawns(field, sides) {
    return inOrder(field.spawns, sides);
  },
  async play(play: Play): Promise<Outcome> {
    const { field, dimension } = play;
    const everyone = play.sides.flat();
    const total = play.setting("playTime") * 20;
    const every = play.setting("itemEvery") * 20;
    const floorY = Math.min(field.min.y, floorOf(field.spawns, field) - 30);
    const outAt = new Map<string, number>();
    let tick = 0;
    const out = (who: Who, why: string) => {
      if (play.isOut(who)) return;
      outAt.set(who.key, tick);
      play.out(who);
      play.say(`${who.name} ${why}.`);
    };
    const hearts = new Hearts(play, (who) => out(who, "is out"));
    for (const who of everyone) {
      try {
        who.player?.setGameMode(GameMode.Survival);
      } catch {
        // gone
      }
    }
    const lastBridge = new Map<string, number>();
    const lastThrow = new Map<string, number>();
    /** Each bot's items, as a player's inventory: what it got and hasn't used up. */
    const botItems = new Map<string, string[]>(everyone.filter((who) => !who.player).map((who) => [who.key, []]));
    /** A bot's hit, in half hearts: by the best weapon it got. */
    const botHit = (items: readonly string[]): number => {
      const tier = (id: string) => ["wooden", "golden", "stone", "iron", "diamond", "netherite"].findIndex((name) => id.includes(name));
      const weapons = items.filter((id) => /_sword$|_axe$|trident|mace/.test(id));
      return weapons.length === 0 ? 2 : 4 + Math.max(0, ...weapons.map(tier));
    };
    /** Once a bot's used what it held (placed or thrown), a moment later its hand shows its newest item, or nothing (the user, 2026-12-17). */
    const holdNext = (who: Who, items: readonly string[]) => play.scope.timeout(() => botHold(play, who, items[items.length - 1]), 6);
    await everyTick(play, total, (t) => {
      tick = t;
      if (t % every === 0) {
        for (const who of play.inPlay()) {
          // One item at a time, a block half the time: a bot's the same as a player's.
          const got = pickItem(play.random);
          if (!got) continue;
          if (!who.player) {
            botItems.get(who.key)?.push(got);
            botHold(play, who, got);
            continue;
          }
          try {
            who.player.getComponent(EntityComponentTypes.Inventory)?.container?.addItem(new ItemStack(got, 1));
          } catch {
            // an item this server doesn't know
          }
        }
      }
      for (const who of play.inPlay()) {
        const body = play.bodyOf(who);
        if (!body) continue;
        if (fellOut(field, body, floorY)) {
          out(who, "fell");
          continue;
        }
        if (isPlayer(body)) continue;
        const foes = play.inPlay().filter((one) => one.key !== who.key);
        const items = botItems.get(who.key) ?? [];
        if (hearts.botSwing(who, foes, botHit(items), (one) => out(one, "is out"))) continue;
        const foe = nearestOf(play, body.location, foes, who);
        if (!foe) continue;
        // Something to throw, and a foe in range: thrown at them (used up).
        const thrown = items.findIndex((id) => THROWN[id]);
        if (thrown >= 0 && foe.gap > 3 && foe.gap < 16 && t - (lastThrow.get(who.key) ?? -99) >= botWait(play, BOT_THROW)) {
          lastThrow.set(who.key, t);
          botHold(play, who, items[thrown]);
          throwFrom(play, body, { x: foe.body.location.x, y: foe.body.location.y + 1, z: foe.body.location.z }, { type: THROWN[items[thrown]], error: 1 });
          items.splice(thrown, 1);
          holdNext(who, items);
          continue;
        }
        // A bridge: a block ahead under its feet toward the nearest player, then a step onto it.
        const dx = foe.body.location.x - body.location.x;
        const dz = foe.body.location.z - body.location.z;
        const length = Math.hypot(dx, dz) || 1;
        const ahead: Vector3 = { x: Math.floor(body.location.x + (dx / length) * 0.8), y: Math.floor(body.location.y) - 1, z: Math.floor(body.location.z + (dz / length) * 0.8) };
        // Crouched at the edge while it bridges, as players do so they don't fall off.
        botCrouch(play, who, t - (lastBridge.get(who.key) ?? -99) < 30);
        if (blockId(dimension, ahead) === "minecraft:air") {
          // Only with a block it got (used up); without one it waits at the edge, as a player must.
          const block = items.findIndex(bridgeBlock);
          if (block >= 0 && t - (lastBridge.get(who.key) ?? -99) >= botWait(play, BOT_BRIDGE)) {
            const placed = items.splice(block, 1)[0];
            botHold(play, who, placed);
            lastBridge.set(who.key, t);
            // Placed looking down at the gap, with a swing and the block's sound.
            const spot = { x: ahead.x + 0.5, y: ahead.y + 0.5, z: ahead.z + 0.5 };
            botCrouch(play, who, true);
            botLook(play, who, spot);
            botArm(play, who);
            setBlock(dimension, ahead, placed);
            holdNext(who, items);
            try {
              dimension.playSound(sfx("use.stone"), spot, { volume: 0.7 });
            } catch {
              // unloaded
            }
          }
          continue;
        }
        botStep(play, who, { x: ahead.x + 0.5, y: body.location.y, z: ahead.z + 0.5 }, BOT_WALK * 0.6, 0.2);
      }
      if (t % 5 === 0) play.clock(total - t);
      return everyone.length > 1 ? play.inPlay().length <= 1 : play.inPlay().length === 0;
    });
    // What was spawned or dropped in the arena goes.
    try {
      const { min, size } = field;
      for (const entity of dimension.getEntities({ location: min, volume: { x: size[0], y: size[1], z: size[2] } })) {
        if (entity.typeId !== "minecraft:player" && entity.typeId !== "blockparty:bot") entity.remove();
      }
    } catch {
      // unloaded
    }
    return { places: placesByOut(everyone.map((who) => who.key), outAt, (key) => hearts.health(everyone.find((who) => who.key === key)!)) };
  },
};
