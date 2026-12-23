# Minecade

A private, Hive-style minigame network for Minecraft Bedrock, for a handful of friends. It runs on
your own Windows PC with Docker, only while you want it: a lobby where anyone can pick a game,
game servers that start on demand, and automatic transfers between them. Players on Xbox,
PlayStation, PC and phone can all join.

- **Lobby** (port 19132): a holographic terminal where anyone can pick a game or look up stats.
- **Game server** (port 19133): one game at a time, started from a fresh copy of its map and
  removed when the game ends.
- **Orchestrator:** starts and stops game servers, routes players, and stores player stats.
- **Map editor** (ports 19132-19135, while the network is stopped): an editor lobby where you pick
  a map to edit or one of your worlds to cut new maps out of, then servers where you place a map's
  spawns and other data in game, written straight to its `map.json` (see [docs/editor.md](docs/editor.md)).
- **Friends tab broadcast** (optional): a spare Microsoft account that shows the lobby in its
  friends' Friends tab, so console players can join (see [Friends tab broadcast](#friends-tab-broadcast)).
- **Minecade Panel:** a small Windows app to start and stop everything, edit settings, read logs
  and see player stats.

Everything runs on the official Bedrock Dedicated Server (BDS) with TypeScript behavior packs.

## Games

| Game | Players | What it is |
|---|---|---|
| Sumo | 2-6 | Hits only push, twice as far as vanilla's, and everyone can jump once more in the air. Knock everyone off the platform; last one standing wins. |
| One in the Quiver | 2-8 | A sword, a bow and one arrow. An arrow kills in one hit, and every kill earns another; respawns are unlimited. First to 15 kills wins (the lobby's First to setting: 10 to 25), and its Waypoints setting can show everyone on the locator bar. It shows in the lobby once it has a map: make its first one in the [map editor](docs/editor.md). |
| Build Swap | 3-8 | Everyone writes a prompt and a twist before the match (or skips); they go to the prompt bank for a later match, never this one. Build the prompt you're dealt in your own copy of the map's arena (the lobby's Build time: 5 or 10 minutes), then swap and add a twist to someone else's build (5 minutes), told only your twist, not what the build was. Everyone votes 1 to 5 on every build, as it was and then with its twist; your build's points and your twist's add up, and the most points wins. While voting, the build's prompt (and its twist) shows top left. Builders stay anonymous until the end: chat shows the standings, and each player sees what their own prompt and twist earned. `/floor` lays the block in hand as the floor of your area; `/wand` gives a selection wand (left and right click the corners), then `/set`, `/replace` and `/fix` (standing in water or lava) work on the selection, inside your area. Concrete powder, sand, gravel and anvils stay where they're put. A voter who hasn't voted after 10 seconds gets a loud reminder. It shows in the lobby once it has a map. |
| Guess the Build | 3-8 | Telephone with building. Everyone writes a prompt before the match (or skips), for the prompt bank: a later match deals it, never this one. Each chain starts from a dealt prompt: build one (the lobby's Build time: 3 or 5 minutes), then move on and guess what someone else built, then build that guess, and round it goes: each chain gets 2 builds with 3 players and one more per player after, 5 at most, with a guess between each, so it always ends on a build. Then the showcase: each chain's builds come back one by one for everyone to vote 1 to 5, with each guess by name ("A guessed it was ..."). Most points wins. The same building tools as Build Swap, and it plays Build Swap's maps, so it shows in the lobby once Build Swap has one. |
| Siege | 4-8 | Two teams. Before every round each player picks one of seven classes (Soldier, Archer, Seaman, Tank, Medic, Scout, Assassin), each with its own gear and an ability in the last hotbar slot. One life a round: the last team standing takes it, and a round out of time (3 minutes) goes to the team with more players standing, then more health. Water hurts everyone but a Seaman, and only a Medic heals. Best of 5 (the lobby's Best of: 3 to 7). It shows in the lobby once it has a map. |
| Paintball | 2-8 | Red against Blue with paint guns: everyone has a pistol, and a rifle, a shotgun and a paint grenade float on the map's power-up spots, two at a time. Each hit colors a piece of armor, mixing in the shooter's color; four hits and you're out until you respawn. Every ball paints a circle 5 blocks across where it lands in its team's color; your team's paint speeds you up and the other team's slows you down. First team to 10 kills wins. It shows in the lobby once it has a map. |
| Gunfight | 2-4 | Two teams, one life a round, everyone with the same guns: each round deals everyone the same primary, secondary and grenade from the arsenal (real guns, grenades, a throwing knife, a one-hit crossbow and netherite sword) and a stimpack, and the teams take each other's spawns every other round. The last team standing takes a round. When a round's 4 minutes run out, a circle comes up around the map's flag for 20 seconds: a team alone in it for 5 seconds takes the round, else more health left, then more damage dealt. First to 5 rounds (best of 10). It plays Siege's maps (each with a flag), so it shows in the lobby once Siege has one. |
| Gun Game | 2-8 | Free for all up a ladder of weapons: everyone starts on the Pistol, each kill with the weapon you're on moves you to the next (SMG, Assault Rifle, Burst Rifle, Pump Shotgun, Double Barrel, Sniper Rifle, Rail Gun, RPG, Crossbow), and the first kill with the last, the Netherite Sword, wins (the lobby's Ladder: 11 weapons or 6). A melee death (four hits with a fist or a bashing gun) or dying by yourself puts you back one. Respawns are unlimited; when time runs out (10 minutes), the furthest up wins, then the most kills. It plays One in the Quiver's maps. |
| Chameleon | 2-8 | Hide and seek where the hiders wear the blocks around them (the hiders' side is a private pack). One seeker (whoever takes it in the lobby's team form, else dealt) waits blinded while everyone else hides, then hunts them with a shotgun that never runs out and a Detector that says how near the nearest hider is. Everyone found joins the seekers; the seekers win by finding everyone, the hiders by lasting the 5 minutes. |
| Block Party | 2-4 | A board game with minigames between turns, being built from its plan (docs/plans/block-party.md), a test game the lobby lists only while `DEV_TEST_GAMES=1`. It plays on a board map's own spaces, or on Probe's map a 12-space test board: turn order, rolls by jumping, pieces walking with branches, Stars and coins, a minigame after each round (Hot Floor, Co-op Painters and Hunter so far, on test arenas), Versus duels, and the winner. Started alone, bots fill the seats (the Bots option). The Tests menu (the compass in the last slot) still has the spike's tests, plus Get star, Go to a space, Skip to a round and Play a minigame now. |
| Probe | 2-8 | A short test game on two teams that exercises the whole flow, team picks in the lobby included. The lobby lists it only while `DEV_TEST_GAMES=1`. Set `DEV_MIN_PLAYERS=1` to play it alone. |

More games are planned (Arena, Search and Destroy, Microbattles, Build Battle,
Prophunt, Zombies, Hide and Seek, Block Drop). See [Adding a game](#adding-a-game).

## Requirements

- Windows 10 or 11 with [Docker Desktop](https://www.docker.com/products/docker-desktop/) 4.44.2
  or newer (WSL2 backend).
- [Node.js](https://nodejs.org/) 22.18 or newer, for the panel and the developer tools.
- A router where you can forward ports, and a public IP that isn't behind CGNAT (see
  [Router and firewall](#router-and-firewall)).
- Minecraft clients on the same version as the server (`BDS_VERSION`, currently 1.26.60).

## Setup

1. Get the code and its tools:

   ```
   git clone https://github.com/Atlaxe/minecade.git
   cd minecade
   npm ci
   ```

2. Copy `.env.example` to `.env` and fill it in:

   | Setting | What to put |
   |---|---|
   | `EULA` | `TRUE` to accept the [Minecraft EULA](https://www.minecraft.net/eula). The build refuses to download BDS without it. |
   | `LAN_HOST` | Your PC's LAN IP, for example `192.168.40.98`. Reserve it in your router so it never changes. |
   | `LAN_PLAYERS` | Gamertags of everyone playing from your home network, at least your own. See [why](#why-lan_players). |
   | `ALLOW_LIST` | Gamertags allowed to join, comma-separated. Empty means anyone with your address can join. The Panel's Players page sets it: its allow list switch, and each player's Allowed switch (kept in `ALLOW_LIST_PAUSED` while the allow list is off). |
   | `PUBLIC_HOST` | `auto` (looks up your public IP at start) or a DDNS hostname. |
   | `WATCHER_GAMERTAG` | The gamertag of a spare Microsoft account that stays in the lobby to save players' skins (see [Player skins](#player-skins)). Empty turns it off, and players get letter badges. |
   | `BROADCAST` | Empty normally (off). `1` shows the lobby in the Friends tab of a spare account's friends, for console players (see [Friends tab broadcast](#friends-tab-broadcast)). The Panel's Servers page turns it on and off. |
   | `LOBBY_MAP` | Empty normally (the `spaceship` lobby). The id of another published lobby map to use it as the lobby; the Panel has a picker on the Servers page. Restart the network to apply. |
   | `MAP_STORE` | Empty normally: the maps are kept in `maps` beside the checkout (`C:\dev\minecade\maps`). A folder to keep them in instead (docs/maps.md, "The map store"). |
   | `DEV_MIN_PLAYERS` | Empty normally. `1` lets every game start with one player, for testing alone. |
   | `DEV_TEST_GAMES` | Empty normally, which hides the test games (Probe, and Block Party while it's a spike) from the lobby. `1` lists them. |
   | `DEV_HOLO_PREVIEW` | Empty normally. `1` adds a Preview button to the terminal's main menu: pick a hologram screen, and it stays up with sample data until you tap the terminal again, so you can look at it without a form in the way. |
   | `DEV_DEMO_GAMES` | Empty normally. A number (up to 12) adds that many made-up games to the lobby's menus, for testing how they look with more games. They can't be started. |
   | `DEV_DEMO_STATS` | Empty normally. `1` fills the lobby's stats screens with made-up players and matches, kept in memory only, for testing alone. The real stats database isn't read or changed while it's on. |

3. Start everything, either way:
   - **Panel:** run `npm run panel:shortcut` once to put a "Minecade Panel" shortcut on your
     desktop, open it, and press Start.
   - **Command line:** `docker compose up -d --build`. Stop with `docker compose down`.

   The first start downloads BDS and builds the images, which takes a few minutes. Later starts
   take seconds.

The orchestrator sends everyone back to the lobby and removes a running game when it stops, so
stopping in the middle of a game is safe.

## Router and firewall

Forward these ports on your router to your PC's LAN IP (`LAN_HOST`):

| Name | External port | Internal port | Protocol |
|---|---|---|---|
| Minecade TCP | 19132-19135 | 19132-19135 | TCP |
| Minecade UDP | 19132-19134 | 19132-19134 | UDP |
| Minecade certificate | 80 | 80 | TCP |

Each server uses one TCP port and the UDP port with the same number: the lobby 19132 and games
19133. Players coming back from a game reach the lobby through a second TCP entrance on 19134 (a
PS5 sent back to 19132 never got there). The map editor takes all three while it runs (its editor
lobby 19132, Select 19133 and Edit 19134), with the network stopped, and gives its editor lobby a
second TCP entrance on 19135 for guests coming back to it. TCP 80 is only for `PUBLIC_NAME`'s
certificate (see [Console players](#console-players)); leave it out without one. While the network
runs, the front container takes TCP 19132-19134 and passes each join on to the right server.

If friends can't connect even though the forwards are in place, allow the ports in Windows
Firewall (PowerShell as administrator):

```
New-NetFirewallRule -DisplayName "Minecade TCP" -Direction Inbound -Protocol TCP -LocalPort 19132-19135 -Action Allow
New-NetFirewallRule -DisplayName "Minecade UDP" -Direction Inbound -Protocol UDP -LocalPort 19132-19134 -Action Allow
```

A rule made earlier for TCP 19132-19134 can be widened instead:
`Set-NetFirewallRule -DisplayName "Minecade TCP" -LocalPort 19132-19135`.

**CGNAT check:** compare the WAN IP your router shows with the IP from
[api.ipify.org](https://api.ipify.org). If they differ, your provider shares one public IP
between customers and port forwarding can't work; ask them for a public IP.

## Connecting

The first time you join each server (the lobby and the game server), Minecraft asks you to trust
it. That happens once per server, not on every visit: the servers keep their identity in the
`minecade-keys` Docker volume.

**You, on the PC running the servers:** Servers tab, Add Server, your LAN IP (for example
`192.168.40.98`), port `19132`. If `127.0.0.1` is what fails, run this once (PowerShell as
administrator) and try again; you don't need it for the LAN IP:

```
CheckNetIsolation LoopbackExempt -a -n="Microsoft.MinecraftUWP_8wekyb3d8bbwe"
```

**Others on your home network:** same as above, and add their gamertags to `LAN_PLAYERS`.

**Friends elsewhere on PC or phone:** Add Server with your public IP (or DDNS name), port `19132`.

**Friends on Xbox, PlayStation or Switch:** consoles can't add servers directly. Turn on the
[Friends tab broadcast](#friends-tab-broadcast), and the lobby shows up in their Friends tab.
[BedrockConnect](#bedrockconnect) is the other way, but a PS5 couldn't get through it in testing.
Consoles also need a host name to move from the lobby into games: see
[Console players](#console-players).

### Console players

Since Bedrock 1.26.70, consoles reach a server only over HTTPS, with a real certificate for a host
name, and BDS only speaks plain HTTP. A console can still get into the lobby through the Friends
tab (the broadcast account hands it over), but every transfer into a game fails with "Door". PC and
phone fall back to plain HTTP, so they're not affected.

Minecade fixes that with a host name you own:

1. In Namecheap, Domain List, Manage, Advanced DNS: switch on **Dynamic DNS** and copy its password.
   Then add a record of type **A + Dynamic DNS Record** with a host such as `mc` (any IP; it's
   replaced).
2. In `.env`: `PUBLIC_NAME=mc.yourdomain.com` and `NAMECHEAP_DDNS_PASSWORD=` the password.
3. Forward TCP 80 to this PC ([Router and firewall](#router-and-firewall)).
4. Restart the network.

Players outside your home network are then sent to the name instead of the IP. The `certs`
container keeps the name on your current public IP every 5 minutes and gets a free Let's Encrypt
certificate for it, renewed on its own (`docker logs minecade-certs` says how it's going). The
`front` container answers each server's TCP port: HTTPS for the name gets the certificate, and
everything else goes straight through to the servers as before.

### Friends tab broadcast

A spare Microsoft account (with an Xbox profile; not anyone's main one, and not the skin watcher's)
shows the lobby as a joinable world to everyone on its friends list, using
[MCXboxBroadcast](https://github.com/MCXboxBroadcast/Broadcaster). When a friend joins, it passes
the join on to the lobby, and their console connects straight to your public address.

1. On the Panel's Servers page, under Join, switch on **Friends tab** in the Console friends row.
   With the network running it starts at once, and nobody is disconnected.
2. The first time, that row shows a sign-in link and code: sign in with the spare account. The
   sign-in is kept in the `minecade-broadcaster` Docker volume.
3. Friends add the account's gamertag as a friend in Minecraft. It accepts friend requests on its
   own and sends an invite, and the lobby shows under Joinable Friends in their Friends tab (the
   first time can take a few minutes).

Switching it off stops it. Without the Panel: `BROADCAST=1` in `.env`, then start or restart the
network; `docker logs minecade-broadcaster` shows the sign-in code.

**The map editor** uses the same switch: while the editor runs, the same account shows "Minecade
map editor" instead, and passes joins to the editor lobby (the Servers page's Map editor section
says how it's going). Only the editor's guests (the Players page's Guest switch) and map editors
get in; see "Who can join" in [docs/editor.md](docs/editor.md).

- **The account:** MCXboxBroadcast acts like a game client on Xbox Live, which may break
  Microsoft's terms, so the account could be banned. Use a spare one.
- **What friends see:** a fixed name, "Minecade lobby", and no player count. BDS answers the status
  check with an empty reply, so there's nothing live to show.
- **Games:** consoles need `PUBLIC_NAME` to get from the lobby into a game
  ([Console players](#console-players)).
- **Your home network:** keep joining with Add Server. The broadcast sends everyone to your public
  address, which most routers can't reach from inside (see [Why LAN_PLAYERS](#why-lan_players)).

### BedrockConnect

On 2026-10-31 a PS5 couldn't join through the BedrockConnect phone app: it saw the app's world
but never reached the lobby (a Terracotta error, then a NetherNet error). Use the
[Friends tab broadcast](#friends-tab-broadcast) first. The steps, for Xbox, Switch or another try:

Consoles can't add servers directly, so they can use
[BedrockConnect](https://wiki.bedrockconnect.app/). The servers only speak NetherNet (Minecraft's
current connection type), so use the BedrockConnect **phone app**, which handles it:

1. Make sure the console's DNS is set to **Automatic**. If it was ever set to a BedrockConnect DNS
   address, set it back: with a custom DNS, Minecraft can't reach its multiplayer services and the
   join fails with a NetherNet error ("trouble establishing a connection to multiplayer services").
   - **PlayStation:** Settings, Network, Settings, Set Up Internet Connection, (the network),
     Advanced Settings, DNS Settings, Automatic.
   - **Xbox:** Settings, General, Network settings, Advanced settings, DNS settings, Automatic.
2. On a phone on the same Wi-Fi as the console, open the BedrockConnect app and add a server with
   your public IP and port `19132`, then start it. On Android with Xbox or PlayStation, if the
   console doesn't see it, set the app's Settings, Network Transport to RakNet (that only affects
   the phone-to-console hop). On iPhone, keep NetherNet and update the app.
3. On the console, the server shows up as a LAN world (Worlds or Friends tab). Join it, and the
   app hands the console over to your server.

The BedrockConnect app may show your server's status as unavailable: BDS answers status checks
with an empty reply.

Minecade doesn't host its own BedrockConnect: it would need port 19132 (the lobby's).

### Why LAN_PLAYERS

Servers move players with a transfer to an IP and port. Friends outside your network must be
sent to your public IP, but most home routers can't connect a device inside the network to the
network's own public IP ("NAT loopback"), so you would get "Multiplayer Connection Failed".
Gamertags in `LAN_PLAYERS` are sent to `LAN_HOST` instead.

## Playing

- **The terminal** (the glowing 3x3 console in the middle of the lobby): tap it, or punch its hologram screens, for the menu.
  One player uses it at a time, and the hologram above it shows everyone what they're doing.
  - **Play:** pick a game, a map (or random), then press Start. Everyone in the lobby when the
    players are sent goes, up to the game's player limit: whoever was there at Start comes first,
    so it's latecomers who miss out. Anyone who arrives while a game is running waits for the next
    one.
  - **Stats:** your wins, kills, K/D and more, overall and per game.
- After the game, everyone is sent back to the lobby automatically.

Games wait up to 30 seconds for everyone the lobby sent (it tells the game who, as it sends them),
then count down with everyone frozen in place. If too few players show up, the game ends and
everyone goes back.

## Player stats

Every finished match with at least 2 players (or any co-op match) is recorded per player:
games, wins, losses, draws, win rate, kills, deaths, K/D, damage dealt and taken, time played,
best kill streak, matches left early, and each game's own counters. Players are tracked by their
Xbox account, so stats survive a gamertag change.

- **Where:** the `minecade-data` Docker volume: `stats.db`, a raw log of every match
  (`stats-events.jsonl`), and a backup at every start and once a day (`backups/`, newest 14
  kept). `docker compose down` and the panel's Stop keep it.
- **See them:** the Stats book in the lobby, the Players page in the panel (click a player's name;
  while the network is stopped it shows the last stats it saw, saying when), or
  `http://127.0.0.1:8080/v1/stats` and `http://127.0.0.1:8080/v1/stats/<gamertag>` on the PC.
- **Reset everything:** stop the stack, then `docker volume rm minecade-data`. This also
  deletes the backups.

## The prompt bank

Prompts players write before a match of Build Swap or Guess the Build go into `prompts.db`, beside
`stats.db` in the `minecade-data` volume, for later matches of either (one bank: a prompt to build
written in one can be dealt in the other), and future games like Pictionary. Each kind (prompts to
build, and twists) keeps the newest 500. A prompt is never dealt in the match it was written in
(nor anything that says the same), only in a later one, so nobody knows what someone else is
building or guessing. Each prompt dealt is, at even odds, a fresh one (written in an earlier match,
never dealt yet) or one played before (the bank's dealt ones, least used first, and the game's own
list), the other kind when one runs out. Nobody is ever dealt a prompt they wrote, and in Guess the
Build a chain's prompt is never one written by anyone who works on it. What's
typed goes through Minecraft's text filter when the writer's settings allow. Until the bank has
enough, the game deals from its own list (minigame-core's `src/building/default-prompts.ts`), and
so does a preview from the map editor, which keeps nothing.

## Player skins

The stats screens and the hologram show each player's own skin, drawn at an angle in the
hologram's blue. Scripts can't read skins, so a bot does it: the skin watcher, a
spare Microsoft account (`WATCHER_GAMERTAG`) that stays in the lobby, invisible and out of games,
and saves every player's skin to `skins/` (on this PC only; it's gitignored).

- **Setting it up:** make a spare Microsoft account, sign in once at https://www.xbox.com to give
  it a gamertag, set `WATCHER_GAMERTAG` to it, and start the stack. `docker logs minecade-watcher`
  then shows a `sign_in_needed` line: open its URL and enter its code as the spare account. Use an
  account you don't mind losing; the bot signs in posing as the Switch version of Minecraft.
- **New skins** show after the next build and restart (Start in the panel, or
  `docker compose up -d --build`).
- **See the renders:** `npm run skins` draws every saved skin into its folder under `skins/`.

How it works, and why it takes a bot: [docs/skins.md](docs/skins.md).

## Updating BDS when consoles update

Clients refuse to join a server on a different version. When Minecraft updates:

1. Set `BDS_VERSION` in `.env` (and `.env.example`) and the default in `docker/bds/Dockerfile`
   to the new BDS version.
2. Update the script module versions in `tools/build/mc-versions.ts`, `MIN_ENGINE_VERSION`, and
   the matching `@minecraft/*` devDependencies in `package.json` (a test checks they agree).
3. `npm install`, `npm run check`, then `docker compose up -d --build` and `npm run smoke`.

## Development

| Command | What it does |
|---|---|
| `npm run check` | Typecheck everything and run all tests. |
| `npm run build` | Validate every game, and bundle the packs, the registry (the published maps from the map store's catalog) and the orchestrator into `dist/`. The Docker build runs this too. Maps' worlds aren't built in: servers read them from the store. |
| `npm run bake -- <target> <map>` | Build a map's world from its `map.json` (see [docs/maps.md](docs/maps.md)). |
| `npm run editor` | Boot the map editor, then join its editor lobby on port 19132 (`-- <target> <map>` opens a map right away; `status`, `save` and `stop` too). See [docs/editor.md](docs/editor.md). |
| `npm run smoke` | End-to-end test with no players: write the published maps, rebuild, start Probe, check the container and ports, let it end, check cleanup. Add `-- --no-build` to skip the rebuild. |
| `npm run cmd -- <container> <command>` | Send a console command to a running server, for example `npm run cmd -- minecade-lobby list`. |
| `npm run panel` | Run the Minecade Panel from the terminal. |

**Debug API** (this PC only, `127.0.0.1:8080`): `GET /v1/status`, `POST /v1/start`
(`{"game": "sumo", "map": "random"}`), `POST /v1/prepare` (`{"game": "sumo", "map": "sewer"}`:
boots a game ahead, as the lobby's game screen does, for a start of that map), `POST /v1/end`,
`GET /v1/stats`, `GET /v1/stats/<gamertag>`.

**Logs:** `docker compose logs -f orchestrator` shows sessions, game script output and stats.
Game servers are deleted when their game ends, so their script lines are copied into the
orchestrator's log.

**Start timings:** each game logs one `session <id>: timings:` line once every player the lobby
sent is in (or when it ends first). Each step is counted from the lobby's start request: the
public IP lookup, the container created and started, the entrypoint's steps (`entrypoint` began,
`settings`, `world` and `packs` done, `bds` launched), BDS's `server started`, the pack's
`server_ready`, `ready` (the lobby told to send players), then each player's arrival and `all in`.
The time from `ready` to a player's arrival includes the lobby's countdown and the client loading
the game, which no log shows on its own: time a transfer on a console by hand to see that part.

**Transports:** `TRANSPORT=http` (default) has packs talk to the orchestrator over HTTP;
`TRANSPORT=log` uses console log lines and stdin instead. Both are fully supported.

### Layout

```
packages/minigame-core/   shared runtime: scopes, transfers, forms, the minigame framework, protocol
packages/guns/            the guns any game can hand out: firing, aiming, ammo, grenades (with packs/guns)
lobby/                    the lobby's behavior pack and map
editor/                   the map editor's packs (its server is started by tools/editor/)
packs/blocks/             the shared blocks pack every server loads (custom blocks)
packs/guns/               the shared guns pack every server loads (guns, paint balls, pickups)
packs/armor/              the shared armor pack every server loads (leather in 16 dyes; the build writes it)
games/<id>/               one folder per game: game.config.ts, behavior_pack/, test/ (its maps are in the map store, docs/maps.md),
                          and private_packs/ for packs from outside the repo, git-ignored (the chameleon pack, for Chameleon and Probe; Block Party's arenas and players packs)
orchestrator/             the session manager, transport links, stats store, debug API
watcher/                  the skin watcher (a bot in the lobby that saves players' skins)
tools/build/              build, bake and console tools
tools/editor/             the map editor's host tool (npm run editor)
tools/skins/              the skin renderer (npm run skins)
tools/control-panel/      the Minecade Panel
tools/smoke/              the smoke test
docker/bds/               the server image and its entrypoint
docs/                     map format (maps.md), the map editor (editor.md), measured BDS behavior, the lobby UI (ui.md), skins (skins.md)
```

### Adding a game

1. Copy `games/sumo` to `games/<id>` and give `behavior_pack/manifest.json` two new UUIDs (the
   build rejects duplicates). The game's 16:9 picture (in the lobby's game grid and on the
   hologram) and its maps are made in the map editor and kept in the map store, not in git.
2. Edit `game.config.ts`: name, player counts, timers, teams, respawns, combat, win rule,
   scoring, kits (and when players pick them), best-of rounds, building, which stats to record,
   and any `options` for the lobby's game screen (see `docs/ui.md`). The fields are documented in
   `packages/minigame-core/src/config.ts`, and the build validates them. For armor in team colors,
   list vanilla leather in a kit's `armor` and set `teamArmor: true`: players get the shared armor
   pack's leather in their team's dye (`docs/ui.md`, "Team armor in a new game"). Don't dye
   leather from a script; Bedrock ignores it. For a team count the lobby picks, give `teams` a
   range and an `option` naming one of your `options`; for every team's
   score top right instead of a sidebar, `scoring.display: "sides"`. To play another game's maps
   as they are, name it in `map.borrow` (Gunfight plays Siege's: `docs/maps.md`, "Borrowing
   another game's maps"). For guns, see `docs/guns.md`. Items your script hands out (not a
   kit's) go in `mannequinItems` too, so the map editor's mannequins can hold them for the game's
   picture.
3. Write the game in `behavior_pack/scripts/`: a class extending `Minigame` that overrides only
   what's different. The framework already handles waiting, the kit form, the countdown, teams,
   deaths without a death screen, kill credit, respawns, win checks, best-of rounds, building
   rules, scores (the sidebar, or each player's own beside the clock), stats and cleanup. Hooks and
   helpers are documented in `packages/minigame-core/src/game/minigame.ts`.
4. Make its maps in the map editor ([docs/editor.md](docs/editor.md)), or add one under
   `maps/<map-id>/` and bake it. Until the game has a finished map, the build skips it with a
   warning, so the network still builds. An optional `preview.png` in a map's folder (16:9, such
   as a screenshot) shows on its map tile.
5. Test it with the fake world in `test/` (see `games/sumo/test/sumo.test.ts` and
   `packages/minigame-core/test/game-harness.ts`), then `npm run check`, `npm run build` and
   `docker compose up -d --build`. It appears in the lobby's Game Selector.

### Adding a map

Write a `map.json` and run `npm run bake`, or drop in a world built in the client. Both are
described in [docs/maps.md](docs/maps.md). Then place its spawns and points in game with the map
editor ([docs/editor.md](docs/editor.md)), or start a new one there (its editor lobby's New map).

## Checklist before a game night

Run `npm run smoke` first, then check by hand with a console or phone player if you can:

1. Join the lobby, facing the terminal; its hologram says "Tap the terminal".
2. Tap the terminal, choose Play, pick Sumo and confirm. Everyone sees the countdown and is
   transferred.
3. On the game server: the countdown freezes everyone, then the match starts.
4. Play to a win. The winner's title shows, then everyone is back in the lobby within about 10
   seconds.
5. Tap the terminal and open Stats: the match is counted.
6. `docker ps` shows no `minecade-game-` container.

## Troubleshooting

| Problem | Fix |
|---|---|
| "Multiplayer Connection Failed" when the lobby sends you to a game | Add your gamertag to `LAN_PLAYERS` ([why](#why-lan_players)). Check the orchestrator log for the address it used. |
| Friends can't connect at all | Check the port forwards, the firewall rules and CGNAT ([Router and firewall](#router-and-firewall)), and that `PUBLIC_HOST` resolves to your current public IP. |
| A console gets "Door" going from the lobby into a game | Bedrock 1.26.70 consoles need `PUBLIC_NAME` ([Console players](#console-players)). With it set, check `docker logs minecade-certs` for the certificate and `docker logs minecade-front` for the join (`name="<your name>"` means the console asked for HTTPS). |
| "Outdated server" or "Outdated client" | The client and `BDS_VERSION` differ. See [Updating BDS](#updating-bds-when-consoles-update). |
| Asked to trust the server every time | The `minecade-keys` volume is missing or was deleted. It is recreated on the next start; trust once more. |
| A game seems stuck | Panel: End game, or `curl -X POST http://127.0.0.1:8080/v1/end`. The orchestrator also ends a game that stays empty for 3 minutes. |
| "Couldn't start" or "failed to start" in the lobby | Read `docker compose logs orchestrator`. A port still held by Docker for a moment is retried automatically. |
| The Stats book says stats are unavailable | The orchestrator isn't answering or storage is off. Look for "stats storage is off" in its log. |
| The panel says its port is reserved | Windows reserved the port range. See `netsh interface ipv4 show excludedportrange protocol=tcp`. |
