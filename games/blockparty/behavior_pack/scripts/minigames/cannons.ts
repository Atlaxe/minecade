// Cannon Duel (2v2; docs/plans/block-party-minigames.md): each team has a cannon. The loader fetches
// TNT from the team's Ammo pile and loads the cannon (walking to each); the aimer stands at the
// cannon, turns it by looking and fires (a use of the Fire stick: an attack at the air reaches no
// script). A shot that reaches the other team's Target scores. First to the hits wins; at time, more
// hits wins, equal is a draw. Each team sees its own hits top right, the time left top left. The
// cannon is the spot for now. The shot is a lit TNT (the user, 2026-11-27, in place of a snowball)
// flown by script on a snowball's arc; it goes off where it lands or in the Target, its blast the
// script's (a puff, a bang and a shove for anyone close), so it never breaks the arena, and a stray
// vanilla blast from one is canceled. Each cannon is built of vanilla blocks at its mark (an iron
// block and a dispenser facing the target, a log wheel each side) and each Ammo mark gets a small
// pile of TNT blocks, only into air so a map's own art stays (the user's models replace them).
// Bots: the loader walks between pile and cannon; the aimer fires with some error.
import { EntityComponentTypes, world, type Entity, type Vector3 } from "@minecraft/server";
import { MARKUP, PAINTER_TEAMS } from "./arenas.ts";
import { BOT_WALK, blockId, botAim, botArm, botHold, botLook, botStep, everyTick, flat, inside, isPlayer, item, now, onPlan, removeEntity, setBlock, spawnIn, winnerBy } from "./common.ts";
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
/** How far the blast shoves people, and how hard. */
const BLAST = 3.5;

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
  rules: "Loader: bring TNT from the pile to the cannon. Aimer: aim and fire at the other team's target.",
  tutorial: [
    {
      objective: "One of you loads (walk to your pile, then to the cannon), the other aims by looking and fires with the Fire stick. Land TNT in the other team's target. First to the hits wins.",
      controls: [
        { input: "move", what: "Loader: pile to cannon" },
        { input: "use", what: "Aimer: fire the cannon" },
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
    const needed = play.setting("hitsToWin");
    const reload = play.setting("reload") * 20;
    const hits = [0, 0];
    const loaded = [false, false];
    const carrying = new Set<string>();
    const readyAt = [0, 0];
    const showHits = (s: number) => {
      for (const who of sides[s] ?? []) play.score(who, `Hits ${hits[s]} of ${needed}`);
    };
    // Roles: the first of each side aims, standing at the cannon; the second loads.
    const aimers = sides.map((side) => side[0]);
    const loaders = sides.map((side) => side[1] ?? side[0]);
    sides.forEach((side, s) => {
      const aimer = aimers[s];
      const body = play.bodyOf(aimer);
      if (body && cannons[s]) body.teleport(cannons[s], { rotation: { x: 0, y: cannons[s].yaw ?? 0 } });
      play.freeze(aimer, total + 100);
      play.give(aimer, item("minecraft:carrot_on_a_stick", { name: "Fire" }), 0);
      if (side.length > 1) play.tell(loaders[s], "You load: pile, then cannon.", 60);
      play.tell(aimer, "You aim: look and fire.", 60);
      showHits(s);
    });
    const shots: Shot[] = [];
    cannons.forEach((cannon) => cannon && buildCannon(play, cannon));
    ammo.forEach((pile) => pile && buildPile(play, pile));
    // A stray vanilla blast from a shot (it outlived the script somehow) breaks nothing and hurts nobody.
    scope.subscribeBefore(world.beforeEvents.explosion, (event) => {
      const id = event.source?.id;
      if (id && shots.some((shot) => shot.tnt.id === id)) event.cancel = true;
    });
    const fire = (s: number, at: Vector3) => {
      if (!loaded[s] || now() < readyAt[s]) return;
      const body = play.bodyOf(aimers[s]);
      if (!body) return;
      loaded[s] = false;
      readyAt[s] = now() + reload;
      if (!isPlayer(body)) {
        botLook(play, aimers[s], at);
        botArm(play, aimers[s]);
      }
      const eye = { x: body.location.x, y: body.location.y + 1.5, z: body.location.z };
      const tnt = spawnIn(play, "minecraft:tnt", eye);
      if (tnt) {
        const aim = { x: at.x - eye.x, y: at.y - eye.y, z: at.z - eye.z };
        const length = Math.hypot(aim.x, aim.y, aim.z) || 1;
        shots.push({ tnt, side: s, at: eye, speed: { x: (aim.x / length) * SHOT, y: (aim.y / length) * SHOT + LIFT, z: (aim.z / length) * SHOT }, age: 0 });
      }
      dimension.playSound(sfx("random.explode"), body.location, { volume: 0.6, pitch: 1.6 });
    };
    // The aimer's Fire: along where they look.
    scope.subscribe(world.afterEvents.itemUse, ({ source, itemStack }) => {
      if (itemStack.typeId !== "minecraft:carrot_on_a_stick") return;
      const s = aimers.findIndex((who) => who.player?.id === source.id);
      if (s < 0) return;
      const view = source.getViewDirection();
      fire(s, { x: source.location.x + view.x * 30, y: source.location.y + 1.5 + view.y * 30, z: source.location.z + view.z * 30 });
    });
    // A shot goes off: the script's blast, and a hit when it's in the box its team shoots at.
    const blow = (shot: Shot, hit: boolean) => {
      shots.splice(shots.indexOf(shot), 1);
      removeEntity(shot.tnt);
      const at = shot.at;
      try {
        dimension.spawnParticle("minecraft:huge_explosion_emitter", at);
        dimension.playSound(sfx("random.explode"), at, { volume: 2 });
      } catch {
        // unloaded
      }
      for (const who of play.inPlay()) {
        const body = play.bodyOf(who);
        if (body && Math.hypot(body.location.x - at.x, body.location.y - at.y, body.location.z - at.z) <= BLAST) play.push(who, at, 1.5);
      }
      if (!hit) return;
      hits[shot.side]++;
      showHits(shot.side);
      for (const who of sides[shot.side] ?? []) play.tell(who, "Hit!", 30);
    };
    /** One tick of a shot's flight, in steps short enough to stop in a thin wall: true when it went off. */
    const fly = (shot: Shot): boolean => {
      const steps = 4;
      for (let i = 0; i < steps; i++) {
        shot.at = { x: shot.at.x + shot.speed.x / steps, y: shot.at.y + shot.speed.y / steps, z: shot.at.z + shot.speed.z / steps };
        if (inside(targets[shot.side], shot.at, 0.3)) {
          blow(shot, true);
          return true;
        }
        const block = blockId(dimension, shot.at);
        // Not in its first ticks: it leaves from over its own barrel.
        if (shot.age >= 2 && block !== "minecraft:air" && block !== "") {
          // Landed: a hit when it came down at the Target's foot, as a ball's landing counted.
          blow(shot, inside(targets[shot.side], shot.at, 1));
          return true;
        }
      }
      shot.speed = { x: shot.speed.x * DRAG, y: (shot.speed.y - GRAVITY) * DRAG, z: shot.speed.z * DRAG };
      shot.age++;
      if (shot.age >= FUSE || shot.at.y < field.min.y - 4) {
        blow(shot, false);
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
    let winner: number | undefined;
    await everyTick(play, total, (tick) => {
      for (const shot of [...shots]) fly(shot);
      for (let s = 0; s < sides.length; s++) {
        const loader = loaders[s];
        const body = play.bodyOf(loader);
        if (!body) continue;
        // The loader picks up at the pile and loads at the cannon.
        if (!carrying.has(loader.key) && !loaded[s] && flat(body.location, ammo[s]) < NEAR) {
          carrying.add(loader.key);
          if (loader.player) play.give(loader, item("minecraft:tnt", { name: "TNT" }), 1);
          else {
            // A bot picks the TNT up off the pile and carries it in hand.
            botLook(play, loader, ammo[s]);
            botArm(play, loader);
            botHold(play, loader, "minecraft:tnt");
          }
        } else if (carrying.has(loader.key) && flat(body.location, cannons[s]) < NEAR + 0.5) {
          carrying.delete(loader.key);
          loaded[s] = true;
          if (!loader.player) {
            botLook(play, loader, cannons[s]);
            botArm(play, loader);
            botHold(play, loader, undefined);
          }
          loader.player?.getComponent(EntityComponentTypes.Inventory)?.container?.setItem(1, undefined);
          play.tell(aimers[s], "Loaded!", 30);
        }
        if (!isPlayer(body) && loader !== aimers[s]) botStep(play, loader, carrying.has(loader.key) ? cannons[s] : loaded[s] ? cannons[s] : ammo[s], BOT_WALK, 1);
        // A bot aimer fires at the target with some error (a Medium bot's 4 blocks wide: botAim).
        const aimer = aimers[s];
        const aimBody = play.bodyOf(aimer);
        if (aimBody && !isPlayer(aimBody) && loaded[s] && now() >= readyAt[s]) {
          const goal = middleOf(targets[s]);
          const gap = flat(aimBody.location, goal);
          const spread = botAim(play, 4);
          fire(s, { x: goal.x + (play.random() - 0.5) * spread, y: goal.y + gap * 0.08, z: goal.z + (play.random() - 0.5) * spread });
        }
      }
      // A one-player side (a bot) loads itself after the reload.
      for (let s = 0; s < sides.length; s++) if (loaders[s] === aimers[s] && !loaded[s] && now() >= readyAt[s]) loaded[s] = true;
      if (hits[0] >= needed) winner = 0;
      else if (hits[1] >= needed) winner = 1;
      if (tick % 5 === 0) play.clock(total - tick);
      return winner !== undefined;
    });
    return { winner: winner ?? winnerBy(hits) };
  },
};
