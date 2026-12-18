// Carry Race (2v2; docs/plans/block-party-minigames.md): one teammate walks a maze carrying
// the other on their head, the one maze shared by both teams. The walker is blinded: a black screen
// (the camera's fade, held and laid again before it lifts) over the blindness effect (the user,
// 2026-12-17: completely blind); the rider sees the whole maze: the rider guides the walker over
// voice, and holds a carrot on a stick: they look the way to go and use it, and the walker gets
// that as a turn from the way they face (Left, Right, Straight or Back) in a title, with a sound
// (the user, 2026-12-17). First team to the
// Finish wins; at time, the team nearer the Finish wins. The rider rides the walker with the players
// pack (private_packs/players) when both are players and it's installed; otherwise a player rides an
// invisible seat (blockparty:seat) the game keeps over the walker's head, so they look about freely
// (the user, 2026-12-17: teleporting them held their look), and a bot rider is kept there itself. A player only ever walks under another player: a player
// teamed with a bot rides it (the user, 2026-12-17). The time left shows top left. Bots: a walker
// with a player riding it does what they call (turns that way and walks on till the next call);
// one with a bot rider takes the maze's shortest way, but unsure of it (slow, stopping to look about,
// now and then a wrong step); a bot rider calls the next turn.
import { world, type Entity, type Vector3 } from "@minecraft/server";
import type { Who } from "../bots.ts";
import { MARKUP } from "./arenas.ts";
import { BOT_WALK, blockId, botArm, botSlip, botStop, botWait, botWalkTo, everyTick, flat, inside, isPlayer, item, moveTo, now, onPlan, spawnIn, stepBot, walkPath, walkThrough, yawToward } from "./common.ts";
import { middleOf, type MinigameDef, type Outcome, type Play } from "./kit.ts";
import { sfx } from "../sounds.ts";

const CALLS = ["Left", "Right", "Straight", "Back"] as const;
/** The rider's one item: a use calls the way they look, as the walker's turn (the user, 2026-12-17). */
const POINTER = "minecraft:carrot_on_a_stick";
/** The game's invisible seat a player rider rides when the players pack can't seat them. */
const SEAT = "blockparty:seat";
/** How high over the walker's feet the rider is kept. */
const RIDE = 1.67;
/** Ticks between a bot rider's calls (a Medium bot's: botWait). */
const BOT_CALL = 40;
/** Ticks the blindness lasts past the game's time (it is taken off at the end too). */
const BLIND_EXTRA = 100;
/** The walker's black screen: held this long (seconds), laid again every BLACK_AGAIN ticks before it lifts. */
const BLACK_HOLD = 10;
const BLACK_AGAIN = 160;
/** How long a bot walker keeps to a player's call (ticks), and how fast it walks it. */
const CALL_KEPT = 200;
const CALL_PACE = 0.95;
/** How far ahead (blocks) a bot walker feels for a wall, and how hard it keeps to its corridor's middle. */
const FEEL = 0.8;
const CENTER = 0.25;
/** Each call's turn from the way it faces, in degrees (yaw grows turning right). */
const CALL_TURN: Record<(typeof CALLS)[number], number> = { Left: -90, Right: 90, Straight: 0, Back: 180 };

/** The rider on the walker's head with the players pack's riding. True when it took. */
function mount(rider: Who, walker: Who): boolean {
  try {
    const rideable = walker.player?.getComponent("minecraft:rideable");
    if (!rideable || !rider.player || !rideable.getFamilyTypes().includes("player")) return false;
    return rideable.addRider(rider.player);
  } catch {
    return false;
  }
}

function dismount(rider: Who): void {
  try {
    rider.player?.getComponent("minecraft:riding")?.entityRidingOn?.getComponent("minecraft:rideable")?.ejectRider(rider.player);
  } catch {
    // gone
  }
}

/** Which way a turn is from a walker's facing to a spot: one of CALLS. */
function turnTo(facing: number, from: Vector3, to: Vector3): (typeof CALLS)[number] {
  const want = yawToward(from, to);
  const turn = ((((want - facing) % 360) + 540) % 360) - 180;
  if (Math.abs(turn) < 45) return "Straight";
  if (Math.abs(turn) > 135) return "Back";
  // Yaw grows turning right (toward -x from facing +z is a left turn by Minecraft's yaw).
  return turn > 0 ? "Right" : "Left";
}

/** A bot walker's unsure spells, by bot key: until when it pauses or steps a wrong way (and which), and when it decides next. */
type Doubt = { until: number; yaw?: number; next: number };

export const CARRY_RACE: MinigameDef = {
  id: "carryrace",
  name: "Carry Race",
  kind: "2v2",
  rules: "The walker carries the rider through a maze, blindfolded. Only the rider can see: guide them out first.",
  tutorial: [
    {
      objective: "Walker: you are blind, so carry your rider through the maze by what they say. Rider: you see the whole maze, call the way. First team out wins.",
      controls: [
        { input: "use", item: "textures/items/carrot_on_a_stick", what: "Rider: look a way and call it to your walker" },
      ],
    },
  ],
  ...onPlan("carryrace"),
  problem(field) {
    return field.regions(MARKUP.finish)[0] ? undefined : "its arena map has no Finish";
  },
  spawns(field, sides) {
    // One maze for both teams: each team's walker spawn, then its rider's.
    return sides.map((count, i) => field.spawns.slice(i * 2, i * 2 + count));
  },
  async play(play: Play): Promise<Outcome> {
    const { scope, sides, field, dimension } = play;
    const total = play.setting("playTime") * 20;
    // A player under a bot swaps with it: the bot walks, the player rides (to the walker's spawn).
    const swapped = sides.map((side) => side[0]?.player !== undefined && side[1] !== undefined && side[1].player === undefined);
    const walkers = sides.map((side, s) => (swapped[s] ? side[1] : side[0]));
    const riders = sides.map((side, s) => (swapped[s] ? side[0] : side[1]));
    sides.forEach((_, s) => {
      const spawn = field.spawns[s * 2];
      if (swapped[s] && spawn) moveTo(walkers[s], play.bodyOf(walkers[s]), spawn);
    });
    const riding = sides.map((_, s) => (riders[s] ? mount(riders[s]!, walkers[s]) : false));
    // A player rider the pack can't seat rides the game's invisible seat over the walker's head.
    const seats = sides.map((_, s) => {
      const rider = riders[s];
      const under = play.bodyOf(walkers[s]);
      if (riding[s] || !rider?.player || !under) return undefined;
      const seat = spawnIn(play, SEAT, { x: under.location.x, y: under.location.y + RIDE, z: under.location.z });
      try {
        if (seat?.getComponent("minecraft:rideable")?.addRider(rider.player)) return seat;
      } catch {
        // gone
      }
      return undefined;
    });
    scope.add(() => riders.forEach((rider) => rider && dismount(rider)));
    // The walkers see nothing: blindness until the end.
    const blackOut = () => {
      for (const walker of walkers) {
        try {
          walker.player?.camera.fade({ fadeTime: { fadeInTime: 0, holdTime: BLACK_HOLD, fadeOutTime: 0.5 }, fadeColor: { red: 0, green: 0, blue: 0 } });
        } catch {
          // gone
        }
      }
    };
    for (const walker of walkers) {
      try {
        const body = play.bodyOf(walker);
        if (body && isPlayer(body)) body.addEffect("blindness", total + BLIND_EXTRA, { amplifier: 0, showParticles: false });
      } catch {
        // gone
      }
    }
    blackOut();
    scope.add(() =>
      walkers.forEach((walker) => {
        try {
          play.bodyOf(walker)?.removeEffect("blindness");
          walker.player?.camera.clear();
        } catch {
          // gone
        }
      }),
    );
    const doubts = new Map<string, Doubt>();
    for (const rider of riders) if (rider) play.give(rider, item(POINTER), 0);
    /** A player's latest call to their bot walker: the way it walks, till when. */
    const told = sides.map((): { yaw: number; until: number; was?: number } | undefined => undefined);
    /** A call to the walker: a title for them (the user, 2026-12-17), a sound, and for a bot walker the way it walks (`yaw`, else the turn's from its facing). */
    const call = (s: number, word: (typeof CALLS)[number], yaw?: number) => {
      const walker = walkers[s];
      const walkerBody = play.bodyOf(walker);
      // The way it was going is kept, to go on along till the called way opens (a call made a step before the turn: the user, 2026-12-17).
      if (riders[s]?.player && walkerBody && !isPlayer(walkerBody)) {
        const going = told[s] && now() <= told[s].until ? told[s].yaw : walkerBody.getRotation().y;
        told[s] = { yaw: yaw ?? Math.round((walkerBody.getRotation().y + CALL_TURN[word]) / 90) * 90, until: now() + CALL_KEPT, was: going };
      }
      play.title(word, "", 30, walker);
      if (walkerBody) dimension.playSound(sfx("note.pling"), walkerBody.location, { pitch: CALLS.indexOf(word) * 0.2 + 0.8 });
    };
    // The rider looks where to go and uses the carrot on a stick: the walker hears it as a turn from the way they face.
    scope.subscribe(world.afterEvents.itemUse, ({ source, itemStack }) => {
      const s = riders.findIndex((rider) => rider?.player?.id === source.id);
      if (s < 0 || itemStack.typeId !== POINTER) return;
      const walkerBody = play.bodyOf(walkers[s]);
      if (!walkerBody) return;
      const view = source.getViewDirection();
      const at = walkerBody.location;
      const toward = { x: at.x + view.x * 4, y: at.y, z: at.z + view.z * 4 };
      // A bot walker goes the pointed way, squared to the maze.
      const yaw = Math.round(yawToward(at, toward) / 90) * 90;
      call(s, turnTo(walkerBody.getRotation().y, at, toward), yaw);
    });
    const paths = new Map<string, { path: Vector3[]; at: number }>();
    const lastCall = sides.map(() => 0);
    let winner: number | undefined;
    await everyTick(play, total, (tick) => {
      if (tick > 0 && tick % BLACK_AGAIN === 0) blackOut();
      sides.forEach((_, s) => {
        const maze = field;
        const finish = maze.regions(MARKUP.finish)[0];
        const walker = walkers[s];
        const body = play.bodyOf(walker);
        if (!body || !finish) return;
        if (inside(finish, body.location, 0.5) || inside(finish, { ...body.location, y: body.location.y - 1 }, 0.5)) {
          winner ??= s;
          return;
        }
        // The rider kept over the walker's head when the pack isn't riding them.
        const rider = riders[s];
        const riderBody = rider && play.bodyOf(rider);
        const seat = seats[s];
        if (seat?.isValid) {
          try {
            seat.teleport({ x: body.location.x, y: body.location.y + RIDE, z: body.location.z });
          } catch {
            // gone
          }
        } else if (rider && riderBody && !riding[s]) {
          try {
            // Its own look kept: the rider looks about freely (the user, 2026-12-17).
            riderBody.teleport({ x: body.location.x, y: body.location.y + RIDE, z: body.location.z }, { keepVelocity: false, rotation: riderBody.getRotation() });
            if (!rider.player) riderBody.clearVelocity();
          } catch {
            // gone
          }
        }
        const floor = { min: maze.min, max: { x: maze.min.x + maze.size[0] - 1, y: maze.min.y, z: maze.min.z + maze.size[2] - 1 } };
        const standY = Math.floor(maze.spawns[s * 2]?.y ?? maze.min.y + 1);
        const goal = middleOf(finish);
        const target = { x: goal.x, y: standY, z: goal.z };
        // A bot rider calls the next turn of the way out.
        if (rider && riderBody && !isPlayer(riderBody) && tick - lastCall[s] >= botWait(play, BOT_CALL)) {
          lastCall[s] = tick;
          const next = walkPath(dimension, floor, standY, body.location, target)[1];
          if (next) {
            // Pointed out with a wave of the arm.
            botArm(play, rider);
            call(s, turnTo(body.getRotation().y, body.location, next));
          }
        }
        // A bot walker under a player: their call's way (the walls stop it), standing still till the first.
        if (!isPlayer(body) && rider?.player) {
          const way = told[s];
          if (!way || now() > way.until) botStop(play, walker);
          else {
            // The called way's open: it turns now; else on the way it was going till it opens.
            if (way.was !== undefined && open(body, way.yaw)) way.was = undefined;
            const yaw = way.was !== undefined && open(body, way.was) ? way.was : way.yaw;
            if (!open(body, yaw)) botStop(play, walker);
            else {
              const rad = (yaw * Math.PI) / 180;
              const fx = -Math.sin(rad);
              const fz = Math.cos(rad);
              // Kept to the middle of its corridor: across the way it goes, toward its block's middle.
              const at = body.location;
              const sideX = Math.abs(fz) > 0.5 ? (Math.floor(at.x) + 0.5 - at.x) * CENTER : 0;
              const sideZ = Math.abs(fx) > 0.5 ? (Math.floor(at.z) + 0.5 - at.z) * CENTER : 0;
              body.setRotation({ x: 0, y: yaw });
              stepBot(body, fx * BOT_WALK * CALL_PACE + sideX, fz * BOT_WALK * CALL_PACE + sideZ);
            }
          }
        } else if (!isPlayer(body)) unsureWalk(play, walker, body, tick, doubts, () => botWalkTo(play, walker, floor, standY, target, paths, BOT_WALK * 0.6));
      });
      if (tick % 5 === 0) play.clock(total - tick);
      return winner !== undefined;
    });
    if (winner !== undefined) return { winner };
    const gaps = sides.map((_, s) => {
      const finish = field.regions(MARKUP.finish)[0];
      const body = play.bodyOf(walkers[s]);
      return body && finish ? Math.round(flat(body.location, middleOf(finish))) : 999;
    });
    return { winner: gaps[0] === gaps[1] ? undefined : gaps[0] < gaps[1] ? 0 : 1 };
  },
};

/** Whether a walker can go on the way `yaw` faces: nothing it bumps into a little ahead, at its feet or head. */
function open(body: Entity, yaw: number): boolean {
  const rad = (yaw * Math.PI) / 180;
  const at = body.location;
  const ahead = { x: at.x - Math.sin(rad) * FEEL, z: at.z + Math.cos(rad) * FEEL };
  return [0.5, 1.5].every((up) => walkThrough(blockId(body.dimension, { x: ahead.x, y: at.y + up, z: ahead.z })));
}

/**
 * A blind bot walker's step: unsure of the way, it goes slowly, now and then stops to look about, and
 * now and then takes a few steps the wrong way (the walls turn it) before going on. `walk` is its
 * sure step toward the exit.
 */
function unsureWalk(play: Play, who: Who, body: Entity, tick: number, doubts: Map<string, Doubt>, walk: () => void): void {
  const doubt = doubts.get(who.key) ?? { until: 0, next: tick + 20 };
  doubts.set(who.key, doubt);
  if (tick < doubt.until) {
    if (doubt.yaw === undefined) {
      botStop(play, who);
      // Looking about.
      if (tick % 6 === 0) body.setRotation({ x: 0, y: body.getRotation().y + (play.random() - 0.5) * 70 });
    } else {
      const rad = (doubt.yaw * Math.PI) / 180;
      stepBot(body, -Math.sin(rad) * BOT_WALK * 0.4, Math.cos(rad) * BOT_WALK * 0.4);
    }
    return;
  }
  if (tick >= doubt.next) {
    doubt.yaw = undefined;
    doubt.next = tick + botWait(play, 25 + Math.floor(play.random() * 30));
    const roll = play.random();
    if (roll < 0.35) doubt.until = tick + 8 + Math.floor(play.random() * 14);
    else if (roll < 0.35 + botSlip(play, 0.4) * 0.5) {
      doubt.until = tick + 8 + Math.floor(play.random() * 8);
      doubt.yaw = body.getRotation().y + (play.random() < 0.5 ? -1 : 1) * (60 + play.random() * 100);
      return;
    }
  }
  walk();
}
