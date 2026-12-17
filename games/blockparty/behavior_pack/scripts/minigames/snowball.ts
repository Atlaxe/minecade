// Snowball Sniper (FFA; docs/plans/block-party-minigames.md): fire mobs slide back and forth across
// the arena, one in each Target lane (along its long side, at its middle); everyone throws snowballs
// (kept topped up) from their stand. A hit scores the lane's points, 1 for every 10 blocks from the
// stands, and the mob is gone in a puff, back on its lane a moment later. The nearer lanes have the
// bigger mobs, the farther the smaller (the user, 2026-11-27): a medium magma cube, then blazes, then
// a small magma cube. A lane's type in the editor says which mobs slide across it (the user,
// 2026-12-16): Big magma cubes, Blazes, Small magma cubes, or Any mob (a new pick each time one comes
// back); a map's untyped lanes keep the big-near, small-far rule. Most points wins. Each player sees their own points top right, the time left
// top left. The mobs are the game's own (blockparty:blaze, blockparty:magma_cube on the vanilla
// models): the servers play on Peaceful, where vanilla fire mobs are gone as they spawn, and these
// never move, attack, burn or take a hit by themselves (the script slides them). Snowballs do nothing
// to players. Bots throw where a target will be every second or so, hitting about half the time.
import { EntityComponentTypes, ItemStack, MolangVariableMap, world, type Entity, type Vector3 } from "@minecraft/server";
import { MARKUP, SNOWBALL_LANES } from "./arenas.ts";
import { botAim, botWait, everyTick, flat, onPlan, placesBy, removeEntity, spawnIn, throwFrom, yawToward } from "./common.ts";
import { inOrder, type MinigameDef, type Outcome, type Play, type WorldBox } from "./kit.ts";
import { sfx } from "../sounds.ts";

/** Snowballs a player is kept topped up to. */
const SNOWBALLS = 16;
/** Ticks between a bot's throws (a Medium bot's: botWait). */
const BOT_THROW = 22;
/** Ticks a hit lane stays empty before its next mob. */
const RESPAWN = 30;

/** The mobs, nearest lane's first: its type, the event that sizes it, its height, how high it floats. */
const KINDS = [
  { type: "blockparty:magma_cube", event: "blockparty:medium", height: 1.04, hover: 0 },
  { type: "blockparty:blaze", height: 1.8, hover: 0.4 },
  { type: "blockparty:magma_cube", event: "blockparty:small", height: 0.52, hover: 0 },
] as const;
type Kind = (typeof KINDS)[number];

/** Which mobs a lane of each type has (by KINDS' order). */
const LANE_KINDS: Record<string, readonly number[]> = {
  [SNOWBALL_LANES.bigCube]: [0],
  [SNOWBALL_LANES.blaze]: [1],
  [SNOWBALL_LANES.smallCube]: [2],
  [SNOWBALL_LANES.any]: [0, 1, 2],
};

interface Target {
  entity: Entity | undefined;
  kind: Kind;
  /** The mobs it may have: one picked each time it comes back. */
  kinds: readonly number[];
  lane: WorldBox;
  /** Its way along the lane: x or z, from and to, and where it is now (0 to 1, and which way). */
  alongX: boolean;
  from: number;
  to: number;
  t: number;
  dir: number;
  points: number;
  /** The tick it comes back after a hit. */
  back: number;
}

function placeOf(target: Target, tick = 0): Vector3 {
  const { lane } = target;
  const pos = target.from + (target.to - target.from) * target.t;
  const mid = target.alongX ? (lane.min.z + lane.max.z + 1) / 2 : (lane.min.x + lane.max.x + 1) / 2;
  // A blaze bobs as it floats.
  const y = lane.min.y + target.kind.hover * (1 + Math.sin(tick / 6) * 0.5);
  return target.alongX ? { x: pos, y, z: mid } : { x: mid, y, z: pos };
}

/** The mob for the lane `rank` of `lanes` (nearest 0): the big ones near, the small ones far. */
export function laneKind(rank: number, lanes: number): number {
  return lanes <= 1 ? 0 : Math.round((rank * (KINDS.length - 1)) / (lanes - 1));
}

export const SNOWBALL: MinigameDef = {
  id: "snowball",
  name: "Snowball Sniper",
  kind: "ffa",
  rules: "Throw snowballs at the fire mobs sliding across. The far ones score more.",
  tutorial: [
    {
      objective: "Throw snowballs at the blazes and magma cubes sliding across the arena: the further away, the more a hit scores. Most points wins.",
    },
  ],
  ...onPlan("snowball"),
  problem(field) {
    const typed = Object.keys(LANE_KINDS).some((type) => field.regions(`${MARKUP.targets}.${type}`).length > 0);
    return typed || field.regions(MARKUP.targets).length > 0 ? undefined : "its arena map has no Target lanes";
  },
  spawns(field, sides) {
    return inOrder(field.spawns, sides);
  },
  async play(play: Play): Promise<Outcome> {
    const { field, scope, dimension } = play;
    const everyone = play.sides.flat();
    const total = play.setting("playTime") * 20;
    const speed = play.setting("targetSpeed") / 20;
    const stands = field.spawns[0] ?? { x: field.min.x, y: field.min.y, z: field.min.z };
    const points = new Map(everyone.map((who) => [who.key, 0]));
    for (const who of everyone) play.score(who, "Points 0");
    const gapOf = (lane: WorldBox) => flat({ x: (lane.min.x + lane.max.x + 1) / 2, y: lane.min.y, z: (lane.min.z + lane.max.z + 1) / 2 }, stands);
    // Typed lanes have their type's mobs; untyped ones go by how far they are, nearest biggest.
    const plain = field.regions(MARKUP.targets).map((lane) => ({ lane, gap: gapOf(lane) }));
    const ranks = [...plain].sort((a, b) => a.gap - b.gap);
    const lanes = [
      ...plain.map(({ lane, gap }) => ({ lane, gap, kinds: [laneKind(ranks.findIndex((one) => one.lane === lane), plain.length)] })),
      ...Object.entries(LANE_KINDS).flatMap(([type, kinds]) => field.regions(`${MARKUP.targets}.${type}`).map((lane) => ({ lane, gap: gapOf(lane), kinds }))),
    ];
    const targets: Target[] = lanes.map(({ lane, gap, kinds }) => {
      const alongX = lane.max.x - lane.min.x >= lane.max.z - lane.min.z;
      return {
        entity: undefined,
        kind: KINDS[kinds[0]],
        kinds,
        lane,
        alongX,
        from: alongX ? lane.min.x + 0.5 : lane.min.z + 0.5,
        to: alongX ? lane.max.x + 0.5 : lane.max.z + 0.5,
        t: play.random(),
        dir: play.random() < 0.5 ? 1 : -1,
        points: Math.max(1, Math.round(gap / 10)),
        back: 0,
      };
    });
    const spawn = (target: Target) => {
      target.kind = KINDS[target.kinds[Math.floor(play.random() * target.kinds.length)] ?? 0];
      const at = placeOf(target);
      target.entity = spawnIn(play, target.kind.type, at, yawToward(at, stands), `${target.points}`);
      try {
        if ("event" in target.kind) target.entity?.triggerEvent(target.kind.event);
      } catch {
        // gone
      }
    };
    for (const target of targets) spawn(target);
    const topUp = () => {
      for (const who of everyone) {
        try {
          const container = who.player?.getComponent(EntityComponentTypes.Inventory)?.container;
          const have = container?.getItem(0);
          if (container && (have?.typeId !== "minecraft:snowball" || have.amount < SNOWBALLS)) container.setItem(0, new ItemStack("minecraft:snowball", SNOWBALLS));
        } catch {
          // gone
        }
      }
    };
    topUp();
    let tickNow = 0;
    scope.subscribe(world.afterEvents.projectileHitEntity, (event) => {
      const hit = event.getEntityHit()?.entity;
      const target = targets.find((one) => hit && one.entity?.isValid && one.entity.id === hit.id);
      const who = target && everyone.find((one) => play.bodyOf(one)?.id === event.source?.id);
      if (!target?.entity || !who) return;
      const sum = (points.get(who.key) ?? 0) + target.points;
      points.set(who.key, sum);
      play.score(who, `Points ${sum}`);
      // A pling for every hit, loud, and only the thrower hears it (the user, 2026-12-17).
      try {
        who.player?.playSound(sfx("note.pling"), { volume: 1, pitch: 1.2 + Math.min(0.8, target.points * 0.1) });
      } catch {
        // gone
      }
      // Gone in a puff, back on its lane in a moment.
      const at = target.entity.location;
      try {
        // The vanilla puff reads the size of the mob it came from; a script spawn has to give it.
        const size = new MolangVariableMap();
        size.setVector3("variable.aabb", { x: 0.3, y: target.kind.height / 2, z: 0.3 });
        dimension.spawnParticle("minecraft:death_explosion_emitter", { x: at.x, y: at.y + target.kind.height / 2, z: at.z }, size);
        dimension.playSound(sfx("random.fizz"), at, { volume: 0.6 });
      } catch {
        // unloaded
      }
      removeEntity(target.entity);
      target.entity = undefined;
      target.back = tickNow + RESPAWN;
    });
    const nextThrow = new Map(everyone.filter((who) => !who.player).map((who) => [who.key, botWait(play, 10 + Math.floor(play.random() * 20))]));
    await everyTick(play, total, (tick) => {
      tickNow = tick;
      if (tick % 5 === 0) play.clock(total - tick);
      for (const target of targets) {
        const length = Math.abs(target.to - target.from) || 1;
        target.t += (target.dir * speed) / length;
        if (target.t >= 1 || target.t <= 0) {
          target.t = Math.max(0, Math.min(1, target.t));
          target.dir *= -1;
        }
        if (!target.entity?.isValid) {
          if (tick >= target.back) spawn(target);
          continue;
        }
        try {
          const at = placeOf(target, tick);
          target.entity.teleport(at, { rotation: { x: 0, y: yawToward(at, stands) } });
        } catch {
          // gone
        }
      }
      if (tick % 20 === 0) topUp();
      const standing = targets.filter((one) => one.entity?.isValid);
      for (const who of everyone) {
        if (who.player || tick < (nextThrow.get(who.key) ?? 0)) continue;
        const body = play.bodyOf(who);
        if (!body || standing.length === 0) continue;
        nextThrow.set(who.key, tick + botWait(play, BOT_THROW + Math.floor(play.random() * 10)));
        // Leads the target by its travel over the flight, at its middle.
        const target = standing[Math.floor(play.random() * standing.length)];
        const now = placeOf(target, tick);
        const flight = flat(body.location, now) / 1.5;
        const ahead = { ...target, t: Math.max(0, Math.min(1, target.t + (target.dir * speed * flight) / (Math.abs(target.to - target.from) || 1))) };
        const aim = placeOf(ahead, tick);
        throwFrom(play, body, { x: aim.x, y: aim.y + target.kind.height / 2, z: aim.z }, { error: botAim(play, 1.4) });
      }
    });
    return { places: placesBy(everyone.map((who) => who.key), (key) => points.get(key) ?? 0) };
  },
};
