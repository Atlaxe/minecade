// Boss Fight (1v3; docs/plans/block-party-minigames.md): the solo is the Wither: flying (jump to rise,
// falling slowly) and firing skulls (the Skull stick, a use); its health is its own (the Wither's
// health setting). The trio each have hearts and lives, with bows and swords. As its health falls the
// Wither loses its powers in turn, each said in the dialogue box: below the first mark no more blue
// (dangerous) skulls, below the second no more black ones, below the third it can't fly. The trio win
// by bringing its health to nothing; the Wither wins when the trio are all out or time runs out.
// Real damage; skull blasts break no blocks. The Wither's health is the one number everyone sees, top
// right (the boss bar's stand-in), with the time top left and each trio player's own lives. Every hit
// shows (the user, 2026-11-27: they couldn't tell): the Wither takes one with a hurt sound and a
// burst of sparks, a bot with a hurt sound and red dust (players have vanilla's own hurt). The skulls
// are vanilla's when this server will spawn them; when it won't (it said so in the log), a stand-in
// flies in their place, a thrown ball trailing smoke (blue flame for a blue one) that blasts where it
// lands and hurts the trio round it, a black one withering too. For now the Wither is the player as
// they are, made invisible, with a stand-in Wither following it (blockparty:wither_boss: a wither
// skeleton model scaled up, carrying vanilla's boss bar, its health the Wither's share; a real Wither
// model is the user's art to swap in). Bots: the Wither hovers and fires at the nearest player; the
// trio shoot from range and close in to hit.
import { ButtonState, EntityComponentTypes, InputButton, world, type Entity, type Vector3 } from "@minecraft/server";
import { log } from "@minecade/minigame-core";
import { letFly, type Who } from "../bots.ts";
import { MARKUP } from "./arenas.ts";
import { botAim, botArm, botDrawing, botLook, botShoot, botStep, botWait, everyTick, fellOut, flat, floorOf, grounded, Hearts, isPlayer, item, moveTo, nearestOf, now, onPlan, removeEntity, spawnIn, throwFrom, wear } from "./common.ts";
import { type MinigameDef, type Outcome, type Play } from "./kit.ts";
import { sfx } from "../sounds.ts";

/** Ticks between the Wither's skulls (a player's and a bot's), and a bot trio's arrows (the bots' a Medium bot's: botWait). */
const SKULL_EVERY = 16;
const BOT_SKULL_EVERY = 40;
const BOT_ARROW_EVERY = 30;
/** A rise's push, and how high a bot Wither hovers over the floor. */
const RISE = 0.55;
const HOVER = 4;
/** Ticks a trio member who went down waits before coming back. */
const BACK_AFTER = 40;
const SKULL = "minecraft:wither_skull";
const BLUE_SKULL = "minecraft:wither_skull_dangerous";
/** What a stand-in skull is: a thrown ball (a vanilla skull won't spawn on every server). */
const STAND_IN = "minecraft:snowball";
/** A stand-in skull's blast: half hearts on a direct hit and round it (blue, black), how far round, and a black one's withering (ticks). */
const DIRECT = { blue: 8, black: 6 };
const SPLASH = { blue: 4, black: 3 };
const BLAST = { blue: 3, black: 2 };
const WITHER_TICKS = 60;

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
      objective: "You're the Wither: jump to rise, fire skulls and take the trio down before time. As your health falls you lose your blue skulls, then your black ones, then flight.",
      controls: [
        { input: "use", what: "Fire a skull" },
        { input: "jump", what: "Rise" },
        { input: "attack", what: "Hit" },
      ],
    },
    {
      objective: "Bring the Wither's health to nothing before time: its health shows top right. You have a few lives each.",
      controls: [
        { input: "attack", what: "Hit" },
        { input: "use", what: "Shoot" },
        { input: "move", what: "Dodge the skulls" },
      ],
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
      play.status(`Wither ${Math.ceil(health)} of ${maxHealth}`);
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
      play.tell(who, `Down! Lives ${left}.`, 40);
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
        ["blue", "The Wither lost its blue skulls!"],
        ["black", "The Wither lost its skulls!"],
        ["flight", "The Wither can't fly anymore!"],
      ];
      for (const [power, words] of steps) {
        if (lost.has(power) || share >= marks[power] || health <= 0) continue;
        lost.add(power);
        play.notice(words, 50);
      }
    };
    const hurtBoss = (amount: number) => {
      if (bossDown || amount <= 0) return;
      health = Math.max(0, health - amount);
      const body = play.bodyOf(boss);
      if (body) hurtShow(body, "mob.wither.hurt");
      showStatus();
      losePowers();
      if (health <= 0) {
        bossDown = true;
        play.say(`The Wither (${boss.name}) is down.`);
      }
    };
    const hearts = new Hearts(play, (who) => (who === boss ? undefined : trioDown(who)));
    // Hits on the Wither go into its own health; its vanilla hearts stay whole.
    play.onHurt((victim, damage) => {
      if (victim !== boss) return undefined;
      hurtBoss(damage);
      return 0;
    });
    // A bot Wither takes hits through its script hearts: mirror them into its health.
    if (!boss.player) hearts.setMax(boss, 1000);
    play.give(boss, item("minecraft:carrot_on_a_stick", { name: "Skull" }), 0);
    for (const who of trio) {
      play.give(who, item("minecraft:iron_sword"), 0);
      play.give(who, item("minecraft:bow"), 1);
      play.give(who, item("minecraft:arrow", { amount: 64, free: true }), 2);
      wear(who, { chest: "minecraft:chainmail_chestplate" });
      showLives(who);
    }
    const bossAt = play.bodyOf(boss);
    shell = bossAt ? spawnIn(play, "blockparty:wither_boss", bossAt.location, bossAt.getRotation().y, "Wither") : undefined;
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
    /** Skull types this server wouldn't spawn (said in the log once): stand-ins fly in their place. */
    const wontSpawn = new Set<string>();
    let lastSkull = 0;
    const fireSkull = (at: Vector3) => {
      if (now() - lastSkull < SKULL_EVERY) return;
      const body = play.bodyOf(boss);
      if (!body) return;
      // Blue (dangerous) while it has them, then black, then none.
      const type = share() >= marks.blue && Math.floor(now() / SKULL_EVERY) % 3 === 0 ? BLUE_SKULL : share() >= marks.black ? SKULL : undefined;
      if (!type) return;
      lastSkull = now();
      try {
        dimension.playSound(sfx("mob.wither.shoot"), body.location);
      } catch {
        // unloaded
      }
      const skull = wontSpawn.has(type) ? undefined : throwFrom(play, body, at, { type, speed: 1.2, lift: 0 });
      if (skull?.isValid && flies(skull)) return;
      // Vanilla's skull didn't spawn, or can't be shot by script: it goes, and a stand-in flies.
      removeEntity(skull);
      if (!wontSpawn.has(type)) {
        wontSpawn.add(type);
        log.warn(`blockparty: Boss Fight: ${type} won't spawn or fly on this server, so a stand-in skull flies in its place`);
      }
      const ball = throwFrom(play, body, at, { type: STAND_IN, speed: 1.2, lift: 0 });
      if (ball) standIns.set(ball.id, { blue: type === BLUE_SKULL, ball });
    };
    // A stand-in's blast where it lands: the trio round it hurt (a direct hit on a bot is Hearts' own), a black one withering.
    const blast = (id: string, at: Vector3, direct: Entity | undefined) => {
      const skull = standIns.get(id);
      if (!skull) return;
      standIns.delete(id);
      const kind = skull.blue ? "blue" : "black";
      const from = play.bodyOf(boss);
      try {
        dimension.spawnParticle("minecraft:large_explosion", at);
        dimension.playSound(sfx("random.explode"), at, { volume: skull.blue ? 1 : 0.6 });
      } catch {
        // unloaded
      }
      for (const who of trio) {
        const body = play.bodyOf(who);
        if (!body || play.isOut(who) || resting.has(who.key)) continue;
        const hit = direct?.id === body.id;
        if (hit && !who.player) continue;
        if (!hit && Math.hypot(body.location.x - at.x, body.location.y + 1 - at.y, body.location.z - at.z) > BLAST[kind]) continue;
        hearts.hurt(who, hit ? DIRECT[kind] : SPLASH[kind], from, "entityAttack", trioDown);
        if (!skull.blue) {
          try {
            who.player?.addEffect("wither", WITHER_TICKS, { amplifier: 1 });
          } catch {
            // gone
          }
        }
      }
    };
    scope.subscribe(world.afterEvents.projectileHitEntity, (event) => {
      if (standIns.has(event.projectile.id)) blast(event.projectile.id, event.location, event.getEntityHit()?.entity);
    });
    scope.subscribe(world.afterEvents.projectileHitBlock, (event) => {
      if (standIns.has(event.projectile.id)) blast(event.projectile.id, event.location, undefined);
    });
    const griefing = world.gameRules.mobGriefing;
    world.gameRules.mobGriefing = false;
    scope.add(() => (world.gameRules.mobGriefing = griefing));
    scope.subscribe(world.afterEvents.itemUse, ({ source, itemStack }) => {
      if (itemStack.typeId !== "minecraft:carrot_on_a_stick" || boss.player?.id !== source.id) return;
      const view = source.getViewDirection();
      fireSkull({ x: source.location.x + view.x * 20, y: source.location.y + 1.5 + view.y * 20, z: source.location.z + view.z * 20 });
    });
    scope.subscribe(world.afterEvents.playerButtonInput, ({ player, button, newButtonState }) => {
      if (button !== InputButton.Jump || newButtonState !== ButtonState.Pressed || boss.player?.id !== player.id || !flying()) return;
      try {
        player.applyKnockback({ x: 0, z: 0 }, RISE);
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
          if (flying() && bossBody.location.y < floorY + 1 + HOVER) bossBody.applyImpulse({ x: 0, y: 0.12, z: 0 });
        } catch {
          // gone
        }
        if (prey) {
          if (prey.gap > 6) botStep(play, boss, prey.body.location, 0.16, 5);
          if (tick - lastBotSkull >= botWait(play, BOT_SKULL_EVERY)) {
            lastBotSkull = tick;
            lastSkull = 0;
            // Aimed and fired with a swing of the Skull stick, as a player does.
            botLook(play, boss, prey.body.location, true);
            botArm(play, boss);
            fireSkull({ x: prey.body.location.x, y: prey.body.location.y + 1, z: prey.body.location.z });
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
          const at = () => {
            const now = play.bodyOf(boss);
            return now ? { x: now.location.x, y: now.location.y + 1.2, z: now.location.z } : undefined;
          };
          if (botShoot(play, who, at, { speed: 2, error: botAim(play, 1) })) continue;
        }
        botStep(play, who, bossBody.location, 0.2, gap < 8 ? 7 : 2);
      }
      if (tick % 5 === 0) play.clock(total - tick);
      return bossDown || trio.every((who) => play.isOut(who));
    });
    return { winner: bossDown ? 1 : 0 };
  },
};
