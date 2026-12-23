#!/usr/bin/env bash
# Server entrypoint: prepares one BDS instance from the built templates, then execs BDS so it
# owns stdin. Every start copies the world fresh; resetting a server means a new container.
#   GAME, MAP       what to run: the packs in /templates/servers/$GAME, and the map's published
#                   version from /maps (the map store's published\worlds\, mounted read-only:
#                   /maps/index.json names each map's version, in /maps/$GAME/$MAP/<version>). A
#                   template holding the map itself (/templates/servers/$GAME/maps/$MAP, a map
#                   editor's preview) runs that instead. A map with colors has a colors_pack/ beside
#                   its world, added to the world's resource packs.
#   MAP_GAME        the game whose published worlds hold the map, when it isn't GAME (a map the
#                   game borrows from another: Gunfight plays Siege's, in /maps/siege/$MAP)
#   SERVER_ID       how the orchestrator knows this server ("lobby", or the session id)
#   SERVER_PORT     TCP signaling and UDP game port (the same number inside and outside)
#   TRANSPORT       http | log (must match the orchestrator)
#   IDENTITY        name of this server's saved identity key in /keys (default: SERVER_ID)
#   PUBLIC_NAME     the host name players outside the LAN are transferred to (the front has its
#                   certificate); empty: PUBLIC_HOST's IP
#   ORCH_URL, LAN_HOST, PUBLIC_HOST, LAN_PLAYERS, ALLOW_LIST, LOBBY_PORT, SESSION_ID,
#   EXPECTED_PLAYERS, MAX_PLAYERS, SERVER_NAME, DEV_MIN_PLAYERS, DEV_DEMO_GAMES, DEV_TEST_GAMES,
#   DEV_HOLO_PREVIEW, WATCHER_GAMERTAG, GAME_SETTINGS
#   AWAIT_START     set by the orchestrator for a game booted ahead (while a player looks at its
#                   screen): the game builds its match once the start's settings and players come.
#   PREVIEW         set by the map editor's Preview (tools/editor/preview-session.ts): the map's label,
#                   shown in the game's mode box top center.
#   PREVIEW_FAKES   set by Preview too: how many fake players the match starts with.
#   GUEST_LOBBY_PORT  set by Preview too: where players outside LAN_PLAYERS (the editor's guests)
#                   go home, the editor lobby's second entrance, since LOBBY_PORT there is Edit's.
#   EDITOR_MODE     set by the map editor (tools/editor): its host stages the map being edited in
#                   /editor (world/, map.json, editor.json). Players get creative mode, and the allow
#                   list is always on: LAN_PLAYERS, plus EDITOR_GUESTS (the guests set on the
#                   Panel, passed to the editor lobby and Select only, never Edit).
set -euo pipefail
cd /bds

# Each step's time for the start's timings (the orchestrator reads these lines: timeline.ts).
step() { echo "[minecade] step $1 $(date +%s%3N)"; }
step entrypoint

: "${GAME:?GAME is required}"
: "${MAP:?MAP is required}"
: "${SERVER_ID:?SERVER_ID is required}"
SERVER_PORT="${SERVER_PORT:-19132}"
TRANSPORT="${TRANSPORT:-http}"
ORCH_URL="${ORCH_URL:-http://orchestrator:8080}"
TEMPLATE="/templates/servers/${GAME}"

fail() { echo "[minecade] $*" >&2; exit 1; }
if [[ -n "${EDITOR_MODE:-}" ]]; then
  MAP_DIR=/editor
elif [[ -d "${TEMPLATE}/maps/${MAP}" ]]; then
  MAP_DIR="${TEMPLATE}/maps/${MAP}"
else
  [[ -f /maps/index.json ]] || fail "no published maps at /maps (the map store's published\\worlds\\ isn't mounted)"
  MAP_GAME="${MAP_GAME:-$GAME}"
  version="$(jq -r --arg game "$MAP_GAME" --arg map "$MAP" '.[$game][$map] // empty' /maps/index.json)"
  [[ -n "$version" ]] || fail "${MAP_GAME}/${MAP} isn't published (not in /maps/index.json): publish it in the map editor"
  MAP_DIR="/maps/${MAP_GAME}/${MAP}/${version}"
fi
[[ "$TRANSPORT" == "http" || "$TRANSPORT" == "log" ]] || fail "TRANSPORT must be http or log, got: $TRANSPORT"
[[ -f "$MAP_DIR/world/level.dat" ]] || fail "no world template at $MAP_DIR/world"

set_prop() { # key value: replace an uncommented key, or append it
  if grep -qE "^$1=" server.properties; then
    sed -i -E "s|^$1=.*|$1=$2|" server.properties
  else
    echo "$1=$2" >> server.properties
  fi
}

resolve_ipv4() { # auto | IPv4 literal | hostname (server-udp-ports needs a literal IP)
  local host="$1"
  if [[ "$host" == "auto" ]]; then
    curl -fsS --max-time 10 https://api.ipify.org
  elif [[ "$host" =~ ^[0-9]+(\.[0-9]+){3}$ ]]; then
    echo "$host"
  else
    getent ahostsv4 "$host" | awk 'NR==1 { print $1 }'
  fi
}

csv_json() { # "a, b,,c" -> ["a","b","c"]
  jq -cn --arg s "${1:-}" '$s | split(",") | map(gsub("^\\s+|\\s+$"; "")) | map(select(length > 0))'
}

PUBLIC_IP="$(resolve_ipv4 "${PUBLIC_HOST:-auto}" || true)"
LAN_IP="$(resolve_ipv4 "${LAN_HOST:?LAN_HOST is required}" || true)"
[[ -n "$PUBLIC_IP" ]] || fail "could not resolve PUBLIC_HOST=${PUBLIC_HOST:-auto}"
[[ -n "$LAN_IP" ]] || fail "could not resolve LAN_HOST=${LAN_HOST}"

# --- server.properties -------------------------------------------------------------------
set_prop server-name "${SERVER_NAME:-Minecade ${GAME}}"
set_prop level-name active
set_prop server-port "$SERVER_PORT"
# One UDP port shared by all clients, advertised on the public IP. LAN clients still connect.
# BDS 1.26.70 deprecated the IP prefix in server-udp-ports for server-public-ip.
set_prop server-public-ip "$PUBLIC_IP"
set_prop server-udp-ports "${SERVER_PORT}:${SERVER_PORT}"
set_prop transport nethernet
set_prop max-players "${MAX_PLAYERS:-10}"
set_prop enable-lan-visibility false
set_prop online-mode true
# Needed for console scriptevent and tickingarea. Players join as members, not operators.
set_prop allow-cheats true
set_prop default-player-permission-level member
if [[ -n "${EDITOR_MODE:-}" ]]; then
  # Everyone builds in creative; the editor's host ops the map editors when they join.
  set_prop gamemode creative
  set_prop force-gamemode false
else
  set_prop gamemode adventure
  set_prop force-gamemode true
fi
set_prop difficulty peaceful
set_prop view-distance 10
set_prop tick-distance 4
set_prop content-log-console-output-enabled true
set_prop content-log-level info
set_prop emit-server-telemetry false

[[ -n "${EDITOR_MODE:-}" ]] && ALLOW_LIST="${LAN_PLAYERS:-},${EDITOR_GUESTS:-}"
if [[ -n "${EDITOR_MODE:-}" || -n "${ALLOW_LIST:-}" ]]; then
  csv_json "$ALLOW_LIST" | jq 'map({name: ., ignoresPlayerLimit: false})' > allowlist.json
  set_prop allow-list true
else
  set_prop allow-list false
fi

# --- Server identity ---------------------------------------------------------------------------
# Without a saved key BDS makes up a new identity at every start, and players must accept server
# trust again each time. Keys live in the shared /keys volume, one per role ("lobby", "game"),
# so every game container on the game port keeps the same identity.
if [[ -d /keys ]]; then
  key="/keys/${IDENTITY:-$SERVER_ID}.pem"
  if [[ ! -s "$key" ]]; then
    openssl ecparam -name secp384r1 -genkey -noout -out "$key.tmp"
    mv "$key.tmp" "$key"
    echo "[minecade] created server identity key $key"
  fi
  mkdir -p keys
  cp "$key" keys/server_identity_key.pem
else
  echo "[minecade] no /keys volume: this server gets a new identity at every start" >&2
fi
step settings

# --- World: a fresh copy of the template ---------------------------------------------------
rm -rf worlds/active
mkdir -p worlds
cp -r "$MAP_DIR/world" worlds/active
step world

# --- Packs: keep the manifest and script built for TRANSPORT -------------------------------
# The network's image has the shared packs (blocks, core, guns, armor) in BDS's own pack folders
# already; a template holds only its server's own packs (the map editor's carry the shared ones
# too), copied in here. The world's pack lists come with the template (the build writes them,
# shared packs included, tools/build/packs.ts writePackLists); a template without them gets them
# made here from what it holds.
pack_ref() { # manifest.json -> one world pack list entry
  jq -c '{pack_id: .header.uuid, version: .header.version}' "$1"
}

packs='[]'
if [[ -d "$TEMPLATE/behavior_packs" ]]; then
  for src in "$TEMPLATE"/behavior_packs/*/; do
    [[ -d "$src" ]] || continue
    dest="behavior_packs/minecade_$(basename "$src")"
    rm -rf "$dest"
    cp -r "$src" "$dest"
    # A pack with scripts comes with a manifest and a bundle per transport; one without (the shared
    # blocks pack) comes as it is.
    if [[ -f "$dest/manifest.${TRANSPORT}.json" ]]; then
      mv "$dest/manifest.${TRANSPORT}.json" "$dest/manifest.json"
      rm -f "$dest"/manifest.*.json
      find "$dest/scripts" -name 'main.*.js' ! -name "main.${TRANSPORT}.js" -delete
    fi
    [[ -f "$TEMPLATE/world_behavior_packs.json" ]] || packs="$(jq -c --argjson ref "$(pack_ref "$dest/manifest.json")" '. + [$ref]' <<< "$packs")"
  done
fi
if [[ -f "$TEMPLATE/world_behavior_packs.json" ]]; then
  cp "$TEMPLATE/world_behavior_packs.json" worlds/active/world_behavior_packs.json
else
  echo "$packs" > worlds/active/world_behavior_packs.json
fi

# Resource packs exist only when they have content (the build skips empty ones), and players are
# asked to download them, so require them only when there are any.
rpacks='[]'
if [[ -d "$TEMPLATE/resource_packs" ]]; then
  for src in "$TEMPLATE"/resource_packs/*/; do
    [[ -d "$src" ]] || continue
    dest="resource_packs/minecade_$(basename "$src")"
    rm -rf "$dest"
    cp -r "$src" "$dest"
    [[ -f "$TEMPLATE/world_resource_packs.json" ]] || rpacks="$(jq -c --argjson ref "$(pack_ref "$dest/manifest.json")" '. + [$ref]' <<< "$rpacks")"
  done
fi
if [[ -f "$TEMPLATE/world_resource_packs.json" ]]; then
  cp "$TEMPLATE/world_resource_packs.json" worlds/active/world_resource_packs.json
else
  echo "$rpacks" > worlds/active/world_resource_packs.json
fi
# The map's colors (map.json "colors"): a pack beside its world that gives plains, the biome every
# map is, the map's water, grass and foliage (tools/maps/colors-pack.ts), first in the list.
rm -rf resource_packs/minecade_map_colors
if [[ -f "$MAP_DIR/colors_pack/manifest.json" ]]; then
  cp -r "$MAP_DIR/colors_pack" resource_packs/minecade_map_colors
  jq -c --argjson ref "$(pack_ref resource_packs/minecade_map_colors/manifest.json)" '[$ref] + .' worlds/active/world_resource_packs.json > worlds/active/world_resource_packs.json.new
  mv worlds/active/world_resource_packs.json.new worlds/active/world_resource_packs.json
fi
set_prop texturepack-required "$([[ "$(jq length worlds/active/world_resource_packs.json)" -gt 0 ]] && echo true || echo false)"
step packs

# --- Arena maps: maps the game places into its world (minigame-core's arena-map.ts) ----------
# The template's arenas.json names, for each of the game's arenas, the map editor entry its maps
# are under (Block Party's minigames: {"hotfloor": "blockparty-hotfloor"}). Every published one's
# structure (its Arena box, written at Publish) goes into the game's behavior pack as
# arena:<arena>_<n>, and its map.json into the "arenas" server variable with that name. They come
# from /maps, or from the template's own arena-maps/ (laid out the same), which a preview brings.
arenas='{}'
if [[ -f "$TEMPLATE/arenas.json" ]]; then
  arena_root=/maps
  [[ -f "$TEMPLATE/arena-maps/index.json" ]] && arena_root="$TEMPLATE/arena-maps"
  game_pack="behavior_packs/minecade_${GAME}_bp"
  if [[ -f "$arena_root/index.json" && -d "$game_pack" ]]; then
    mkdir -p "$game_pack/structures/arena"
    while IFS=$'\t' read -r arena target; do
      n=0
      while IFS=$'\t' read -r map version; do
        src="$arena_root/$target/$map/$version"
        if [[ ! -f "$src/structure.mcstructure" || ! -f "$src/map.json" ]]; then
          echo "[minecade] the arena map $target/$map has no structure.mcstructure (publish it again): left out" >&2
          continue
        fi
        n=$((n + 1))
        cp "$src/structure.mcstructure" "$game_pack/structures/arena/${arena}_${n}.mcstructure"
        arenas="$(jq -c --arg arena "$arena" --arg map "$map" --arg structure "arena:${arena}_${n}" --slurpfile config "$src/map.json" \
          '.[$arena] += [{map: $map, structure: $structure, config: $config[0]}]' <<< "$arenas")"
      done < <(jq -r --arg target "$target" '(.[$target] // {}) | to_entries[] | "\(.key)\t\(.value)"' "$arena_root/index.json")
    done < <(jq -r 'to_entries[] | "\(.key)\t\(.value)"' "$TEMPLATE/arenas.json")
  fi
  echo "[minecade] arena maps: $(jq -r 'if length == 0 then "none" else to_entries | map("\(.key) \(.value | length)") | join(", ") end' <<< "$arenas")"
fi
step arenas

# --- Script config ---------------------------------------------------------------------------
mkdir -p config/default
modules='["@minecraft/server-gametest","@minecraft/server","@minecraft/server-ui","@minecraft/server-admin","@minecraft/server-editor","@minecraft/debug-utilities"]'
if [[ "$TRANSPORT" == "http" ]]; then
  # server-net may only reach this server's own link on the orchestrator.
  jq -n --argjson modules "$modules" --arg uri "${ORCH_URL%/}/v1/servers/${SERVER_ID}/" \
    '{allowed_modules: ($modules + ["@minecraft/server-net"]), module_permissions: {"@minecraft/server-net": {allowed_uris: [$uri]}}}' \
    > config/default/permissions.json
else
  jq -n --argjson modules "$modules" '{allowed_modules: $modules}' > config/default/permissions.json
fi

# Lists and objects are passed as JSON strings; minigame-core parses them.
map_config='{}'
[[ -f "$MAP_DIR/map.json" ]] && map_config="$(jq -c . "$MAP_DIR/map.json")"
role="game"
[[ "$GAME" == "lobby" ]] && role="lobby"
[[ -n "${EDITOR_MODE:-}" ]] && role="editor"
# The map editor's settings (tools/editor writes them), or none.
editor_info=""
[[ -n "${EDITOR_MODE:-}" ]] && editor_info="$(jq -c . /editor/editor.json)"
# The lobby's game screen choices ({"teams":"random"}), or none.
game_settings="${GAME_SETTINGS:-}"
[[ -n "$game_settings" ]] || game_settings='{}'
jq -n \
  --arg serverId "$SERVER_ID" \
  --arg role "$role" \
  --arg game "$GAME" \
  --arg map "$MAP" \
  --arg sessionId "${SESSION_ID:-}" \
  --arg orchestratorUrl "$ORCH_URL" \
  --arg transport "$TRANSPORT" \
  --arg lanHost "$LAN_IP" \
  --arg publicHost "${PUBLIC_NAME:-$PUBLIC_IP}" \
  --argjson serverPort "$SERVER_PORT" \
  --argjson lobbyPort "${LOBBY_PORT:-19132}" \
  --arg lanPlayers "$(csv_json "${LAN_PLAYERS:-}")" \
  --arg expectedPlayers "$(csv_json "${EXPECTED_PLAYERS:-}")" \
  --arg mapConfig "$map_config" \
  --arg devMinPlayers "${DEV_MIN_PLAYERS:-}" \
  --arg devDemoGames "${DEV_DEMO_GAMES:-}" \
  --arg devTestGames "${DEV_TEST_GAMES:-}" \
  --arg devHoloPreview "${DEV_HOLO_PREVIEW:-}" \
  --arg preview "${PREVIEW:-}" \
  --arg previewFakes "${PREVIEW_FAKES:-}" \
  --arg guestLobbyPort "${GUEST_LOBBY_PORT:-}" \
  --arg watcher "${WATCHER_GAMERTAG:-}" \
  --arg settings "$game_settings" \
  --arg arenas "$arenas" \
  --arg awaitStart "${AWAIT_START:-}" \
  --arg editor "$editor_info" \
  '$ARGS.named' > config/default/variables.json

echo "[minecade] ${SERVER_ID}: ${GAME}/${MAP} on port ${SERVER_PORT}, transport ${TRANSPORT}, public ${PUBLIC_IP}, allow-list $([[ -n "${ALLOW_LIST:-}" ]] && echo on || echo off)"
step bds
exec ./bedrock_server
