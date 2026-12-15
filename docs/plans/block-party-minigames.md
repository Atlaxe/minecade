# Block Party minigames (plan)

**Status:** plan, 2026-11-26, revised the same day with the user's answers ("The user's answers"
below). Every Block Party minigame, written out so each can be built: how it plays and ends, which
formats it plays (Plays as), what its arena map marks in the map editor, the numbers each map sets
(Game settings), the rows a map can turn off or count (Checklist Features), what the game spawns and
hands out, the tutorial's controls, how bots play it and its test arena. It covers pass 9 ("The rest
of the minigames") and the parts of pass 11 ("The minigame editor") the minigames need.

44 minigames, **all 44 built for testing** (2026-11-27; "Built for testing" below says what each
does for now and what still stands in). **Every one has its map editor entry** (its checklist and
Game settings, `minigames/arenas.ts`) and plays on its **test arena** (`minigames/test-arenas.ts`;
the Tests menu's Test arenas lays any of them with its marks shown) while it has no arena map.
Everything else is proposed, for the user to change: the designs fill in what the user's one-liners
leave open, and every number is a starting point to tune in play tests. Every question is answered;
the calls made without one are at the end.

**For the session that builds one:**
- Work in a worktree of your own (`CLAUDE.md`, "Branch and merge"). Build a batch at a time
  ("Build order"), stop and report after each, end the report with a list of what to test, and
  commit and push only that batch's files, with no attribution.
- Org writing rules: no em dashes, no emojis, US spelling, in code, docs and commit messages.
- The user builds and publishes every arena map. Never make a map thumbnail, a Minigame Thumbnail or
  a game picture, not even a placeholder.
- Test arenas are for testing only, in dev mode: a plain platform with the marks the minigame
  reads, nothing dressed up (piece 4).
- Anything the game says goes through the dialogue tool (`block-party.md`, "Dialogue").
- Item and model art is the user's: a new item or model gets a stand-in the user replaces.

## The user's answers (2026-11-26)

- **Test arenas:** yes, one in code for each minigame, for testing only, never in a real game. A
  plain platform is enough; the user makes the real arenas later. Some minigames need a **tiled**
  arena, a copy for each player as Build Swap does, so players don't get in each other's way.
- **Plays as:** every minigame gets four checkboxes, **1v1**, **FFA**, **2v2** and **1v3**, any
  number of them checked, set to defaults now for the user to change later.
- **Mob Freeze:** caught moving sends a player back to the start.
- **Carry Race:** the rider does nothing in game but guide the walker over the voice call, with
  buttons that call Left, Right, Straight and Back to the walker.
- **Removed:** Bridge Dash, Name That Mob or Item, Quick Draw, Trap Door Maze.
- **Merged:** Do the Opposite into Simon Says (do and don't commands, colors and actions).
- **Replaced:** Don't Look by **Enderman Roulette**; Prop Hunt by **Barnyard Bluff** (find the
  players disguised as farm animals).
- **Changed:** Hot Floor (1 x 1 tiles), Item Scramble (search chests), Button Mash (the launch
  cutscene), Kit Brawl (one kit for everyone, no coins, the name), Egg Drop (slow eggs), Minecart
  Dodge (a mineshaft lane crossing), Quiz Floor (4 answers, quiz show style), Count the Mobs (sheep,
  counted with jump), Spleef Duo (snowballs), Trap Master (more kinds of trap, water), Boss Fight
  (boss bar, powers lost as it weakens).
- **Bomb Disposal:** revise or remove; a new design below for the user to judge.
- **New:** Cook's Request, Slither, Mini Survival Games, Hot Potato (now Hot TNT), Leg Breaker,
  Montecarlo, Cactus Slap, Climb the Ladder, Hole in the Wall, Labyrinth, Towers of Fortune, Hook the
  Mob.

The second round, the same day, answering this plan's questions:

- **Test arenas:** a minigame with no published arena map isn't played in real games, only in dev
  mode (piece 4).
- **Hot Potato** is a lit TNT with a hidden fuse, now **Hot TNT**: the blast kills the holder and can
  kill players near them; with 2 left, the one with more health wins, and equal health ties for
  first.
- **Bomb Disposal:** the new design stays.
- **Cook's Request:** the dishes are the custom blocks pack's kitchen foods (Minecade: Kitchen) and
  vanilla's cake and rabbit stew, and the kitchen's blocks (cooking pot, cutting board, skillet,
  stove, sink, trash bin) work.
- **Lists:** a JSON file of its own for each minigame (piece 12).
- **Labyrinth:** all 3 runners must get out.
- **Tug of War:** a real rope if it can be done (the knock-off if not), one camera for everyone,
  jump pressed fast to tug, and tugs pressed together pulling harder.
- **Room:** Boss Fight and Hunter fit 40 x 60; Leg Breaker gets a 96-tall Arena box.

The third round, the same day, with the entries and test arenas:

- **Cook's Request:** no farm; a few interactables give the ingredients. A crop that's broken isn't
  destroyed: it drops its crop, goes back to its first stage and grows back quickly. The same for
  animals that are killed: they come back soon.
- **Barnyard Bluff:** the farmer has 4 guesses, so one can miss.
- **Mob Freeze:** the mob is a Warden.

## How a minigame is built

1. **Its code:** `games/blockparty/behavior_pack/scripts/minigames/<id>.ts`, a `MinigameDef`
   (`kit.ts`): its id and name, the formats its code can play (piece 3), its rules line and
   tutorial, where each side starts (`spawns`), why a map can't be played (`problem`), and `play`,
   which returns the places or the side that won. Listed in `minigames/index.ts`.
2. **Its arena:** an entry with the same id in `minigames/arenas.ts`: its name, most players, teams
   (Red and Blue for 2v2), the Arena box (40 x 60 across at most, either way around, 48 tall;
   Leg Breaker's 96),
   whether it's tiled (piece 9), and its checklist (`map`: spawns, points, regions, settings,
   adjustable rows). That entry is the map editor's and the Panel's "<Name> (Block Party)", kept in
   the map store as `blockparty-<id>`. An id is lower case letters and digits only.
3. **Its test arena:** a plain platform laid in code with the marks its `play` reads, played only in
   dev mode (piece 4). Every minigame not built has one in `minigames/test-arenas.ts`; its MinigameDef
   uses it (`TEST_ARENAS`, `layTestArena`, `testArenaField`) once it's built.
4. **Its words:** the tutorial panel's objective and up to 3 controls for each side (`MAX_CONTROLS`).
   In code until pass 11 moves them to the dialogue tool.
5. **Its bots:** how a bot plays it, with `bots.ts`'s helpers (`stepToward`, `thinkTicks`).
6. **The arena map:** the user makes it under its entry, marks what the checklist asks, and
   publishes it. The next Block Party game has it, no Start needed.
7. **Trying it:** Tests' Play a minigame now, `/minigame win <name>`, and (piece 8) Preview from the
   arena map itself.

## What every minigame must handle

- **Every format it's checked for** (piece 3). FFA plays with 2, 3 or 4, and as a Battle (the same
  play with a pot). 1v1 is a duel (Versus, the Dueling Glove, a sudden death between two) on the
  first 2 spawns. 2v2 always has 4. 1v3 plays 1 against 3, or 1 against 2 with 3 players (the
  trio's marks list 3; 1v2 uses the first 2).
- **An end of its own.** The board waits for players; a minigame doesn't. Each has a time limit, and
  most end sooner (one left standing, a goal reached).
- **Places.** FFA and 1v1: places best first, ties allowed (`{ places }`). Teams: the side that won,
  or a draw (`{ winner }`). Coins follow `block-party.md`'s "Coins awarded".
- **Out players** watch from the spectator spawn as spectators (`play.out`); out bots float there.
- **Someone leaving** in the middle: `bodyOf` gives nothing and the rest play on.
- **Hits.** Block Party plays with `damage: "none"` and no fall damage (`game.config.ts`), which
  cancels every hit, knockback too. A minigame that wants hits to push, or to hurt, turns them on for
  its players while it plays (piece 13). A hit it only counts (Hunter's catch) is an
  `entityHitEntity`.
- **Adventure mode** (`minigame-runner.ts`): nobody breaks or places blocks unless the item they're
  handed allows it, or the minigame plays in Survival (piece 15).
- **The hotbar** is vanilla's while a minigame plays. Whatever a minigame hands out is taken back at
  its end.
- **Controls** are only what a script can read: the movement keys or stick (`getMovementVector`),
  jump, sneak (a plain press, never held while doing something else), attack (a hit on a mob or
  block), use (an item's use, or a use on a block or mob in reach), sprint, and where the player
  looks. No other key reaches a script, and a use with an empty hand at the sky fires nothing.
- **Nothing left over:** what a minigame spawns lives in its `scope` and ends with it, and the arena
  slot is put back after every minigame.
- **Arena maps keep no mobs or loose items:** the game spawns everything that moves (chickens,
  carts, sheep, farm animals) at the marks its map has.
- **Team colors** in a 2v2 are Red and Blue (`PAINTER_TEAMS`, to be shared by every 2v2). Team
  armor is `teamArmor` with vanilla leather (packs/armor's dyed pieces), never dyed by a script.
- **The HUD:** the time left of a timed minigame shows top left (`play.clock`); a player's own score or
  progress shows top right in the core's bubble (`play.score`, word first); `play.status` is only for
  shared information that isn't a score. Nobody sees standings, others' scores or "N left" counts.

## What every arena map has (built)

| Mark | Map editor tool | What it's for |
|---|---|---|
| **Arena** box | Region tool (Arena) | What the game places: at most 40 x 60 across either way around, 48 tall (Leg Breaker's 96). Everything below goes inside it |
| **Spectator spawn** | Spawn tool | Where out players watch from |
| **Minigame podium** | Game marker tool | 4 spots, 1st to 4th, where the results play |
| **Podium camera** | Game marker tool | The camera on the podium; a map can turn it off (Checklist Features) |
| **Start view** | Camera tool | The rules camera, while everyone gets ready |
| **Time of day** | Time tool | Set while the minigame plays, the board's put back after |

## The pieces the minigames need

Shared work the minigames lean on, built before the minigames that need them.

### For every minigame

1. **Game settings reach the minigame** (pass 11's per-minigame settings). An arena's `map.settings`
   is already in core's config, but nothing carries a map's numbers to the minigame yet: the Game
   settings tool on arena maps, and a `settings(key)` on the `Field` that `play` reads (the
   setting's default on a test arena).
2. **Kill Y reaches the minigame.** `mapField` brings the spawns, points, regions, spectator spawn,
   Start view and time, not the map's Kill Y. It comes along moved with the Arena box, so a minigame
   that ends in a fall reads `field.killY`.
3. **Plays as** (the user, 2026-11-26): four checkboxes on each minigame, **1v1**, **FFA**, **2v2**
   and **1v3**, any number checked.
   - **Where:** on the minigame's entry in the Panel ("<Name> (Block Party)", beside its maps), kept
     in the map store with the entry the way a game's picture is, so the next Block Party game uses
     them with no Publish or build. The defaults are the ones in "Overview".
   - **What they pick:** a round's format picks among the minigames checked for it: FFA rounds and
     Battles from FFA, duels from 1v1, 2v2 rounds from 2v2, 1v3 rounds from 1v3. A format with
     nothing checked falls back to what plays today (FFA minigames for duels). The sudden death's
     pool (Hot Floor, Sumo Duel and, proposed, Cactus Slap) plays as 1v1 for two tied players and
     FFA for more.
   - **Kind becomes kinds:** `Kind` (`minigame-rules.ts`) gains `1v1`, and a `MinigameDef` lists
     every format its code can play. The Panel grays out a box its code can't play.
   - **Any FFA minigame can play 1v1** with no change: two players on its first 2 spawns.
   - **Any FFA minigame can play 2v2 or 1v3** by a shared rule, for when the user checks one its
     design has no teams for: teammates wear team colors and can't hit or push each other, and the
     sides are judged from the places. 2v2: the side whose best player placed higher wins (level,
     then their second players; still level, a draw). 1v3: the solo wins by beating more of the
     others than beat them (1st or 2nd of 4; with 3 players 1st wins and 2nd is a draw).
   - **A team minigame plays FFA** only where its entry says how.
4. **Test arenas only in dev mode** (the user, 2026-11-26). Each minigame keeps its test arena in
   code: a plain platform (or a plain tile, piece 9) with the marks its `play` reads and only the
   shapes its rules can't play without (a ladder wall, a water channel). Never dressed up; the user
   builds the real arenas.
   - **In a real game** a minigame with no published arena map is never picked: the roulette, every
     format and the sudden death leave it out. A published map that can't be played is named in
     chat, and the minigame is left out rather than its test arena standing in. A round whose
     format has nothing left to play is played as FFA; with nothing at all, the round has no
     minigame and the board goes on.
   - **Built (2026-11-26):** every minigame's entry with its checklist and Game settings
     (`minigames/arenas.ts`), and the test arenas of those not built (`minigames/test-arenas.ts`),
     each checked against its own checklist (`test/arenas.test.ts`). The Tests menu's **Test
     arenas** lays any minigame's test arena where arenas go (a tiled one as many copies as fit),
     moves everyone onto it and shows its marks for a minute; Back to the board clears it.
   - **In dev mode,** a `DEV_TEST_ARENAS` switch in `.env` beside `DEV_TEST_GAMES` and
     `DEV_MIN_PLAYERS`, a minigame with no arena map plays its test arena instead, as every
     minigame does today (no arena map is published yet).
5. **Pot point** (pass 11): where a Battle's pot lands, the arena's middle without one. Every arena
   that plays FFA; a map can turn it off.
6. **Rules camera end** (pass 11): a second camera, and the rules camera pans slowly from the Start
   view to it while the tutorial is up. Every arena; a map can turn it off.
7. **Covered arena** (pass 11): a Game setting, 0 or 1, that cuts straight into the arena behind the
   stars with no camera coming down from above, for indoor arenas.
8. **Preview from an arena map** (pass 11): a Block Party preview straight into that minigame on that
   map, bots in the empty seats, `/minigame win` at hand, back in Edit when it ends.

### For the minigames named

9. **Tiled arenas** (the user, 2026-11-26): the arena map is one player's place (or one team's), and
   the game lays a copy for each, as Build Swap copies its arena (`docs/maps.md`, "Build Swap and
   Guess the Build"). The arena entry says whether a copy is per player or per side. The copies go
   side by side, east (+x) with no gap, the map's own first: inside the arena slot when they fit
   (a tile of at most 10 x 60 or 20 x 30 for four), otherwise far east of the board where arenas
   play on a board with no slot. Each copy's markup comes to the minigame as its own `Field`
   (`play.tiles`, in side order); the rules camera, spectator spawn and podium are the first
   copy's. Every copy is a ticking area while it plays (the server's 300-chunk room, Build Swap's
   limit). Montecarlo, Cook's Request, Paired Parkour, Carry Race.
10. **Lists in pairs and groups.** Trap Master's nth button of a kind works its nth trap, and Montecarlo's nth
    hallway start is its nth hallway's (counts keep their order already); the checklist needs a rule
    that two lists have the same count. Montecarlo also groups its doors by the hallway box each is
    inside.
11. **A look input on the tutorial panel.** Its inputs are move, jump, attack, use, sneak and sprint
    (`TUTORIAL_INPUTS`); Enderman Roulette, Simon Says, Hook the Mob and Cannon Duel need "look" too
    (the mouse, the right stick, a touch drag).
12. **Each minigame's JSON file** (the user, 2026-11-26): a minigame's lists and fixed values in a
    JSON file of its own, `games/blockparty/minigames/<id>.json`, like `items.json` and `dice.json`:
    Quiz Floor's questions, Kit Brawl's kits, Item Scramble's items, Cook's Request's dishes and
    recipes, Towers of Fortune's item pool, Mini Survival Games' loot, and the points tables (Mining
    Race's ores, Hook the Mob's mobs, Egg Drop's eggs). The build checks each file against its
    minigame's shape. The session that builds a minigame writes a short starting list for the user
    to fill.
13. **Hits: pushes and real damage.** Block Party's combat is `damage: "none"`, which cancels every
    hit and its knockback (core's `combat.ts`). A minigame says what a hit does to its players while
    it plays:
    - **Push:** a 0-damage hit, with vanilla's knockback and hit cooldown (Sumo's way). King of the
      Hill, Sumo Duel, Cactus Slap, Climb the Ladder, Hot TNT's passes, Capture the Wool, Spleef
      Duo's snowballs, and Tug of War if it falls back to the knock-off.
    - **Real:** vanilla damage, weapons, armor, potions, falls and magma all counting, and vanilla's
      hearts on the HUD. Core already catches a lethal hit before it kills (no death screen) and
      calls `down`; the minigame takes that player out. Kit Brawl, Towers of Fortune, Mini Survival
      Games, Leg Breaker, Defend the Core, Boss Fight, and Hot TNT's blasts.
    - Teammates never hit each other. Health is put back to full when the minigame ends.
14. **Extra knockback:** a push on top of a hit by script (`applyKnockback`), Sumo's measured
    numbers (a 1.5x push on top of a 0-damage hit is twice vanilla's). Every minigame with a
    Knockback setting.
15. **Place and break, and Survival mode.** Blocks and tools handed out with `setCanPlaceOn` and
    `setCanDestroy`, so an Adventure player places or breaks only what the minigame allows: Mining
    Race, Spleef Duo, Cook's Request. Towers of Fortune plays in Survival instead (anything placed
    or broken, spawn eggs work): the arena is placed fresh each time, the Arena box keeps players in,
    and what's on the ground is cleared with it.
16. **Moving entities of the game's own:** a model moved and turned by script, like the board's NPCs:
    Mob Freeze's mob, Enderman Roulette's Enderman, Button Mash's buttons, Egg Drop's eggs, Snowball
    Sniper's targets, Minecart Dodge's carts and logs, Count the Mobs' sheep, Hook the Mob's mobs,
    Cannon Duel's cannons and balls, Trap Master's TNT, Bomb Disposal's bombs, Hot TNT's lit TNT, Tug
    of War's rope, and what's cooking in Cook's Request's pots and skillets.
17. **Moving platforms that carry players:** Minecart Dodge's logs. A player doesn't move with an
    entity they stand on, so the game carries whoever stands on a log by the log's step each tick.
    Smooth carrying may jitter; the fallback moves logs a block at a time with their riders. Try
    both in a spike, headless and then in game, before the rest of Minecart Dodge.
18. **Riding and leads** (the players pack, built in the spike: `private_packs/players/`): `addRider`
    puts a player on another's head and they move together; `leashTo` ties a player to another, the
    lead pulling at 5 blocks. Carry Race, Paired Parkour.
19. **Words for one player:** `play.tell(who, text)`, a notice in one player's dialogue box, and a
    status line of their own. Carry Race's calls, Count the Mobs' count, Hot TNT's "you have
    it", Item Scramble's finds, Bomb Disposal's defusing.
20. **Cameras in a minigame:** a fixed view everyone looks through (Count the Mobs' Pen camera, Tug of War's side view), a
    camera preset that follows a player (Labyrinth's hunter, high over them, as the `follow_orbit`
    presets in Chameleon's private pack do), and short shots one after another (Button Mash's
    launches), with the runner's camera code (rules camera, podium camera).
21. **Bots on a course:** bots that follow a route with jumps and climbs, using the board's walk
    (`terrain.ts`, `walk-plan.ts`, `walk-follow.ts`) from checkpoint to checkpoint. Rising Lava,
    Paired Parkour, Carry Race, Trap Master, Minecart Dodge, Leg Breaker, Labyrinth.
22. **Playing as a mob:** the player's model swapped for a vanilla mob's (the players pack, pointing
    at vanilla's model by name as the board's NPCs do), name tag hidden. Boss Fight's Wither, Barnyard
    Bluff's cows, pigs, sheep and chickens, and (a look only) Labyrinth's hunter. The player's eye
    height and hitbox stay a player's (Chameleon found they can't change). One spike for both before
    either minigame.
23. **A boss bar:** vanilla shows one only for an entity with `minecraft:boss`, so a hidden entity of
    the game's own carries it, its health set by script to the Wither player's and its name the
    bar's title, close enough that everyone in the arena sees it. Boss Fight.

## Overview

"Plays as" is each minigame's default checks (piece 3); the user changes them on the Panel.

| Minigame | id | Plays as | About | Status | Pieces past 1 to 8 |
|---|---|---|---|---|---|
| Hot Floor | `hotfloor` | FFA, 1v1 | up to 12 rounds | Built (1 x 1 tiles to do) | 2 |
| Mob Freeze | `mobfreeze` | FFA, 1v1 | 30 s | Proposed | 16 |
| Simon Says | `simon` | FFA, 1v1 | 60 s | Proposed | 11 |
| Enderman Roulette | `enderman` | FFA, 1v1 | 60 s | Proposed | 11, 16 |
| Button Mash | `buttonmash` | FFA, 1v1 | 10 s and launches | Proposed | 16, 20 |
| Anvil Rain | `anvilrain` | FFA, 1v1 | 60 s | Proposed | |
| TNT Run | `tntrun` | FFA, 1v1 | 60 s | Proposed | 2 |
| Egg Drop | `eggdrop` | FFA, 1v1 | 30 s | Proposed | 16 |
| Hot TNT | `hottnt` | FFA | 60 s | Proposed | 13, 16, 19 |
| Hole in the Wall | `holeinwall` | FFA, 1v1 | 60 s | Proposed | 2 |
| Minecart Dodge | `minecarts` | FFA, 1v1 | 60 s | Proposed, spike first | 16, 17, 21 |
| Rising Lava | `risinglava` | FFA | 60 s | Proposed | 21 |
| Leg Breaker | `legbreaker` | FFA, 1v1 | 60 s | Proposed | 13, 21 |
| Montecarlo | `montecarlo` | FFA, 1v1 | 60 s | Proposed | 9, 10 |
| Climb the Ladder | `ladder` | FFA, 1v1 | 45 s | Proposed | 13, 14 |
| Item Scramble | `scramble` | FFA, 1v1 | 3 rounds | Proposed | 12, 19 |
| Snowball Sniper | `snowball` | FFA, 1v1 | 40 s | Proposed | 16 |
| Chicken Chase | `chickens` | FFA, 1v1 | 30 s | Proposed | |
| Mining Race | `mining` | FFA, 1v1 | 30 s | Proposed | 15 |
| Slither | `slither` | FFA, 1v1, 2v2 | 45 s | Proposed | |
| Hook the Mob | `hookmob` | FFA, 1v1, 2v2 | 45 s | Proposed | 11, 16 |
| Cook's Request | `cook` | FFA, 2v2 | 3 dishes | Proposed | 9, 12, 15, 16 |
| Quiz Floor | `quiz` | FFA, 1v1 | 8 questions | Proposed | 12 |
| Count the Mobs | `countmobs` | FFA, 1v1 | 3 rounds | Proposed | 16, 19, 20 |
| Kit Brawl | `kitbrawl` | FFA, 1v1, 2v2 | 30 s | Proposed | 2, 12, 13 |
| King of the Hill | `hill` | FFA, 1v1 | 40 s | Proposed | 2, 13, 14 |
| Sumo Duel | `sumoduel` | 1v1, FFA | 45 s | Proposed | 2, 13, 14 |
| Cactus Slap | `cactus` | FFA, 1v1 | 60 s | Proposed | 2, 13, 14 |
| Towers of Fortune | `towers` | FFA, 1v1 | 120 s | Proposed | 2, 12, 13, 15 |
| Mini Survival Games | `survival` | FFA, 2v2 | 120 s | Proposed | 12, 13 |
| Co-op Painters | `painters` | 2v2 | 30 s | Built | |
| Tug of War | `tugofwar` | 2v2 | 30 s | Proposed | 16, 20 |
| Capture the Wool | `wool` | 2v2 | 60 s | Proposed | 13 |
| Spleef Duo | `spleef` | 2v2, FFA, 1v1 | 60 s | Proposed | 2, 13, 14, 15 |
| Paired Parkour | `parkour` | 2v2 | 90 s | Proposed | 2, 9, 18, 21 |
| Carry Race | `carryrace` | 2v2 | 60 s | Proposed | 9, 18, 19, 21 |
| Cannon Duel | `cannons` | 2v2 | 60 s | Proposed | 11, 16 |
| Hunter (Hunter vs. Runners) | `hunter` | 1v3 | 45 s | Built | |
| Trap Master | `trapmaster` | 1v3 | 90 s | Proposed | 2, 10, 16, 21 |
| Defend the Core | `core` | 1v3 | 60 s | Proposed | 13 |
| Barnyard Bluff | `barnyard` | 1v3 | 75 s | Proposed, spike first | 22 |
| Labyrinth | `labyrinth` | 1v3 | 60 s | Proposed | 20, 21, 22 |
| Boss Fight | `bossfight` | 1v3 | 90 s | Proposed, spike first | 2, 13, 14, 22, 23 |
| Bomb Disposal | `bomb` | 1v3 | 75 s | Proposed | 16, 19 |

**How big each map should be.** An Arena box is at most 40 x 60 across, either way around, and 48
tall (Leg Breaker's 96); the editor's checklist flags a bigger one. The sizes below are what each
game needs, in blocks, across by long and then tall. Each is the size of the minigame's test
arena. A real map can be smaller if it still plays well, or put scenery around the play area up
to the limit. A tiled map is one copy: the game lays a copy for each player (or each team) side by
side, so the size given is a single copy's.

| Minigame | Across x long | Tall | What needs the room |
|---|---|---|---|
| Hot Floor | 24 x 24 | 12 | A floor of 1 x 1 tiles, at least 6 x 6 (18 x 18 plays well), raised over a drop |
| Mob Freeze | 20 x 50 | 10 | A long run from the spawns to the Warden, the Finish just before it |
| Simon Says | 30 x 16 | 10 | 4 stations in a row, and a Display everyone can see |
| Enderman Roulette | 20 x 20 | 10 | The players in a row facing the Enderman |
| Button Mash | 24 x 12 | 48 | 4 buttons in a row; the whole height open over the spawns for the launches |
| Anvil Rain | 20 x 20 | 20 | Anvils fall from the Floor box's top |
| TNT Run | 20 x 20 | 20 | 3 floors about 6 apart |
| Egg Drop | 20 x 20 | 20 | Eggs fall from the Drop box's top |
| Hot TNT | 16 x 16 | 8 | Small and walled, so the TNT is always close to someone |
| Hole in the Wall | 16 x 30 | 10 | The wall travels the long way toward the platform |
| Minecart Dodge | 30 x 40 | 8 | Rails and water lanes run across; the race runs the long way |
| Rising Lava | 20 x 20 | 44 | A climb of about 40 as the lava rises |
| Leg Breaker | 20 x 20 | 96 | A deep shaft with water at the bottom |
| Montecarlo (tiled) | 10 x 60 a player | 6 | 4 hallways of 3 doorways; 4 copies side by side make 40 x 60 |
| Climb the Ladder | 20 x 10 | 32 | A ladder wall about 28 tall |
| Item Scramble | 40 x 40 | 10 | Room for the chests to search |
| Snowball Sniper | 30 x 50 | 10 | Rows of targets down the long way |
| Chicken Chase | 20 x 20 | 8 | A fenced pen |
| Mining Race | 40 x 20 | 10 | A mine of about 6 x 6 x 6 for each player |
| Slither | 30 x 30 | 8 | An open flat floor for the trails |
| Hook the Mob | 30 x 30 | 8 | A pool in the middle, a pit for each player around it |
| Cook's Request (tiled) | 10 x 30 a player or team | 6 | One kitchen with its crops, animals and pantry; 4 copies make 40 x 30 |
| Quiz Floor | 28 x 24 | 10 | 4 answer pads of about 6 x 8 |
| Count the Mobs | 30 x 30 | 12 | A pen, the camera above one side looking down into it |
| Kit Brawl | 20 x 20 | 8 | A walled floor |
| King of the Hill | 24 x 24 | 8 | A hill of about 6 x 6 in the middle |
| Sumo Duel | 17 x 17 | 8 | A round ring over a drop |
| Cactus Slap | 20 x 20 | 8 | Cactus around the edge |
| Towers of Fortune | 40 x 40 | 24 | 4 towers about 20 tall, far apart |
| Mini Survival Games | 30 x 30 | 8 | Middle chests and outer chests |
| Co-op Painters | 24 x 24 | 6 | A 20 x 20 Floor |
| Tug of War | 40 x 20 | 10 | The rope the long way, water between the teams |
| Capture the Wool | 20 x 40 | 8 | A base at each end |
| Spleef Duo | 24 x 24 | 10 | A snow floor raised over a drop |
| Paired Parkour (tiled) | 20 x 60 a team | 8 | One course; 2 copies make 40 x 60 |
| Carry Race | 20 x 40 | 6 | One maze both teams share (not tiled) |
| Cannon Duel | 30 x 50 | 10 | A team and its cannon at each end |
| Hunter | 42 x 22 | 6 | A 40 x 20 field |
| Trap Master | 20 x 60 | 12 | A long gauntlet, the master's booth beside it |
| Defend the Core | 30 x 30 | 8 | The core in the middle, the sides apart |
| Barnyard Bluff | 30 x 30 | 8 | A fenced field for the herd, and the farmer's barn |
| Labyrinth | 36 x 56 | 8 | The Maze area, the game builds the 56 x 36 maze inside it |
| Boss Fight | 30 x 30 | 24 | An open walled floor, room above for the boss |
| Bomb Disposal | 30 x 30 | 8 | Bomb sites spread across the floor |

Each entry below lists the map's marks besides every map's own (above), its Game settings as
`key`, **label**, default and range, and its Checklist Features beyond the Podium camera, Pot point
and Rules camera end every map has. Spawns are the Spawn tool's, points the Game marker tool's,
regions the Region tool's; every one of them inside the Arena box. A 1v1 uses the first 2 spawns.

## Quick reflexes

### Hot Floor (built; to change: 1 x 1 tiles)

A color is called; after a countdown every tile of another color vanishes, and whoever isn't on the
color falls and is out. The tiles come back in new colors, the countdown shorter each round. Last
one standing wins; the rest place by when they fell (falling together is a tie).

- **Change (the user):** every tile one block (`hot-floor.ts` lays 3 x 3 tiles today, `TILE`). A
  player can stand on a corner of a block of the right color with most of them over another, so a
  fall is judged by where the player ends up (below the floor, or Kill Y with piece 2), not by the
  tile under their middle.
- **Marks:** 4 spawns on the floor; **Floor (tiles)**, a region whose lowest layer is the tiles, a
  block each (at least 6 x 6).
- **Game settings** (the numbers in `hot-floor.ts` today): `firstCount`, **First countdown**, 40
  tenths of a second (15 to 100); `lastCount`, **Shortest countdown**, 15 tenths (5 to 50);
  `countStep`, **Shorter each round by**, 3 tenths (0 to 20); `rounds`, **Most rounds**, 12 (3 to
  30); `colorCount`, **Colors**, 6 (2 to 6) (`colors` is map.json's own key).
- **Checklist Features:** Kill Y can be off.
- **Test arena:** today's, with 1 x 1 tiles.

### Mob Freeze

Red Light, Green Light. Everyone starts on a line facing a mob at the far end. While it looks away,
players creep toward it; it turns around after a warning stage (the status reads Go in green, Turning in yellow, Freeze in
red; the Warden's charging sound and heartbeat play at the warning and it turns slowly over it), and
anyone moving while it watches goes back to the start line and starts again (the user), at most once
per look. First over the Finish wins; when time runs
out, the rest place by how close they got.

- **Marks:** 4 spawns on the start line, facing the mob; **Warden** (point, 1, key `mob`): where it
  stands, facing the players; **Finish** (region, 1): a player over it has made it.
- **Game settings:** `playTime`, **Time limit**, 30 s (15 to 90); `awayMin` and `awayMax`, **Looks
  away for**, 10 to 40 tenths of a second (5 to 100); `watch`, **Watches for**, 25 tenths (10 to
  60); `warning`, **Warning before it turns**, 15 tenths (0 to 30); `grace`, **Reaction time**, 5
  tenths (0 to 10): moving this soon after it faces them doesn't count.
- **Spawns:** the Warden (the user), an entity of the game's own on vanilla's Warden model like the
  board's NPCs (the board has a hidden Warden already), turned by script.
- **Controls:** move, "Creep toward the mob while it looks away"; sprint, "Go faster".
- **Bots:** walk while it looks away, stop at the warning, now and then a moment late.
- **Notes:** moving is the movement input or a jump, read each tick while it watches, so pushing
  against a wall counts too.
- **Test arena:** a plain strip with the start line at one end and the mob at the other.

### Simon Says (with Do the Opposite)

Each player stands on a small fenced pad facing a station of 4 colored blocks. Commands come one at a
time, each with a short answer time. A command that starts with "Simon says" is to be done; one that
doesn't is a trap, and doing it costs a life. The actions: hit a color, jump, sneak, spin around
(270 degrees one way, at least 2.5 seconds), look up and look down; never the same twice in a row.
Presses in a command's first 4 ticks are ignored.

A wrong answer, or none to a command that wants one, costs a life; out at none. Lives show top right
as "Lives 3" in green, then 2 in yellow, then 1 in red. The answer time shortens as it goes. Last one
in wins; the rest place by when they went out.

- **Marks:** 4 spawns, each on its own pad; **Stations** (point, 4, in spawn order): the middle of
  each player's 2 x 2 of colors, facing them (the game lays the colors); **Display** (point, 1): a
  big 2 x 2 everyone sees, which lights the called color.
- **Game settings:** `hearts`, **Lives**, 3 (1 to 5); `firstWindow`, **First answer time**, 30
  tenths of a second (10 to 60); `lastWindow`, **Shortest answer time**, 12 tenths (5 to 30);
  `commands`, **Most commands**, 20 (5 to 40); `dontShare`, **Commands without Simon says**, 35% (0 to 70).
- **Checklist Features:** Display can be off.
- **Controls:** attack, "Hit the color it calls"; look, "Spin, look up or down" (piece 11). Jump and
  sneak are named in the commands themselves.
- **Bots:** follow a "Simon says" command about 85% of the time and fall for one without it about
  15%, by level.
- **Notes:** each command's words are texts in the dialogue tool. A hit on a color is read from a
  swing while looking at the color, a block hit or a use. Unlit, a color is its terracotta; lit, its
  concrete. A spin is a turn of 270 degrees one way, taking at least 2.5 seconds; looking up or down
  is past 60 degrees.
- **Test arena:** 4 pads in a row, each with its station.

### Enderman Roulette (replaces Don't Look)

An Enderman stands in front of everyone. Each round, everyone stares at it, and it grows restless:
shaking, then humming, then trembling. At a hidden moment it snaps, screaming with its jaw open:
anyone still looking at it is out. Looking away first is safe (it tells the player "You looked away: safe"), and the longer you stared, the more
you score: in each round the safe players score in the order they looked away, the last to look
away the most (as many points as players), the first 1. Once you look away, you're done for the
round. Players out place below everyone still in, by when they went out; those still in after the
last round place by points.

- **Marks:** 4 spawns facing the Enderman; **Enderman** (point, 1): where it stands, facing them.
- **Game settings:** `rounds`, **Rounds**, 5 (1 to 10); `snapMin` and `snapMax`, **Snaps after**, 30
  to 120 tenths of a second (10 to 300); `cone`, **Looking at it within**, 15 degrees (5 to 45).
- **Spawns:** the Enderman, an entity of the game's own on vanilla's Enderman model, with vanilla's
  angry face for the snap and a scream animation.
- **Controls:** look, "Stare, and look away before it snaps" (piece 11).
- **Bots:** look away at a random moment in the round's window, now and then too late.
- **Notes:** no clock shows. Its portal particles get the `variable.direction` they need (the console
  errors and the lag came from that), and there are fewer of them. Players are held where they stand and only turn. Looking at it is the angle between the
  player's view and the line to its head, with nothing solid between. A player not looking at it
  when a round starts counts as looking away first.
- **Test arena:** a plain platform with the Enderman at one end.

### Button Mash

Each player faces a big button of their own. On Go, hit it as many times as you can; its count rises
over it. When time's up, a cutscene goes through the players from last place to first (the user):
the camera on each in turn as they blast up into the sky on a firework trail, higher for more hits,
the winner last and highest. Then the podium. Most hits wins; equal counts tie.

- **Marks:** 4 spawns; **Buttons** (point, 4, in spawn order): each in reach in front of its player,
  facing them. Keep the sky over the spawns open.
- **Game settings:** `playTime`, **Time**, 10 s (5 to 30).
- **Spawns:** 4 buttons, a model of the game's own that presses in on a hit.
- **Controls:** attack, "Hit your button".
- **Bots:** a hit every 3 to 5 ticks.
- **Notes:** a vanilla button has a cooldown and a held use repeats by itself, so a hit counts on any
  left-click swing or a hit on the button, at most once a tick, only its own player's. Each hit plays a
  click and the player's own "Hits N" shows top right. Players are held in place while
  it plays. Each launch is about 2 seconds, shot from a camera 6 blocks out on the button side that rises
  with the player (piece 20); the sparkler particles get their color; the launch is a push straight up, and the player is put back before they land.
- **Test arena:** a plain platform, 4 buttons in a row.

### Anvil Rain

Anvils fall over the floor, each marked by a shadow a moment before it lands, faster as time goes.
The safe area shrinks: ring by ring from the edge, the floor fills with anvils. A falling anvil that
lands on you is out. Anvils never stay on the floor: a landed anvil is removed at once with a puff. Last one in wins; the rest place by when they went out.

- **Marks:** 4 spawns on the floor; **Floor** (region, 1): anvils drop from its top layer onto
  whatever is under them, and the rings close from its edge to its middle (build the floor inside
  it, with room above).
- **Game settings:** `startRate`, **Anvils a second at first**, 2 (1 to 10); `endRate`, **Anvils a
  second at the end**, 8 (1 to 20); `ringEvery`, **A ring closes every**, 4 s (1 to 20); `warning`,
  **Shadow before it lands**, 10 tenths of a second (3 to 30); `playTime`, **Time limit**, 60 s (20
  to 120).
- **Spawns:** anvils placed in the air (vanilla falling blocks), shadow particles.
- **Controls:** move, "Dodge the shadows"; sprint.
- **Bots:** step off a shadow after a reaction delay, and leave red floor.
- **Notes:** anvils hurt only: the game takes out whoever a falling anvil reaches (the falling block
  within a player's box). A closing ring's floor turns red concrete as its anvils land, and anyone
  standing on red gets an anvil dropped over them until they step off.
- **Test arena:** a plain platform with room above.

### TNT Run

Every TNT block a player steps on is lit and vanishes a moment after. Layers under it catch a fall;
below the last, a player is out. Last one in wins; the rest place by when they fell. The user builds
the floors themselves (TNT layers); the game only activates them, it lays nothing (2026-12-15).

- **Marks:** 4 spawns on the top layer; **Floor** (region, 1 to 6, one per layer or a whole stack):
  every block inside vanishes once stepped on; Kill Y.
- **Game settings:** `delay`, **Vanishes after**, 4 tenths of a second (1 to 20); `playTime`, **Time
  limit**, 90 s (30 to 180).
- **Controls:** move, "Keep moving"; jump, "Hop the gaps"; sprint.
- **Bots:** keep walking toward blocks nobody has stepped on.
- **Notes:** the blocks under all four corners of a player's feet go, so edges don't hold anyone up.
  Stepping on one plays a fuse hiss and smoke; it goes with a puff, never a real explosion.
- **Test arena:** 3 TNT layers, 6 blocks apart, each its own Floor region.

### Egg Drop

Eggs drift down over the drop area, slowly (the user), each with a shadow under it; catch them before
they land by walking into them. Brown eggs count 2 and blue eggs 3. An egg that lands breaks with a
splat. Most points wins.

- **Marks:** 4 spawns; **Drop** (region, 1): eggs start at its top and fall over its footprint (the
  floor goes inside it).
- **Game settings:** `playTime`, **Time**, 30 s (15 to 90); `eggRate`, **Eggs a second**, 2 (1 to
  8); `eggSpeed`, **Fall speed**, 3 blocks a second (1 to 10); `rareShare`, **Brown and blue
  eggs**, 15% (0 to 50).
- **Spawns:** eggs, an entity of the game's own on vanilla's egg look (each color), moved down by
  script at the fall speed. An egg item falls at vanilla's speed, which is why they aren't items.
- **Controls:** move, "Get under the eggs"; jump, "Catch the high ones"; sprint.
- **Bots:** run to the nearest egg's landing spot.
- **Notes:** a catch is an egg within a player's box, then it's gone with a pop.
- **Test arena:** a plain platform.

### Hot TNT (new; the user's Hot Potato)

One player holds a lit TNT, in hand and over their head, and passes it with a hit; no passing it
straight back. Its fuse is hidden (15 to 30 seconds), but it shows how close it is: flashing faster,
hissing louder, smoke. The holder runs a little faster, to catch someone. When the fuse runs out it
blows (the user): the holder is out, anyone within 2 blocks is out too, and anyone further away but
in the blast loses hearts, more the closer, and is thrown back. After a moment a new TNT goes to a
random player still in.

- **The end** (the user): when 2 are left, it's over: the one with more health wins, and equal health
  ties for first. A blast that leaves one wins it for them; players out in the same blast tie. A game
  that starts with 2 ends at the first blast. The rest place by when they went out.
- **Marks:** 4 spawns, in a walled arena.
- **Game settings:** `fuseMin` and `fuseMax`, **Fuse**, 15 to 30 s (5 to 90); `noPassBack`, **No
  passing back for**, 20 tenths of a second (0 to 50); `holderSpeed`, **Holder's speed**, 1 (0 to
  3), a Speed level; `killRadius`, **Out within**, 2 blocks (0 to 4); `blastRadius`, **Hurt
  within**, 5 blocks (2 to 10); `blastHearts`, **Most hearts lost**, 6 (1 to 10), just past the Out
  distance, fewer further away.
- **Gives:** the TNT, locked in the holder's hand, and a lit TNT model over their head (piece 16).
- **Controls:** attack, "Pass the TNT with a hit"; move; sprint.
- **Bots:** the holder chases the nearest player; the others keep away from the holder.
- **Notes:** a pass is a push-only hit; the blast's harm is real damage the game deals (piece 13), so
  vanilla's hearts show it. The blast has vanilla TNT's look and sound and breaks no blocks. "You
  have it" shows to the holder alone (piece 19). Everyone is healed when it ends.
- **Test arena:** a plain walled platform.

### Hole in the Wall (new)

Players stand on a platform over water. Walls come at them one after another, each with holes shaped
for a player, fewer holes than players. Get in a hole: the wall passes around you. A wall that
reaches a player outside a hole pushes them off the far edge into the water, out. Each wall comes
faster than the last by the same share. Last one in wins; the rest place by when they went out.

- **Marks:** 4 spawns on the platform; **Platform** (region, 1): where players stand, which the wall
  sweeps across; **Wall start** (region, 1): the wall's shape where it starts, a box one block thick
  across the platform's width at one end; the wall moves from there across the Platform to its far
  side; Kill Y.
- **Game settings:** `walls`, **Walls**, 10 (3 to 30); `firstSpeed`, **First wall speed**, 2 blocks
  a second (1 to 8); `lastSpeed`, **Last wall speed**, 12 (1 to 20); `holes`, **Holes**, 3 (1 to 6).
- **Spawns:** each wall as blocks, moved a layer at a time (the new layer placed, the old cleared),
  its holes cut at random: 1 wide and 2 tall at the floor, some raised a block to jump into.
- **Controls:** move, "Get in a hole"; jump, "Jump into the high ones".
- **Bots:** walk to the nearest free hole's line after a reaction delay.
- **Notes:** a wall moves up to a layer a tick, and a new wall stands still for 10 ticks first so its
  holes show. Blocks moved by script don't push players, so the game pushes anyone the wall's new
  layer would overlap who isn't inside a hole.
- **Test arena:** a plain platform over water, the wall start at one end.

## Races and courses

### Minecart Dodge (changed: a lane crossing in a mineshaft)

A lane-crossing race through a mineshaft (the user): get from the Start across the lanes to the
Finish.

- **Track lanes:** carts run along them, each lane its own speed and direction: minecarts, chest
  carts and furnace carts, and now and then a TNT cart that blows up when it reaches a player,
  sending everyone within a few blocks back. A cart that hits you sends you back to the start.
- **Water lanes:** logs of different lengths float along them; stand on a log and it carries you.
  Big dripleaves on the water (the map's own blocks; vanilla tips them a moment after you land) are
  stepping stones too. Falling in the water sends you back to the start.

First over the Finish wins; at time, the rest place by the furthest lane they reached, then by who
reached it first.

- **Marks:** 4 spawns at the start; **Finish** (region, 1); **Track lanes** (region, up to 10): each
  a straight box, carts running its long way in either direction (build the rails inside it);
  **Water lanes** (region, up to 8): logs float along its long way on the water's top.
  **Cart starts** and **Cart ends** (points, up to 10 each) and **Log starts** and **Log ends**
  (points, up to 8 each): the nth start pairs with the nth end; carts or logs appear at the start,
  run straight to the end in that direction and disappear there. A map with no start marks falls
  back to its lane boxes (alternating ways). Standing in the water counts only below its surface for
  3 ticks in a row (a hop over it never does).
- **Game settings:** `playTime`, **Time limit**, 60 s (30 to 120); `cartSpeed`, **Cart speed**, 5
  blocks a second (2 to 15), each lane a little faster or slower; `cartGap`, **A cart every**, 30
  tenths of a second (10 to 100); `tntShare`, **TNT carts**, 5% (0 to 30); `tntRadius`, **TNT
  blast**, 3 blocks (1 to 6); `logSpeed`, **Log speed**, 2 blocks a second (1 to 8); `logMin` and
  `logMax`, **Log length**, 2 to 5 blocks (1 to 10); `respawn`, **Back after**, 10 tenths of a
  second (0 to 40); `cartDelay`, **First cart after**, 0 (0 to 100 tenths); `cartStagger`, **Each
  cart lane later by**, 4 (0 to 50 tenths); `logDelay` and `logStagger`, the same for logs (0 and 10).
- **Checklist Features:** Track lanes' count, 0 to 10; Water lanes' count, 0 to 8.
- **Spawns:** carts, the game's own entity on vanilla's minecart, chest, furnace and TNT minecart
  models, moved by script (vanilla's rail physics can't be told where to go or how fast); logs, the
  game's own entities a player can stand on, carrying them (piece 17).
- **Controls:** move; jump, "Hop onto logs and leaves"; sprint.
- **Bots:** cross a lane only when no cart will reach them, waiting one step short or backing out
  otherwise; over water they jump bank to log (predicting where logs will be), log to log, and to the
  far bank (piece 21). A finisher watches without counting as out (`play.finish`).
- **Notes:** the TNT cart's blast is a look and a push, breaking no blocks. Spike piece 17 first: the
  logs are the risky part.
- **Test arena:** a plain strip with 3 track lanes and 2 water lanes.

### Rising Lava

Lava (or water, a map's choice) fills the Rise box from its bottom, a layer at a time, faster as it
goes. Players climb the map's platforms; whoever it reaches is out. Last one in wins; everyone still
in when it reaches the top ties first.

- **Marks:** 4 spawns low down; **Rise** (region, 1): the liquid fills it from bottom to top, and
  the climb goes inside it.
- **Game settings:** `water`, **Water instead of lava**, 0 (0 to 1); `startDelay`, **First rise
  after**, 5 s (0 to 30); `riseEvery`, **A layer every**, 20 tenths of a second at first (5 to 100);
  `riseEnd`, **A layer every, at the end**, 8 tenths (3 to 100).
- **Controls:** move; jump, "Climb"; sprint.
- **Bots:** climb along a route the game finds from the platforms (piece 21); they're weak here.
- **Notes:** a player is out once the liquid's top passes their feet, so swimming up in water saves
  nobody. With no damage, lava doesn't hurt, though it may still set players alight to look at.
- **Test arena:** a plain tower of steps.

### Leg Breaker (new)

Everyone jumps down a shaft through layers of platforms with holes in them; first to the bottom wins.
Each layer mixes five blocks, each landing its own way (vanilla's own): **slime** bounces you back up,
**cobweb** catches you and slows you, **hay bale** takes most of a fall's damage, **concrete** takes
none of it, and **magma** burns while you stand on it. Falls hurt for real in this one (piece 13); a
hard landing (3 hearts or more) also breaks a leg: Slowness for 3 seconds. A player with no hearts
left goes back to the top, healed. At time, the rest place by how deep they got.

- **Marks:** 4 spawns at the top; **Bottom** (region, 1): reaching it is the finish (water there
  makes a soft landing); **Layers** (region, 1): the game lays random layers in it each time, evenly
  spaced, each a noise mix of the five blocks with holes.
- **Game settings:** `playTime`, **Time limit**, 60 s (30 to 120); `layers`, **Layers**, 8 (3 to
  15); `holes`, **Holes**, 25% (10 to 60); `slime`, `cobweb`, `hay`, `concrete` and `magma`, **Slime,
  Cobweb, Hay, Concrete, Magma**, 15, 10, 20, 40 and 15 (0 to 100 each), how much of each the layers
  get; `respawn`, **Back to the top after**, 2 s (0 to 10).
- **Checklist Features:** Layers can be off: the map's own layers, built by the user, stay as they
  are (the user: built or random).
- **Controls:** move, "Find the holes"; jump; sneak, "Stand on magma without burning" (vanilla's).
- **Bots:** walk to the nearest hole over the next layer's softest block and drop.
- **Arena box:** 96 tall, for Leg Breaker alone (the user, 2026-11-26): its arena entry sets its
  own height in place of every other arena's 48.
- **Test arena:** a plain shaft, the game's random layers in it.

### Montecarlo (new, tiled)

A run of hallways, each ending in a wall of doors: one or two lead on to the next hallway, and the
rest drop you back to the start of the hallway you're in. Through the last hallway's right door is
the Finish. Fastest through wins; at time, the rest place by hallways passed, then by who got there
first.

- **Tiled** (piece 9): each player plays their own copy, so nobody can follow anyone through the
  right door; each copy gets its own right doors at random, so watching through a window teaches
  nothing.
- **Marks** (one player's copy): 1 spawn at the start; **Hallways** (region, 3 to 8, in order): each
  hallway's box; **Hallway starts** (point, as many as Hallways, in the same order: where a wrong door
  puts you back; piece 10); **Doors** (region, 2 to 6 inside each hallway box): each the space just
  behind a door; **Finish** (region, 1).
- **Game settings:** `playTime`, **Time limit**, 60 s (30 to 120); `rightDoors`, **Right doors per
  hallway**, 1 (1 to 2); `backAfter`, **Back after a wrong door**, 10 tenths of a second (0 to 40).
- **Controls:** use, "Open a door"; move, "Go through".
- **Bots:** open doors and go through right ones, trying a door they haven't tried in this hallway, a
  few seconds each.
- **Notes:** every doorway gets a real oak door (on build and at the start). A right door stays open
  and moves you to the next hallway's start (or the Finish). A wrong door, opened or walked into,
  freezes the player, a creeper or skeleton stand-in appears behind it and "kills" them (a blast or
  bow sound, a shove, a red fade), the door shuts and they go back to this hallway's start. The
  player's own "Hallway N of M" shows top right. Nothing behind a door needs building.
- **Test arena:** a plain tile, 4 hallways of 3 doors.

### Climb the Ladder (new)

A tall wall of ladders. Everyone climbs; hit the others to knock them off. A fall lands you at the
bottom to climb again (no fall damage). First to the top wins; at time, the rest place by how high
they got.

- **Marks:** 4 spawns at the bottom; **Top** (region, 1): reaching it wins. The ladders are the
  map's.
- **Game settings:** `playTime`, **Time limit**, 45 s (20 to 120); `knockback`, **Knockback**, 20
  tenths of vanilla's (10 to 40).
- **Controls:** move and jump, "Climb"; attack, "Knock them off".
- **Bots:** climb their own column and hit anyone in reach.
- **Notes:** a hit pushes out from the wall (pieces 13 and 14) so the climber lets go. Try how a
  ladder holds a pushed player in game early.
- **Test arena:** a plain wall with 4 ladder columns.

## Points and collecting

### Item Scramble (changed: search the chests)

Each player starts in a ring of 8 chests of their own (the user). An item is called as a title ("Find
it in your chests" under it), and everyone searches their chests, full of random items (each a full
stack, its max stack size), for it: having it in your inventory is a find. Finds score by order, 3 for the first, then 2 and 1. A new item each round, the
chests refilled. Most points after the rounds wins.

- **Marks:** 4 spawns, each with room around it for its ring.
- **Game settings:** `rounds`, **Rounds**, 3 (1 to 6); `roundTime`, **Round time**, 30 s (10 to
  60); `ring`, **Chests this far out**, 3 blocks (2 to 6); `perChest`, **Items in a chest**, 12 (4 to
  27).
- **Spawns:** 8 chests around each spawn, facing it. Every player's chests hold the same items,
  shuffled among the chests and slots; the called item is in exactly one of them.
- **Its file** (`scramble.json`, piece 12): the items it calls and the ones that fill the chests.
- **Controls:** use, "Open a chest"; move.
- **Bots:** open a chest every 2 to 3 seconds, finding the item when they open its chest.
- **Notes:** players are kept within their own ring (put back as Build Swap does past its padding).
  Each round everyone, bots too, goes back to their start spot with an emptied inventory and the
  chests are refilled. No dialogue box, status or chat: a find tells that player "Found it!" (piece
  19).
- **Test arena:** a plain platform, 4 spawns far apart.

### Snowball Sniper

Targets slide back and forth across the arena; everyone throws snowballs (as many as they like) from
their stand. A hit scores the target's points, more for the far ones, and the target vanishes in a
puff and comes back 30 ticks later. Most points wins.

- **Marks:** 4 spawns, the stands, facing the targets; **Target lanes** (region, 4): a target slides
  along each box's long side, at its middle.
- **Game settings:** `playTime`, **Time**, 40 s (20 to 90); `targetSpeed`, **Target speed**, 4
  blocks a second (1 to 15).
- **Checklist Features:** Target lanes' count, 2 to 8.
- **Spawns:** a target per lane by distance: the nearest a medium magma cube, the middle lanes
  blazes, the farthest a small magma cube (the game's stand-ins on vanilla models, as Peaceful removes
  vanilla's mobs; points per lane unchanged), snowballs kept topped up.
- **Controls:** use, "Throw a snowball"; move.
- **Bots:** throw where a target will be every second or so, hitting about half the time.
- **Notes:** a hit is `projectileHitEntity` on a target; a lane's points are 1 for every 10 blocks
  from the stands. Snowballs do nothing to players.
- **Test arena:** a plain platform, the stands at one end.

### Chicken Chase

Chickens run loose in the pen. Hit one to catch it: it vanishes in a puff for a point, and another
comes. Vanilla's cold chickens count 2. Most points wins.

- **Marks:** 4 spawns; **Pen** (region, 1): chickens spawn inside it (build its walls).
- **Game settings:** `playTime`, **Time**, 30 s (15 to 90); `chickens`, **Chickens at once**, 8 (2
  to 20).
- **Spawns:** vanilla chickens, whose running about is the point here; one out of the pen is put
  back.
- **Controls:** move; attack, "Catch a chicken"; sprint.
- **Bots:** chase the nearest chicken.
- **Test arena:** a plain walled pen.

### Mining Race

Each player has a cube of stone, filled with ores by the game. Break ores for points (coal and copper
1, iron, redstone and lapis 2, gold 3, diamond 5, emerald 8). Most points wins.

- **Marks:** 4 spawns; **Mines** (region, 4, in spawn order): each player's cube, which the game fills.
- **Game settings:** `playTime`, **Time**, 30 s (15 to 90); `oreShare`, **Ores**, 15% of the blocks
  (5 to 50).
- **Checklist Features:** Mines' count, 1 or 4: with one, everyone digs the same cube.
- **Gives:** a pickaxe that breaks only stone and the ores (piece 15), quick enough to dig fast.
  Nothing drops.
- **Controls:** attack, "Mine"; move.
- **Bots:** break the nearest ore every second or two.
- **Test arena:** a plain platform with 4 cubes.

### Slither (new)

Everyone starts on a small patch of their own color and grows it by walking: the floor block under
you takes your color when it's unpainted and next to (side by side, not corner to corner) a block
already yours. Nobody paints over anyone else. Walk anywhere, but grow only from your own edge, so
cut the others off. Most blocks at time wins.

- **Marks:** 4 spawns on the floor; **Floor** (region, 1): its lowest layer is what gets painted,
  flat, in any one block.
- **Game settings:** `playTime`, **Time**, 45 s (20 to 120); `startPatch`, **Starting patch**, 2
  blocks across (1 to 4).
- **Plays as 2v2:** each team one color, growing from any of its blocks.
- **Controls:** move, "Grow your color from its edge"; sprint.
- **Bots:** step onto an unpainted block next to their own color, scored by the open floor it leads
  to; Medium also counts floor it reaches first, Hard weighs that heavily to cut others off; Easy
  often just picks a way. Own color's count shows top right.
- **Notes:** shares Co-op Painters' floor painting (`painters.ts`). Colors: each player's concrete
  (red, blue, green, yellow); Red and Blue in a 2v2. It ends early when nobody can grow.
- **Test arena:** a plain platform.

### Hook the Mob (new)

Mobs wander a pen in the middle; each player stands at the edge of their own pit. Cast your fishing
rod, hook a mob, and reel it in: a reel pulls it toward you, over your head, landing 3 blocks behind you (stand with your pit at
your back). Land it in your pit to score (chickens 1, pigs 2, sheep 2, cows 3). Creepers are bad: one in a pit blows, and that pit's
player loses 3. Aim one at someone else's pit. Most points wins.

- **Marks:** 4 spawns, each at its pit; **Pits** (region, 4, in spawn order); **Pool** (region, 1):
  where the mobs wander.
- **Game settings:** `playTime`, **Time**, 45 s (20 to 120); `mobs`, **Mobs at once**, 10 (4 to 30);
  `creeperShare`, **Creepers**, 15% (0 to 50); `reach`, **Reels in from up to**, 12 blocks (6 to 30).
- **Plays as 2v2:** each team's two pits count for the team.
- **Spawns:** the mobs, entities of the game's own on vanilla's models, walked about the pool by
  script and thrown on an arc by script.
- **Gives:** a fishing rod.
- **Controls:** use, "Cast, then reel in"; look, "Aim at your pit" (piece 11).
- **Bots:** cast at the nearest good mob and reel it in; now and then a creeper into the leading
  other side's pit. Each side sees its own "Points N".
- **Notes:** a hook landing on a mob hooks it (`projectileHitEntity` with the fishing hook); the
  second use reels it in, toward the reeler and over their head, as far as the reach. The creeper is
  the game's own (`blockparty:creeper`) and swells as it flies. One that lands outside every pit walks back to the pool.
- **Test arena:** a plain platform, a pen in the middle and 4 pits around it.

### Cook's Request (new, tiled)

A kitchen with a few interactables that give the ingredients (the user: no farm). A villager asks
for a dish, and everyone races to make it: take what the crops, animals and pantry chests give,
prepare and cook it with the kitchen's blocks, then hand the dish to the villager. Each request
scores by order of delivery (3, 2, 1), then the kitchen resets for the next. Most points after the
requests wins.

- **Tiled** (piece 9): each player (each team in 2v2) has a kitchen of their own, so nobody takes
  anyone's wheat; in a 2v2 the two cook together.
- **The interactables** (the user):
  - **Crops** (the map's own, any of them in the tile): breaking one gives its crop, and the crop
    isn't destroyed: it goes back to its first stage (seeds) and grows back in a few seconds. The
    break itself is canceled (`playerBreakBlock`'s before event) and the stage set by script.
  - **Animals** at the Animal spots: hitting one "kills" it, giving its meat (raw beef, porkchop,
    chicken, mutton, rabbit); a use with a bucket milks a cow, and a chicken gives an egg on a use.
    A killed animal comes back at its spot a few seconds later. They're the game's own (Block
    Party's hits hurt no mob), on vanilla's models.
  - **Pantry** chests for the rest.
  - The custom blocks' own right-click changes are canceled in the kitchens: the game does its action
    instead.
- **The dishes** (the user): the custom blocks pack's kitchen foods (`packs/blocks`, Minecade:
  Kitchen): Apple Pie, Chocolate Pie, Gleaming Salad, Honey Glazed Ham, Pumpkin Pie, Rice Roll
  Medley, Roast Chicken, Shepherd's Pie, Stuffed Pumpkin and Sweet Berry Cheesecake
  (`minecade:apple_pie`, `minecade:honey_glazed_ham_block` and the rest), and vanilla's cake and
  rabbit stew. A dish is handed over as its item, with a use on the villager.
- **The kitchen** (the user: it works), the pack's blocks run by the game's script:
  - **Stove:** the heat; a cooking pot or skillet cooks only on top of one.
  - **Cooking pot:** an invisible container entity (`blockparty:pot_storage`, opened by using it). It
    cooks when its items match a recipe in any order and it is on a stove: smoke and flame while it
    cooks, a sound and sparkles when done, and a use takes the dish out (with a bowl, for the
    stews). A mix that makes nothing is tipped out with a hit.
  - **Name tags:** every station (pot, skillet, cutting board, sink, trash bin) has a floating name tag
    showing what's in it.
  - **Skillet:** a use with something raw puts it in; on a stove it's cooked in 3 seconds (meat and
    fish, potato to baked potato, kelp to dried kelp), and a use takes it out.
  - **Cutting board:** use it holding a carrot, apple, pumpkin or melon slice to put it on, hit or use
    3 times, and the chopped item (the same item renamed "Chopped ...", which a recipe can ask for)
    goes to your inventory.
  - **Sink:** a use with an empty bucket or bottle fills it with water.
  - **Trash bin:** a use deletes the held stack.
  - Crafting tables and furnaces are vanilla's (cake and rabbit stew are crafted).
- **Marks** (one kitchen): 2 spawns (a 2v2 team's two; FFA uses the first); **Villager** (point):
  where the customer stands; **Pantry** (point, 2, 1 to 6): the game places a chest at each and fills
  it each request with what the crops and animals don't give (fish, honey bottles, mushrooms, cocoa
  beans, kelp, sugar, bowls, buckets, glistering melon slices) and a few decoys; **Animal spots**
  (point, 2, 0 to 6): where the game keeps the animals the dish needs. The crops and the kitchen are
  the map's own blocks: at least a stove with a cooking pot and a skillet on it, a cutting board, a
  sink, a trash bin and a crafting table (`problem` names a map missing one).
- **Game settings:** `requests`, **Requests**, 3 (1 to 5); `requestTime`, **Time per request**, 90 s
  (30 to 240); `cookTime`, **The pot cooks for**, 5 s (1 to 20); `regrow`, **Crops and animals back
  after**, 5 s (1 to 30).
- **Its file** (`cook.json`, piece 12): the dishes, their recipes, what the skillet cooks and the
  cutting board chops, and what the pantry holds.
- **Gives:** the Recipes book (a signed book in hotbar slot 8), a bucket and bowls. No hoe: crops are
  harvested by hand and go back to seeds.
- **Controls:** use, "Harvest, cook and hand it over"; attack, "Break crops, chop on the board";
  move.
- **Bots:** deliver after a time drawn around a good player's, now and then late.
- **Notes:** the kitchen resets by placing its copy again. The villager is the board's Villager NPC
  model; the recipe is always on the status line and the villager's name tag, and coming within 2.5
  blocks of your villager with the dish serves it. Animals are held still (Slowness 255, teleported
  back if pushed). Eating and drinking are blocked. If a use on a custom
  block doesn't reach the script in Adventure, Cook's Request plays in Survival like Towers of
  Fortune (piece 15).
- **Test arena:** a plain tile with a row each of wheat, carrots, potatoes and beetroot (watered
  farmland), two animal spots, the kitchen's blocks and a crafting table; 4 copies side by side.

The starting recipes (proposed, the user's to change in `cook.json`). Milk is a milk bucket, whose
bucket comes back; sugar comes from the pantry, bread is crafted from the crops' wheat.

| Dish | Made in | From |
|---|---|---|
| Cake | Crafting table (vanilla's) | 3 milk, 2 sugar, an egg, 3 wheat |
| Rabbit Stew | Crafting table (vanilla's) | cooked rabbit, a carrot, a baked potato, a mushroom, a bowl |
| Pumpkin Pie | Cooking pot | chopped pumpkin, sugar, an egg, wheat |
| Apple Pie | Cooking pot | 2 chopped apples, sugar, wheat, milk |
| Chocolate Pie | Cooking pot | 2 cocoa beans, sugar, wheat, milk |
| Sweet Berry Cheesecake | Cooking pot | 3 sweet berries, sugar, wheat, milk |
| Gleaming Salad | Cooking pot | a glistering melon slice, chopped melon, a chopped carrot, a bowl |
| Honey Glazed Ham | Cooking pot | 2 cooked porkchops, a honey bottle, sweet berries |
| Roast Chicken | Cooking pot | cooked chicken, a chopped carrot, a baked potato, bread |
| Shepherd's Pie | Cooking pot | cooked mutton, a baked potato, a chopped carrot, a water bucket |
| Stuffed Pumpkin | Cooking pot | a pumpkin, a mushroom, a baked potato, sweet berries, a chopped carrot |
| Rice Roll Medley | Cooking pot | cooked salmon, 2 dried kelp, a chopped carrot, a water bottle |

## Brains

### Quiz Floor (changed: 4 answers, quiz show style)

A question shows in the dialogue box with 4 answers, each over one of 4 colored pads. Stand on your
answer; jump on it to lock it in. When time's up, every right answer scores, more for a faster lock
(10 points, and up to 10 more for speed); an answer never locked counts for the pad you're on, with
no speed points. The right pad lights up. Most points after the questions wins.

- **Marks:** 4 spawns; **Answer pads** (region, 4, in order): each floor lit in its own color (red,
  blue, yellow, green) with its answer floating over it.
- **Game settings:** `answerTime`, **Answer time**, 10 s (5 to 30); `questions`, **Questions**, 8 (3
  to 20).
- **Its file** (`quiz.json`, piece 12): the user's questions, each with 4 answers and the right one.
- **Controls:** move, "Stand on your answer"; jump, "Lock it in".
- **Bots:** right about 60% of the time, locking in after 2 to 6 seconds.
- **Notes:** the answers also show in the dialogue box beside their colors.
- **Test arena:** a plain platform, 4 pads.

### Count the Mobs (changed: count the sheep)

Everyone looks through one fixed camera at a pen. One round: a fixed flock (the pen's most plus 8, up
to 40) waits outside the gates and is reused, in grays (white, light gray, gray, black). Something
comes in or goes out every 0.5 to 1.4 seconds, 1 to 4 sheep filing through a gate, walking from gate
to doorway to spot. The round names a color ("Count the black sheep!") or all sheep. Count with jump:
each press adds one, and sneak takes one off. Nothing new starts in the last 4.5 seconds. At the end
the sheep stop, "There were N." shows and each player's own count; the closest scores most (3, 2, 1;
spot on, 1 more).

- **Marks:** 4 spawns, out of sight (the players' bodies wait there); **Pen** (region, 1); **Pen
  camera** (point, 1): where the camera goes, placed with Take my facing; **Gates** (point, 2): the
  left and right ways in and out.
- **Game settings:** `roundTime`, **Time**, 30 s (10 to 90); `mostSheep`, **Most sheep in the pen**,
  16 (4 to 30).
- **Spawns:** sheep, entities of the game's own on vanilla's sheep model in the four grays, walked by
  script (Slowness stops vanilla wandering); counts follow real crossings.
- **Controls:** jump, "Count one"; sneak, "Take one off".
- **Bots:** their count lands within 2 of the right one.
- **Notes:** each player sees their own "Count N" top right, nobody else's (piece 19). The camera is
  piece 20.
- **Test arena:** a plain fenced pen with a gate on each side.

## Fights and knock-offs

### Kit Brawl (changed: one kit for everyone)

Everyone gets the same kit, picked at random from the kit file each time (the user: no coins, no
reroll), and fights. Real damage (piece 13): out at no hearts. Last one in wins; at time, the rest
place by hearts left, then by when they went out.

- **Marks:** 4 spawns facing the middle; Kill Y (a fall is out).
- **Game settings:** `playTime`, **Time**, 30 s (10 to 90).
- **Checklist Features:** Kill Y can be off (an arena walled in).
- **Gives:** the kit.
- **Its file** (`kitbrawl.json`, piece 12): each kit's items and armor, and its weight.
- **Plays as 2v2:** teammates can't hurt each other; team colors on the name and the leather armor,
  when the kit has none of its own.
- **Controls:** attack, "Hit"; move; use, when the kit has a bow or food.
- **Bots:** walk at the nearest player and hit about twice a second, only within 2.2 blocks across
  and 1.6 up or down with nothing solid between (`inReach`); a bot's hit hurts a player through
  applyDamage (retried plainly if the entity-attack form isn't taken) and flashes red when hit.
- **Test arena:** a plain walled platform.

### King of the Hill

Hold the Hill: every second you're on it alone scores a point, and a shared second scores nobody.
Hits knock others off. A fall puts you back at your spawn a moment later. Most points at time wins.

- **Marks:** 4 spawns around the hill, facing it; **Hill** (region, 1): standing over it counts;
  Kill Y.
- **Game settings:** `playTime`, **Time**, 40 s (20 to 120); `knockback`, **Knockback**, 20 tenths
  of vanilla's (10 to 40); `respawn`, **Back after a fall**, 2 s (0 to 10).
- **Checklist Features:** Kill Y can be off (a hill with no drop).
- **Controls:** move; attack, "Knock them off"; jump.
- **Bots:** climb the hill with a hop, hold the middle and hit anyone in reach (2.2 blocks, not
  above or below). A push never lifts a bot already in the air (hits chained it into the sky).
- **Notes:** each player sees their own "Points N"; whoever stands on the hill sees "Scoring" or
  "Shared: nobody scores".
- **Test arena:** a plain platform with a middle raised 1 block.

### Sumo Duel

Knock everyone else off the platform. Hits push twice vanilla's (Sumo's measured numbers). Last one
on wins; the rest place by when they fell. In the sudden death's pool.

- **Marks:** 4 spawns around the platform, facing in; Kill Y.
- **Game settings:** `playTime`, **Time limit**, 45 s (20 to 120); `knockback`, **Knockback**, 20
  tenths of vanilla's (10 to 40).
- **Controls:** move; attack, "Push"; jump.
- **Bots:** walk at the nearest player and hit, backing off the edge.
- **Notes:** Block Party's own minigame on its own arena map; it can share code with Sumo through
  core, never Sumo's maps.
- **Test arena:** a plain round platform over the void.

### Cactus Slap (new)

A platform ringed by cactus. Everyone holds a slap stick whose hit sends a player flying. Touch a
cactus and you're out. Last one in wins; the rest place by when they went out; at time, everyone
still in ties first. Proposed for the sudden death's pool.

- **Marks:** 4 spawns facing the middle; Kill Y (a fall off is out too, on a map with a drop). The
  cactus is the map's own, anywhere in the arena.
- **Game settings:** `playTime`, **Time limit**, 60 s (20 to 120); `knockback`, **Knockback**, 40
  tenths of vanilla's (10 to 80).
- **Checklist Features:** Kill Y can be off.
- **Gives:** the slap stick (a stick with the enchanted glint).
- **Controls:** attack, "Slap"; move; jump.
- **Bots:** walk at the nearest player and slap, keeping away from the cactus.
- **Notes:** touching is a cactus block within a hair of the player's box, checked each tick (with
  damage off, vanilla's cactus hurts nobody).
- **Test arena:** a plain platform ringed by cactus: sandstone at y 0, sand at y 1, cactus at y 2,
  spawns at y 2.

### Towers of Fortune (new)

Everyone starts on top of a one-block pillar, far apart. Every few seconds everyone gets a random
vanilla item: building blocks, tools, weapons, armor, food, potions, ender pearls, spawn eggs. Build,
bridge and fight; real damage (piece 13), and a fall is out. Last one standing wins; at time, the
rest place by hearts left.

- **Marks:** 4 spawns, each on top of its pillar (the map's pillars); Kill Y.
- **Game settings:** `playTime`, **Time limit**, 120 s (60 to 300); `itemEvery`, **An item every**,
  5 s (2 to 20).
- **Its file** (`towers.json`, piece 12): the item pool, each with its weight.
- **Controls:** use, "Place, eat, throw"; attack, "Fight, break"; move.
- **Bots:** bridge toward the nearest player with the blocks they get and hit in reach; weak here.
- **Notes:** plays in Survival (piece 15), so everything places and breaks and spawn eggs work; mobs
  from spawn eggs end with the minigame.
- **Test arena:** 4 plain pillars over the void.

### Mini Survival Games (new)

Everyone starts on a pedestal around a stash of chests in the middle, more chests around the arena.
On Go, grab gear and fight; real damage (piece 13). Nobody can hurt anyone for the first moments.
After a while the border closes in toward the middle, and outside it hurts. Last one standing wins;
at time, the rest place by hearts left.

- **Marks:** 4 spawns, the pedestals, facing the middle; **Chests** (point, typed Middle, 2, and
  Outer, 4): the game places a chest at each and fills it, the Middle ones with better loot.
- **Game settings:** `playTime`, **Time limit**, 120 s (60 to 300); `grace`, **No fighting for**, 10
  s (0 to 30); `borderStart`, **Border closes after**, 60 s (0 to 240); `borderEnd`, **Border ends
  at**, 8 blocks across (4 to 30).
- **Its file** (`survival.json`, piece 12): the Middle and Outer loot.
- **Plays as 2v2:** teammates can't hurt each other.
- **Controls:** use, "Open chests"; attack, "Fight"; move.
- **Bots:** go to the nearest chest, take what's best, then fight the nearest player.
- **Notes:** the border is a ring of particles; outside it costs a heart a second.
- **Test arena:** a plain platform with chests in the middle and around.

## 2v2

Every 2v2 map has Red and Blue team spawns, 2 each (a tiled one: 2 on its one copy).

### Co-op Painters (built)

Every block of the floor a player walks over takes their team's color; the team with more floor at
time wins.

- **Marks:** **Floor** (region): its lowest layer is what gets painted, flat, in any one block.
- **Game settings:** `playTime`, **Time**, 30 s (15 to 120), the number in `painters.ts` today.

### Tug of War (changed: a real tug)

Both teams hold one rope stretched over a pool of water, Red at one end and Blue at the other, and
everyone watches through one camera from the side (the user). Press jump as fast as you can: every
press is a tug toward your end. Tugs pressed together pull harder: when both teammates press within a
moment of each other, both tugs count extra (the user). The flag in the rope's middle moves toward the
team pulling harder; pull it far enough your way and the other team is dragged into the water. At
time, the team the flag is nearer wins; dead center is a draw.

- **Marks:** Red and Blue team spawns (2 each; the game lines them up on the rope); **Rope** (region,
  1): the rope lies along its long way, the flag at its middle, and the end nearer Red's spawns is
  Red's; **Tug camera** (point, 1): the camera everyone watches through, placed with Take my facing.
  The water under the middle is the map's.
- **Game settings:** `playTime`, **Time**, 30 s (15 to 90); `pullToWin`, **Pull to win**, 5 blocks
  (2 to 15); `tugPull`, **A tug pulls**, 10 hundredths of a block (2 to 50); `together`, **Together
  within**, 2 tenths of a second (1 to 5); `togetherBoost`, **Together pulls**, 150% (100 to 300).
- **Checklist Features:** Tug camera can be off: the game frames the rope from its side.
- **Spawns:** the rope, a model of the game's own with a flag at its middle, moved by script (piece
  16); the players are held on it and moved with it.
- **Controls:** jump, "Tug: press as fast as you can, together with your teammate".
- **Bots:** press 6 to 9 times a second, in time with their teammate about half the time.
- **Notes:** a tug is a jump press (`playerButtonInput`, Jump, Pressed); the jump itself is turned
  off while they hold the rope (the board's `hold`), so nobody hops. Each tug plays a pull animation.
  The flag moves by both teams' pulls each tick, smoothed so it slides. If the rope can't be made to
  work, the draft's knock-off stands in: the teams knock each other off a long platform (push hits,
  piece 13, with a Knockback setting, piece 14).
- **Test arena:** a plain platform with a pool of water in the middle.

### Capture the Wool

Each team's wool stands at its base. Walk into the other team's wool to take it and bring it to your
own base. Hits are real between the teams all game (script hearts for bots). Going down, a fall
included, drops the wool (it returns to its base) and sends you to your spawn, held there for "Back
after a tag" (no hurting or being hurt), then back healed. First capture wins; at time, a draw. Each
player sees their own team's "Captures N of M" when more than one is needed.

- **Marks:** **Wool** (point, per team): where the team's wool stands; **Base** (region, per team): a
  carrier over their own base captures.
- **Game settings:** `playTime`, **Time**, 60 s (30 to 120); `captures`, **Captures to win**, 1 (1 to
  3); `respawn`, **Back after a tag**, 2 s (0 to 10).
- **Gives:** everyone a stone sword and team leather armor (the armor pack's dyed pieces, `common.ts`
  `teamLeather`); the carrier keeps the sword and gets the wool in hotbar slot 1, and a green sparkle
  trail shows the carrier.
- **Controls:** move; attack, "Fight and tag the carrier"; sprint.
- **Bots:** a raider goes for the wool, runs it home and fights back when hit; a guard patrols 2 to 4
  blocks round its own wool, goes after anyone within 9 blocks of it, and chases its wool's carrier
  anywhere.
- **Test arena:** a plain platform, a base at each end.

### Spleef Duo (changed: snowballs)

Everyone gets a shovel that breaks the snow floor in one hit, and every block you break gives you a
snowball to throw (the user). A snowball that hits a player knocks them back. Dig under the other
team, or knock them into a hole; a fall is out. The last team with someone standing wins.

- **Marks:** **Floor** (region, 1): the game lays snow across its lowest layer; Kill Y.
- **Game settings:** `playTime`, **Time**, 60 s (30 to 120): after it, the floor crumbles by itself;
  `knockback`, **Snowball knockback**, 15 tenths of vanilla's (5 to 40).
- **Checklist Features:** Floor's count, 1 to 3 (layers).
- **Plays as FFA and 1v1:** the same, each alone; places by when they fell.
- **Gives:** a shovel that breaks only snow (piece 15); a snowball for every block broken.
- **Controls:** attack, "Break the snow"; use, "Throw a snowball"; move.
- **Bots:** walk at a rival and break the blocks under them; throw now and then.
- **Notes:** a start notice names the teams, each player sees their teammate top right, and "The floor
  crumbles!" shows when time runs out.
- **Test arena:** a plain platform over the void.

### Paired Parkour (tiled)

Teammates are chained by an elastic rope and cross a parkour course. The rope has 5 blocks of slack;
past that a spring pulls the player ahead back and the one behind forward, harder the further it
stretches. A player who falls off hangs from the rope while their teammate stands on a block (the pull
holds them and draws them up). When neither stands on a block for 1.25 s, both go back to their last
checkpoint. Players may only stand on light blue stained glass, ice (also packed and blue ice) and
pale moss block (a fixed list in `parkour.ts`, `SAFE`, plus white wool for the igloo floor); standing
on any other block for half a second is a fall too. Both teammates inside the igloo (the Finish) wins;
at time, the team further along wins, and equal is a draw.

- **Tiled** (piece 9): the map is one course, copied for each team, so ropes never tangle.
- **Marks** (one course): 2 spawns; **Checkpoints** (region, 3, in order); **Finish (the igloo)**
  (region, its floor white wool); Kill Y.
- **Game settings:** `playTime`, **Time**, 90 s (30 to 180).
- **Checklist Features:** Checkpoints' count, 0 to 8.
- **Rope:** drawn in particles (smoke slack, red dust taut); the pull is `applyKnockback` every other
  tick. No players-pack lead any more.
- **Controls:** move; jump; sprint.
- **Bots:** parkour and sprint when their teammate is ahead, wait while their teammate hangs or the
  rope would stretch past the slack, and are drawn up by the rope when they hang. Own team's
  checkpoints show top right (piece 21).
- **Test arena:** a tile of light blue glass and ice pads over a void, pale moss checkpoints, an ice
  igloo with a white wool floor.

### Carry Race (changed: the rider guides; one shared maze)

One teammate walks a maze carrying the other on their head. The walker is blinded (the blindness
effect) and can't see at all; the rider sees the whole maze and guides the walker over the voice call,
and has four buttons that call Left, Right, Straight and Back to the walker (the user). Both teams
race through the one maze. First team to the Finish wins; at time, the team nearer the Finish wins.

- **Not tiled:** one maze for everyone (the user, 2026-12-15: one course, not 2 copies).
- **Marks:** 4 spawns (team 1's walker, then its rider, then team 2's walker and rider);
  **Finish** (region). Walls 3 blocks tall.
- **Game settings:** `playTime`, **Time**, 60 s (30 to 120).
- **Needs:** the players pack's riding (piece 18): the rider sits 1.67 over the walker's feet and
  they move together.
- **Gives:** the rider 4 items, Left, Right, Straight and Back: a use shows that word in the walker's
  dialogue box with a sound (piece 19).
- **Controls:** walker: move, "Walk where your rider says". Rider: use, "Call a way to your walker".
- **Bots:** a bot walker takes the maze's route but unsure of it: slow, stopping to look about, now
  and then a few steps the wrong way; a bot rider calls the next turn.
- **Test arena:** a plain maze, finish in gold.

### Cannon Duel

Each team has a cannon. The loader fetches cannonballs from the team's ammo pile and loads the
cannon (use on each); the aimer sits in the cannon, turns it by looking, and fires (attack). A ball
(a primed TNT flown by script on an arc, going off where it lands or in the target box) that lands in
the other team's target scores. The blast is scripted: particles, sound and a shove within 3.5
blocks, nothing breaks. Each team sees "Hits N of M". First to 3 wins; at time, more hits wins, and equal is
a draw.

- **Marks:** **Cannon** (point, per team): where it stands, facing its target; **Ammo** (point, per
  team); **Target** (region, per team): the box that team shoots at.
- **Game settings:** `playTime`, **Time**, 60 s (30 to 120); `hitsToWin`, **Hits to win**, 3 (1 to
  10); `reload`, **Reload**, 2 s (0 to 10).
- **Spawns:** the cannons (a model of the game's own with a seat) and cannonballs (primed TNT, flown
  by script from the cannon's aim).
- **Controls:** use, "Pick up and load a cannonball, or sit in the cannon"; look, "Aim" (piece 11);
  attack, "Fire".
- **Bots:** the loader (who carries TNT) walks between pile and cannon; the aimer fires with some
  error.
- **Look:** a cannon of vanilla blocks at each Cannon mark (iron block, dispenser facing the
  target, a log wheel each side) and three TNT blocks beside each Ammo mark, built only into air so a
  map's own art stays; art can replace them.
- **Test arena:** a plain platform, a cannon and a target at each end.

## 1v3

Every 1v3 map marks the solo's spawn and 3 for the trio (1v2 uses the first 2).

### Hunter (built, the plan's Hunter vs. Runners)

The runners start at one end, the hunter in the middle, who waits a moment after Go. A runner the
hunter hits is caught and out; one who reaches the goal is safe. The runners win if at least half get
home before time; otherwise the hunter wins.

- **Marks:** **Hunter spawn**, **Runner spawns** (3), **Goal** (region).
- **Game settings** (the numbers in `hunter.ts` today): `playTime`, **Time**, 45 s (20 to 120);
  `headStart`, **Hunter waits**, 2 s (0 to 10).

### Trap Master (changed: 9 traps of 7 kinds, buttons, lives, a Leap)

The trio cross a gauntlet to the Finish. The solo watches from a booth and jumps on its buttons, each
springing its trap. 9 traps of 7 kinds (the user, 2026-12-15):

- **Water logs** (2): the logs over the water vanish; water costs a life.
- **Lava** (2): the obsidian over the lava vanishes; lava costs a life.
- **Slime** (1): after the slime jumps, a barrier with one way through; the block under that way
  pushes up into it, a layer every 2 ticks, and pushes anyone in it 2 blocks back.
- **TNT** (1): TNT falls from 3 random of its 6 drop spots and blows; a blast costs a life.
- **Cobweb** (1): cobwebs 3 x 3 (feet and head) around each runner in its box, for 5 s.
- **Tightrope** (1): two paths of fences and fence gates; the gates open, and the dripstone under
  them costs a life.
- **Parkour** (1): its jump blocks vanish.

Each vanished block, opened gate, filled way and cobweb comes back after **Trap lasts**. Each runner
has 3 lives (top right) and one **Leap** (a feather, used once: thrown the way they look, Bridges'
numbers). Water, lava, a TNT blast, the dripstone and falling below Kill Y each cost a life and send
the runner back to the start (no second life lost for a second); with none left they're out. The
runners win if at least half get through before time; otherwise the master (it ends early once half
can no longer get through).

- **Buttons:** 2 x 2 floor blocks, laid as terracotta by the game: green ready; brown while the master
  stands on it (jumping on it presses it too); once they step off, red, orange, yellow and lime
  evenly across **Button cooldown**, then green. Not usable until green.
- **Marks:** **Master spawn** (point): in the booth; **Runner spawns** (point, 3); **TNT drop spots**
  (point, 6): where each TNT appears, over the course; regions **Water log traps (the logs)** (2),
  **Lava traps (the obsidian)** (2), **Slime trap (the way through the barrier)**, **Cobweb trap**
  (the space runners stand in), **Tightrope trap (fences and gates)**, **Tightrope dripstone** (the
  dripstone blocks; leave a block of air between them and the fences), **Parkour trap (the jump
  blocks)**; the buttons, each a 2 x 2 region of the booth's floor: **Water log buttons** (2), **Lava
  buttons** (2), **Slime button**, **TNT button**, **Cobweb button**, **Tightrope button**, **Parkour
  button** (the nth button of a kind works the nth trap of that kind; piece 10); **Finish** (region);
  **Kill Y** (the fall line). Every trap and button can be off in Checklist Features, or 1 to 3 (TNT
  drop spots 1 to 12). A trap box takes away every block in it but air and liquids, so mark only the
  logs, the obsidian or the jump blocks.
- **Game settings:** `playTime`, **Time**, 90 s (30 to 180); `lives`, **Runner lives**, 3 (1 to 5);
  `open`, **Trap lasts**, 30 tenths of a second (5 to 100); `cooldown`, **Button cooldown**, 6 s (1 to
  20); `tntRadius`, **TNT blast**, 3 blocks (1 to 6); `tntCount`, **TNT dropped**, 3 (1 to 6);
  `cobwebTime`, **Cobwebs last**, 5 s (1 to 15).
- **Spawns:** the TNT; the cobwebs; the slime trap's block (the block under the way through, smooth
  stone when that's air or a liquid).
- **Controls:** master: move, "Walk to a button"; jump, "Jump on a button to spring its trap".
  Runners: move; jump; use, "Leap with the feather (once)".
- **Bots:** the master walks onto a button when a runner will be in its trap by the time it gets
  there and it goes off, then back to its spawn (it presses only the button it's after, so it can
  cross others); runner bots parkour, walk a tightrope along the nearest fence line, keep out of a
  sprung trap, fake at ready traps about 40% on Medium (piece 21), and use their Leap after 2 s
  stuck at a gap. Nothing pushes a bot in Trap Master (the old TNT push is gone), and a bot in the air
  over 5 s goes back to the start with no life lost. Bots never bounce on slime (common.ts: a bot
  that lands on slime lands as a sneaking player does): a bot's step keeps its upward speed, so a
  bounce carried it up and on, a likely cause of the user's "bots fly upward and keep moving".
- **Calls made:** lives are the script's own (Block Party plays with no damage), one hazard one life;
  every hazard sends back to the start; the cobweb and slime traps cost no life themselves; any water
  or lava in the gauntlet costs a life, not only the traps'; the parkour trap's button makes its jump
  blocks vanish; one cooldown for every button; terracotta blocks for the buttons, not a model (the
  user said every color is terracotta).
- **Test arena:** 20 x 12 x 60: the gauntlet with all 9 traps between glass walls (floor at y 3, Kill
  Y 2), and the raised booth beside it with the 9 buttons in 3 rows of 3.

### Defend the Core

The raider, with strong gear and many hearts, must break the Core. The three defenders, each with a
few hearts and back at their spawn a moment after going down, fight the raider off. Real damage
(piece 13). The raider wins by breaking the Core; the defenders by taking the raider down or holding
until time. The raider is big and the defenders small (the user, 2026-12-15).

- **Marks:** **Core** (point): the game stands the core there; **Raider spawn** (point);
  **Defender spawns** (point, 3).
- **Game settings:** `playTime`, **Time**, 60 s (30 to 120); `coreHits`, **Hits to break the core**,
  20 (5 to 60); `raiderHearts`, **Raider's hearts**, 20 (10 to 60); `respawn`, **Defenders back
  after**, 3 s (0 to 10); `raiderScale`, **Raider's size**, 150 % (100 to 200); `defenderScale`,
  **Defenders' size**, 75 % (50 to 100). Sizes round to a quarter.
- **Size:** `setScale` (common.ts) triggers the entity event `blockparty:scale_<hundredths>`. Bots:
  `bot.json` has the groups and events. Players: the private players pack's `player.json`
  (workshop block-party-players) must add the same `minecraft:scale` component groups and events
  (50, 75, 125, 150, 175, 200, and 100 removing them all); without them the event fails quietly and
  players stay normal size. The runner's cleanup sends `scale_100` to every player after each minigame.
- **Gives:** the raider's and the defenders' kits (in code); the raider's extra hearts as vanilla's
  Health Boost.
- **Controls:** raider: attack, "Hit the core and the defenders"; move. Defenders: attack, "Hit the
  raider"; move.
- **Bots:** the raider heads for the core and fights back when hit; defenders chase the raider. The
  raider sees their own "Core hits N of M".
- **Test arena:** a plain platform, the core in the middle.

### Barnyard Bluff (new, replaces Prop Hunt)

A farm full of vanilla farm animals, and three of them are players in disguise (the user). The farmer
has to find them. The hiders each look like a cow, a pig, a sheep or a chicken and must act like one:
wander, stop, wander. The farmer has 4 guesses (the user): each hit on an animal uses one, and a
hider hit is found and out, so with 3 hiders one guess can miss. The farmer wins by finding all
three; the hiders win if any is still hidden at time, or when the guesses run out.

- **Marks:** **Farmer spawn** (point): in the barn; **Hider spawns** (point, 3); **Herd** (region,
  1): the game spawns the animals inside it, and the map's fences keep them there.
- **Game settings:** `hideTime`, **Time to blend in**, 10 s (5 to 30): the farmer waits shut in the
  barn; `playTime`, **Time to find them**, 60 s (30 to 120); `animals`, **Animals**, 20 (8 to 40);
  `guesses`, **Guesses**, 4 (3 to 10).
- **Spawns:** vanilla cows, pigs, sheep and chickens, wandering as vanilla's do.
- **Needs:** playing as a mob (piece 22): each hider's model is a farm animal's, picked at random
  and named in their tutorial, name tag hidden.
- **Controls:** hiders: move, "Act like an animal". Farmer: attack, "Hit the animal you think is a
  player"; move.
- **Bots:** hiders wander and stop like the animals; a farmer bot holds a wooden hoe, walks out of the
  barn through the gate, looks over an animal about 1.5 s, then swings or moves on, readier to guess
  as time runs out. The farmer's guesses left show top right.
- **Notes:** a hider's hitbox and eye height stay a player's, a tell for a sharp farmer.
- **Test arena:** a plain fenced field and a barn, the fence with a 2-wide gate.

### Labyrinth (new)

A maze of birch leaf walls (persistent, 1 block thick, 3 tall by default) with corridors 2 blocks
wide, 56 x 36 blocks (18 x 11 cells of a 3 block pitch plus a border block or two; turned when the
Maze area is taller than wide). The trio start in one corner and must reach the Exit (the gold
corner, opposite); the hunter starts in the middle cell and chases them with a camera high over their
own head that sees over every wall (the user's custom view), and catches a runner with a hit (out).
The trio win once every runner still uncaught has got out, at least one of them (the user,
2026-11-27, changing "all three must get out": caught runners, bots' too, no longer lose it for the
rest); a runner who gets out watches the rest. The hunter wins by catching all the runners, or when
time runs out with an uncaught runner still inside.

After a perfect maze, a share of the remaining walls is knocked out (**Shortcuts**), so there are
loops and several routes (the user, 2026-12-15). Two portal rooms, a 2 x 2 crying obsidian pad in
the left and the right part of the maze (random cells, never the start, exit or hunter's cell), take
whoever steps on one to the other, with an 80 tick wait before the next trip (a stand-in for the
nether portal: the real block would send players to the Nether).

- **Marks:** **Maze area** (region, 1, at least 56 x 36 either way around, its bottom layer the
  level players stand at). Everything else is worked out from the maze: runner spawns, hunter spawn,
  exit and portals. Nothing in the area is cleared first; the arena is placed fresh each time.
- **Game settings:** `playTime`, **Time**, 60 s (30 to 120); `headStart`, **Hunter waits**, 3 s (0
  to 10); `cameraHeight`, **Hunter's camera height**, 8 blocks (4 to 20); `wallHeight`, **Wall
  height**, 3 (2 to 6); `shortcuts`, **Shortcuts (walls knocked out)**, 12% (0 to 40).
- **Needs:** the hunter's camera (piece 20), a `follow_orbit` preset raised over them; the hunter
  can look like a big mob (piece 22, a look only).
- **Controls:** hunter: move, "Chase them; you see over the walls"; attack, "Catch". Runners: move,
  "Find the exit"; sprint.
- **Bots:** every bot walks the maze's cell graph. Runners take a route of their own to the exit
  (random taste per bot, now and then a portal). The hunter does not beeline: it wanders to random
  junctions, to where it last saw a runner, or to a portal, and chases directly only when a runner is
  within 12 blocks with a clear line.
- **Test arena:** a plain 36 x 56 floor (turned to fit the 40 x 60 slot) with the Maze area over it.

### Boss Fight (changed: boss bar, powers lost)

The solo is the Wither: big, flying, firing skulls; its health is a boss bar everyone sees (the
user). The trio each have hearts and lives, with bows and swords. As its health falls, the Wither
loses its powers in turn (the user): below 75% no more blue exploding skulls, below 50% no more
black wither skulls (only its hit), below 25% it can't fly. The trio win by bringing its health to
nothing; the Wither wins when the trio are all out or time runs out.

- **Marks:** **Boss spawn** (point); **Trio spawns** (point, 3); Kill Y.
- **Game settings:** `playTime`, **Time**, 90 s (45 to 180); `bossHealth`, **Wither's health**, 100
  (20 to 500); `trioLives`, **Trio's lives**, 2 (1 to 5); `loseBlue`, `loseBlack` and `loseFlight`,
  **No blue skulls below**, **No black skulls below**, **Grounded below**, 75, 50 and 25% (0 to 100).
- **Checklist Features:** Kill Y can be off.
- **Needs:** real damage (piece 13), knockback (14), the Wither form (22) and the boss bar (23).
  Flying is hovering by script (Adventure can't fly): jump to rise, as Sumo's double jump pushes.
  Skulls try vanilla's wither skull first; if the server won't spawn or shoot it, the log warns once
  and a stand-in flies (a snowball trailing smoke, blue flame for a blue skull) that blasts where it
  lands. Blasts break no blocks. The Wither plays its hurt sound with sparks and red dust on every
  hit; bots that lose hearts play the player hurt sound with red dust. Each power lost is a notice.
  Status "Wither N of M" for everyone, each trio player's own "Lives N".
- **Controls:** Wither: use, "Fire a skull"; jump, "Rise"; attack, "Hit". Trio: attack, "Hit"; use,
  "Shoot"; move.
- **Bots:** the Wither hovers and fires at the nearest player; the trio shoot from range.
- **Notes:** the riskiest one: try the Wither form, its hover and the boss bar in a spike first. It
  fits 40 x 60 (the user, 2026-11-26).
- **Look:** the Wither player is invisible with `blockparty:wither_boss` following (a wither
  skeleton model at 1.8x, a stand-in for a real Wither model) carrying vanilla's boss bar, its health
  the Wither's share; without the entity the player stays visible.
- **Test arena:** a plain walled platform.

### Bomb Disposal (reworked 2026-12-15)

1. **Plant** (15 s): the trio wait in a room while the Bomber walks the arena and plants the 2
   starting bombs, each at one of the map's 4 Bomb sites (jump or use at a site). No freeze: the
   room's walls keep the squad in, and anyone leaving the Squad room while planting goes back to
   their spawn. A map with no room holds the squad only until planting ends.
2. **Defuse:** the room opens, damage is real both ways (Bomber: iron sword, defusers: wooden
   swords). The Bomber is fast (Speed II; a bot Bomber walks 1.5 times as fast). Bombs tick (louder
   closer). Standing at a bomb defuses it over 4 s, twice as fast with two. A defuser who goes down
   loses that bomb's progress and goes to their spawn, the Bomber to theirs, both held for "Back
   after going down".
3. **More bombs:** the Bomber can have 3 down at once (setting). Another is made after the Bomb
   cooldown (counted from the start of the defuse and from each bomb set down) and set at a free site
   (jump or use). When a defuse leaves two still down and no bomb is coming, the next one takes half
   the cooldown.
4. **End:** the squad win by defusing **Bombs to defuse** in all (a defused site is free again);
   when the time runs out the bombs left go off and the Bomber wins.

- **Marks:** **Bomber spawn** (point); **Squad spawns** (point, 3); **Squad room** (region): where
  the trio wait; **Bomb sites** (point, 4).
- **Game settings:** `plantTime`, **Time to plant**, 15 s (5 to 30); `fuse`, **Time**, 90 s (30 to
  180); `bombs`, **Most bombs down at once**, 3 (2 to 4); `makeEvery`, **Bomb cooldown**, 12 s (3 to
  30); `defuseGoal`, **Bombs to defuse**, 6 (3 to 12); `defuseTime`, **Defusing takes**, 4 s (1 to
  10); `respawn`, **Back after going down**, 3 s (0 to 10); `bomberHearts`, **Bomber's hearts**, 20
  (10 to 60).
- **Spawns:** the bombs, a model of the game's own (TNT blocks for now).
- **Gives:** the Bomber an iron sword and Speed II, each defuser a wooden sword.
- **Controls:** Bomber: jump or use at a free site, "Plant a bomb"; attack, "Fight the squad". Squad:
  move, "Find the bombs by their ticking"; stand at a bomb to defuse it; attack, "Fight the Bomber".
- **HUD:** the Bomber's "Planted N of 2" then "Bombs N of M, next in S s"; the squad's "Defused N of
  G" and "Defusing 40%".
- **Bots:** the Bomber plants at random sites, then makes bombs at the nearest free site when one is
  ready and otherwise fights; squad bots head for the nearest bomb they can hear.
- **Test arena:** a plain walled platform with 4 sites and the room.

## Build order

A batch at a time, each a pass of its own with the user's look after it. A 20-turn game plays about
3 rounds each of 2v2 and 1v3, and only one of each is built, so the early batches bring more of
both.

0. **The pieces for every minigame** (1 to 8; the entries and test arenas of piece 4 are built),
   Plays as with the defaults above, and the look input (11). The three built minigames get their Game settings; Hot Floor gets 1 x 1 tiles; Quick Draw
   leaves the sudden death's pool (`end-game.ts`, `TIEBREAK_IDS`).
1. **Plain FFA, nothing new:** Mob Freeze, Simon Says, Enderman Roulette, TNT Run, Anvil Rain,
   Chicken Chase, Slither (a 2v2 too).
2. **Push hits, and a second team game of each kind:** King of the Hill, Sumo Duel, Cactus Slap (then
   into the sudden death's pool), Climb the Ladder, Capture the Wool (2v2), Trap Master (1v3, with
   lists in pairs and its four traps).
3. **Real damage:** Kit Brawl (a 2v2 too), Defend the Core (1v3), Leg Breaker (its 96-tall box), Hot
   TNT.
4. **Place and break, Survival:** Mining Race, Spleef Duo (2v2), Towers of Fortune, Mini Survival
   Games.
5. **JSON files, words for one player, cameras:** Quiz Floor, Item Scramble, Count the Mobs, Button
   Mash with its launches, Tug of War (2v2, the rope), Bomb Disposal (1v3).
6. **Tiled arenas:** Montecarlo, Cook's Request (a 2v2 too) with its working kitchen.
7. **Moving entities:** Egg Drop, Snowball Sniper, Hole in the Wall, Hook the Mob (a 2v2 too), Cannon
   Duel (2v2).
8. **Riding, leads and bots on a course:** Paired Parkour (2v2), Carry Race (2v2), Rising Lava,
   Labyrinth (1v3).
9. **Moving platforms:** Minecart Dodge, after its spike (piece 17).
10. **Playing as a mob:** Barnyard Bluff (1v3) and Boss Fight (1v3), after their spike.

## Built for testing (2026-11-27)

The user asked for the remaining minigame logic, for testing. Every minigame of the list plays on its
test arena (or a published arena map) with bots, from Tests' Play a minigame now (the minigame, then
its format). Built in commits e325693 and after.

**After the user's first look (2026-11-27):** no minigame shows standings, scores of others, "N left"
counts or who is ahead. The time left in every timed minigame shows top left (`play.clock`); a
player's own score or progress shows top right in the core's bubble (`play.score`, word first);
`play.status` is only for shared information that isn't a score (Hot Floor's round and color, Mob
Freeze's Go, Turning and Freeze, Cook's recipe, and Boss Fight's Wither health, the one shared number
allowed). `play.finish` sends a player who reached the goal to watch without counting as out (Trap
Master, Minecart Dodge, Labyrinth). Most "X did it first" chat lines became a private note to that
player. Bots now really jump: `common.ts` `grounded()` was never true for impulse-moved bots, and now
uses `standing()`; new `botParkour` (hops steps and gaps, picks a landing ahead or to the side, waits
at an edge, sometimes falls short for weaker bots), `botLeap` and `botFlying`. The network's servers
run on Peaceful, which removes vanilla hostile mobs, so the game has its own stand-ins on vanilla
models: `blockparty:blaze`, `blockparty:magma_cube` (small or medium), `blockparty:creeper` (swells
when lit) and `blockparty:skeleton` (aiming pose with a bow).

**What every minigame now gets** (the runner, `minigame-runner.ts`; `minigames/kit.ts` Play):
- **Game settings** (piece 1): `play.setting(key)`, the arena map's value when it fits, else the
  default in `arenas.ts`.
- **Kill Y** (piece 2): `field.killY`, from the map or the test arena.
- **Tiled arenas** (piece 9): a tiled arena map is placed once for each player or side, side by side
  east, never turned; each copy's markup is in `field.tiles`.
- **Words for one player** (piece 19): `play.tell(who, text)`, their own line top right under
  their own score.
- **Hits** (pieces 13 and 14): `play.hits("none" | "push" | "real", strength)`. Block Party's combat
  is now `damage: "normal"` with every hit canceled unless the minigame playing now lets it
  through, teammates never. A push keeps vanilla's knockback (and a push on top past 1x); a player's
  hit on a bot pushes it by script. Real damage keeps every cause, falls too; a lethal hit goes to
  `play.onDown`, `play.onHurt` can change a hit (the Wither's own health). Vanilla's hearts and armor
  show while a minigame with real damage plays. Bots keep hearts of the script's (`common.ts`
  Hearts).
- **Items:** `play.give`, and at the end everything handed out goes (inventory, armor, effects) and
  everyone is healed.
- **Dev mode** (piece 4): a minigame with no published arena map plays its test arena only while
  Block Party is being tested (a test game, DEV_MIN_PLAYERS at 1, or an editor preview), the same
  switch as `/minigame win`, in place of the proposed `DEV_TEST_ARENAS` (my call). Block Party is a
  test game today, so every minigame plays.
- **The sudden death's pool** is Hot Floor, Sumo Duel and Cactus Slap.
- **Files** (piece 12): `games/blockparty/minigames/` holds kitbrawl, mining, towers, survival, quiz,
  scramble and cook `.json`, starting lists for the user to fill; `test/minigames.test.ts` checks
  their shape.

**Still to come** (not built): Plays as checkboxes (piece 3: each minigame plays only its own kind
today; Kit Brawl, Slither, Spleef Duo, Hook the Mob, Cook's Request and Mini Survival Games handle
teams when they're given them), Pot point, Rules camera end, Covered arena and Preview from an arena
map (pieces 5 to 8), the look input on the tutorial (11), Hot Floor's 1 x 1 tiles, and the art below.

**What stands in for now** (each minigame's file says so too):
- **Models of the game's own** (piece 16) are vanilla's or the board's: Button Mash's buttons
  are the board's coin, Snowball Sniper's targets the game's blaze and magma cube stand-ins, Tug of War's flag the coin and its rope particles,
  Egg Drop's eggs vanilla's thrown egg moved by script, Minecart Dodge's carts vanilla's minecarts
  moved by script, Bomb Disposal's bombs TNT blocks, Cannon Duel's balls primed TNT flown by script
  with a scripted blast (no blocks break) and its cannon the spot itself, Count the Mobs' sheep vanilla sheep walked by script, Hook the Mob's mobs
  vanilla's (its creeper is `blockparty:creeper`), Montecarlo's doors real oak doors with a creeper or
  skeleton stand-in behind a wrong one, and Cook's stations show their contents on floating name tags.
- **Minecart Dodge's logs** (piece 17) move a block at a time with their riders, the plan's fallback;
  the smooth logs still need their spike.
- **Riding and leads** (piece 18) use the players pack when both are players and it's installed;
  otherwise the game keeps the rider over the walker (Carry Race) or pulls teammates back past 5
  blocks (Paired Parkour).
- **Playing as a mob** (piece 22): a Barnyard Bluff hider is invisible inside a vanilla animal that
  follows them; the Wither is the player as they are, flying with Slow Falling and a push on jump.
- **The boss bar** (piece 23): the Wither's health is on everyone's status line.
- **Cameras** (piece 20): Count the Mobs, Tug of War and Button Mash's launches use free cameras set
  by script; the Labyrinth hunter's is a free camera over their head, moved every other tick.
- **Bots on a course** (piece 21): bots hop gaps and steps toward the next checkpoint, and maze bots
  take the shortest way (`common.ts` walkPath); Rising Lava's bots climb the nearest step up.
- **Chicken Chase:** every chicken is worth 1 (cold chickens can't be told apart by script yet).
- **Cook's Request** plays in Adventure; whether a use on the kitchen's custom blocks reaches the
  script there is the thing to check first (if it doesn't, it moves to Survival like Towers).
- **Calls I made here:** Simon Says' colors count a hit or a use on the block; Bomb Disposal plants
  with a jump (or a use) at a site, and its squad room opens by clearing its walls' two lowest layers;
  Barnyard Bluff's barn opens two blocks ahead of the farmer's spawn; Cannon Duel fires with a use of
  a Fire stick (an attack at the air reaches no script), its first player aims and the second loads;
  Carry Race's calls are four named sticks; Montecarlo's wrong door freezes the player and a stand-in "kills"
  them instead of a trapdoor drop; Mining Race gives Haste; Hot TNT's blast takes health straight off.

## Calls made without a question

Every question is answered (2026-11-26). These were taken without one; the user can change any of
them:

- Hot TNT's name, and its blast: out within 2 blocks of the holder, hurt out to 5.
- Cook's Request: a kitchen for each player (each team in 2v2), and the starting recipes in its entry.
- Enderman Roulette: scoring by the order players look away.
- Dev mode as a `DEV_TEST_ARENAS` switch in `.env`.
- Every Plays as default, every Game setting's default and range, and the test arenas' shapes.
- The mark names in `minigames/arenas.ts` (`MARKUP`) and each checklist's counts.
