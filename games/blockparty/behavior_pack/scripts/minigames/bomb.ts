// Bomb Disposal (1v3; docs/plans/block-party-minigames.md): 1. Plant: the trio wait shut in their
// room (kept in it: anyone outside its Squad room is put back at their spawn, free to move inside;
// held where they stand only on a map with no room) while the Bomber walks the arena and plants the
// bombs, each at a Bomb site (jump, or use a block, at a site); any left unplanted when time's up go
// to random sites. Nobody can hurt anyone yet. 2. Defuse: the room opens and the trio hunt for the
// bombs, which tick. Standing at a bomb defuses it (twice as fast with two), its progress on the
// defusers' own line. Real damage both ways (the user, 2026-11-27: the Bomber fights the squad, and
// the squad fights back): the Bomber has a sword and more hearts (Bomber's hearts), each defuser a
// wooden sword. A defuser who goes down loses that bomb's progress and is back at their spawn, the
// Bomber back at theirs, each held there and whole a moment later (Back after going down). 3. The
// trio win by defusing them all before the fuse runs out; otherwise the Bomber wins. The bombs are
// TNT blocks for now. The time shows top left; the Bomber sees their own bombs planted, the squad
// how many they've defused, top right. Bots: the Bomber plants at random sites, then goes after the
// defusers at the bombs first (or whoever hit it); the squad heads for the nearest bomb, hits the
// Bomber when it's in reach, and goes after it a moment when it was hit by it.
import { ButtonState, InputButton, world, type Vector3 } from "@minecraft/server";
import type { Who } from "../bots.ts";
import { MARKUP } from "./arenas.ts";
import { BOT_WALK, blockId, blocksOf, botArm, botCrouch, botLook, botStep, everyTick, flat, Hearts, inside, isPlayer, item, moveTo, nearestOf, now, onPlan, pick, setBlock, shuffled } from "./common.ts";
import { type MinigameDef, type Outcome, type Play, type Spot } from "./kit.ts";

const BOMB = "minecraft:tnt";
/** How close counts as at a site, or at a bomb. */
const AT_SITE = 1.6;
/** Hits in half hearts, and ticks between a bot's hits (a Medium bot's: botWait): the Bomber's iron sword, the squad's wooden ones. */
const BOMBER_HIT = 6;
const SQUAD_HIT = 4;
const BOT_HIT_EVERY = 14;
/** A bot's reach, and how close it stands to someone it fights. */
const BOT_REACH = 2.4;
const BOT_CLOSE = 1.6;
/** How long a squad bot remembers the Bomber's hit to go after it (ticks), and how far. */
const GRUDGE = 40;
const GRUDGE_RANGE = 5;

interface Bomb {
  at: Spot;
  /** Ticks of defusing done. */
  done: number;
  defused: boolean;
}

export const BOMB_DISPOSAL: MinigameDef = {
  id: "bomb",
  name: "Bomb Disposal",
  kind: "1v3",
  rules: "Bomber: plant the bombs, then fight off the squad. Squad: find every bomb and defuse it in time.",
  tutorial: [
    {
      objective: "Plant your bombs at the bomb sites while the squad is shut in: jump at a site. Then fight the squad off the bombs: a defuser who goes down loses their work and goes back to their room.",
      controls: [
        { input: "jump", what: "Plant a bomb at a site" },
        { input: "attack", what: "Fight the squad" },
      ],
    },
    {
      objective: "Find the bombs by their ticking and stand at each to defuse it, faster with two of you. Fight the Bomber off together. Defuse them all before they blow.",
      controls: [
        { input: "move", what: "Find the bombs, stand at one to defuse it" },
        { input: "attack", what: "Fight the Bomber" },
      ],
    },
  ],
  ...onPlan("bomb"),
  problem(field) {
    if (field.points(MARKUP.bombSites).length < 1) return "its arena map has no Bomb sites";
    return field.points(MARKUP.bomber)[0] ? undefined : "its arena map has no Bomber spawn";
  },
  spawns(field, sides) {
    return [field.points(MARKUP.bomber).slice(0, sides[0] ?? 1), field.points(MARKUP.squad).slice(0, sides[1] ?? 0)];
  },
  async play(play: Play): Promise<Outcome> {
    const { field, scope, sides, dimension } = play;
    const [bombers, squad] = sides;
    const bomber = bombers[0];
    const sites = field.points(MARKUP.bombSites);
    const room = field.regions(MARKUP.squadRoom)[0];
    const bomberSpawn = field.points(MARKUP.bomber)[0];
    const squadSpawns = field.points(MARKUP.squad);
    const plantTime = play.setting("plantTime") * 20;
    const fuse = play.setting("fuse") * 20;
    const count = Math.min(play.setting("bombs"), sites.length);
    const defuseTime = play.setting("defuseTime") * 20;
    const respawn = Math.max(1, play.setting("respawn") * 20);
    const bombs: Bomb[] = [];
    /** Who's down, held at their spawn until they're back. */
    const resting = new Set<string>();
    /** When the Bomber last hit each squad bot (it goes after the Bomber a moment). */
    const hitBy = new Map<string, number>();
    /** The squad member who last hit the Bomber, and when (a bot Bomber goes after them). */
    let bomberHit: { key: string; at: number } | undefined;
    let planting = true;
    const spawnOf = (who: Who): Spot | undefined => (who === bomber ? bomberSpawn : (squadSpawns[squad.indexOf(who)] ?? squadSpawns[0]));
    const down = (who: Who) => {
      if (resting.has(who.key) || play.isOut(who)) return;
      resting.add(who.key);
      const body = play.bodyOf(who);
      // A defuser loses the progress on the bomb they were at.
      if (who !== bomber) for (const bomb of bombs) if (body && !bomb.defused && flat(body.location, bomb.at) < AT_SITE) bomb.done = 0;
      play.say(`${who.name} went down.`);
      play.tell(who, "Down! Back in a moment.", respawn + 10);
      const spawn = spawnOf(who);
      if (spawn) moveTo(who, body, spawn);
      play.freeze(who, respawn);
      hearts.heal(who);
      botCrouch(play, who, false);
      scope.timeout(() => {
        resting.delete(who.key);
        hearts.heal(who);
      }, respawn);
    };
    const hearts = new Hearts(play, down);
    hearts.setMax(bomber, play.setting("bomberHearts") * 2);
    // Nobody hurts anyone while the squad is shut in, and nobody waiting to come back is hurt or hurts.
    play.hits("none");
    play.onHurt((victim, _damage, _cause, attacker) => (resting.has(victim.key) || (attacker && resting.has(attacker.key)) ? "cancel" : undefined));
    play.give(bomber, item("minecraft:iron_sword"), 0);
    for (const who of squad) play.give(who, item("minecraft:wooden_sword"), 0);
    // Who hit whom, for the bots fighting back.
    scope.subscribe(world.afterEvents.entityHitEntity, ({ damagingEntity, hitEntity }) => {
      if (!isPlayer(damagingEntity) || planting) return;
      const attacker = sides.flat().find((who) => who.player?.id === damagingEntity.id);
      if (attacker && squad.includes(attacker) && play.bodyOf(bomber)?.id === hitEntity.id) bomberHit = { key: attacker.key, at: now() };
      if (attacker === bomber) {
        const victim = squad.find((one) => !one.player && play.bodyOf(one)?.id === hitEntity.id);
        if (victim) hitBy.set(victim.key, now());
      }
    });
    const plantAt = (site: Spot) => {
      if (bombs.length >= count || bombs.some((bomb) => bomb.at === site)) return;
      bombs.push({ at: site, done: 0, defused: false });
      setBlock(dimension, site, BOMB);
      dimension.playSound("random.click", site);
      play.score(bomber, `Planted ${bombs.length} of ${count}`);
    };
    const siteNear = (at: Vector3) => sites.find((site) => flat(site, at) < AT_SITE && Math.abs(site.y - at.y) < 2 && !bombs.some((bomb) => bomb.at === site));
    scope.subscribe(world.afterEvents.playerButtonInput, ({ player, button, newButtonState }) => {
      if (!planting || button !== InputButton.Jump || newButtonState !== ButtonState.Pressed || play.bodyOf(bomber)?.id !== player.id) return;
      const site = siteNear(player.location);
      if (site) plantAt(site);
    });
    scope.subscribe(world.afterEvents.playerInteractWithBlock, ({ player, block }) => {
      if (!planting || play.bodyOf(bomber)?.id !== player.id) return;
      const site = siteNear({ x: block.location.x + 0.5, y: block.location.y + 1, z: block.location.z + 0.5 });
      if (site) plantAt(site);
    });
    // 1. Plant: the trio shut in their room (on a map with none, held where they stand till it's done).
    if (!room) for (const who of squad) play.freeze(who, plantTime);
    play.score(bomber, `Planted 0 of ${count}`);
    play.notice(`${bomber.name} plants ${count} bombs. The squad waits.`, 60);
    for (const who of squad) play.tell(who, "The Bomber is planting. Wait in your room.", 80);
    const botSites = shuffled(sites, play.random).slice(0, count);
    await everyTick(play, plantTime, (tick) => {
      if (room) {
        for (const who of squad) {
          const body = play.bodyOf(who);
          const spawn = spawnOf(who);
          if (body && spawn && inside(room, spawn, 0.5) && !inside(room, body.location, 0.5)) moveTo(who, body, spawn);
        }
      }
      const body = play.bodyOf(bomber);
      if (body && !isPlayer(body)) {
        const next = botSites.find((site) => !bombs.some((bomb) => bomb.at === site));
        if (next && botStep(play, bomber, next, BOT_WALK * 1.2, 0.8)) {
          // Set down with a swing, as a player places it.
          botLook(play, bomber, next);
          botArm(play, bomber);
          plantAt(next);
        }
      }
      if (tick % 5 === 0) play.clock(plantTime - tick);
      return bombs.length >= count;
    });
    planting = false;
    while (bombs.length < count) {
      const free = sites.filter((site) => !bombs.some((bomb) => bomb.at === site));
      if (free.length === 0) break;
      plantAt(pick(free, play.random));
    }
    // Planting may end early (every bomb down): a squad held for want of a room goes free now.
    if (!room) for (const who of squad) play.freeze(who, 1);
    // The room opens: its walls at the two lowest layers go.
    if (room) {
      const ring = blocksOf({ min: { x: room.min.x - 1, y: room.min.y, z: room.min.z - 1 }, max: { x: room.max.x + 1, y: room.min.y + 1, z: room.max.z + 1 } });
      for (const at of ring) {
        const inner = at.x >= room.min.x && at.x <= room.max.x && at.z >= room.min.z && at.z <= room.max.z;
        if (!inner && blockId(dimension, at) !== "minecraft:air") setBlock(dimension, at, "minecraft:air");
      }
    }
    play.hits("real");
    play.score(bomber, undefined);
    const showDefused = () => {
      const defused = bombs.filter((bomb) => bomb.defused).length;
      for (const who of squad) play.score(who, `Defused ${defused} of ${bombs.length}`);
    };
    showDefused();
    play.notice("Find the bombs!", 40);
    // 2. Defuse.
    await everyTick(play, fuse, (tick) => {
      if (tick % 20 === 0) for (const bomb of bombs) if (!bomb.defused) dimension.playSound("random.click", bomb.at, { volume: 1.5 });
      for (const bomb of bombs) {
        if (bomb.defused) continue;
        const at = squad.filter((who) => {
          const body = play.bodyOf(who);
          return body && !resting.has(who.key) && flat(body.location, bomb.at) < AT_SITE && Math.abs(body.location.y - bomb.at.y) < 2;
        });
        if (at.length === 0) continue;
        bomb.done += at.length >= 2 ? 2 : 1;
        for (const who of at) play.tell(who, `Defusing ${Math.min(100, Math.round((bomb.done / defuseTime) * 100))}%`, 10);
        if (bomb.done >= defuseTime) {
          bomb.defused = true;
          setBlock(dimension, bomb.at, "minecraft:air");
          play.say(`${at.map((who) => who.name).join(" and ")} defused a bomb.`);
          showDefused();
        }
      }
      const live = bombs.filter((bomb) => !bomb.defused);
      // The Bomber's body while it's up (not waiting to come back).
      const bomberBody = resting.has(bomber.key) ? undefined : play.bodyOf(bomber);
      // Squad bots: to the nearest live bomb, the Bomber hit when it's in reach, and after it a moment when it hit them.
      for (const who of squad) {
        const body = play.bodyOf(who);
        if (!body || isPlayer(body) || resting.has(who.key)) continue;
        if (bomberBody) hearts.botSwing(who, [bomber], SQUAD_HIT, down, BOT_HIT_EVERY);
        if (bomberBody && now() - (hitBy.get(who.key) ?? -999) < GRUDGE && flat(body.location, bomberBody.location) < GRUDGE_RANGE) {
          botCrouch(play, who, false);
          botStep(play, who, bomberBody.location, BOT_WALK, BOT_CLOSE);
          continue;
        }
        let best: Bomb | undefined;
        for (const bomb of live) if (!best || flat(body.location, bomb.at) < flat(body.location, best.at)) best = bomb;
        if (best) botStep(play, who, best.at, BOT_WALK, 0.6);
        // Crouched over a bomb while it defuses it, as a player would.
        const defusing = best !== undefined && flat(body.location, best.at) < AT_SITE;
        botCrouch(play, who, defusing);
        if (defusing && best) botLook(play, who, best.at);
      }
      // A bot Bomber: after whoever hit it lately, else the defusers at a bomb, else the nearest.
      if (bomberBody && !isPlayer(bomberBody)) {
        const up = squad.filter((who) => !resting.has(who.key) && !play.isOut(who));
        const atBomb = up.filter((who) => {
          const body = play.bodyOf(who);
          return body !== undefined && live.some((bomb) => flat(body.location, bomb.at) < AT_SITE + 1);
        });
        const avenger = bomberHit && now() - bomberHit.at < GRUDGE * 2 ? up.find((who) => who.key === bomberHit?.key) : undefined;
        const prey = (avenger && nearestOf(play, bomberBody.location, [avenger])) ?? nearestOf(play, bomberBody.location, atBomb.length > 0 ? atBomb : up);
        const close = nearestOf(play, bomberBody.location, up);
        if (close && close.gap <= BOT_REACH && hearts.botSwing(bomber, up, BOMBER_HIT, down, BOT_HIT_EVERY) && !close.who.player) hitBy.set(close.who.key, now());
        if (prey) botStep(play, bomber, prey.body.location, BOT_WALK * 1.1, BOT_CLOSE);
      }
      if (tick % 5 === 0) play.clock(fuse - tick);
      return live.length === 0;
    });
    const left = bombs.filter((bomb) => !bomb.defused);
    if (left.length > 0) {
      for (const bomb of left) {
        try {
          dimension.spawnParticle("minecraft:huge_explosion_emitter", bomb.at);
        } catch {
          // unloaded
        }
        dimension.playSound("random.explode", bomb.at, { volume: 3 });
        setBlock(dimension, bomb.at, "minecraft:air");
      }
      play.say("The bombs went off.");
    }
    return { winner: left.length === 0 ? 1 : 0 };
  },
};
