#!/usr/bin/env bash
# Rebuilds the mod classes kept as source in mod-src/ and patches them into the game jar.
# Requires a JDK (javac + jar). Usage: bash mod-src/build-jar.sh
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
JAR="$ROOT/public/bolac109.jar"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

mkdir -p "$WORK/game" "$WORK/stubs" "$WORK/out"
(cd "$WORK/game" && jar xf "$JAR" CustomMapBridge.class CustomMapBridgeRaw.class 2>/dev/null || true)

# The original bytecode bridge is kept as CustomMapBridgeRaw; create it on the first build only.
if [ ! -f "$WORK/game/CustomMapBridgeRaw.class" ]; then
  java "$ROOT/mod-src/tools/RenameClass.java" \
    "$WORK/game/CustomMapBridge.class" "$WORK/out/CustomMapBridgeRaw.class" CustomMapBridgeRaw
else
  cp "$WORK/game/CustomMapBridgeRaw.class" "$WORK/out/CustomMapBridgeRaw.class"
fi

javac --release 8 -nowarn -d "$WORK/stubs" "$ROOT/mod-src/stubs/f.java"
javac --release 8 -nowarn -cp "$WORK/stubs:$WORK/out" -d "$WORK/out" "$ROOT/mod-src/custommap/CustomMapBridge.java" 2>&1 \
  || javac --release 8 -nowarn -cp "$WORK/stubs;$WORK/out" -d "$WORK/out" "$ROOT/mod-src/custommap/CustomMapBridge.java"

(cd "$WORK/out" && jar uf "$JAR" CustomMapBridge.class CustomMapBridgeRaw.class)
cp "$JAR" "$ROOT/bolac109.jar"
echo "Patched $JAR"
