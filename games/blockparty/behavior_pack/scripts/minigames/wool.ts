// Capture the Wool (2v2; docs/plans/block-party-minigames.md): each team's wool stands at its base.
// Walk into the other team's wool to take it and bring it to your own base. Everyone has a stone
// sword and their team's leather armor, and the teams fight for real all game long, so defenders can
// be taken down too (the user, 2026-11-27). Someone who goes down drops any wool they carry (it goes
// back to its base) and waits at their own spawn, held there, blinded and not to be hit: 3 seconds
// the first time, 5 the second, 7 every time after (the user, 2026-12-16). Only a capture ends it,
// never a team all down: first to the captures wins; at time, more captures wins, else a draw. The time shows top left; with more than one capture to win, each player sees their own
// team's captures top right, never the other's. The carrier has the wool in their hotbar (a bot holds
// it) and a trail over their head shows who has it. Bots hit with the sword's damage at a player's
// pace, never at once: on each team the first bot raids (goes for the wool, fights back when hit,
// runs it home) and the second guards (patrols round its own wool rather than standing on it, goes
// after anyone who comes near, chases whoever carries its wool and fights back when hit); a bot with
// no other bot on its team raids.
import { EntityComponentTypes, world, type Vector3 } from "@minecraft/server";
import type { Who } from "../bots.ts";
import { MARKUP, PAINTER_TEAMS } from "./arenas.ts";
import { BOT_RUN, BOT_WALK, botArm, botHold, botStep, everyTick, fellOut, flat, floorOf, Hearts, isPlayer, item, moveTo, nearestOf, now, onPlan, setBlock, sideMap, teamLeather, wear, winnerBy } from "./common.ts";
import { middleOf, over, type MinigameDef, type Outcome, type Play } from "./kit.ts";
import { sfx } from "../sounds.ts";

const WOOL = ["minecraft:red_wool", "minecraft:blue_wool"] as const;
const SWORD = "minecraft:stone_sword";
/** The hotbar slot the carrier gets the wool in (the sword stays in the first, in hand). */
const WOOL_SLOT = 1;
/** How close someone gets to the wool to take it. */
const TAKE = 1.3;
/** A bot's sword hit in half hearts (a stone sword's), and ticks between its hits (a Medium bot's: botWait). */
const BOT_HIT = 5;
const BOT_HIT_EVERY = 14;
/** A bot's reach, and how close it stands to someone it fights. */
const BOT_REACH = 2.4;
const BOT_CLOSE = 1.6;
/** How near its own wool a guard goes after someone (blocks), and how far round it it patrols. */
const GUARD = 9;
const PATROL = 4;
/** Ticks a guard keeps to one patrol spot at most. */
const PATROL_TICKS = 60;
/** How long a bot remembers who hit it to fight back (ticks), and how far it goes after them. */
const GRUDGE = 80;
const GRUDGE_RANGE = 7;
/** How near the carrier of its wool a raiding bot drops the raid to chase them. */
const CHASE = 10;
/** Ticks between the carrier's trail puffs. */
const TRAIL = 4;
/** Seconds a player waits to come back after each time down: the first, the second, then every time after. */
const BACK_AFTER = [3, 5, 7];

export const WOOL_GAME: MinigameDef = {
  id: "wool",
  name: "Capture the Wool",
  kind: "2v2",
  rules: "Take the other team's wool to your base. Fight: whoever goes down drops it.",
  tutorial: [
    {
      objective: "Walk into the other team's wool to take it, and bring it to your own base. Fight with your sword: anyone who goes down drops the wool and comes back at their base.",
      controls: [
        { input: "move", what: "Take the wool home" },
        { input: "attack", what: "Fight" },
        { input: "sprint", what: "Run" },
      ],
    },
  ],
  ...onPlan("wool"),
  problem(field) {
    for (const team of PAINTER_TEAMS) {
      if (!field.points(`${MARKUP.wool}.${team.id}`)[0]) return `its arena map has no ${team.name} wool`;
      if (!field.regions(`${MARKUP.base}.${team.id}`)[0]) return `its arena map has no ${team.name} base`;
    }
    return undefined;
  },
  spawns(field, sides) {
    return sides.map((count, side) => field.teamSpawns(PAINTER_TEAMS[side]?.id ?? "").slice(0, count));
  },
  async play(play: Play): Promise<Outcome> {
    const { field, scope, sides, dimension } = play;
    const teams = PAINTER_TEAMS.slice(0, 2);
    const everyone = sides.flat();
    const woolAt = teams.map((team) => field.points(`${MARKUP.wool}.${team.id}`)[0]);
    const bases = teams.map((team) => field.regions(`${MARKUP.base}.${team.id}`)[0]);
    const homes = bases.map((base) => middleOf(base));
    const spawns = teams.map((team) => field.teamSpawns(team.id));
    const sideOf = sideMap(sides);
    const total = play.setting("playTime") * 20;
    const needed = play.setting("captures");
    /** How many times each player has gone down, by key. */
    const downs = new Map<string, number>();
    const floorY = floorOf(spawns[0], field);
    const captures = [0, 0];
    /** Who carries each team's wool (by the wool's team), if anyone. */
    const carrier: (Who | undefined)[] = [undefined, undefined];
    /** Who's down, waiting at their base. */
    const resting = new Set<string>();
    /** Who last hit each bot, and when (it fights back). */
    const grudges = new Map<string, { by: string; at: number }>();
    /** Each guard bot's patrol spot, and when it picked it. */
    const patrols = new Map<string, { at: Vector3; since: number }>();
    const standWool = (team: number) => setBlock(dimension, woolAt[team], WOOL[team]);
    const takeWool = (team: number) => setBlock(dimension, woolAt[team], "minecraft:air");
    standWool(0);
    standWool(1);
    const startOf = (who: Who) => {
      const side = sideOf.get(who.key) ?? 0;
      return spawns[side][sides[side].indexOf(who)] ?? spawns[side][0];
    };
    const showCaptures = (side: number) => {
      if (needed > 1) for (const who of sides[side]) play.score(who, `Captures ${captures[side]} of ${needed}`);
    };
    // The wool out of someone's hands: a player's slot emptied, a bot back to its sword.
    const putDown = (who: Who) => {
      try {
        who.player?.getComponent(EntityComponentTypes.Inventory)?.container?.setItem(WOOL_SLOT, undefined);
      } catch {
        // gone
      }
      if (!who.player) botHold(play, who, SWORD);
    };
    const dropWool = (who: Who) => {
      const team = carrier.findIndex((one) => one?.key === who.key);
      if (team < 0) return;
      carrier[team] = undefined;
      standWool(team);
      putDown(who);
      play.say(`${who.name} dropped the ${teams[team].name} wool: it's back at its base.`);
      for (const one of sides[team]) play.tell(one, "Your wool is back home.", 40);
    };
    // Down: the wool drops, and back at their base, held and whole, a moment later in play again.
    const down = (who: Who) => {
      if (resting.has(who.key) || play.isOut(who)) return;
      dropWool(who);
      const downAt = play.bodyOf(who)?.location;
      if (downAt) dimension.playSound(sfx("game.player.hurt"), downAt, { volume: 1 });
      resting.add(who.key);
      grudges.delete(who.key);
      patrols.delete(who.key);
      const times = downs.get(who.key) ?? 0;
      downs.set(who.key, times + 1);
      const seconds = BACK_AFTER[Math.min(times, BACK_AFTER.length - 1)];
      const respawn = seconds * 20;
      play.tell(who, `Down! Back in ${seconds} s.`, respawn + 10);
      moveTo(who, play.bodyOf(who), startOf(who));
      play.freeze(who, respawn);
      try {
        who.player?.addEffect("blindness", respawn + 10, { showParticles: false });
      } catch {
        // gone
      }
      hearts.heal(who);
      scope.timeout(() => {
        resting.delete(who.key);
        hearts.heal(who);
        try {
          who.player?.removeEffect("blindness");
        } catch {
          // gone
        }
      }, respawn);
    };
    const hearts = new Hearts(play, down);
    // Nobody hurts or is hurt while they wait to come back.
    play.onHurt((victim, _damage, _cause, attacker) => (resting.has(victim.key) || (attacker && resting.has(attacker.key)) ? "cancel" : undefined));
    // A player's hit on a bot: the bot fights back.
    scope.subscribe(world.afterEvents.entityHitEntity, ({ damagingEntity, hitEntity }) => {
      if (!isPlayer(damagingEntity) || isPlayer(hitEntity)) return;
      const attacker = everyone.find((who) => who.player?.id === damagingEntity.id);
      const bot = everyone.find((who) => !who.player && play.bodyOf(who)?.id === hitEntity.id);
      if (attacker && bot && sideOf.get(attacker.key) !== sideOf.get(bot.key)) grudges.set(bot.key, { by: attacker.key, at: now() });
    });
    for (const who of everyone) {
      play.give(who, item(SWORD), 0);
      wear(who, teamLeather(teams[sideOf.get(who.key) ?? 0].color));
    }
    showCaptures(0);
    showCaptures(1);
    // Each team's bots: the first raids, the second guards.
    const roles = new Map(sides.flatMap((side) => side.filter((who) => !who.player).map((who, i) => [who.key, i === 0 ? "raid" : "guard"] as const)));
    const patrolSpot = (who: Who, side: number): Vector3 => {
      const kept = patrols.get(who.key);
      if (kept && now() - kept.since < PATROL_TICKS) return kept.at;
      const angle = play.random() * Math.PI * 2;
      const reach = 2 + play.random() * (PATROL - 2);
      const at = { x: woolAt[side].x + Math.cos(angle) * reach, y: woolAt[side].y, z: woolAt[side].z + Math.sin(angle) * reach };
      patrols.set(who.key, { at, since: now() });
      return at;
    };
    /** A bot's tick: a swing at a foe in reach, then where its role takes it. */
    const botTick = (who: Who, side: number, me: Vector3): void => {
      const rival = 1 - side;
      const foes = sides[rival].filter((one) => !resting.has(one.key) && !play.isOut(one));
      const close = nearestOf(play, me, foes);
      if (close && close.gap <= BOT_REACH && hearts.botSwing(who, foes, BOT_HIT, down, BOT_HIT_EVERY) && !close.who.player) grudges.set(close.who.key, { by: who.key, at: now() });
      const role = roles.get(who.key);
      const thief = carrier[side];
      const thiefBody = thief && !resting.has(thief.key) ? play.bodyOf(thief) : undefined;
      const grudge = grudges.get(who.key);
      const avenger = grudge && now() - grudge.at < GRUDGE ? foes.find((one) => one.key === grudge.by) : undefined;
      const avengerBody = avenger && play.bodyOf(avenger);
      // Carrying: home at a run, swinging at anyone in reach on the way.
      if (carrier[rival]?.key === who.key) {
        botStep(play, who, homes[side], BOT_RUN * 0.9, 0.4);
        return;
      }
      // Its own wool taken: after the carrier (a guard anywhere, a raider when near).
      if (thiefBody && (role === "guard" || flat(me, thiefBody.location) < CHASE)) {
        botStep(play, who, thiefBody.location, BOT_RUN * 0.9, BOT_CLOSE);
        return;
      }
      // Hit lately: back at whoever did it.
      if (avengerBody && flat(me, avengerBody.location) < GRUDGE_RANGE) {
        botStep(play, who, avengerBody.location, BOT_WALK, BOT_CLOSE);
        return;
      }
      if (role === "guard") {
        // Anyone near its wool, else round it, never on it.
        const intruder = nearestOf(play, woolAt[side], foes);
        if (intruder && intruder.gap < GUARD) botStep(play, who, intruder.body.location, BOT_RUN * 0.85, BOT_CLOSE);
        else if (botStep(play, who, patrolSpot(who, side), BOT_WALK * 0.7, 0.5)) patrols.delete(who.key);
        return;
      }
      // Raiding: for the wool, or beside a teammate who has it.
      const mate = carrier[rival];
      const mateBody = mate && play.bodyOf(mate);
      if (!mate) botStep(play, who, woolAt[rival], BOT_RUN * 0.85, 0.3);
      else if (mateBody) botStep(play, who, mateBody.location, BOT_RUN * 0.85, 2.5);
    };
    let winner: number | undefined;
    await everyTick(play, total, (tick) => {
      for (const who of play.inPlay()) {
        if (resting.has(who.key)) continue;
        const body = play.bodyOf(who);
        const side = sideOf.get(who.key);
        if (!body || side === undefined) continue;
        if (fellOut(field, body, floorY)) {
          down(who);
          continue;
        }
        const rival = 1 - side;
        // Take the rival wool, capture at home.
        if (!carrier[rival] && flat(body.location, woolAt[rival]) < TAKE && Math.abs(body.location.y - woolAt[rival].y) < 2) {
          carrier[rival] = who;
          takeWool(rival);
          if (who.player) play.give(who, item(WOOL[rival], { name: `${teams[rival].name} wool` }), WOOL_SLOT);
          else {
            botArm(play, who);
            botHold(play, who, WOOL[rival]);
          }
          dimension.playSound(sfx("note.pling"), body.location, { volume: 1, pitch: 1.3 });
          play.say(`${who.name} took the ${teams[rival].name} wool.`);
          play.tell(who, "You have the wool! Take it to your base.", 60);
          for (const one of sides[rival]) play.tell(one, "Your wool was taken!", 60);
        }
        if (carrier[rival]?.key === who.key && over(bases[side], body.location, 1, 3)) {
          carrier[rival] = undefined;
          captures[side]++;
          standWool(rival);
          putDown(who);
          botArm(play, who);
          dimension.playSound(sfx("random.levelup"), body.location, { volume: 1 });
          play.say(`${who.name} captured the ${teams[rival].name} wool for ${teams[side].name}.`);
          showCaptures(side);
          if (captures[side] >= needed) winner = side;
        }
        if (carrier[rival]?.key === who.key && tick % TRAIL === 0) {
          try {
            dimension.spawnParticle("minecraft:villager_happy", { x: body.location.x, y: body.location.y + 2.3, z: body.location.z });
          } catch {
            // unloaded
          }
        }
        if (!who.player) botTick(who, side, body.location);
      }
      if (tick % 5 === 0) play.clock(total - tick);
      return winner !== undefined;
    });

    return { winner: winner ?? winnerBy(captures) };
  },
};
