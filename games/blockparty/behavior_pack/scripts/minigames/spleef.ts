// Spleef Duo (2v2, and FFA each alone; docs/plans/block-party-minigames.md): everyone gets a shovel
// that breaks the snow floor in one hit, and every block broken puts one snowball straight in the
// inventory (nothing drops; the user, 2026-12-17). A snowball
// that hits a player knocks them back (Snowball knockback). Dig under the others, or knock them into
// a hole; a fall (Kill Y) is out. The last team with someone standing wins (each alone: places by
// when they fell). After the time, the floor crumbles by itself. Bots walk at a rival, break the snow
// under them now and then, and throw.
// In a 2v2 the first two spawns are one team's and the last two the other's; the teams show in the
// dialogue box at the start, and each team wears its color (Red and Blue leather). The time left shows top left, then
// "The floor crumbles!" for everyone.
import { EntityComponentTypes, ItemStack, system, world } from "@minecraft/server";
import type { Who } from "../bots.ts";
import { MARKUP, PAINTER_TEAMS } from "./arenas.ts";
import { BOT_WALK, blockId, blocksOf, botAim, botArm, botFace, botLook, botStep, botWait, everyTick, fellOut, findBlocks, floorOf, isPlayer, item, nearestOf, onPlan, placesByOut, setBlock, sideMap, teamLeather, throwFrom, wear } from "./common.ts";
import { inOrder, type MinigameDef, type Outcome, type Play } from "./kit.ts";
import { sfx } from "../sounds.ts";

const SNOW = "minecraft:snow";
/** Ticks a bot waits between breaking a rival's floor, and between throws (a Medium bot's: botWait). */
const BOT_BREAK = 30;
const BOT_THROW = 45;
/** Ticks between each crumbling block once time's up. */
const CRUMBLE_EVERY = 2;

export const SPLEEF: MinigameDef = {
  id: "spleef",
  name: "Spleef Duo",
  kind: "2v2",
  rules: "Break the snow under the other team, or knock them into a hole with snowballs. A fall is out.",
  tutorial: [
    {
      objective: "Break the snow under the others, or knock them into a hole: every block you break gives you a snowball. A fall is out. The last team standing wins.",
      controls: [
        { input: "attack", what: "Break the snow" },
        { input: "use", what: "Throw a snowball" },
        { input: "move", what: "Keep off the holes" },
      ],
    },
  ],
  ...onPlan("spleef"),
  spawns(field, sides) {
    return inOrder(field.spawns, sides);
  },
  async play(play: Play): Promise<Outcome> {
    const { field, scope, dimension, sides } = play;
    // The map's snow, found by block (no marked floor: the user, 2026-12-16); a test arena's Floor boxes are laid with it.
    const found = findBlocks(play, [SNOW]);
    const snow = found.length > 0 ? found : field.regions(MARKUP.floor).flatMap((box) => blocksOf({ min: box.min, max: { ...box.max, y: box.min.y } }));
    const everyone = sides.flat();
    const sideOf = sideMap(sides);
    const total = play.setting("playTime") * 20;
    const strength = play.setting("knockback") / 10;
    const floorY = Math.min(...snow.map((at) => at.y), floorOf(field.spawns, field));
    if (found.length === 0) for (const at of snow) setBlock(dimension, at, SNOW);
    for (const who of everyone) play.give(who, item("minecraft:diamond_shovel", { canDestroy: [SNOW] }), 0);
    play.hits("push", 1);
    // Teams: who's with whom.
    if (sides.some((side) => side.length > 1)) {
      play.notice(`Teams\n${sides.map((side) => side.map((who) => who.name).join(" and ")).join("   against   ")}`);
      sides.forEach((side, s) => {
        for (const who of side) wear(who, teamLeather(PAINTER_TEAMS[s]?.color ?? "§c"));
      });
    }
    const outAt = new Map<string, number>();
    const snowball = (who: Who) => {
      try {
        who.player?.getComponent(EntityComponentTypes.Inventory)?.container?.addItem(new ItemStack("minecraft:snowball", 1));
      } catch {
        // gone
      }
    };
    // Broken by script, so the block drops nothing: one snowball goes straight to the breaker.
    scope.subscribeBefore(world.beforeEvents.playerBreakBlock, (event) => {
      if (event.block.typeId !== SNOW) return;
      event.cancel = true;
      const who = everyone.find((one) => one.player?.id === event.player.id);
      const at = event.block.location;
      system.run(() => {
        setBlock(dimension, at, "minecraft:air");
        dimension.playSound(sfx("dig.snow"), at, { volume: 0.7 });
        if (who && !play.isOut(who)) snowball(who);
      });
    });
    // A snowball's hit: a push, harder than vanilla's (bots too), never a teammate.
    scope.subscribe(world.afterEvents.projectileHitEntity, (event) => {
      const hit = event.getEntityHit()?.entity;
      const source = event.source;
      if (!hit || event.projectile.typeId !== "minecraft:snowball") return;
      const victim = everyone.find((who) => play.bodyOf(who)?.id === hit.id);
      const thrower = everyone.find((who) => play.bodyOf(who)?.id === source?.id);
      if (!victim || play.isOut(victim) || (thrower && sideOf.get(thrower.key) === sideOf.get(victim.key))) return;
      play.push(victim, source?.location ?? event.location, strength);
    });
    const lastBreak = new Map<string, number>();
    const lastThrow = new Map<string, number>();
    let crumbled = 0;
    const order = [...snow].sort(() => play.random() - 0.5);
    const sidesLeft = () => new Set(play.inPlay().map((who) => sideOf.get(who.key))).size;
    // Past the time limit the floor crumbles until someone's out.
    await everyTick(play, total + order.length * CRUMBLE_EVERY, (tick) => {
      if (tick >= total && tick % CRUMBLE_EVERY === 0 && crumbled < order.length) setBlock(dimension, order[crumbled++], "minecraft:air");
      if (tick === total) {
        play.clock(undefined);
        play.status("The floor crumbles!");
      }
      for (const who of play.inPlay()) {
        const body = play.bodyOf(who);
        if (!body) continue;
        if (fellOut(field, body, floorY, 2)) {
          outAt.set(who.key, tick);
          play.tell(who, "You fell!");
          play.out(who);
          continue;
        }
        if (isPlayer(body)) continue;
        const rivals = play.inPlay().filter((one) => sideOf.get(one.key) !== sideOf.get(who.key));
        const rival = nearestOf(play, body.location, rivals, who);
        if (!rival) continue;
        botFace(body, rival.body.location);
        if (rival.gap < 3.2 && tick - (lastBreak.get(who.key) ?? -99) >= botWait(play, BOT_BREAK)) {
          lastBreak.set(who.key, tick);
          const under = { x: Math.floor(rival.body.location.x), y: Math.floor(rival.body.location.y - 0.5), z: Math.floor(rival.body.location.z) };
          if (blockId(dimension, under) === SNOW) {
            // Looked at and dug out with a swing, as a player breaks it.
            const block = { x: under.x + 0.5, y: under.y + 0.5, z: under.z + 0.5 };
            botLook(play, who, block);
            botArm(play, who);
            try {
              dimension.playSound(sfx("dig.snow"), block, { volume: 0.7 });
            } catch {
              // unloaded
            }
            setBlock(dimension, under, "minecraft:air");
          }
        } else if (rival.gap < 12 && tick - (lastThrow.get(who.key) ?? -99) >= botWait(play, BOT_THROW)) {
          lastThrow.set(who.key, tick);
          throwFrom(play, body, { x: rival.body.location.x, y: rival.body.location.y + 1, z: rival.body.location.z }, { error: botAim(play, 1) });
        }
        if (rival.gap > 2.6) botStep(play, who, rival.body.location, BOT_WALK * 0.8, 2.4);
      }
      if (tick < total && tick % 5 === 0) play.clock(total - tick);
      return everyone.length > 1 ? sidesLeft() <= 1 : play.inPlay().length === 0;
    });
    play.clock(undefined);
    play.status("");
    if (sides.every((side) => side.length === 1)) return { places: placesByOut(everyone.map((who) => who.key), outAt) };
    const standing = sides.map((side) => side.filter((who) => !play.isOut(who)).length);
    return { winner: standing[0] === standing[1] ? undefined : standing[0] > standing[1] ? 0 : 1 };
  },
};
