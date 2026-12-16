// Cannon Duel (2v2; docs/plans/block-party-minigames.md): each team has a cannon, and either
// teammate works it (the user, 2026-12-16): pick up one TNT at the team's Ammo point (its name tag
// floats over it; one at a time), walk it to the cannon, and fire it with the flint and steel along
// where you look. The shot is a lit TNT flown by script on a snowball's arc; where it lands it blows
// up for real, breaking every block round it but barriers and water, and in the other team's Target
// it sets the blocks on fire too. Water is deadly: whoever falls in is out. A team wins once both of
// the other team are out; at time, more still standing wins, equal is a draw. A stray vanilla blast
// from a shot is canceled. Each cannon is built of vanilla blocks at its mark (an iron block and a
// dispenser facing the target, a log wheel each side) and each Ammo mark gets a small pile of TNT
// blocks, only into air so a map's own art stays. Bots run the same loop: ammo, cannon, fire with
// some error.
import { EntityComponentTypes, system, world, type Entity, type Vector3 } from "@minecraft/server";
import type { Who } from "../bots.ts";
import { MARKUP, PAINTER_TEAMS } from "./arenas.ts";
import { BOT_WALK, blockId, botAim, botArm, botHold, botLook, botStep, everyTick, flat, inside, isPlayer, item, now, onPlan, removeEntity, setBlock, sideMap, spawnIn, winnerBy } from "./common.ts";
import { middleOf, type MinigameDef, type Outcome, type Play, type Spot } from "./kit.ts";
import { sfx } from "../sounds.ts";

/** How close counts as at the pile or the cannon. */
const NEAR = 1.8;
/** A shot's speed, blocks a tick, and its lift: the snowball's they had. */
const SHOT = 2.2;
const LIFT = 0.1;
/** A snowball's fall and drag each tick: the arc the shots keep. */
const GRAVITY = 0.03;
const DRAG = 0.99;
/** Vanilla TNT goes off 80 ticks after it's lit: a shot still flying near then goes off by script first. */
const FUSE = 70;
/** How far the blast shoves people, and its power (vanilla TNT's is 4). */
const BLAST = 3.5;
const POWER = 3;
/** The firing item, and the TNT a player carries. */
const FIRE_ITEM = "minecraft:flint_and_steel";
const AMMO_ITEM = "minecraft:tnt";

/** Puts a block in only where there's air (a map's own blocks stay). */
function putAir(play: Play, at: Vector3, id: string, states?: Record<string, string | number | boolean>): void {
  const cell = { x: Math.floor(at.x), y: Math.floor(at.y), z: Math.floor(at.z) };
  if (blockId(play.dimension, cell) === "minecraft:air") setBlock(play.dimension, cell, id, states);
}

/** A cannon of vanilla blocks at its mark, facing its yaw: the barrel (an iron block and a dispenser) in front, a log wheel each side. */
function buildCannon(play: Play, at: Spot): void {
  const yaw = ((at.yaw ?? 0) * Math.PI) / 180;
  const fx = Math.round(-Math.sin(yaw));
  const fz = Math.round(Math.cos(yaw));
  const facing = fx > 0 ? 5 : fx < 0 ? 4 : fz < 0 ? 2 : 3;
  const cell = (ahead: number, aside: number): Vector3 => ({ x: at.x + fx * ahead + fz * aside, y: at.y, z: at.z + fz * ahead - fx * aside });
  putAir(play, cell(1, 0), "minecraft:iron_block");
  putAir(play, cell(2, 0), "minecraft:dispenser", { facing_direction: facing });
  for (const aside of [-1, 1]) putAir(play, cell(1, aside), "minecraft:dark_oak_log", { pillar_axis: fx !== 0 ? "z" : "x" });
}

/** An ammo pile: three TNT blocks beside the Ammo mark (not on it, where the loader stands). */
function buildPile(play: Play, at: Vector3): void {
  for (const [dx, dy, dz] of [[1, 0, 0], [1, 1, 0], [1, 0, 1]]) putAir(play, { x: at.x + dx, y: at.y + dy, z: at.z + dz }, "minecraft:tnt");
}

interface Shot {
  tnt: Entity;
  side: number;
  at: Vector3;
  speed: Vector3;
  age: number;
}

export const CANNONS: MinigameDef = {
  id: "cannons",
  name: "Cannon Duel",
  kind: "2v2",
  rules: "Take TNT from your Ammo to your cannon and fire it with the flint and steel. Blow the other team into the water.",
  tutorial: [
    {
      objective: "Pick up one TNT at your Ammo, carry it to your cannon and fire it where you look with the flint and steel. Blasts break blocks: knock the other team into the water. Water is out.",
      controls: [
        { input: "move", what: "Ammo, then cannon" },
        { input: "use", what: "Fire the cannon" },
      ],
    },
  ],
  ...onPlan("cannons"),
  problem(field) {
    for (const team of PAINTER_TEAMS) {
      if (!field.points(`${MARKUP.cannon}.${team.id}`)[0]) return `its arena map has no ${team.name} cannon`;
      if (!field.regions(`${MARKUP.target}.${team.id}`)[0]) return `its arena map has no ${team.name} target`;
    }
    return undefined;
  },
  spawns(field, sides) {
    return sides.map((count, side) => field.teamSpawns(PAINTER_TEAMS[side]?.id ?? "").slice(0, count));
  },
  async play(play: Play): Promise<Outcome> {
    const { field, scope, sides, dimension } = play;
    const teams = PAINTER_TEAMS.slice(0, 2);
    const cannons = teams.map((team) => field.points(`${MARKUP.cannon}.${team.id}`)[0]);
    const ammo = teams.map((team, i) => field.points(`${MARKUP.ammo}.${team.id}`)[0] ?? cannons[i]);
    const targets = teams.map((team) => field.regions(`${MARKUP.target}.${team.id}`)[0]);
    const total = play.setting("playTime") * 20;
    const reload = play.setting("reload") * 20;
    const sideOf = sideMap(sides);
    const everyone = sides.flat();
    /** Who carries a TNT now (one each at most), by key. */
    const carrying = new Set<string>();
    const readyAt = [0, 0];
    const shots: Shot[] = [];
    cannons.forEach((cannon) => cannon && buildCannon(play, cannon));
    ammo.forEach((pile) => pile && buildPile(play, pile));
    // A name tag over each Ammo point (the kitchen's label entity, showing nothing but its name).
    teams.forEach((team, s) => {
      const at = ammo[s];
      if (at) spawnIn(play, "blockparty:kitchen_station", { x: at.x, y: at.y + 1.6, z: at.z }, undefined, `${team.color}Ammo`);
    });
    for (const who of everyone) play.give(who, item(FIRE_ITEM, { name: "Fire" }), 0);
    // A stray vanilla blast from a shot (it outlived the script somehow) breaks nothing and hurts nobody.
    scope.subscribeBefore(world.beforeEvents.explosion, (event) => {
      const id = event.source?.id;
      if (id && shots.some((shot) => shot.tnt.id === id)) event.cancel = true;
    });
    const sideIndex = (who: Who) => sideOf.get(who.key) ?? 0;
    /** Takes `who`'s TNT and fires it from their cannon toward `at`, when they carry one, stand at it, and it's reloaded. */
    const fire = (who: Who, at: Vector3): boolean => {
      const s = sideIndex(who);
      const body = play.bodyOf(who);
      if (!body || !carrying.has(who.key) || now() < readyAt[s] || !cannons[s] || flat(body.location, cannons[s]) > NEAR + 0.5) return false;
      carrying.delete(who.key);
      readyAt[s] = now() + reload;
      if (who.player) who.player.getComponent(EntityComponentTypes.Inventory)?.container?.setItem(1, undefined);
      else {
        botLook(play, who, at);
        botArm(play, who);
        botHold(play, who, FIRE_ITEM);
      }
      const eye = { x: body.location.x, y: body.location.y + 1.5, z: body.location.z };
      const tnt = spawnIn(play, "minecraft:tnt", eye);
      if (tnt) {
        const aim = { x: at.x - eye.x, y: at.y - eye.y, z: at.z - eye.z };
        const length = Math.hypot(aim.x, aim.y, aim.z) || 1;
        shots.push({ tnt, side: s, at: eye, speed: { x: (aim.x / length) * SHOT, y: (aim.y / length) * SHOT + LIFT, z: (aim.z / length) * SHOT }, age: 0 });
      }
      dimension.playSound(sfx("random.explode"), body.location, { volume: 0.6, pitch: 1.6 });
      return true;
    };
    const fireAlongView = (who: Who) => {
      const player = who.player;
      if (!player) return;
      const view = player.getViewDirection();
      if (!fire(who, { x: player.location.x + view.x * 30, y: player.location.y + 1.5 + view.y * 30, z: player.location.z + view.z * 30 })) {
        play.tell(who, carrying.has(who.key) ? (now() < readyAt[sideIndex(who)] ? "Reloading..." : "Stand at your cannon.") : "Get TNT from your Ammo first.", 30);
      }
    };
    // The flint and steel's use: in the air, or on a block (never lighting it).
    scope.subscribe(world.afterEvents.itemUse, ({ source, itemStack }) => {
      if (itemStack.typeId !== FIRE_ITEM) return;
      const who = everyone.find((one) => one.player?.id === source.id);
      if (who && !play.isOut(who)) fireAlongView(who);
    });
    scope.subscribeBefore(world.beforeEvents.playerInteractWithBlock, (event) => {
      if (event.itemStack?.typeId !== FIRE_ITEM) return;
      event.cancel = true;
      const who = everyone.find((one) => one.player?.id === event.player.id);
      if (who && event.isFirstEvent) system.run(() => !play.isOut(who) && fireAlongView(who));
    });
    // A shot goes off: a real blast that breaks blocks (not barriers or water), on fire in the Target.
    const blow = (shot: Shot) => {
      shots.splice(shots.indexOf(shot), 1);
      removeEntity(shot.tnt);
      const at = shot.at;
      try {
        dimension.createExplosion(at, POWER, { breaksBlocks: true, causesFire: inside(targets[shot.side], at, 1.5) });
      } catch {
        // unloaded
      }
      for (const who of play.inPlay()) {
        const body = play.bodyOf(who);
        if (body && Math.hypot(body.location.x - at.x, body.location.y - at.y, body.location.z - at.z) <= BLAST) play.push(who, at, 1.5);
      }
    };
    /** One tick of a shot's flight, in steps short enough to stop in a thin wall: true when it went off. */
    const fly = (shot: Shot): boolean => {
      const steps = 4;
      for (let i = 0; i < steps; i++) {
        shot.at = { x: shot.at.x + shot.speed.x / steps, y: shot.at.y + shot.speed.y / steps, z: shot.at.z + shot.speed.z / steps };
        const block = blockId(dimension, shot.at);
        // Not in its first ticks: it leaves from over its own barrel.
        if (shot.age >= 2 && block !== "minecraft:air" && block !== "") {
          blow(shot);
          return true;
        }
      }
      shot.speed = { x: shot.speed.x * DRAG, y: (shot.speed.y - GRAVITY) * DRAG, z: shot.speed.z * DRAG };
      shot.age++;
      if (shot.age >= FUSE || shot.at.y < field.min.y - 4) {
        blow(shot);
        return true;
      }
      try {
        shot.tnt.teleport(shot.at);
        shot.tnt.clearVelocity();
      } catch {
        // gone
      }
      return false;
    };
    const standing = () => sides.map((side) => side.filter((who) => !play.isOut(who)).length);
    let winner: number | undefined;
    await everyTick(play, total, (tick) => {
      for (const shot of [...shots]) fly(shot);
      for (const who of play.inPlay()) {
        const body = play.bodyOf(who);
        if (!body) continue;
        const s = sideIndex(who);
        // Water is out.
        if (blockId(dimension, { x: body.location.x, y: body.location.y + 0.2, z: body.location.z }).includes("water")) {
          carrying.delete(who.key);
          dimension.playSound(sfx("random.splash"), body.location, { volume: 1 });
          play.say(`${who.name} fell in the water.`);
          play.out(who);
          continue;
        }
        // Picking up one TNT at the team's Ammo.
        if (!carrying.has(who.key) && ammo[s] && flat(body.location, ammo[s]) < NEAR) {
          carrying.add(who.key);
          if (who.player) play.give(who, item(AMMO_ITEM, { name: "TNT" }), 1);
          else {
            botLook(play, who, ammo[s]);
            botArm(play, who);
            botHold(play, who, AMMO_ITEM);
          }
        }
        if (isPlayer(body)) continue;
        // A bot: to the Ammo, then the cannon, and fires at the other team's Target with some error (a Medium bot's 4 blocks wide: botAim).
        const cannon = cannons[s];
        if (!carrying.has(who.key)) botStep(play, who, ammo[s], BOT_WALK, 1);
        else if (cannon && flat(body.location, cannon) > NEAR) botStep(play, who, cannon, BOT_WALK, 1);
        else if (now() >= readyAt[s]) {
          const goal = middleOf(targets[s]);
          const gap = flat(body.location, goal);
          const spread = botAim(play, 4);
          fire(who, { x: goal.x + (play.random() - 0.5) * spread, y: goal.y + gap * 0.08, z: goal.z + (play.random() - 0.5) * spread });
        }
      }
      const left = standing();
      if (left[0] === 0 && left[1] > 0) winner = 1;
      else if (left[1] === 0 && left[0] > 0) winner = 0;
      if (tick % 5 === 0) play.clock(total - tick);
      return winner !== undefined || (left[0] === 0 && left[1] === 0);
    });
    return { winner: winner ?? winnerBy(standing()) };
  },
};
