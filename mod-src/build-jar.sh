#!/usr/bin/env bash
# Rebuilds the mod classes kept as source in mod-src/ and patches them into the game jar.
# Requires a JDK (javac + jar). Usage: bash mod-src/build-jar.sh
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
JAR="$ROOT/public/bolac109.jar"
SRC="$ROOT/mod-src/custommap"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

mkdir -p "$WORK/game" "$WORK/stubs" "$WORK/out"
(cd "$WORK/game" && jar xf "$JAR" CustomMapBridge.class CustomMapBridgeRaw.class CustomMapGen.class CustomMapConfig.class CustomMapMenu.class d.class e.class f.class MenuViewport.class ModSpeed.class TextLayout.class tribes.class 2>/dev/null || true)

# The original bytecode bridge is kept as CustomMapBridgeRaw; create it on the first build only.
if [ ! -f "$WORK/game/CustomMapBridgeRaw.class" ]; then
  java "$ROOT/mod-src/tools/RenameClass.java" \
    "$WORK/game/CustomMapBridge.class" "$WORK/out/CustomMapBridgeRaw.class" CustomMapBridgeRaw
else
  cp "$WORK/game/CustomMapBridgeRaw.class" "$WORK/out/CustomMapBridgeRaw.class"
fi

# Random maps: CustomMapGen (bytecode only) calls CustomMapTerrain instead of its own terrain code (no-op once patched).
java "$ROOT/mod-src/tools/PatchMapGen.java" "$WORK/game/CustomMapGen.class" "$WORK/out/CustomMapGen.class"

# Smooth 30 FPS render sub-frames, high-precision direct touch & dynamic resolution/landscape screen layout:
java "$ROOT/mod-src/tools/PatchFps.java" "$WORK/game/f.class" "$WORK/out/f.class"
java "$ROOT/mod-src/tools/PatchTouch.java" "$WORK/out/f.class" "$WORK/out/f.class"
java "$ROOT/mod-src/tools/PatchScreen.java" "$WORK/game" "$WORK/out"

SOURCES=(
  "$SRC/CustomMapBridge.java" "$SRC/CustomMapTerrain.java" "$SRC/MapGenerator.java" "$SRC/GenParams.java"
  "$SRC/GeneratedMap.java" "$SRC/HabitatTable.java" "$SRC/WangTiles.java" "$SRC/ModFps.java" "$SRC/ModTouch.java" "$SRC/ModScreen.java"
  "$SRC/ModTouchMenu.java"
)
javac --release 8 -encoding UTF-8 -nowarn -d "$WORK/stubs" \
  "$ROOT/mod-src/stubs/javax/microedition/lcdui/Canvas.java" \
  "$ROOT/mod-src/stubs/javax/microedition/lcdui/Graphics.java" \
  "$ROOT/mod-src/stubs/javax/microedition/lcdui/Image.java" \
  "$ROOT/mod-src/stubs/c.java" \
  "$ROOT/mod-src/stubs/f.java"
CLASSPATH="$WORK/stubs:$WORK/out:$JAR"
if [[ "$(uname -s)" == MINGW* || "$(uname -s)" == MSYS* ]]; then
  CLASSPATH="$(cygpath -w "$WORK/stubs");$(cygpath -w "$WORK/out");$(cygpath -w "$JAR")"
fi
javac --release 8 -encoding UTF-8 -nowarn -cp "$CLASSPATH" -d "$WORK/out" "${SOURCES[@]}"

(cd "$WORK/out" && jar uf "$JAR" CustomMapBridge.class CustomMapBridgeRaw.class CustomMapGen.class CustomMapTerrain.class \
  MapGenerator.class GenParams.class GeneratedMap.class HabitatTable.class WangTiles.class \
  d.class e.class f.class MenuViewport.class ModFps.class ModScreen.class ModTouch.class TextLayout.class \
  CustomMapMenu.class ModTouchMenu.class 'ModTouchMenu$Layout.class')
jar uf "$JAR" -C "$ROOT/public" menu-jungle.jpg
cp "$JAR" "$ROOT/bolac109.jar"
echo "Patched $JAR"
