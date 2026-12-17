// Cannon Duel (2v2; docs/plans/block-party-minigames.md): each team has one or more cannons (the
// game's own model, Mr.Chilly's wagon cannon without wheels or handles, one at every Cannon mark of the team), and either
// teammate works them (the user, 2026-12-17): pick up one TNT at the team's Ammo point (its name tag
// floats over it; one at a time), right click a cannon with it to load it (up to 3, shown in its bay
// and as a tiny TNT on the wick), even while a teammate sits in it; right click a loaded cannon to
// climb in, aim by looking (it turns to face where you look and the barrel tilts), and fire with a
// left click (no flint and steel: the user, 2026-12-17), at most once every cooldown. The rider sits
// on the game's free-look seat (blockparty:seat), kept behind the barrel as it turns: riding the
// cannon itself locked their look to its body, so it could never turn (the user, 2026-12-17). The
// hotbar line says what to do next: load, climb in, punch to shoot. Firing an empty cannon puts you back out (no sneaking needed). The shot is a lit TNT
// flown by script on a snowball's arc; where it lands it blows up for real, breaking every block
// round it but barriers and water, and in the other team's Target it sets the blocks on fire too.
// The score is how many blocks each team blew off the other's ship (its Target), counted after
// every blast and shown top right to the team's own players; at time the most wins, equal is a draw.
// Water is still deadly: whoever falls in is out, and a team with nobody left loses at once. A stray
// vanilla blast from a shot is canceled. Each Ammo mark gets a small pile of TNT blocks, only into
// air so a map's own art stays. Bots run the same loop from beside the cannon: ammo, load, fire with
// some error.
import { EntityComponentTypes, EntitySwingSource, system, world, type Entity, type Player, type Vector3 } from "@minecraft/server";
import type { Who } from "../bots.ts";
import { MARKUP, PAINTER_TEAMS } from "./arenas.ts";
import { BOT_WALK, blockId, blocksOf, botAim, botArm, botHold, botLook, botStep, everyTick, flat, inside, isPlayer, item, now, onPlan, removeEntity, setBlock, sideMap, spawnIn, winnerBy, yawToward } from "./common.ts";
import { middleOf, type MinigameDef, type Outcome, type Play, type WorldBox } from "./kit.ts";
import { sfx } from "../sounds.ts";

/** How close counts as at the pile or a cannon. */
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
const AMMO_ITEM = "minecraft:tnt";
/** The cannon entity, its properties (cannon.json), and its barrel's reach in front of the mark. */
const CANNON = "blockparty:cannon";
const AMMO = "blockparty:ammo";
/** The most TNT a cannon holds (the user, 2026-12-17). */
const MAX_AMMO = 3;
const PITCH = "blockparty:pitch";
const YAW = "blockparty:yaw";
const MUZZLE = 1.7;
const MUZZLE_UP = 0.75;
/** The rider's seat: behind the pivot and up, where the cannon's own seat was. */
const SEAT = "blockparty:seat";
const SEAT_BACK = 1.0;
const SEAT_UP = 0.55;
/** How near a cannon its hotbar line shows. */
const HINT_NEAR = 3;
/** Blocks that don't count as ship. */
const NOT_SHIP = new Set(["", "minecraft:air", "minecraft:water", "minecraft:flowing_water", "minecraft:fire", "minecraft:barrier"]);

/** Puts a block in only where there's air (a map's own blocks stay). */
function putAir(play: Play, at: Vector3, id: string): void {
  const cell = { x: Math.floor(at.x), y: Math.floor(at.y), z: Math.floor(at.z) };
  if (blockId(play.dimension, cell) === "minecraft:air") setBlock(play.dimension, cell, id);
}

/** An ammo pile: three TNT blocks beside the Ammo mark (not on it, where the loader stands). */
function buildPile(play: Play, at: Vector3): void {
  for (const [dx, dy, dz] of [[1, 0, 0], [1, 1, 0], [1, 0, 1]]) putAir(play, { x: at.x + dx, y: at.y + dy, z: at.z + dz }, "minecraft:tnt");
}

/** How many ship blocks a box holds now. */
function shipBlocks(play: Play, box: WorldBox | undefined): number {
  if (!box) return 0;
  let count = 0;
  for (const cell of blocksOf(box)) if (!NOT_SHIP.has(blockId(play.dimension, cell))) count++;
  return count;
}

interface Cannon {
  body: Entity;
  side: number;
  /** TNT in it, 0 to MAX_AMMO. */
  ammo: number;
  readyAt: number;
  /** The player in it, if any, and the seat they ride. */
  rider?: Player;
  seat?: Entity;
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
  rules: "Take TNT from your Ammo to a cannon, load up to 3, climb in, aim by looking and left click to fire. Blow more of their ship away than they do of yours.",
  tutorial: [
    {
      objective: "Pick up one TNT at your Ammo and right click a cannon with it to load it. It holds 3, and teammates can load it while you sit in it. Right click it to climb in, aim by looking, and left click to fire. Fire an empty cannon to climb out. The team that breaks the most of the other ship wins. Water is out.",
      controls: [
        { input: "use", item: "textures/blocks/tnt_side", what: "Load, climb in" },
        { input: "attack", what: "Fire" },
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
    const ammo = teams.map((team) => field.points(`${MARKUP.ammo}.${team.id}`)[0] ?? field.points(`${MARKUP.cannon}.${team.id}`)[0]);
    /** What each team shoots at: the other team's ship. */
    const targets = teams.map((team) => field.regions(`${MARKUP.target}.${team.id}`)[0]);
    const total = play.setting("playTime") * 20;
    const cooldown = play.setting("cooldown") * 2;
    const sideOf = sideMap(sides);
    const everyone = sides.flat();
    /** Who carries a TNT now (one each at most), by key. */
    const carrying = new Set<string>();
    const shots: Shot[] = [];
    const cannons: Cannon[] = [];
    /** Turns a cannon to face `yaw`: the body for its seat and shots, and the model by a property (the client never showed the body's turn: the user, 2026-12-17). */
    const turn = (cannon: Cannon, yaw: number) => {
      try {
        cannon.body.setRotation({ x: 0, y: yaw });
        cannon.body.setProperty(YAW, Math.round(((((yaw + 180) % 360) + 360) % 360) - 180));
      } catch {
        // gone
      }
    };
    teams.forEach((team, side) => {
      for (const mark of field.points(`${MARKUP.cannon}.${team.id}`)) {
        const body = spawnIn(play, CANNON, mark, mark.yaw ?? 0);
        if (body) cannons.push({ body, side, ammo: 0, readyAt: 0 });
      }
    });
    for (const cannon of cannons) turn(cannon, cannon.body.getRotation().y);
    ammo.forEach((pile) => pile && buildPile(play, pile));
    const startBlocks = targets.map((box) => shipBlocks(play, box));
    /** Blocks each team has blown off the other's ship. */
    const broken = [0, 0];
    // A name tag over each Ammo point (the kitchen's label entity, showing nothing but its name).
    teams.forEach((team, s) => {
      const at = ammo[s];
      if (at) spawnIn(play, "blockparty:kitchen_station", { x: at.x, y: at.y + 1.6, z: at.z }, undefined, `${team.color}Ammo`);
    });
    const showScores = () => {
      for (const who of everyone) if (who.player) play.score(who, `Blocks hit ${broken[sideOf.get(who.key) ?? 0]}`);
    };
    showScores();
    // A stray vanilla blast from a shot (it outlived the script somehow) breaks nothing and hurts nobody.
    scope.subscribeBefore(world.beforeEvents.explosion, (event) => {
      const id = event.source?.id;
      if (id && shots.some((shot) => shot.tnt.id === id)) event.cancel = true;
    });
    const sideIndex = (who: Who) => sideOf.get(who.key) ?? 0;
    const setAmmo = (cannon: Cannon, ammo: number) => {
      cannon.ammo = ammo;
      try {
        cannon.body.setProperty(AMMO, ammo);
      } catch {
        // gone
      }
    };
    /** Puts `who`'s TNT into `cannon`, when they carry one and it has room (a rider in it or not). */
    const load = (who: Who, cannon: Cannon): boolean => {
      if (cannon.ammo >= MAX_AMMO || !carrying.has(who.key)) return false;
      carrying.delete(who.key);
      if (who.player) who.player.getComponent(EntityComponentTypes.Inventory)?.container?.setItem(0, undefined);
      setAmmo(cannon, cannon.ammo + 1);
      dimension.playSound(sfx("random.click"), cannon.body.location, { volume: 1, pitch: 0.8 });
      return true;
    };
    /** Fires `cannon` along `direction` (unit), when it's loaded and cooled down. */
    const fire = (cannon: Cannon, direction: Vector3): boolean => {
      if (cannon.ammo <= 0 || now() < cannon.readyAt) return false;
      setAmmo(cannon, cannon.ammo - 1);
      cannon.readyAt = now() + cooldown;
      const at = cannon.body.location;
      const flatLength = Math.hypot(direction.x, direction.z) || 1;
      const muzzle = { x: at.x + (direction.x / flatLength) * MUZZLE, y: at.y + MUZZLE_UP, z: at.z + (direction.z / flatLength) * MUZZLE };
      const tnt = spawnIn(play, "minecraft:tnt", muzzle);
      if (tnt) shots.push({ tnt, side: cannon.side, at: muzzle, speed: { x: direction.x * SHOT, y: direction.y * SHOT + LIFT, z: direction.z * SHOT }, age: 0 });
      dimension.playSound(sfx("random.explode"), at, { volume: 0.6, pitch: 1.6 });
      dimension.spawnParticle("minecraft:large_explosion", muzzle);
      return true;
    };
    /** Where a cannon's seat goes with the barrel facing `yaw`: behind it. */
    const seatSpot = (cannon: Cannon, yaw: number): Vector3 => {
      const at = cannon.body.location;
      const turned = (yaw * Math.PI) / 180;
      return { x: at.x + Math.sin(turned) * SEAT_BACK, y: at.y + SEAT_UP, z: at.z - Math.cos(turned) * SEAT_BACK };
    };
    const climbIn = (cannon: Cannon, player: Player) => {
      const yaw = cannon.body.getRotation().y;
      const seat = spawnIn(play, SEAT, seatSpot(cannon, yaw), yaw);
      if (!seat) return;
      if (seat.getComponent(EntityComponentTypes.Rideable)?.addRider(player)) {
        cannon.rider = player;
        cannon.seat = seat;
      } else removeEntity(seat);
    };
    const climbOut = (cannon: Cannon) => {
      try {
        if (cannon.rider) cannon.seat?.getComponent(EntityComponentTypes.Rideable)?.ejectRider(cannon.rider);
      } catch {
        // gone
      }
      removeEntity(cannon.seat);
      cannon.rider = undefined;
      cannon.seat = undefined;
    };
    const cannonOf = (entity: Entity) => cannons.find((cannon) => cannon.body.id === entity.id);
    const riddenBy = (player: Player) => cannons.find((cannon) => cannon.rider?.id === player.id);
    // Right click a cannon: load it with your TNT (a teammate may be in it), or climb into a loaded one of your team's.
    scope.subscribeBefore(world.beforeEvents.playerInteractWithEntity, (event) => {
      const cannon = cannonOf(event.target);
      if (!cannon) return;
      event.cancel = true;
      const who = everyone.find((one) => one.player?.id === event.player.id);
      if (!who || sideIndex(who) !== cannon.side) return;
      system.run(() => {
        if (play.isOut(who) || !who.player) return;
        if (load(who, cannon)) return;
        if (carrying.has(who.key)) {
          play.tell(who, "It's full.", 30);
          return;
        }
        if (cannon.ammo <= 0) {
          play.tell(who, "Get TNT from your Ammo first.", 30);
          return;
        }
        if (cannon.rider || riddenBy(who.player)) return;
        climbIn(cannon, who.player);
      });
    });
    const fireAlongView = (who: Who) => {
      const player = who.player;
      if (!player) return;
      const cannon = riddenBy(player);
      if (!cannon) {
        play.tell(who, "Load a cannon, then right click it to climb in.", 30);
        return;
      }
      if (cannon.ammo <= 0) climbOut(cannon);
      else if (!fire(cannon, player.getViewDirection())) play.tell(who, "Cooling down...", 20);
    };
    // A left click while riding a cannon fires it (the user, 2026-12-17: no flint and steel).
    scope.subscribe(world.afterEvents.playerSwingStart, ({ player, swingSource }) => {
      if (swingSource !== EntitySwingSource.Attack || !riddenBy(player)) return;
      const who = everyone.find((one) => one.player?.id === player.id);
      if (who && !play.isOut(who)) fireAlongView(who);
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
      const before = broken[shot.side];
      broken[shot.side] = Math.max(0, startBlocks[shot.side] - shipBlocks(play, targets[shot.side]));
      if (broken[shot.side] !== before) showScores();
    };
    /** One tick of a shot's flight, in steps short enough to stop in a thin wall: true when it went off. */
    const fly = (shot: Shot): boolean => {
      const steps = 4;
      for (let i = 0; i < steps; i++) {
        shot.at = { x: shot.at.x + shot.speed.x / steps, y: shot.at.y + shot.speed.y / steps, z: shot.at.z + shot.speed.z / steps };
        const block = blockId(dimension, shot.at);
        // Not in its first ticks: it leaves from its own barrel.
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
    /** The nearest of a team's cannons to `at` with TNT in it (`loaded`), or with room for more. */
    const nearestCannon = (side: number, at: Vector3, loaded: boolean) =>
      cannons.filter((cannon) => cannon.side === side && (loaded ? cannon.ammo > 0 : cannon.ammo < MAX_AMMO)).sort((a, b) => flat(a.body.location, at) - flat(b.body.location, at))[0];
    let winner: number | undefined;
    await everyTick(play, total, (tick) => {
      for (const shot of [...shots]) fly(shot);
      // A ridden cannon turns and tilts with its rider's look; a rider who got out some other way is let go.
      for (const cannon of cannons) {
        const rider = cannon.rider;
        if (!rider) continue;
        const seat = cannon.seat;
        if (!rider.isValid || !seat?.getComponent(EntityComponentTypes.Rideable)?.getRiders().some((one) => one.id === rider.id)) {
          climbOut(cannon);
          continue;
        }
        const look = rider.getRotation();
        try {
          turn(cannon, look.y);
          cannon.body.setProperty(PITCH, Math.round(Math.max(-60, Math.min(60, look.x))));
          seat.teleport(seatSpot(cannon, look.y));
        } catch {
          // gone
        }
      }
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
          if (who.player) play.give(who, item(AMMO_ITEM, { name: "TNT" }), 0);
          else {
            botLook(play, who, ammo[s]);
            botArm(play, who);
            botHold(play, who, AMMO_ITEM);
          }
        }
        if (isPlayer(body)) {
          if (tick % 10 === 0) {
            const near = cannons.filter((cannon) => cannon.side === s && flat(cannon.body.location, body.location) < HINT_NEAR);
            const riding = riddenBy(body);
            const line = riding
              ? riding.ammo > 0
                ? "Punch to shoot"
                : "Punch to climb out"
              : carrying.has(who.key) && near.some((cannon) => cannon.ammo < MAX_AMMO)
                ? "Right click cannon to load"
                : near.some((cannon) => cannon.ammo > 0 && !cannon.rider)
                  ? "Right click to enter cannon"
                  : undefined;
            if (line) play.hint(who, line, 15);
          }
          continue;
        }
        // A bot: fires a loaded cannon of its team's from beside it, loading it first when it carries TNT, else loads the nearest with room, else fetches TNT.
        const goal = middleOf(targets[s]);
        const ready = nearestCannon(s, body.location, true);
        const empty = nearestCannon(s, body.location, false);
        if (ready && !ready.rider && (!carrying.has(who.key) || !empty || flat(body.location, ready.body.location) <= flat(body.location, empty.body.location))) {
          if (flat(body.location, ready.body.location) > NEAR) botStep(play, who, ready.body.location, BOT_WALK, 1);
          else if (load(who, ready)) botHold(play, who, undefined);
          else if (now() >= ready.readyAt) {
            // A Medium bot's shot lands about 4 blocks off (botAim); the arc lifts with the distance.
            const spread = botAim(play, 4);
            const from = ready.body.location;
            const aim = { x: goal.x + (play.random() - 0.5) * spread - from.x, y: goal.y + flat(from, goal) * 0.08 - from.y - MUZZLE_UP, z: goal.z + (play.random() - 0.5) * spread - from.z };
            const length = Math.hypot(aim.x, aim.y, aim.z) || 1;
            turn(ready, yawToward(from, goal));
            botLook(play, who, goal);
            botArm(play, who);
            fire(ready, { x: aim.x / length, y: aim.y / length, z: aim.z / length });
          }
        } else if (carrying.has(who.key) && empty) {
          if (flat(body.location, empty.body.location) > NEAR) botStep(play, who, empty.body.location, BOT_WALK, 1);
          else {
            botLook(play, who, empty.body.location);
            botArm(play, who);
            load(who, empty);
            botHold(play, who, undefined);
          }
        } else if (!carrying.has(who.key) && ammo[s]) botStep(play, who, ammo[s], BOT_WALK, 1);
      }
      const left = standing();
      if (left[0] === 0 && left[1] > 0) winner = 1;
      else if (left[1] === 0 && left[0] > 0) winner = 0;
      if (tick % 5 === 0) play.clock(total - tick);
      return winner !== undefined || (left[0] === 0 && left[1] === 0);
    });
    for (const cannon of cannons) climbOut(cannon);
    return { winner: winner ?? winnerBy(broken) };
  },
};
