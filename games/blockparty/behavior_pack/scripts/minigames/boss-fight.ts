// Boss Fight (1v3; docs/plans/block-party-minigames.md): the solo is the Wither: flying (hold jump to
// climb smoothly, let go to float down) and firing skulls: the wither rose item fires a black skull
// that withers (a bot's hearts too), the TNT item a blue (explosive) one, a much bigger blast (the
// user, 2026-12-17). Its health is its own (the Wither's health setting). The trio each have hearts
// and lives, with bows and swords. As its health falls the Wither loses its powers in turn, each said
// above everyone's hotbar: no more blue skulls, grounded below half (the user), then no more black
// ones; grounded, it flashes blue as vanilla's Wither does while it heals. The trio win by bringing its
// health to nothing; the Wither wins when the trio are all out or time runs out. Real damage; skull
// blasts break no blocks. The Wither's health shows on its boss bar (top right only where the shell
// won't spawn), with the time top left and each trio player's own lives. Every hit shows (the
// user, 2026-11-27: they couldn't tell): the Wither takes one with a hurt sound and a burst of
// sparks, a bot with a hurt sound and red dust (players have vanilla's own hurt). The skulls are
// the game's own entities drawn as vanilla's wither skulls (blockparty:wither_skull and
// wither_skull_blue: vanilla's won't spawn on the server), flown by the script in a straight line,
// blasting where they hit and hurting the trio round them; if even those won't spawn, a thrown ball
// trailing smoke (blue flame for a blue one) flies in their place. The Wither hurts the trio within
// 2 blocks of it every second, and a Wither player hits hard (Strength); a bot's arrow that strikes
// the Wither counts by the script (the user, 2026-12-17: they did nothing).
// The Wither is the player as they are, made invisible, with a Wither following it
// (blockparty:wither_boss: vanilla's Wither model, carrying vanilla's boss bar, its health the
// Wither's share). The model hides from a camera inside it (wither_boss.render_controllers.json),
// so the boss player's own view is clear in first person and they see themself as the Wither in
// third. The boss's two items are the game's own (blockparty:boss_skull and boss_tnt), shown as
// vanilla's wither rose and TNT in the hotbar and drawn in nobody's hand (their attachables draw
// nothing), so the invisible Wither gives nothing away.
// Bots: the Wither hovers and fires at the nearest player, a blue skull now and then; the trio shoot
// from range and close in to hit.
import { ButtonState, EntityComponentTypes, InputButton, world, type Entity, type Vector3 } from "@minecraft/server";
import { log } from "@minecade/minigame-core";
import { letFly, type Who } from "../bots.ts";
import { MARKUP } from "./arenas.ts";
import { blockId, botAim, botArm, botDrawing, botLook, botShoot, botStep, botWait, everyTick, fellOut, flash, flat, floorOf, grounded, Hearts, isPlayer, item, moveTo, nearestOf, now, onPlan, removeEntity, spawnIn, throwFrom, wear } from "./common.ts";
import { type MinigameDef, type Outcome, type Play } from "./kit.ts";
import { sfx } from "../sounds.ts";

/** Ticks between the Wither's skulls (a player's and a bot's), and a bot trio's arrows (the bots' a Medium bot's: botWait). */
const SKULL_EVERY = 16;
const BOT_SKULL_EVERY = 40;
const BOT_ARROW_EVERY = 30;
/** How high a bot Wither hovers over the floor. */
const HOVER = 4;
/** Ticks a trio member who went down waits before coming back. */
const BACK_AFTER = 40;
/** The boss's items: a wither rose fires a black skull, TNT a blue one. */
const SKULL_ITEM = "blockparty:boss_skull";
const TNT_ITEM = "blockparty:boss_tnt";
/** A flown skull's speed (blocks a tick), how long it flies, and how close to a body is a hit. */
const SKULL_SPEED = 1.2;
const SKULL_LIFE = 60;
const SKULL_HIT = 1;
/** The shell's property that flashes it blue, healing (wither_boss.json). */
const HEALING = "blockparty:healing";
const SKULL = "blockparty:wither_skull";
const BLUE_SKULL = "blockparty:wither_skull_blue";
/** A bot's arrow: its speed (blocks a tick), how much of the Wither's move over the flight it leads by, and a Medium bot's spread (blocks; it was 1). */
const ARROW_SPEED = 2;
const ARROW_LEAD = 0.8;
const ARROW_ERROR = 0.6;
/** What a bot's arrow that strikes the Wither takes off its health. */
const BOT_ARROW = 6;
/** The Wither's aura: the trio within this many blocks of it lose this many half hearts every AURA_EVERY ticks. */
const AURA_REACH = 2;
const AURA = 3;
const AURA_EVERY = 20;
/** A Wither player's Strength level (0 is Strength I): its hits do the trio real harm. */
const BOSS_STRENGTH = 2;
/** What a stand-in skull is: a thrown ball (a vanilla skull won't spawn on every server). */
const STAND_IN = "minecraft:snowball";
/** A stand-in skull's blast: half hearts on a direct hit and round it (blue, black), how far round, and a black one's withering (ticks). */
// The blue blast hits much harder (the user, 2026-12-17).
const DIRECT = { blue: 16, black: 6 };
const SPLASH = { blue: 10, black: 3 };
const BLAST = { blue: 5, black: 2 };
/** A black skull's withering: how long, and a bot's half heart lost each WITHER_EVERY ticks (a player's is vanilla's Wither II). */
const WITHER_TICKS = 100;
const WITHER_EVERY = 20;
/** A boss player's climb while jump is held: Levitation's level (smooth, unlike a push per press). */
const CLIMB = 3;

/** Whether a thrown entity is a projectile the script could shoot (one with no projectile component stays where it spawned). */
function flies(entity: Entity): boolean {
  try {
    return entity.getComponent(EntityComponentTypes.Projectile) !== undefined;
  } catch {
    return false;
  }
}

export const BOSS_FIGHT: MinigameDef = {
  id: "bossfight",
  name: "Boss Fight",
  kind: "1v3",
  rules: "Wither: fly, fire skulls and take the trio down. Trio: bring the Wither's health to nothing.",
  tutorial: [
    {
      objective: "You're the Wither: jump to rise, fire skulls and take the trio down before time. The wither rose fires a black skull that withers, the TNT a blue one that blasts. As your health falls you lose your blue skulls, then flight at half, then your black ones.",
      controls: [
        { input: "use", item: "textures/blocks/flower_wither_rose", what: "Fire a black skull that withers" },
        { input: "use", item: "textures/blocks/tnt_side", what: "Fire a blue skull that blasts" },
        { input: "jump", what: "Hold to rise" },
      ],
    },
    {
      objective: "Bring the Wither's health to nothing before time: its health shows top right. You have a few lives each.",
    },
  ],
  ...onPlan("bossfight"),
  problem(field) {
    return field.points(MARKUP.boss)[0] ? undefined : "its arena map has no Boss spawn";
  },
  spawns(field, sides) {
    return [field.points(MARKUP.boss).slice(0, sides[0] ?? 1), field.points(MARKUP.trio).slice(0, sides[1] ?? 0)];
  },
  async play(play: Play): Promise<Outcome> {
    const { field, scope, sides, dimension } = play;
    const [bosses, trio] = sides;
    const boss = bosses[0];
    const trioSpawns = field.points(MARKUP.trio);
    const total = play.setting("playTime") * 20;
    const maxHealth = play.setting("bossHealth");
    const lives = new Map(trio.map((who) => [who.key, play.setting("trioLives")]));
    const marks = { blue: play.setting("loseBlue") / 100, black: play.setting("loseBlack") / 100, flight: play.setting("loseFlight") / 100 };
    const floorY = floorOf(trioSpawns, field);
    let health = maxHealth;
    let bossDown = false;
    const resting = new Set<string>();
    /** The stand-in Wither that follows the boss and carries the boss bar (none if this server doesn't know it: the boss stays visible). */
    let shell: Entity | undefined;
    const showStatus = () => {
      // The boss bar shows its health; top right only when there's no bar (the user, 2026-12-17: bare minimum there).
      if (!shell) play.status(`Wither ${Math.ceil(health)} of ${maxHealth}`);
      try {
        shell?.getComponent(EntityComponentTypes.Health)?.setCurrentValue(Math.max(0.5, (health / maxHealth) * 100));
      } catch {
        // gone
      }
    };
    const showLives = (who: Who) => play.score(who, `Lives ${lives.get(who.key) ?? 0}`);
    const out = (who: Who) => {
      if (play.isOut(who)) return;
      play.out(who);
      play.score(who, undefined);
      play.say(`${who.name} is out.`);
    };
    const trioDown = (who: Who) => {
      if (who === boss || resting.has(who.key) || play.isOut(who)) return;
      const left = (lives.get(who.key) ?? 1) - 1;
      lives.set(who.key, left);
      if (left <= 0) return out(who);
      showLives(who);
      resting.add(who.key);
      play.tell(who, `§cDown!`, 40);
      const spawn = trioSpawns[trio.indexOf(who)] ?? trioSpawns[0];
      moveTo(who, play.bodyOf(who), spawn);
      play.freeze(who, BACK_AFTER);
      scope.timeout(() => {
        hearts.heal(who);
        resting.delete(who.key);
      }, BACK_AFTER);
    };
    // Where a body is hurt: a hurt sound and red dust round it (a bot's; a player's hurt is vanilla's).
    const hurtShow = (body: Entity, sound: string) => {
      try {
        const at = body.location;
        dimension.playSound(sfx(sound), at);
        dimension.spawnParticle("minecraft:critical_hit_emitter", { x: at.x, y: at.y + 1, z: at.z });
        for (let i = 0; i < 6; i++) {
          dimension.spawnParticle("minecraft:redstone_wire_dust_particle", { x: at.x + (play.random() - 0.5) * 0.8, y: at.y + 0.4 + play.random() * 1.4, z: at.z + (play.random() - 0.5) * 0.8 });
        }
      } catch {
        // gone, or unloaded
      }
    };
    // The powers the Wither has lost, each said once as it goes.
    const lost = new Set<string>();
    const losePowers = () => {
      const share = health / maxHealth;
      const steps: [keyof typeof marks, string][] = [
        ["blue", "No more blue skulls"],
        ["black", "No more skulls"],
        ["flight", "The Wither is grounded"],
      ];
      for (const [power, words] of steps) {
        if (lost.has(power) || share >= marks[power] || health <= 0) continue;
        lost.add(power);
        // Above the hotbar, never the dialogue box (the user, 2026-12-17).
        for (const who of sides.flat()) play.tell(who, words, 50);
        // A lost power's item goes from the boss's hotbar (the user, 2026-12-17).
        const slot = power === "blue" ? 1 : power === "black" ? 0 : undefined;
        if (slot !== undefined) {
          try {
            boss.player?.getComponent(EntityComponentTypes.Inventory)?.container?.setItem(slot, undefined);
          } catch {
            // gone
          }
        }
      }
    };
    const hurtBoss = (amount: number) => {
      if (bossDown || amount <= 0) return;
      health = Math.max(0, health - amount);
      const body = play.bodyOf(boss);
      if (body) hurtShow(body, "mob.wither.hurt");
      // The shell flashes red as anything hurt does (its damage sensor keeps its health).
      flash(shell);
      showStatus();
      losePowers();
      if (health <= 0) {
        bossDown = true;
        play.say(`The Wither (${boss.name}) is down.`);
      }
    };
    const hearts = new Hearts(play, (who) => (who === boss ? undefined : trioDown(who)));
    // Hits on the Wither go into its own health; its vanilla hearts stay whole.
    play.onHurt((victim, damage, cause, attacker) => {
      if (victim !== boss) return undefined;
      // A bot's arrow is counted where it strikes (below), never twice.
      if (cause === "projectile" && attacker === undefined) return 0;
      hurtBoss(damage);
      return 0;
    });
    // A bot's arrow on the Wither (or its shell): the script's own hit, as vanilla's arrow from a bot isn't dependable.
    scope.subscribe(world.afterEvents.projectileHitEntity, (event) => {
      const hit = event.getEntityHit()?.entity;
      const source = event.source;
      if (!hit || !source || isPlayer(source) || event.projectile.typeId !== "minecraft:arrow") return;
      if (!trio.some((who) => play.bodyOf(who)?.id === source.id)) return;
      if (hit.id !== play.bodyOf(boss)?.id && hit.id !== shell?.id) return;
      hurtBoss(BOT_ARROW);
      removeEntity(event.projectile);
    });
    // A bot Wither takes hits through its script hearts: mirror them into its health.
    if (!boss.player) hearts.setMax(boss, 1000);
    play.give(boss, item(SKULL_ITEM), 0);
    play.give(boss, item(TNT_ITEM), 1);
    for (const who of trio) {
      play.give(who, item("minecraft:iron_sword"), 0);
      play.give(who, item("minecraft:bow"), 1);
      play.give(who, item("minecraft:arrow", { amount: 64, free: true }), 2);
      wear(who, { chest: "minecraft:chainmail_chestplate" });
      showLives(who);
    }
    const bossAt = play.bodyOf(boss);
    // No name tag (the user, 2026-12-17: the boss saw "Wither" over themself): the boss bar's name is the pack's (texts/en_US.lang).
    shell = bossAt ? spawnIn(play, "blockparty:wither_boss", bossAt.location, bossAt.getRotation().y) : undefined;
    if (shell && bossAt) {
      try {
        bossAt.addEffect("invisibility", total + 200, { showParticles: false });
        scope.add(() => {
          try {
            bossAt.removeEffect("invisibility");
          } catch {
            // gone
          }
        });
      } catch {
        // gone
      }
    }
    try {
      boss.player?.addEffect("strength", total + 200, { amplifier: BOSS_STRENGTH, showParticles: false });
      scope.add(() => {
        try {
          boss.player?.removeEffect("strength");
        } catch {
          // gone
        }
      });
    } catch {
      // gone
    }
    showStatus();
    const share = () => health / maxHealth;
    const flying = () => share() >= marks.flight;
    const effects = () => {
      try {
        if (flying()) boss.player?.addEffect("slow_falling", 60, { showParticles: false });
        else boss.player?.removeEffect("slow_falling");
      } catch {
        // gone
      }
    };
    /** Stand-in skulls in the air, by entity id: whether it's a blue one, and the ball. */
    const standIns = new Map<string, { blue: boolean; ball: Entity }>();
    /** Vanilla skulls the script flies: where each is, its step a tick, its age. */
    const flown: { skull: Entity; blue: boolean; at: Vector3; step: Vector3; age: number }[] = [];
    /** Skull types this server wouldn't spawn (said in the log once): stand-ins fly in their place. */
    const wontSpawn = new Set<string>();
    let lastSkull = 0;
    const fireSkull = (at: Vector3, blue: boolean) => {
      if (now() - lastSkull < SKULL_EVERY) return;
      const body = play.bodyOf(boss);
      if (!body) return;
      // Blue only while it has them, black only while it has those.
      if (blue ? share() < marks.blue : share() < marks.black) {
        play.tell(boss, blue ? "No more blue skulls." : "No more black skulls.", 30);
        return;
      }
      const type = blue ? BLUE_SKULL : SKULL;
      lastSkull = now();
      try {
        dimension.playSound(sfx("mob.wither.shoot"), body.location);
      } catch {
        // unloaded
      }
      const eye = { x: body.location.x, y: body.location.y + 1.5, z: body.location.z };
      const skull = wontSpawn.has(type) ? undefined : spawnIn(play, type, eye);
      if (skull) {
        const aim = { x: at.x - eye.x, y: at.y - eye.y, z: at.z - eye.z };
        const length = Math.hypot(aim.x, aim.y, aim.z) || 1;
        flown.push({ skull, blue, at: eye, step: { x: (aim.x / length) * SKULL_SPEED, y: (aim.y / length) * SKULL_SPEED, z: (aim.z / length) * SKULL_SPEED }, age: 0 });
        return;
      }
      if (!wontSpawn.has(type)) {
        wontSpawn.add(type);
        log.warn(`blockparty: Boss Fight: ${type} won't spawn on this server, so a stand-in skull flies in its place`);
      }
      const ball = throwFrom(play, body, at, { type: STAND_IN, speed: SKULL_SPEED, lift: 0 });
      if (ball) standIns.set(ball.id, { blue, ball });
    };
    /** One tick of a flown skull, in short steps: it blasts on a block, a trio body or old age. */
    const flySkull = (shot: (typeof flown)[number]) => {
      const steps = 3;
      for (let i = 0; i < steps; i++) {
        shot.at = { x: shot.at.x + shot.step.x / steps, y: shot.at.y + shot.step.y / steps, z: shot.at.z + shot.step.z / steps };
        const block = blockId(dimension, shot.at);
        const hit = trio.map((who) => play.bodyOf(who)).find((one) => one && Math.hypot(one.location.x - shot.at.x, one.location.y + 1 - shot.at.y, one.location.z - shot.at.z) < SKULL_HIT);
        if (hit || (shot.age >= 1 && block !== "minecraft:air" && block !== "") || shot.age >= SKULL_LIFE) {
          flown.splice(flown.indexOf(shot), 1);
          removeEntity(shot.skull);
          blast(shot.blue, shot.at, hit);
          return;
        }
      }
      shot.age++;
      try {
        shot.skull.teleport(shot.at, { rotation: { x: (-Math.atan2(shot.step.y, Math.hypot(shot.step.x, shot.step.z)) * 180) / Math.PI, y: (Math.atan2(-shot.step.x, shot.step.z) * 180) / Math.PI } });
        shot.skull.clearVelocity();
        dimension.spawnParticle(shot.blue ? "minecraft:blue_flame_particle" : "minecraft:basic_smoke_particle", shot.at);
      } catch {
        // gone
      }
    };
    /** Bots withering, till when (their hearts are the script's, so vanilla's Wither can't take them). */
    const withering = new Map<string, number>();
    // A skull's blast where it lands: the trio round it hurt, a black one withering.
    const blast = (blue: boolean, at: Vector3, direct: Entity | undefined) => {
      const kind = blue ? "blue" : "black";
      const from = play.bodyOf(boss);
      try {
        dimension.spawnParticle("minecraft:large_explosion", at);
        dimension.spawnParticle(blue ? "minecraft:huge_explosion_emitter" : "minecraft:large_explosion", at);
        dimension.playSound(sfx("random.explode"), at, { volume: blue ? 1 : 0.6 });
      } catch {
        // unloaded
      }
      for (const who of trio) {
        const body = play.bodyOf(who);
        if (!body || play.isOut(who) || resting.has(who.key)) continue;
        const hit = direct?.id === body.id;
        if (!hit && Math.hypot(body.location.x - at.x, body.location.y + 1 - at.y, body.location.z - at.z) > BLAST[kind]) continue;
        hearts.hurt(who, hit ? DIRECT[kind] : SPLASH[kind], from, "entityAttack", trioDown);
        if (!blue) {
          // Real withering, a bot's too (the user, 2026-12-17).
          if (!who.player) withering.set(who.key, now() + WITHER_TICKS);
          try {
            (who.player ?? body).addEffect("wither", WITHER_TICKS, { amplifier: 1 });
          } catch {
            // gone
          }
        }
      }
    };
    // A stand-in's hit: a direct one on a bot is Hearts' own already.
    const standInHit = (id: string, at: Vector3, direct: Entity | undefined) => {
      const skull = standIns.get(id);
      if (!skull) return;
      standIns.delete(id);
      blast(skull.blue, at, direct && !isPlayer(direct) ? undefined : direct);
    };
    scope.subscribe(world.afterEvents.projectileHitEntity, (event) => standInHit(event.projectile.id, event.location, event.getEntityHit()?.entity));
    scope.subscribe(world.afterEvents.projectileHitBlock, (event) => standInHit(event.projectile.id, event.location, undefined));
    // A flown skull's own vanilla blast never goes off (the script's is the blast).
    scope.subscribeBefore(world.beforeEvents.explosion, (event) => {
      const id = event.source?.id;
      if (id && flown.some((shot) => shot.skull.id === id)) event.cancel = true;
    });
    const griefing = world.gameRules.mobGriefing;
    world.gameRules.mobGriefing = false;
    scope.add(() => (world.gameRules.mobGriefing = griefing));
    scope.subscribe(world.afterEvents.itemUse, ({ source, itemStack }) => {
      if (boss.player?.id !== source.id || (itemStack.typeId !== TNT_ITEM && itemStack.typeId !== SKULL_ITEM)) return;
      const view = source.getViewDirection();
      fireSkull({ x: source.location.x + view.x * 20, y: source.location.y + 1.5 + view.y * 20, z: source.location.z + view.z * 20 }, itemStack.typeId === TNT_ITEM);
    });
    // Jump held climbs smoothly (Levitation, kept up in the tick below), let go floats down (the user, 2026-12-17: a push per press was jumpy).
    let climbing = false;
    scope.subscribe(world.afterEvents.playerButtonInput, ({ player, button, newButtonState }) => {
      if (button !== InputButton.Jump || boss.player?.id !== player.id) return;
      climbing = newButtonState === ButtonState.Pressed;
      if (climbing) return;
      try {
        player.removeEffect("levitation");
      } catch {
        // gone
      }
    });
    const lastArrow = new Map<string, number>();
    /** Each trio bot's script hearts last tick: a drop is a hit to show. */
    const botHealth = new Map(trio.filter((who) => !who.player).map((who) => [who.key, hearts.health(who)]));
    let lastBotSkull = 0;
    await everyTick(play, total, (tick) => {
      if (tick % 20 === 0) effects();
      if (boss.player && tick % 4 === 0) {
        try {
          if (climbing && flying()) boss.player.addEffect("levitation", 8, { amplifier: CLIMB, showParticles: false });
          else if (!flying()) boss.player.removeEffect("levitation");
        } catch {
          // gone
        }
      }
      // A withering bot loses a half heart a second, with a flash.
      if (tick % WITHER_EVERY === 0) {
        for (const [key, until] of withering) {
          const who = trio.find((one) => one.key === key);
          if (!who || now() > until || play.isOut(who) || resting.has(key)) {
            withering.delete(key);
            continue;
          }
          hearts.hurt(who, 1, undefined, "wither", trioDown);
        }
      }
      for (const shot of [...flown]) flySkull(shot);
      // Grounded, it flashes blue as vanilla's Wither does while it heals.
      if (tick % 10 === 0 && shell?.isValid) {
        try {
          const healing = !flying() && !bossDown;
          if (shell.getProperty(HEALING) !== healing) shell.setProperty(HEALING, healing);
        } catch {
          // gone
        }
      }
      // The stand-in skulls trail smoke (blue flame for a blue one) as they fly.
      for (const [id, skull] of standIns) {
        try {
          if (!skull.ball.isValid) {
            standIns.delete(id);
            continue;
          }
          const at = skull.ball.location;
          dimension.spawnParticle(skull.blue ? "minecraft:blue_flame_particle" : "minecraft:basic_smoke_particle", at);
        } catch {
          standIns.delete(id);
        }
      }
      // A bot Wither's script hearts are its health.
      if (!boss.player) {
        const lostNow = 1000 - hearts.health(boss);
        if (lostNow > 0) {
          hearts.setMax(boss, 1000);
          hurtBoss(lostNow);
        }
      }
      // A trio bot that lost hearts shows the hit.
      for (const [key, before] of botHealth) {
        const who = trio.find((one) => one.key === key);
        if (!who) continue;
        const nowHealth = hearts.health(who);
        const body = play.bodyOf(who);
        if (nowHealth < before && body && !play.isOut(who)) hurtShow(body, "game.player.hurt");
        botHealth.set(key, nowHealth);
      }
      const bossBody = play.bodyOf(boss);
      // The Wither's aura: anyone of the trio right beside it is hurt.
      if (bossBody && !bossDown && tick % AURA_EVERY === 0) {
        for (const who of trio) {
          const body = play.bodyOf(who);
          if (!body || play.isOut(who) || resting.has(who.key)) continue;
          if (Math.hypot(body.location.x - bossBody.location.x, body.location.y - bossBody.location.y, body.location.z - bossBody.location.z) <= AURA_REACH) hearts.hurt(who, AURA, bossBody, "entityAttack", trioDown);
        }
      }
      if (bossBody && shell?.isValid) {
        try {
          shell.teleport(bossBody.location, { rotation: bossBody.getRotation() });
        } catch {
          // gone
        }
      }
      if (bossBody && fellOut(field, bossBody, floorY)) moveTo(boss, bossBody, field.points(MARKUP.boss)[0]);
      if (bossBody && !isPlayer(bossBody) && !bossDown) {
        const prey = nearestOf(play, bossBody.location, trio.filter((who) => !resting.has(who.key)), boss);
        // Hover a few blocks up while it can fly, toward the nearest player.
        letFly(bossBody);
        try {
          // Eased toward its hover height, never past it (the user, 2026-12-17: bots flew very high).
          const target = flying() ? floorY + 1 + HOVER : floorY + 1;
          const vy = bossBody.getVelocity().y;
          const want = Math.max(-0.2, Math.min(0.2, (target - bossBody.location.y) * 0.1));
          if (flying() || bossBody.location.y > target + 0.5) bossBody.applyImpulse({ x: 0, y: (want - vy) * 0.5, z: 0 });
        } catch {
          // gone
        }
        if (prey) {
          if (prey.gap > 6) botStep(play, boss, prey.body.location, 0.16, 5);
          if (tick - lastBotSkull >= botWait(play, BOT_SKULL_EVERY)) {
            lastBotSkull = tick;
            lastSkull = 0;
            // Aimed and fired with a swing, as a player does.
            botLook(play, boss, prey.body.location, true);
            botArm(play, boss);
            // A blue one about every third shot while it has them.
            const blue = share() >= marks.blue && play.random() < 1 / 3;
            fireSkull({ x: prey.body.location.x, y: prey.body.location.y + 1, z: prey.body.location.z }, blue);
          }
          if (!flying() || prey.gap < 2.4) hearts.botSwing(boss, [prey.who], 6, trioDown);
        }
      }
      for (const who of trio) {
        const body = play.bodyOf(who);
        if (!body || play.isOut(who) || resting.has(who.key)) continue;
        if (fellOut(field, body, floorY)) {
          trioDown(who);
          continue;
        }
        if (isPlayer(body) || !bossBody) continue;
        // A bot: arrows from range (its bow drawn, then let go: botShoot), a hit up close.
        const gap = flat(body.location, bossBody.location);
        if (botDrawing(who)) continue;
        if (gap < 2.6 && grounded(bossBody)) {
          if (hearts.botSwing(who, [boss], 0, trioDown)) hurtBoss(5);
        } else if (tick - (lastArrow.get(who.key) ?? -99) >= botWait(play, BOT_ARROW_EVERY)) {
          lastArrow.set(who.key, tick);
          // Aimed a little ahead of a moving Wither, where it'll be most of the arrow's flight on (the user, 2026-12-17: they missed a lot; not an aimbot).
          const at = () => {
            const now = play.bodyOf(boss);
            if (!now) return undefined;
            const from = play.bodyOf(who)?.location ?? now.location;
            const ticks = (flat(from, now.location) / ARROW_SPEED) * ARROW_LEAD;
            const v = now.getVelocity();
            return { x: now.location.x + v.x * ticks, y: now.location.y + 1.2 + v.y * ticks, z: now.location.z + v.z * ticks };
          };
          if (botShoot(play, who, at, { speed: ARROW_SPEED, error: botAim(play, ARROW_ERROR) })) continue;
        }
        botStep(play, who, bossBody.location, 0.2, gap < 8 ? 7 : 2);
      }
      if (tick % 5 === 0) play.clock(total - tick);
      return bossDown || trio.every((who) => play.isOut(who));
    });
    return { winner: bossDown ? 1 : 0 };
  },
};
