$ErrorActionPreference = 'Stop'

$Root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$Jar = Join-Path $Root 'public\bolac109.jar'
$RootJar = Join-Path $Root 'bolac109.jar'
$Src = Join-Path $Root 'mod-src\custommap'
$Tools = Join-Path $Root 'mod-src\tools'
$StubsSrc = Join-Path $Root 'mod-src\stubs'

$Work = Join-Path ([System.IO.Path]::GetTempPath()) ("bolac_build_" + [System.Guid]::NewGuid().ToString('N').Substring(0, 8))
$GameDir = Join-Path $Work 'game'
$StubDir = Join-Path $Work 'stubs'
$OutDir = Join-Path $Work 'out'
New-Item -ItemType Directory -Force -Path $GameDir, $StubDir, $OutDir | Out-Null

try {
  Push-Location $GameDir
  & jar xf $Jar CustomMapBridge.class CustomMapBridgeRaw.class CustomMapGen.class CustomMapConfig.class d.class e.class f.class MenuViewport.class ModSpeed.class TextLayout.class tribes.class b.class c.class CustomMapStore.class Capacity100.class ModBuildings.class ModFog.class Mod.class OuterCheat.class GroupedCheat.class MenuSelection.class MainScroll.class CustomMapMenu.class ModControls.class ModResource.class ModBuildings.class
  Pop-Location

  $RawClass = Join-Path $GameDir 'CustomMapBridgeRaw.class'
  if (-not (Test-Path $RawClass)) {
    & java (Join-Path $Tools 'RenameClass.java') (Join-Path $GameDir 'CustomMapBridge.class') (Join-Path $OutDir 'CustomMapBridgeRaw.class') CustomMapBridgeRaw
    if ($LASTEXITCODE -ne 0) { throw "RenameClass failed" }
  } else {
    Copy-Item $RawClass (Join-Path $OutDir 'CustomMapBridgeRaw.class') -Force
  }

  & java (Join-Path $Tools 'PatchMapGen.java') (Join-Path $GameDir 'CustomMapGen.class') (Join-Path $OutDir 'CustomMapGen.class')
  if ($LASTEXITCODE -ne 0) { throw "PatchMapGen failed" }

  & java (Join-Path $Tools 'PatchFps.java') (Join-Path $GameDir 'f.class') (Join-Path $OutDir 'f.class')
  if ($LASTEXITCODE -ne 0) { throw "PatchFps failed" }

  & java (Join-Path $Tools 'PatchTouch.java') (Join-Path $OutDir 'f.class') (Join-Path $OutDir 'f.class')
  if ($LASTEXITCODE -ne 0) { throw "PatchTouch failed" }

  & java (Join-Path $Tools 'PatchScreen.java') $GameDir $OutDir
  if ($LASTEXITCODE -ne 0) { throw "PatchScreen failed" }

  $StubFiles = @(
    (Join-Path $StubsSrc 'javax\microedition\lcdui\Canvas.java'),
    (Join-Path $StubsSrc 'javax\microedition\lcdui\Graphics.java'),
    (Join-Path $StubsSrc 'javax\microedition\lcdui\Image.java'),
    (Join-Path $StubsSrc 'f.java')
  )
  & javac --release 8 -nowarn -d $StubDir @StubFiles
  if ($LASTEXITCODE -ne 0) { throw "Stub compilation failed" }

  $ModSources = @(
    (Join-Path $Src 'CustomMapBridge.java'),
    (Join-Path $Src 'CustomMapTerrain.java'),
    (Join-Path $Src 'MapGenerator.java'),
    (Join-Path $Src 'GenParams.java'),
    (Join-Path $Src 'GeneratedMap.java'),
    (Join-Path $Src 'HabitatTable.java'),
    (Join-Path $Src 'WangTiles.java'),
    (Join-Path $Src 'ModFps.java'),
    (Join-Path $Src 'ModTouch.java'),
    (Join-Path $Src 'ModScreen.java')
  )
  & javac --release 8 -nowarn -cp "$StubDir;$OutDir;$GameDir" -d $OutDir @ModSources
  if ($LASTEXITCODE -ne 0) { throw "Mod compilation failed" }

  Push-Location $OutDir
  $PackFiles = @(
    'CustomMapBridge.class', 'CustomMapBridgeRaw.class', 'CustomMapGen.class', 'CustomMapTerrain.class',
    'MapGenerator.class', 'GenParams.class', 'GeneratedMap.class', 'HabitatTable.class', 'WangTiles.class',
    'd.class', 'e.class', 'f.class', 'MenuViewport.class', 'ModFps.class', 'ModScreen.class', 'ModTouch.class', 'TextLayout.class'
  )
  & jar uf $Jar @PackFiles
  if ($LASTEXITCODE -ne 0) { throw "jar uf failed" }
  Pop-Location

  Copy-Item $Jar $RootJar -Force
  Write-Host "Patched $Jar and synced $RootJar"
} finally {
  if (Get-Location | ForEach-Object { $_.Path -eq $GameDir -or $_.Path -eq $OutDir }) {
    Pop-Location
  }
  Remove-Item -Recurse -Force -ErrorAction SilentlyContinue $Work
}
