# Maps

Every server target (the lobby, and each game under `games/<id>/`) has one or more maps. A map
is a `map.json` plus a `world/` folder (and a `preview.png`, the lobby's picture of it). Maps
aren't in git: they live in the map store beside the checkout (see "The map store" below). A map
is checked when it's published (the map editor's checklist). Servers read the published worlds
from the store, mounted into their containers; the network's build only takes each map's name,
kits and pictures, for the lobby. Each game server starts from a fresh copy of its world.

The map editor sets spawns and points in game and writes `map.json` for you; see
[editor.md](editor.md).

## map.json

```json
{
  "name": "Default",
  "spawns": [[3, 65, 0], [-3, 65, 0]],
  "spectatorSpawn": [0, 70, 0],
  "bounds": { "min": [-12, 40, -12], "max": [12, 100, 12] },
  "build": {
    "commands": [
      "fill -5 64 -5 5 64 5 white_concrete",
      "setblock 0 64 0 lime_concrete"
    ]
  }
}
```

| Field | Required | Meaning |
|---|---|---|
| `name` | yes | Shown in the game selector. |
| `draft` | no | `true` for an unfinished map: the build skips it with a warning (and skips a game whose maps are all drafts). The map editor's Publish removes it, then publishes the map. |
| `spawns` | yes | Positions (see below). The lobby needs one; a game needs one per player slot (at least `maxPlayers`), and a game with team spawns none (unless its config asks for them; then `[]` is fine). The first is also the world spawn (else the first team spawn). |
| `spectatorSpawn` | no | Where players watch from when they're out or waiting to respawn, flying in spectator mode. A map without one has them watch from its `queueSpawn` instead (see below). A game needs one or the other unless its config says otherwise. |
| `queueSpawn` | no | Where players wait for everyone to join before the game puts them at their spawns (see "The queue spawn" below). |
| `queue` | no | How they wait there: `{ "mode": "lock" \| "free", "countdown": 5 }`. `lock` (the default) keeps everyone on the spot, looking around but unable to move, and invisible with no name tags, so nobody sees the others; `free` lets them roam. `countdown` is whole seconds (1 to 60, default 5). |
| `bounds` | when `build` is used | The playable area, in whole blocks (inclusive): one box, or a list of boxes for an area of another shape (an L-shaped arena, two islands). Players outside every box are out (in games with `combat.outOfBounds: "down"`), and in the lobby go back to spawn. Spectators are kept inside the box around them all, flying over the gaps (unless the map has `spectatorBounds`). Spawns must be inside a box, and y must stay within -64 to 319. Baking works inside the box around them all. |
| `spectatorBounds` | no | Where everyone who isn't playing is kept, written like `bounds` (one box, or a list): players waiting at the queue spawn, and players who are out, waiting to respawn or watching. With it, the `spectatorSpawn` and `queueSpawn` go inside it instead of inside `bounds`, so they can stand apart from the arena (a stand beside it, a platform over the void), and a map with it needs one of the two. Someone not playing who leaves every box goes back to the spectator (or queue) spawn; `killY` and kill regions don't apply to them. Spectators who fly are kept inside the box around them all. Players in the match still go by `bounds`. Without it, everyone is kept in `bounds`. |
| `killY` | no | Anyone below this height is out (knocked off, fell into the void). Within -64 to 319. |
| `buildLimit` | no | `{ "above": y, "below": y }`, either or both: in a building game, no block goes above the `above` height or below the `below` one (each a plane, like `killY`: with `"above": 80` the highest block is at 79, with `"below": 60` the lowest is at 60). Whole numbers from -64 to 320, `above` over `below`. Set with the map editor's Kill Y tool. |
| `time` | no | A fixed time of day: the daylight cycle stops there when the server starts. `day`, `noon`, `sunset`, `night`, `midnight` or `sunrise`, or ticks from 0 to 23999. The map editor's Time tool sets it (Noon, Dusk, Midnight and Dawn are `noon`, `sunset`, `midnight` and `sunrise`; a custom time is ticks). |
| `colors` | no | `{ "water": "#RRGGBB", "grass": "#RRGGBB", "foliage": "#RRGGBB" }`, any of the three: the map's water, grass (grass blocks, tall grass, ferns) and foliage (leaves, vines) colors, the rest staying plains' own. A color like plains' is left out. Set with the map editor's Colors tool, from any biome's; see "Colors" below. |
| `stars` | no | The lobby only: `true` puts a star box around the map, so stars show in every direction, below the horizon too (Bedrock's own sky has stars only above it). Use it with a night `time`. See "The star box" in `docs/ui.md`. |
| `teamSpawns` | no | `{ "<team or role id>": [positions] }`. Team games spawn each team at its own points; before teams are dealt, players wait at every team's spawns in turn (or the plain spawns, when the map has them). The keys must be the game's team ids. |
| `points` | no | `{ "<name>": [positions] }`: named positions a game uses, such as bomb sites or mob spawns. `"<name>.<team>"` is one team's (`"flag.red"`). |
| `regions` | no | `{ "<name>": [{ "min": [x, y, z], "max": [x, y, z] }, ...] }`: named boxes, such as build plots or a floor that falls away. `"<name>.<team>"` is one team's. The name `kill` is reserved: anyone inside a `kill` box is out, the same as falling below `killY` (spectators fly over them). |
| `spaces` | no | A board's spaces (a game whose config has `map.board`, below): `[{ "id": 1, "at": [x, y, z], "next": [2], "type": "start" }, ...]`, each with its id (kept when it moves, so links survive), its position (whole x and z are the block's middle), the spaces it leads to (1, or 2-3 at a branch), its type, and `locked`, `star` and `opening` when true, and `bends`: each link's bends by the id of the space it leads to (`{ "2": [[x, y, z], ...] }`, the blocks a curving path goes through, in order; the Panel's Spaces tool only), at a fork `ways`: each way's name on its fork box button by the id of the space it leads to (`{ "2": "straight", "5": "left" }`: `left`, `straight`, `right`, `up` or `down`; a way left out is named by where it goes; the Panel only), `npc`: where the NPC who comes to the space stands (`[x, y, z, yaw, pitch]`; the Panel only), on a Shop `villager`: its Villager's looks (`{ "biome": "desert", "profession": "librarian", "level": "gold" }`, plain when left out; the Panel only), and `camera`: which way a cutscene's shots at the space look (`{ "yaw": 135, "pitch": 25, "distance": 8 }`, whole numbers, any of them), or `{ "free": true }` to keep the shots' own angles while the board camera always looks one way (Block Party's `/spacecam`, saved from a preview). Set with game Edit's Spaces tool. |
| `golems` | no | A board's golems (Block Party's Golem Gardens): four entries, golem 1 first, each `{ "post": [x, y, z, yaw, pitch], "rest": [x, y, z, yaw, pitch], "before": 11, "after": 15, "bends": [[x, y, z], ...] }`: where it stands while it's active (blocking the path from space `before` to space `after`), where it rests, and the bends of its walk between the two. All four set once any is. The Panel's Golems only (`docs/viewer.md`). |
| `requirements` | no | The map's own requirement options: for the checklist rows its game lets a map change (`map.adjustable`, below), `false` turns a row off and a number sets its count, keyed by the row's key without a team: `{ "killY": false, "regions.kill": 3 }`. Only what differs from the game's own; set in the Panel's map viewer (Map settings, Checklist Features). The checklist, Publish and game Edit all go by it. Servers never get it. |
| `kits` | no | Games only: kits of the map's own, for a game whose players pick kits. `{ "mode": "append", "list": [kits] }` adds them after the game's (a kit with the same `id` as one of the game's takes its place); `"mode": "replace"` uses only the map's. A `base` replaces the game's base kit either way. Each kit is written as in `game.config.ts`: `{ "id": "ice", "name": "Ice", "refill": "round", "items": [{ "item": "minecraft:snowball", "count": 16 }] }`. The map editor keeps it as written; there's no screen for it yet. A game whose kits are the same on every map (`kits.mapKits: false`, Siege) refuses a map's own. |
| `build.commands` | no | Console commands (no leading `/`) that build the world, run once by `npm run bake`. |
| `gameThumbnail` | no | Games only: `true` marks a map made for taking its game's picture (a minigame thumbnail map, the Panel's map viewer's Map settings): the Panel's Maps page and viewer show the game's picture for it, and the viewer can publish that picture alone (`docs/viewer.md`, "Pictures"). Servers never get it. |
| `source`, `cameras`, `mannequins`, `mannequinsInPreview` | no | Written by the map editor: where the map was cut from, its preview cameras (`{ "Camera 1": { "at": [x, y, z, yaw, pitch], "kind": "map" \| "game" } }`, the eye point and view the Camera tool saved; `"startView": false` when its Start view is off, see "Where players wait" below), and its mannequins, stand-ins for game pictures (`{ "Mannequin 1": { "at": [x, y, z, yaw], "skin": "color", "color": "red", "size": "small", "pose": "standing", "hold": "minecraft:bow" } }`, the Mannequin tool's, `size` only when it's not Normal; ids from minigame-core's `fake-looks.ts`, or for a player's saved skin "p" and a hash of their xuid), and whether the mannequins stand in its previews (`true`, the Mannequin tool's Show in previews; a preview's server then gets them as `previewMannequins`, each look worked out for its pack). Servers never get them. |
| anything else | no | Game-specific settings the game reads itself: the settings its config names (`map.settings`, below, set with the map editor's Game settings tool), each a whole number under its key (`"buildPadding": 4`), the default when it's left out. |

**Positions** are `[x, y, z]`, or `[x, y, z, yaw, pitch]` with a fixed facing in degrees (yaw -180
to 180, 0 faces south; pitch -90 up to 90 down). Whole x and z mean the middle of that block
(`[3, 65, -2]` stands at 3.5, 65, -1.5); a fraction in x or z makes it an exact point
(`[3.27, 65, -1.84]`), which is what the map editor's Spawn tool writes. y is the feet. Without a
facing, spawns face the middle of the map, and the lobby's spawn faces the terminal. Positions
and points must be inside a `bounds` box, and regions inside the box around them all (x 12.7 is
inside a max of 12). The lobby's
`terminal` point is always a block.

Servers get `map.json` without `build`, `source`, `cameras`, `mannequins`, `mannequinsInPreview`, `gameThumbnail` and `draft`, and with
`startView`: the lens (`[x, y, z, yaw, pitch]`) of the camera players wait looking through
(`runtimeMapConfig`, from the cameras; never written in a map's own `map.json`). The map store's
export writes each published world's `map.json` again when what servers get changes, so a map
published before needn't be published again. `npm run build` reports
every problem in every map at once, and warns (without stopping) about two entries of a list in
the same block.

## Colors

Every map's world is plains (checked 2026-11-19: every chunk of every published map; nothing in the
map editor changes a world's biomes, and Bedrock has no command or script to), and the client
colors water, grass and leaves by biome. A map's
`colors` give plains other colors on its servers only: wherever a server gets the map (its
published version, Edit, a preview), a small resource pack goes beside its world, `colors_pack\`
(`tools/maps/colors-pack.ts`), holding plains' client biome as vanilla has it with the map's water,
grass and foliage colors in place of its own, and the entrypoint puts it first in the world's
resource packs. Players download it as they join (once per set of colors: its ids come from its
colors). A version published before colors packs gets its pack at the store's next export.

- **Presets:** the Colors tool offers every biome's colors, as the client draws them
  (`packages/minigame-core/src/biome-colors.ts`, written by `npx tsx tools/assets/biome-colors.ts`
  from the client's vanilla packs: its client biome files for fixed colors, its color maps looked up
  by each biome's climate for the rest). Rerun it after a game update that adds biomes, and commit
  the file. A biome named in Java by another name goes by Java's (Swamp, not swampland), and the
  older ones only older worlds have by theirs (Desert Hills).
- **Only these three:** the sky, fog, underwater fog and the rest of plains' look stay plains' own.
  Spruce and birch leaves have color maps of their own in the client, so they may keep their
  colors (not checked in game yet).
- **Arena maps** (Block Party's minigames) have no colors: they're placed into their game's world, and
  show its colors.
- **The Panel's map viewer** still draws every map with plains' colors.

## The queue spawn

With a `queueSpawn`, the start of a game goes:

1. Everyone who joins waits at the queue spawn (locked in or free, by `queue.mode`). Anyone who
   falls below `killY` or leaves `bounds` (or, locked in, gets pushed off the spot) is put back.
   On a map with `spectatorBounds`, leaving those is what puts them back instead.
   Locked in, they can't fall either: a queue spawn in the air gets a barrier under it (in the
   block below, if that's air) while anyone waits there, taken away once they go to their spawns.
2. Once everyone expected is in (or the wait runs out with enough players), a countdown of
   `queue.countdown` seconds runs there ("Spawning in").
3. Everyone moves to their spawns, visible again, for the game's usual frozen countdown, then "Go!".
   If players drop below the minimum, it's back to the queue.

The map editor places it with the Spawn tool (Queue spawn, in Place into); hit its marker for Lock
in and the countdown.

## Where players wait

Before the match, best first (the user's order):

1. **The queue spawn**, when the map has one (above).
2. **A camera's view**, when it has none but has a camera with Start view on (every camera, until
   it's turned off in its form: the Camera tool, right click its marker). Of those, a map preview
   comes before a game picture, each kind in name order. Everyone waits under its lens, unable to
   move, looking through it (the free camera at its eye point, its yaw and pitch), held up on a
   barrier if it's in the air, and invisible with no name tag. Once everyone's in (and has picked
   a kit), the game's countdown runs there, still looking through it, and "Go!" puts them at
   their spawns, their own view back (a queue spawn's players go to their spawns for the
   countdown instead). A countdown that falls through leaves them locked in at the camera. A fall
   off the spot is caught within 2 ticks; the bounds don't apply to it.
3. **Their spawns**, when there's neither.

**Sharing a spot:** a locked queue and the camera view are one spot for everyone, so everyone
there is invisible with no name tag. Waiting at their spawns, players who share one with someone
(a spawn for two, a team on its one spawn) are invisible and nameless while they're together, and
seen again once they're apart; the same goes for teammates on one spawn through a best-of round's
frozen countdown, until "Go!".

**The floor:** a locked queue spawn or the camera view in the air gets a barrier in the block under
it (in place of air or a liquid, put back as it was once everyone leaves). A locked spot is only
left for being more than a block off it, never for being outside `bounds`, so a waiting room above
the map holds everyone still. A free queue spawn (or a spectator's queue spawn) outside the bounds
puts players back only when they fall 4 blocks below it or walk 32 away.

**Watching from the queue spawn:** a map with a `queueSpawn` and no `spectatorSpawn` has players
who are out (or waiting to respawn), late joiners who spectate, and players past the game's limit
wait at the queue spawn instead: on foot in adventure mode, with empty hands, seen by others but
without a name tag (whatever `queue.mode` says). A fall below `killY` or a step out of `bounds` puts
them back there (on a map with `spectatorBounds`, a step out of those). A preview's fake players go where players would: in the queue while waiting, at
their spawns in the match, and when out at the queue spawn on foot, or floating at the spectator
spawn, unseen as a player in spectator mode is.

**Name tags:** while players wait (at their spawns, or in a free queue) their gamertags show. During
the match they're hidden, players' and a preview's fake players' alike, unless the game's config has
`nameTags: true` (then team games show them in the team's color).

## What a game's maps need

A game says what its maps must have in the `map` block of its `game.config.ts`. The build checks
every map against it, and the map editor shows it as each map's checklist:

```ts
map: {
  spawns: { min: "maxPlayers" },   // the default; a number also works
  teamSpawns: { perTeam: 5 },      // or true for at least one per team
  spectatorSpawn: true,
  queueSpawn: true,                // only when every map must have one
  killY: true,
  buildLimit: true,                // both sides; or { above: true } for one
  bounds: true,
  points: { bombA: { label: "Bomb site A" }, bombB: { label: "Bomb site B", count: 1 } },
  regions: { buyZone: { label: "Buy zone", perTeam: true } },
}
```

A region can ask for big enough boxes: `minSize: 24` means every box spans at least 24 blocks along
each side (Build Swap's build area). A smaller box doesn't count toward the region's `count`, the
build names it as a problem, and the map editor's region tool won't save one. `maxSize: 80` is the
other way: a box bigger than 80 blocks along any side doesn't count, and the checklist says so
(Build Swap's arena). `inside: "arena"` asks for every box to be inside a box of the `arena` region,
and `spawns: { min: 1, inside: "arena" }` the same of every spawn; the checklist names any that
stick out, once the map has that region.

**Per-map settings:** `settings` names numbers the game reads from each map, which the map
editor's Game settings tool sets (a game never needs a tool of its own for them):

```ts
settings: { buildPadding: { label: "Build padding", hint: "how far builders and voters can go past a boundary", default: 2, min: 0, max: 32, unit: "blocks" } },
```

Each is a whole number from `min` to `max`, kept in `map.json` under its key; a map that leaves it
out plays with `default`. The game reads it with `this.mapSetting("buildPadding")`. The build
checks a map's value fits, and a setting's key can't be one `map.json` already has.

**Requirement options:** `adjustable` names the checklist rows each map can change, by the row's
key without a team, and how: `off: true` lets a map turn the row off, and `min` and `max` let it ask
for another count (rows with one: spawns given as a number, points, regions, team spawns per team).
Rows left out are fixed, and the game's code must work with every value it allows (a map without
Kill Y needs another way out):

```ts
killY: true,
regions: { kill: { label: "Kill region" } },
adjustable: { killY: { off: true }, "regions.kill": { min: 1, max: 3 } },
```

A map makes its choices in the Panel's map viewer (Map settings, Checklist Features; game Edit has no
screen for them), kept in `map.json` as `"requirements"`, and its checklist follows: a row turned
off goes, a count set replaces the game's. The build checks each key names a row, a range holds
the game's own count, and a borrowing game counts on a lender's row only down to the fewest a
lender's map can be left with (0 when it can be turned off). Probe's maps can turn off the
spectator or queue spawn, as a test of it.

**Boards:** `board` gives a game's maps spaces (minigame-core's board kit, `src/board`; Block
Party's is `BLOCK_PARTY_BOARD`): the space types with their share of the board, block and color
(the first is Start), the fewest spaces the checklist asks for, and the placement rules the dealer
keeps and the board check warns about. Both editors then offer the Spaces tool (game Edit's and
the Panel's), the checklist has a **Spaces** row, Publish refuses the board's errors (one Start, every
space reachable and leading back to the loop, no dead ends, enough Star candidates, two opening
spots) and its warnings show (shares off target, Reds in a row, Wardens or Versus too close, a
long stretch with no Item, shortcuts saving too much or too little, Star candidates bunched).

A region can also ask for an exact footprint: `footprint: [40, 60]` means every box is 40 by 60
blocks across, either way round, any height (Block Party's arena slot). `maxFootprint: [40, 60]`
asks for at most that across, either way round, and `maxHeight: 48` for at most that tall (an
arena map's Arena box, below); a box past either doesn't count, and the checklist says so.

`perTeam` entries are needed once for every team the game can have (`"buyZone.red"`,
`"buyZone.blue"`). A point's `types` are what each of its markers is for, picked from a **Type**
list on the marker's screen and kept the same way (`"<name>.<type>"`): Block Party's
`chris: { label: "Chris", types: [{ id: "pregame", name: "Pre-game" }] }` is the checklist row
"Chris (Pre-game)" and the map key `"chris.pregame"`, and each type can ask its own `count`
(default 1). One `map.adjustable` choice (`"points.chris"`) covers every type, as it covers every
team. The short forms still work: `points: ["bombA", "bombB"]`, `regions: ["floor"]`,
`teamSpawns: true`.

**Plain spawns in team games:** a game that asks for `teamSpawns` and doesn't name `spawns` has no
plain spawns: its maps need none, and the map editor's Spawn tool only places team spawns (its Team
list), the spectator spawn and the queue spawn. Naming `spawns` (`spawns: {}` for one, used while
players wait) turns them back on, with **No team** in that list. `spawns: false` turns them off in
any game. The `points` a game names are placed with the map editor's Game marker tool.

**Where players watch from:** a game that names neither `spectatorSpawn` nor `queueSpawn` needs one
or the other (the checklist's "Spectator or queue spawn" row): a map with only a queue spawn passes
and previews, and its players watch from there. Naming either asks for exactly what's named:
`spectatorSpawn: true` for one, both for both, and `spectatorSpawn: false` for a game that needs
neither.

**Markers:** `marker` says how the map editor draws a list's entries: `"player"`, a mannequin (the
default for every kind of spawn); `"post"`, a thin post with a square head (the default for points,
such as the lobby's terminal); or `{ model: "<name>" }`, the game's own model. It goes on a point
(`points: { terminal: { marker: { model: "terminal" } } }`), on `spawns: { marker }`,
`teamSpawns: { marker }`, and on `spectatorSpawn` and `queueSpawn` as `{ marker }` instead of
`true`. A model is two files in the game's folder (the lobby's: `lobby/markers/`):
`markers/<name>.geo.json` (a Bedrock entity geometry, its feet at the entry's spot and its front
facing the entry's facing) and `markers/<name>.png`, its texture (or `markers/<name>.texture`,
holding a texture path of Minecraft's such as `textures/blocks/gold_block`: Block Party's Spaces
tool draws each space as `space_<type>`, which `tools/blockparty/space-pack.ts` writes). Names are lowercase letters,
digits and `_`. The map editor adds every game's models to its resource pack when it starts, draws
them on the markers and on the aim cursor while one is placed, and draws a model it doesn't have
as a post. Its markers can be hit anywhere on the model: the editor's behavior pack gets a hitbox
for each, sized from its cubes. A team's markers take the team's color on the model's bones named `tint` (Bridges' hole
colors its rim), drawn fully lit so they show in the dark; the rest keeps the texture's colors.
Markers draw both sides of every face, so a flat cube (a size of 0) needs only one face: two
faces on the same plane flicker over each other.

**Building games** (a `build` block in `game.config.ts`, Bridges) play in survival mode. Players
place blocks only inside a `bounds` box (above `killY`, outside kill regions, within the map's
`buildLimit`), never inside a region
the game names in `build.noBuild`, and break only blocks placed during the match (nothing drops).
A name there covers its per-team lists too, so `noBuild: ["spawnGuard"]` closes `spawnGuard.red`
and `spawnGuard.blue` to everyone. Draw those regions with the map editor's region tool (Save as,
then the region from the list, such as Spawn guard (Red)); they show in each team's color, and in
the Boundaries view.

**Bridges** needs team spawns, bounds, a build limit, a spectator or queue spawn, and per team the
two entries below. A fall out of the bounds is a fall into the void, so kill Y is optional; a
queue spawn on a stand beside the arena goes in `spectatorBounds` (the Region tool's Spectators).
Per team:
- a `hole.<team>` point at the **middle of the hole's floor**, in the pit the map has for it. The
  game stands the hole there: 3 blocks square and 3 tall, black inside, its rim a ring in the
  team's color, drawn fully lit so it looks the same in the dark as in daylight. Each of its sides,
  its floor and its rim is one flat face, drawn from both sides. Nobody can build in the hole or
  anywhere above it. The editor draws the point as the same hole, its rim in the team's color.
- a `spawnGuard.<team>` region around the team's spawn (and its hole), where nobody builds.

**Siege** needs team spawns (one per team at least; up to four players share a team's spawns, so
give each team a few), bounds, a spectator or queue spawn, and a Flag (Gunfight) point: Siege
never uses it, but Gunfight plays Siege's maps and takes a round there when its time runs out
(docs/ui.md, "Gunfight"). Players who are out watch from there
until the next round. Water anywhere on the map hurts every class but the Seaman, a heart a second,
so a moat or a pool is part of the map's design. Its classes are the same on every map: a Siege map
can't have `kits` of its own (the build and the editor's checklist refuse them).

**Build Swap and Guess the Build** play the same maps (Guess the Build borrows Build Swap's, and can
have its own). A map is one player's place, and the game copies it for everyone at the start:

- **Arena** (Arena in the map editor's Region list): one box around everything one player needs, at
  most 80 blocks on a side. It's what gets copied.
- **Build area** (Build area in the Region list): one box inside the arena, at least 24 blocks on
  every side, where that player builds. Put a floor under it rather than inside it: players can
  change every block inside it, and nothing outside it (`/floor` lays the block in hand across its
  bottom layer, and the selection wand with `/set`, `/replace` and `/fix` works inside it).
- **Spawn:** one, inside the arena, facing the build if you like: its player starts there, and
  everyone stands there to look at (and vote on) that build.
- **A spectator or queue spawn**, where spectators watch and players wait.

**The copies:** once the prompt form is done, the game copies the arena's blocks once for each
player in the match, side by side with no gap: the map's own arena is the first, and the copies go
east (+x) of it in rows of 3 (the square grid 8 players need), the rows going south (+z). So keep
the arena's east and south sides clear of anything else on the map (a queue platform belongs west
or north of it, or above), and make the arena as wide as the space you want between builds. The
editor shows only the one; previews copy it like a real match. Every copy stays loaded for the
whole match (a ticking area each; the server has room for 300 chunks in all, hence the size limit:
docs/spike-results.md, "Arena tiles"). A map with `bounds` gets each copy as another bounds box.
Liquids that run out of a build area are cleared from the block-thick shell around it. Builders are
kept within 2 blocks of their build area unless the map sets its own **Build padding**
(`"buildPadding"`, 0 to 32), and put back as soon as they're past it unless the map sets a **Return
delay** (`"returnDelay"`, 0 to 30 seconds); both with the map editor's Game settings tool. Voters
are kept within the same padding of the build being voted on, and always put back at once.

**Paintball** needs team spawns for Red and Blue (at least 2 each), bounds, at least 8 Power-up spots (the Game marker
tool's Power-up spot list, drawn as the floating white rifle players see), and a spectator or queue
spawn, where players wait out their 3 second respawn. Two power-ups are out at a time, never on the
same spot, so spread the spots around the arena. Balls paint everything inside the bounds in the
teams' colors (full blocks become concrete; see "Paintball" in [ui.md](ui.md)), so build the arena
from blocks that look good painted. Red or blue concrete (its stairs and slabs) and red or blue
carpet count as that team's paint from the start: players walk faster or slower on them, so leave
them out unless that's what you want. The map itself never changes: every match starts from a
fresh copy.

**The lobby** declares its own in `lobby/lobby.config.ts`: one spawn and the `terminal` point
(the middle block of the terminal's 3x3 console; the hologram floats above it). `LOBBY_MAP` in
`.env` picks which published lobby map is the live lobby (default `spaceship`), and the Panel has a
picker for it on the Servers page. A restart applies it.

### Arena maps

A game can have maps it places into its own world while it plays, such as Block Party's minigame
arenas, laid into the board's arena slot each time a minigame comes up. Each kind is an arena in
the game's config, with what its maps need:

```ts
arenas: [
  {
    id: "hotfloor",
    name: "Hot Floor",
    maxPlayers: 4,
    box: { footprint: [40, 60], height: 48 },
    map: { spawns: { min: 4, inside: "structure" }, spectatorSpawn: true, regions: { floor: { label: "Floor (tiles)" } } },
  },
],
```

- **Its own entry:** each arena is an entry of its own in the map editor's list and on the Panel's
  Maps page, after its game: **Hot Floor (Block Party)**, kept in the map store as
  `blockparty-hotfloor` (`<game>-<id>`, so an arena's id is lower case letters and digits). Its maps
  are made, checked and published there like any map, against the arena's own checklist.
- **The Arena box:** every arena map has one more region, **Arena** (`structure` in map.json), one
  box no bigger than the arena's `box` (at most `footprint` across, either way round, and `height`
  tall). It's what the game places: build the arena inside it, and put everything the arena's
  checklist asks for inside it too (`inside: "structure"` makes the checklist check a region or the
  spawns).
- **Publish** writes the box out of the world as a structure, `structure.mcstructure`, beside the
  published world (`tools/maps/structure.ts`, no server needed). A version published before this
  existed gets its structure at the store's next export.
- **The game's servers** get every published map of each of its arenas when they start: the build
  writes `arenas.json` into the game's template (each arena's entry), and the entrypoint copies each
  structure into the game's behavior pack as `arena:<arena>_<n>` and passes the maps' `map.json`
  in the `arenas` server variable (`ctx.vars.arenas`, by arena). A new Publish needs no Start: the
  next game has it. A Preview of the game brings its own copy of them.
- **In the game,** minigame-core's `placeArena` says where the map's markup lands once its box is
  placed at a spot, turned a quarter or not (`turnsToFit` says which fits a slot): positions,
  facings and boxes, so the game reads the map's spawns, points and regions as usual. Its time of
  day and its Start view camera come along.
- **No Preview of its own:** an arena map only plays inside its game, so Preview on one says so;
  publish it and preview or play the game instead.
- **One each:** the game plays one map per arena; the build warns about a second.
- The blocks pack's cut keeps the custom blocks arena maps use, as it does the game's own maps'.

### Borrowing another game's maps

A game can play another game's published maps as they are, beside any of its own, by naming that
game in `map.borrow`. Gunfight plays Siege's, and Gun Game plays One in the Quiver's:

```ts
map: { teamSpawns: true, bounds: true, borrow: ["siege"] },
```

- The build lists the other game's published maps after the game's own (each in `registry.json`
  with `owner`, the game it belongs to, and that game's preview), and refuses two maps with the
  same id. It also checks that the other game asks at least what this one asks of a map
  (`uncoveredRequirements`), so any map it publishes will do: Siege's team spawns, bounds,
  spectator or queue spawn and Flag (Gunfight) point are all Gunfight needs. Siege never uses the
  flag; it asks for one so its maps carry it for Gunfight.
- A borrowed map stays its own game's: it's made, edited and published there, and Gunfight gets
  each new version of it with Siege's next publish. Its world is published under its owner, so the
  orchestrator looks it up there and starts the server with `MAP_GAME` (the entrypoint reads
  `/maps/<MAP_GAME>/<map>/<version>`).
- In the map editor, Preview can play a borrowed map as the game that borrows it ("Play as": see
  docs/editor.md, "Preview").
- A game playing only borrowed maps has none of its own to take its picture on yet: the build
  warns, and the lobby shows the stand-in picture. So does a game with no picture taken yet: a
  missing picture never keeps the network from starting.

To give a game a map of its own built from another game's, port it instead: the Panel's **Port to
another game** (docs/viewer.md) copies the map's world, and nothing else of it, into a new draft
map of that game.

## The map store

The maps and the games' pictures are kept in `C:\dev\minecade\maps\`, beside the checkouts, and
never go to GitHub. It's `..\maps` from the repo root, so the main checkout and every
`network-<topic>` worktree see the same one; `MAP_STORE` in `.env` puts it somewhere else.

| In the store | What it is |
| --- | --- |
| `working\<target>\<map>\` | The map the map editor works on: `map.json`, `preview.png`, `world\`. `<target>` is `lobby`, a game id, or a game's arena (`blockparty-hotfloor`, "Arena maps" above). |
| `working\<game>\icon.png` | The game's picture, taken with the editor's Camera tool. It needs no Publish: every export takes the saved one (below). |
| `maps.db` | Every map's versions and which one is published (node:sqlite). A version is the map's folder as it was; files that didn't change are stored once. |
| `published\catalog\` | What the network's build reads: each published map's card (`<target>\<map>.json`: its name, its kits, and the custom blocks its world uses, for the network's cut of the blocks pack), its preview (`<target>\<map>.png`), and each game's picture (`<game>\icon.png`). |
| `published\worlds\` | What the servers read, mounted at `/maps` in the lobby, the orchestrator and every game: each published version in a folder of its own (`<target>\<map>\<version>\`, the world with Beta APIs on and `map.json` as servers read it, and an arena map's `structure.mcstructure`), and `index.json`, which names each map's published version. |
| `backups\` | A copy of `maps.db` after every publish and delete, the newest 30. |

The map editor keeps a version each time it saves the world and each time it stops, and Publish
points the map at its newest version. The store keeps every published version and the newest 20
others of each map. A deleted map keeps its versions too.

```
npm run maps -- list                          the published maps
npm run maps -- versions <target> <map>       a map's versions, the newest first
npm run maps -- restore <target> <map> <n>    put version n back (close the map in the editor first), then Publish it
npm run maps -- export                        write published\ again (only what changed)
npm run maps -- backup                        copy maps.db into backups\
npm run maps -- import [<checkout>]           take the maps out of a git checkout (HEAD's come in published)
```

`published\` is written from `maps.db` on every Publish, every Delete and every Panel Start, and
only what changed is written: a version's folder never changes once it's there, and a catalog file
is rewritten only when its bytes do. A server that starts while the index changes reads the old
one or the new one, and both versions are there (the one before the published one stays; older
ones go).

Each game's picture in `published\catalog\` is the one saved in `working\<game>\icon.png`,
whether or not any of its maps was published since: a minigame thumbnail map, the map a game's
picture is taken on, is a draft that's never published. A new or changed picture is kept in
`maps.db` (and backed up) as it's written, so the lobby shows it from the network's next start.

The Docker build gets `published\catalog\` as a second build context (`maps` in
`docker-compose.yml`), and compose mounts `published\worlds\` read-only at `/maps` in the lobby
and the orchestrator, which gives every game container the same folder. So what a Publish needs
before the lobby shows it:

| Changed | Start the network |
| --- | --- |
| The world, or anything else in `map.json` (spawns, bounds, regions, settings) | The build is all cache and finishes in seconds; the next game runs the new version, and the lobby its own from its next start. |
| A new map, a map's id, name or kits, a picture, a deleted map, or a world that now uses a custom block it didn't | The build runs again: for the lobby's lists and pictures, or the network's cut of the blocks pack (`packs/blocks/README.md`). |

The Panel's Start writes `published\` first; before a `docker compose up --build` by hand, run
`npm run maps -- export`. A fresh clone has no maps: restore `maps.db` from a backup into the
store and run the export.

## Baking a map

```
npm run bake -- <target> <map>     for example: npm run bake -- lobby main
npm run bake -- --all              every map with a "build" section
```

Baking starts a temporary server (no ports published) on an empty void world, runs the
`build.commands` inside `bounds`, and replaces the map's `world\` in the store with the result.
Baked worlds are always noon, with no weather, mob spawning, fire spread or mob griefing. Publish
the map in the map editor to put it in the lobby.

The bake stops on any command error (bad syntax, unknown block, more than 32768 blocks in
one `fill`) and quotes the server's message. Add `--verbose` to watch the server console.

## Using a world built in the client

You can build a map by hand in Minecraft instead:

1. Build it in a creative world.
2. Copy that world's folder (from `minecraftWorlds/`) to the store's
   `working\<target>\<map-id>\world\`.
3. Write a `map.json` without a `build` section beside it.
4. Open it in the map editor and Publish it.

The map editor's Select mode does all of this for you from a box drawn around part of a world.

The build turns on the Beta APIs experiment in the shipped copy, which every Minecade pack needs.
