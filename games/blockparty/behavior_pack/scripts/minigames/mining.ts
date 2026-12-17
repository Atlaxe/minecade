// Mining Race (FFA; docs/plans/block-party-minigames.md): each player has a cube of stone, filled
// with ores by the game. Break ores for points (games/blockparty/minigames/mining.json: each ore's
// points and how often it turns up). Most points wins. A pickaxe that breaks only stone and the ores
// (an Adventure player breaks only what it allows), with Haste to dig fast; nothing drops. Each player
// sees their own points top right, the time left top left. With one Mines box everyone digs the
// same cube. The mines are plain stone from the moment the arena is laid, behind the loading screen
// (the user, 2026-12-16: never the map's own blocks while the rules show); the ores go in at Go. Bots
// tunnel toward the nearest ore of their mine, a block every so often: the mine their spawn faces, and
// only its part nearer their spawn than anyone else's (the user, 2026-12-17: bots wandered into
// the others' digs).
import { world, type Vector3 } from "@minecraft/server";
import type { Who } from "../bots.ts";
import file from "../../../minigames/mining.json";
import { MARKUP } from "./arenas.ts";
import { blockId, blocksOf, botArm, botFace, botLook, botStep, botWait, byWeight, everyTick, flat, item, onPlan, placesBy, setBlock } from "./common.ts";
import { fill, inOrder, middleOf, type MinigameDef, type Outcome, type Play, type WorldBox } from "./kit.ts";
import { sfx } from "../sounds.ts";

export const ORES: readonly { id: string; points: number; weight: number }[] = file.ores;
const STONE = "minecraft:stone";
/** Ticks between a bot's blocks (a Medium bot's: botWait). */
const BOT_DIG = 14;
/** Fields whose mines are stone already (laid in spawns(), before the rules and countdown). */
const stoned = new WeakSet<object>();

/** Every mine of a field, plain stone (once a field). */
function layStone(field: { regions(name: string): WorldBox[] }): void {
  if (stoned.has(field)) return;
  stoned.add(field);
  const dimension = world.getDimension("overworld");
  for (const mine of field.regions(MARKUP.mines)) {
    try {
      fill(dimension, mine.min, mine.max, STONE);
    } catch {
      // unloaded
    }
  }
}

export const MINING: MinigameDef = {
  id: "mining",
  name: "Mining Race",
  kind: "ffa",
  rules: "Dig into your stone and break ores for points. Most points wins.",
  tutorial: [
    {
      objective: "Dig into your cube of stone and break the ores for points: coal 1, iron 2, gold 3, diamond 5, emerald 8. Most points wins.",
      controls: [
        { input: "attack", what: "Mine" },
        { input: "move", what: "Get in close" },
      ],
    },
  ],
  ...onPlan("mining"),
  problem(field) {
    return field.regions(MARKUP.mines)[0] ? undefined : "its arena map has no Mines";
  },
  spawns(field, sides) {
    // The runner asks for spawns right after laying the arena (minigame-runner.ts), the earliest a
    // minigame hears of its field: the mines go stone here, before anyone sees them.
    layStone(field);
    return inOrder(field.spawns, sides);
  },
  async play(play: Play): Promise<Outcome> {
    const { field, scope, dimension } = play;
    const everyone = play.sides.flat();
    layStone(field);
    const mines = field.regions(MARKUP.mines);
    const spawns = everyone.map((_, i) => field.spawns[i]);
    /** The mine a spawn faces: the one most straight ahead of it (nearest when it has no facing). */
    const facedMine = (i: number): WorldBox => {
      const spawn = spawns[i];
      if (!spawn) return mines[i] ?? mines[0];
      const yaw = ((spawn.yaw ?? 0) * Math.PI) / 180;
      const ahead = { x: -Math.sin(yaw), z: Math.cos(yaw) };
      const rank = (mine: WorldBox) => {
        const middle = middleOf(mine);
        const gap = flat(spawn, middle) || 1;
        return spawn.yaw === undefined ? -gap : ((middle.x - spawn.x) * ahead.x + (middle.z - spawn.z) * ahead.z) / gap;
      };
      return [...mines].sort((a, b) => rank(b) - rank(a))[0];
    };
    const mineOf = new Map<string, WorldBox>(everyone.map((who, i) => [who.key, facedMine(i)]));
    /** Whether a block is nearer `who`'s spawn than any other player's (a bot digs only its own side of a shared mine). */
    const ownSide = (who: Who, at: Vector3) => {
      const i = everyone.indexOf(who);
      const mine = spawns[i];
      if (!mine) return true;
      const gap = flat(mine, at);
      return spawns.every((other, j) => j === i || !other || flat(other, at) >= gap);
    };
    const total = play.setting("playTime") * 20;
    const share = play.setting("oreShare") / 100;
    const points = new Map(everyone.map((who) => [who.key, 0]));
    for (const who of everyone) play.score(who, "Points 0");
    const pointsOf = new Map(ORES.map((ore) => [ore.id, ore.points]));
    // A punched or touched redstone ore lights up and becomes another block: it is the same ore (it could not be mined before).
    const lit = pointsOf.get("minecraft:redstone_ore");
    if (lit !== undefined) pointsOf.set("minecraft:lit_redstone_ore", lit);
    // The ores go in now (the mines are stone already).
    for (const mine of new Set(mineOf.values())) {
      for (const at of blocksOf(mine)) if (play.random() < share) setBlock(dimension, at, byWeight(ORES, play.random).id);
    }
    const canBreak = [STONE, ...pointsOf.keys()];
    for (const who of everyone) {
      play.give(who, item("minecraft:diamond_pickaxe", { canDestroy: canBreak }), 0);
      try {
        who.player?.addEffect("haste", total + 40, { amplifier: 2, showParticles: false });
      } catch {
        // gone
      }
    }
    const score = (who: Who, id: string) => {
      const add = pointsOf.get(id) ?? 0;
      if (add <= 0) return;
      const sum = (points.get(who.key) ?? 0) + add;
      points.set(who.key, sum);
      play.score(who, `Points ${sum}`);
    };
    // A player's break: its points, and nothing drops.
    scope.subscribe(world.afterEvents.playerBreakBlock, ({ player, brokenBlockPermutation, block }) => {
      const who = everyone.find((one) => one.player?.id === player.id);
      if (!who) return;
      score(who, brokenBlockPermutation.type.id);
      const at = block.location;
      scope.timeout(() => {
        try {
          for (const drop of dimension.getEntities({ type: "minecraft:item", location: { x: at.x + 0.5, y: at.y + 0.5, z: at.z + 0.5 }, maxDistance: 2.5 })) drop.remove();
        } catch {
          // unloaded
        }
      }, 1);
    });
    /** The nearest ore in a mine to a spot. */
    const nearestOre = (who: Who, mine: WorldBox, from: Vector3): Vector3 | undefined => {
      let best: { at: Vector3; gap: number } | undefined;
      for (const at of blocksOf(mine)) {
        const id = blockId(dimension, at);
        if (!pointsOf.has(id) || !ownSide(who, { x: at.x + 0.5, y: at.y, z: at.z + 0.5 })) continue;
        const gap = Math.hypot(at.x + 0.5 - from.x, at.y + 0.5 - from.y, at.z + 0.5 - from.z);
        if (!best || gap < best.gap) best = { at, gap };
      }
      return best?.at;
    };
    const lastDig = new Map<string, number>();
    const oreOf = new Map<string, Vector3>();
    const dig = botWait(play, BOT_DIG);
    await everyTick(play, total, (tick) => {
      if (tick % 5 === 0) play.clock(total - tick);
      for (const who of play.inPlay()) {
        if (who.player) continue;
        const body = play.bodyOf(who);
        const mine = mineOf.get(who.key);
        if (!body || !mine) continue;
        const digging = tick - (lastDig.get(who.key) ?? -99) >= dig;
        // The ore it's after, looked for again only when it digs (a mine is a few hundred blocks).
        const ore = digging || !oreOf.has(who.key) ? nearestOre(who, mine, body.location) : oreOf.get(who.key);
        if (!ore) continue;
        oreOf.set(who.key, ore);
        const middle = { x: ore.x + 0.5, y: ore.y, z: ore.z + 0.5 };
        botFace(body, middle);
        if (!digging) {
          botStep(play, who, { x: middle.x, y: body.location.y, z: middle.z }, 0.12, 1.2);
          continue;
        }
        lastDig.set(who.key, tick);
        // Each block it breaks: looked at, a swing of the pick, the block's breaking sound.
        const mined = (at: Vector3) => {
          const block = { x: at.x + 0.5, y: at.y + 0.5, z: at.z + 0.5 };
          botLook(play, who, block);
          botArm(play, who);
          try {
            dimension.playSound(sfx("dig.stone"), block, { volume: 0.7 });
          } catch {
            // unloaded
          }
        };
        if (flat(body.location, middle) < 2.6 && Math.abs(ore.y - body.location.y) < 3) {
          mined(ore);
          score(who, blockId(dimension, ore));
          setBlock(dimension, ore, "minecraft:air");
          continue;
        }
        // Tunnel: the blocks at its feet and head the way to the ore.
        const dx = middle.x - body.location.x;
        const dz = middle.z - body.location.z;
        const length = Math.hypot(dx, dz) || 1;
        for (const dy of [0, 1]) {
          const at = { x: Math.floor(body.location.x + (dx / length) * 0.9), y: Math.floor(body.location.y) + dy, z: Math.floor(body.location.z + (dz / length) * 0.9) };
          const id = blockId(dimension, at);
          if (id === STONE || pointsOf.has(id)) {
            mined(at);
            score(who, id);
            setBlock(dimension, at, "minecraft:air");
          }
        }
      }
    });
    return { places: placesBy(everyone.map((who) => who.key), (key) => points.get(key) ?? 0) };
  },
};
