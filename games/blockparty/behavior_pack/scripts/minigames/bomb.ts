// Bomb Disposal (1v3; docs/plans/block-party-minigames.md), as the user reworked it: 4 Bomb sites; the
// Bomber starts with 2 bombs down (planted while the squad is shut in), can have 3 down at once, and
// makes another every Bomb cooldown, set down at a free site (jump or use at it). When a defuse leaves
// two still down and no bomb is coming, the next one takes half the cooldown. The squad win by defusing
// "Bombs to defuse" in all; when the time runs out the bombs left go off and the Bomber wins. The
// Bomber is fast (Speed; a bot Bomber walks faster). The user, 2026-12-17: the squad is blind and held
// while the Bomber plants; each site has a name tag 3 blocks over it ("Site A"); the Bomber sees "Jump
// to plant" over the hotbar when within a block of a free site (its 3 x 3); the Bomber has a bow and
// up to 4 arrows, one more every 5 seconds and one for each squad member it takes down; each side
// hears a small good or bad sound (a bomb down: good for the Bomber, bad for the squad; a defuse the
// other way round); and the end is a short cutscene, the camera cutting to each bomb left as it goes
// off, or the Bomber blowing up when the squad won. Titles only, nothing top right (the user,
// 2026-12-17); no Squad room any more; the game ends once every bomb down is defused. Older notes:
// 1. Plant: the trio wait blind where they stand while the Bomber walks the arena and plants the
// bombs, each at a Bomb site (jump, or use a block, at a site); any left unplanted when time's up go
// to random sites. Nobody can hurt anyone yet. 2. Defuse: the trio hunt for the
// bombs, which tick. Standing at a bomb defuses it (twice as fast with two), its progress in the
// defusers' own subtitle. Real damage both ways (the user, 2026-11-27: the Bomber fights the squad, and
// the squad fights back): the Bomber has a sword and more hearts (Bomber's hearts), each defuser a
// wooden sword. A defuser who goes down loses that bomb's progress and is back at their spawn, the
// Bomber back at theirs, each held there and whole a moment later (Back after going down). 3. The
// trio win by defusing them all before the fuse runs out; otherwise the Bomber wins. The bombs are
// TNT blocks for now. The time shows top left. Bots: the Bomber plants at random sites (by the walkable way,
// leaving a site it can't get to for another a while), then goes after the
// defusers at the bombs first (or whoever hit it); the squad heads for the nearest bomb, hits the
// Bomber when it's in reach, and goes after it a moment when it was hit by it.
import { ButtonState, EntityComponentTypes, InputButton, ItemStack, world, type Vector3 } from "@minecraft/server";
import type { Who } from "../bots.ts";
import { MARKUP } from "./arenas.ts";
import { BOT_WALK, botArm, botCrouch, botDrawing, botLook, botShoot, botStep, everyTick, flat, Hearts, isPlayer, item, moveTo, nearestOf, now, onPlan, pick, setBlock, shuffled, spawnIn } from "./common.ts";
import { type MinigameDef, type Outcome, type Play, type Spot } from "./kit.ts";
import { setFree, sfx } from "../sounds.ts";

const BOMB = "minecraft:tnt";
/** Bombs down at the start, and the Bomber's Speed level (0 is Speed I) and a bot Bomber's pace over a walk. */
const START_BOMBS = 2;
const BOMBER_SPEED = 1;
const BOMBER_PACE = 1.5;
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
/** A bot Bomber sets a bomb down this close to its site (a player's AT_SITE, less a little); one that gets no nearer a site in BOT_STUCK ticks leaves it be for SKIP_SITE ticks. */
const PLANT_NEAR = 1.3;
const BOT_STUCK = 60;
const SKIP_SITE = 200;
/** The Bomber's arrows: the most, and ticks between new ones; a bot Bomber shoots from this far. */
const ARROWS_MOST = 4;
const ARROW_EVERY = 100;
const BOT_SHOOT_FROM = 6;
const BOT_SHOOT_EVERY = 50;
/** The end cutscene: how high over the arena the camera is, ticks between blasts, ticks it holds after. */
const END_HEIGHT = 18;
const END_BETWEEN = 12;
const END_HOLD = 30;
/** A cut to one bomb: how high the camera is over it, and ticks it holds before the blast. */
const END_CLOSE = 7;
const CUT_BEFORE = 10;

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
  rules: "Bomber: keep up to 3 bombs down and fight off the squad. Squad: defuse enough bombs before time runs out.",
  tutorial: [
    {
      objective: "You are fast. Plant your 2 starting bombs at the bomb sites while the squad waits: jump at a site. Then keep up to 3 bombs down: a new one is ready after a cooldown, and sooner after they defuse one. Fight the squad off the bombs, with your sword and your bow.",
      controls: [
        { input: "jump", what: "Plant a bomb at a free site" },
        { input: "use", item: "textures/items/bow_standby", what: "Shoot (an arrow every 5 seconds)" },
      ],
    },
    {
      objective: "Find the bombs by their ticking and stand at each to defuse it, faster with two of you. The Bomber keeps making new ones, so defuse enough of them before time runs out. Fight the Bomber off together.",
    },
  ],
  ...onPlan("bomb"),
  problem(field) {
    if (field.points(MARKUP.bombSites).length < 3) return "its arena map needs at least 3 Bomb sites (4)";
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
    const bomberSpawn = field.points(MARKUP.bomber)[0];
    const squadSpawns = field.points(MARKUP.squad);
    const plantTime = play.setting("plantTime") * 20;
    const fuse = play.setting("fuse") * 20;
    const max = Math.min(play.setting("bombs"), sites.length);
    const count = Math.min(START_BOMBS, max);
    const cooldown = Math.max(1, play.setting("makeEvery") * 20);
    const goal = play.setting("defuseGoal");
    let defusedTotal = 0;
    /** When the next bomb is ready (a tick), or Infinity while none is coming. */
    let readyAt = Infinity;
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
    /** A small sound for one side: good (a rising pling) or bad (a low bass). */
    const cue = (team: readonly Who[], good: boolean) => {
      for (const who of team) {
        try {
          who.player?.playSound(sfx(good ? "note.pling" : "note.bass"), { volume: 0.7, pitch: good ? 1.6 : 0.6 });
        } catch {
          // gone
        }
      }
    };
    /** The Bomber's arrows (a bot's are counted here; a player's are the ones in their inventory). */
    let botArrows = 1;
    const arrowsOf = (): number => {
      if (!bomber.player) return botArrows;
      try {
        const inventory = bomber.player.getComponent(EntityComponentTypes.Inventory)?.container;
        let count = 0;
        for (let slot = 0; inventory && slot < inventory.size; slot++) {
          const stack = inventory.getItem(slot);
          if (stack?.typeId === "minecraft:arrow") count += stack.amount;
        }
        return count;
      } catch {
        return ARROWS_MOST;
      }
    };
    const giveArrow = () => {
      if (arrowsOf() >= ARROWS_MOST) return;
      if (!bomber.player) {
        botArrows++;
        return;
      }
      try {
        bomber.player.getComponent(EntityComponentTypes.Inventory)?.container?.addItem(new ItemStack("minecraft:arrow", 1));
      } catch {
        // gone
      }
    };
    const spawnOf = (who: Who): Spot | undefined => (who === bomber ? bomberSpawn : (squadSpawns[squad.indexOf(who)] ?? squadSpawns[0]));
    const down = (who: Who) => {
      if (resting.has(who.key) || play.isOut(who)) return;
      resting.add(who.key);
      const body = play.bodyOf(who);
      // A defuser loses the progress on the bomb they were at.
      if (who !== bomber) for (const bomb of bombs) if (body && !bomb.defused && flat(body.location, bomb.at) < AT_SITE) bomb.done = 0;
      // The Bomber's takedown earns an arrow.
      if (who !== bomber && !planting) giveArrow();
      play.title("§cDown!", "", respawn + 10, who);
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
    play.give(bomber, item("minecraft:bow"), 1);
    play.give(bomber, item("minecraft:arrow"), 2);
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
    const liveCount = () => bombs.filter((bomb) => !bomb.defused).length;
    const ready = () => !planting && now() >= readyAt && liveCount() < max;
    // Titles only (the user, 2026-12-17): the Bomber hears a bomb is ready, nothing stays top right.
    let toldReady = false;
    const showBomber = () => {
      if (planting) return;
      if (!ready()) toldReady = false;
      else if (!toldReady) {
        toldReady = true;
        play.title("", "§aBomb ready", 40, bomber);
        cue([bomber], true);
      }
    };
    const plantAt = (site: Spot) => {
      if (planting ? bombs.length >= count : !ready()) return;
      if (bombs.some((bomb) => !bomb.defused && bomb.at === site)) return;
      bombs.push({ at: site, done: 0, defused: false });
      setBlock(dimension, site, BOMB);
      dimension.playSound(sfx("random.click"), site);
      cue([bomber], true);
      cue(squad, false);
      if (!planting) {
        // The next one is made from now (a full cooldown), unless the Bomber is at the most.
        readyAt = liveCount() < max ? now() + cooldown : Infinity;
        showBomber();
      }
    };
    /** A free site whose 3 x 3 the spot is in (within a block of the site's own block). */
    const siteNear = (at: Vector3) =>
      sites.find(
        (site) =>
          Math.abs(Math.floor(site.x) - Math.floor(at.x)) <= 1 &&
          Math.abs(Math.floor(site.z) - Math.floor(at.z)) <= 1 &&
          Math.abs(site.y - at.y) < 2 &&
          !bombs.some((bomb) => !bomb.defused && bomb.at === site),
      );
    // A name tag 3 blocks over each site (the kitchen's label entity, showing nothing but its name).
    sites.forEach((site, i) => spawnIn(play, "blockparty:kitchen_station", { x: Math.floor(site.x) + 0.5, y: site.y + 3, z: Math.floor(site.z) + 0.5 }, undefined, `Site ${String.fromCharCode(65 + i)}`));
    /** "Jump to plant" over the Bomber player's hotbar while they're at a free site with a bomb to plant. */
    const plantHint = () => {
      const player = bomber.player;
      if (!player || resting.has(bomber.key)) return;
      const canPlant = planting ? bombs.length < count : ready();
      try {
        if (canPlant && siteNear(player.location)) play.hint(bomber, "Jump to plant", 8);
      } catch {
        // gone
      }
    };
    scope.subscribe(world.afterEvents.playerButtonInput, ({ player, button, newButtonState }) => {
      if (button !== InputButton.Jump || newButtonState !== ButtonState.Pressed || play.bodyOf(bomber)?.id !== player.id || resting.has(bomber.key)) return;
      const site = siteNear(player.location);
      if (site) plantAt(site);
    });
    scope.subscribe(world.afterEvents.playerInteractWithBlock, ({ player, block }) => {
      if (play.bodyOf(bomber)?.id !== player.id || resting.has(bomber.key)) return;
      const site = siteNear({ x: block.location.x + 0.5, y: block.location.y + 1, z: block.location.z + 0.5 });
      if (site) plantAt(site);
    });
    // 1. Plant: the trio shut in their room (on a map with none, held where they stand till it's done).
    // The squad waits blind and held where they stand (the user, 2026-12-17), in their room if the map has one.
    for (const who of squad) {
      play.freeze(who, plantTime);
      try {
        who.player?.addEffect("blindness", plantTime + 20, { showParticles: false });
      } catch {
        // gone
      }
    }
    play.title("Plant your bombs", `${count} bombs`, 60, bomber);
    for (const who of squad) play.title("Wait", "The Bomber is planting", 80, who);
    // The Bomber is fast, all game.
    try {
      bomber.player?.addEffect("speed", 20 * 600, { amplifier: BOMBER_SPEED, showParticles: false });
    } catch {
      // gone
    }
    const botSites = shuffled(sites, play.random);
    /** Sites a bot Bomber couldn't get to, till when it leaves them be; and how it's getting on toward the one it's after. */
    const skipUntil = new Map<Spot, number>();
    let toward: { site: Spot; best: number; since: number } | undefined;
    const canTry = (site: Spot) => now() >= (skipUntil.get(site) ?? 0);
    /**
     * A bot Bomber's step toward a site by the walkable way (routes round walls), set down with a swing
     * once it's close and level with it, as a player places it. A site it gets no nearer is left a while.
     */
    const plantStep = (body: { location: Vector3 }, site: Spot) => {
      const gap = flat(body.location, site);
      if (toward?.site !== site) toward = { site, best: gap, since: now() };
      else if (gap < toward.best - 0.5) Object.assign(toward, { best: gap, since: now() });
      else if (now() - toward.since > BOT_STUCK) {
        skipUntil.set(site, now() + SKIP_SITE);
        toward = undefined;
        return;
      }
      // Set down anywhere in the site's 3 x 3, as a player may (the user, 2026-12-17: the bot struggled to plant).
      const there = siteNear(body.location) === site;
      if (!botStep(play, bomber, site, BOT_WALK * BOMBER_PACE, PLANT_NEAR) && !there) return;
      if (!there && Math.abs(body.location.y - site.y) >= 2) return;
      toward = undefined;
      botLook(play, bomber, site);
      botArm(play, bomber);
      plantAt(site);
    };
    await everyTick(play, plantTime, (tick) => {
      const body = play.bodyOf(bomber);
      if (body && !isPlayer(body)) {
        const free = botSites.filter((site) => !bombs.some((bomb) => bomb.at === site));
        const next = free.find(canTry) ?? free[0];
        if (next) plantStep(body, next);
      }
      if (tick % 5 === 0) {
        play.clock(plantTime - tick);
        plantHint();
      }
      return bombs.length >= count;
    });
    // Any left unplanted go to random sites, while it's still planting (plantAt takes no more once it's
    // over: this loop ran forever when a bot Bomber hadn't planted them all, the server's hang).
    while (bombs.length < count) {
      const free = sites.filter((site) => !bombs.some((bomb) => bomb.at === site));
      if (free.length === 0) break;
      plantAt(pick(free, play.random));
    }
    planting = false;
    // Planting may end early (every bomb down): the squad sees and moves again now.
    for (const who of squad) {
      play.freeze(who, 1);
      try {
        who.player?.removeEffect("blindness");
      } catch {
        // gone
      }
    }
    play.hits("real");
    // The third bomb is made from the start of the defuse.
    readyAt = liveCount() < max ? now() + cooldown : Infinity;
    showBomber();
    play.notice("Find the bombs!", 40);
    let lastBotShot = 0;
    // 2. Defuse.
    await everyTick(play, fuse, (tick) => {
      if (tick % 20 === 0) for (const bomb of bombs) if (!bomb.defused) dimension.playSound(sfx("random.click"), bomb.at, { volume: 1.5 });
      for (const bomb of bombs) {
        if (bomb.defused) continue;
        const at = squad.filter((who) => {
          const body = play.bodyOf(who);
          return body && !resting.has(who.key) && flat(body.location, bomb.at) < AT_SITE && Math.abs(body.location.y - bomb.at.y) < 2;
        });
        if (at.length === 0) continue;
        bomb.done += at.length >= 2 ? 2 : 1;
        for (const who of at) play.title("", `Defusing ${Math.min(100, Math.round((bomb.done / defuseTime) * 100))}%`, 10, who);
        if (bomb.done >= defuseTime) {
          bomb.defused = true;
          defusedTotal++;
          // With nothing coming: the next bomb comes in half the time if two are still down, else a full cooldown.
          if (readyAt === Infinity) readyAt = now() + (liveCount() >= 2 ? cooldown / 2 : cooldown);
          setBlock(dimension, bomb.at, "minecraft:air");
          for (const who of at) play.title("", "§aDefused!", 30, who);
          cue(squad, true);
          cue([bomber], false);
          showBomber();
        }
      }
      if (tick % 20 === 0) showBomber();
      if (tick % 5 === 0) plantHint();
      if (tick > 0 && tick % ARROW_EVERY === 0) giveArrow();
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
        // A new bomb ready: to the nearest free site and set it down, else after the prey.
        const open = ready() ? sites.filter((site) => !live.some((bomb) => bomb.at === site)) : [];
        const free = open.some(canTry) ? open.filter(canTry) : open;
        let site: Spot | undefined;
        for (const one of free) if (!site || flat(bomberBody.location, one) < flat(bomberBody.location, site)) site = one;
        if (site) plantStep(bomberBody, site);
        else if (prey && !botDrawing(bomber)) {
          // An arrow at prey a way off, now and then, while it has one.
          if (prey.gap > BOT_SHOOT_FROM && botArrows > 0 && now() - lastBotShot >= BOT_SHOOT_EVERY) {
            const target = prey.who;
            const aimAt = () => {
              const body = play.bodyOf(target);
              return body ? { x: body.location.x, y: body.location.y + 1.2, z: body.location.z } : undefined;
            };
            if (botShoot(play, bomber, aimAt, { speed: 2.2, error: 1 })) {
              botArrows--;
              lastBotShot = now();
            }
          } else botStep(play, bomber, prey.body.location, BOT_WALK * BOMBER_PACE, BOT_CLOSE);
        }
      }
      if (tick % 5 === 0) play.clock(fuse - tick);
      // Over once every bomb down is defused (the user, 2026-12-17), or the goal is met.
      return defusedTotal >= goal || bombs.every((bomb) => bomb.defused);
    });
    // The end: the bombs left going off one by one, the camera cutting to each, or the Bomber blowing up.
    const squadWon = defusedTotal >= goal || bombs.every((bomb) => bomb.defused);
    const left = bombs.filter((bomb) => !bomb.defused);
    // The sites' middle: the camera sees them all.
    const middle = { x: sites.reduce((sum, site) => sum + site.x, 0) / sites.length, y: Math.min(...sites.map((site) => site.y)), z: sites.reduce((sum, site) => sum + site.z, 0) / sites.length };
    const bomberAt = play.bodyOf(bomber)?.location;
    const watchAt = bomberAt ?? middle;
    /** Everyone's camera on `at`, from up and back (`height` over it); a cut unless it eases. */
    const look = (at: Vector3, height: number, ease?: number) => {
      for (const who of sides.flat()) {
        try {
          setFree(who.player, { location: { x: at.x, y: at.y + height, z: at.z - height * 0.6 }, facingLocation: at, ...(ease ? { easeOptions: { easeTime: ease } } : {}) });
        } catch {
          // gone
        }
      }
    };
    for (const who of sides.flat()) play.freeze(who, END_HOLD + (END_BETWEEN + CUT_BEFORE) * Math.max(1, left.length) + 20);
    if (squadWon) {
      look(watchAt, END_HEIGHT, 1);
      await scope.wait(20);
    }
    const boom = (at: Vector3) => {
      try {
        dimension.spawnParticle("minecraft:huge_explosion_emitter", at);
        dimension.playSound(sfx("random.explode"), at, { volume: 3 });
      } catch {
        // unloaded
      }
    };
    if (squadWon) {
      play.notice("§aBombs defused!", END_HOLD + 20);
      if (bomberAt) boom(bomberAt);
      try {
        play.bodyOf(bomber)?.addEffect("invisibility", END_HOLD + 20, { showParticles: false });
      } catch {
        // gone
      }
    } else {
      // A cut to each bomb, then its blast (the user, 2026-12-17).
      play.notice("§cBoom!", END_HOLD + 20);
      for (const bomb of left) {
        if (scope.disposed) break;
        look(bomb.at, END_CLOSE);
        await scope.wait(CUT_BEFORE);
        boom(bomb.at);
        setBlock(dimension, bomb.at, "minecraft:air");
        await scope.wait(END_BETWEEN);
      }
    }
    await scope.wait(END_HOLD);
    return { winner: squadWon ? 1 : 0 };
  },
};
