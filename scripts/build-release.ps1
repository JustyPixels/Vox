param(
  [string]$Version = "0.1.0"
)

$ErrorActionPreference = "Stop"
$Root = Resolve-Path (Join-Path $PSScriptRoot "..")
Set-Location $Root

Write-Host "==> Building Vox Desktop UI..."
pnpm build:desktop:ui
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "==> Building Vox Desktop Windows NSIS Installer..."
pnpm --filter @vox/desktop tauri build -- --bundles nsis
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "==> Building Vox Server release binary..."
cargo build --release -p vox-server
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

$DesktopOut = Join-Path $Root "target\release-artifacts\desktop"
$ServerOut = Join-Path $Root "target\release-artifacts\server"
Remove-Item -Recurse -Force -ErrorAction SilentlyContinue $DesktopOut, $ServerOut
New-Item -ItemType Directory -Force -Path $DesktopOut, $ServerOut | Out-Null

# 1. Desktop Setup EXE + Portable ZIP
$SetupExe = Join-Path $Root "target\release\bundle\nsis\Vox_${Version}_x64-setup.exe"
if (-not (Test-Path $SetupExe)) {
  throw "Expected NSIS installer not found at $SetupExe"
}
Copy-Item $SetupExe (Join-Path $DesktopOut "Vox_${Version}_x64-setup.exe")

$PortableStage = Join-Path $Root "target\release-artifacts\portable-stage"
Remove-Item -Recurse -Force -ErrorAction SilentlyContinue $PortableStage
New-Item -ItemType Directory -Force -Path $PortableStage | Out-Null
Copy-Item (Join-Path $Root "target\release\vox-desktop.exe") $PortableStage
Copy-Item (Join-Path $Root "LICENSE") $PortableStage
@"
Vox v$Version (Portable Windows x64)
=====================================
1. Double-click vox-desktop.exe to launch Vox.
2. Refresh tokens are stored in Windows Credential Manager.
3. User Guide: https://github.com/JustyPixels/Vox/blob/main/docs/user-guide.md
4. Support: https://ko-fi.com/justypixels
"@ | Set-Content -Encoding UTF8 (Join-Path $PortableStage "README-PORTABLE.txt")

$PortableZip = Join-Path $DesktopOut "Vox_${Version}_x64-portable.zip"
Compress-Archive -Path "$PortableStage\*" -DestinationPath $PortableZip -Force
Remove-Item -Recurse -Force -ErrorAction SilentlyContinue $PortableStage

# 2. Desktop SHA256SUMS.txt
$DesktopHashes = Get-ChildItem $DesktopOut -File | Sort-Object Name | ForEach-Object {
  $h = (Get-FileHash $_.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
  "$h  $($_.Name)"
}
$DesktopHashes | Set-Content -Encoding ASCII (Join-Path $DesktopOut "SHA256SUMS.txt")

# 3. Server Self-Host Docker Bundle ZIP + Windows x64 Server Binary ZIP
$SelfHostStage = Join-Path $Root "target\release-artifacts\selfhost-stage"
Remove-Item -Recurse -Force -ErrorAction SilentlyContinue $SelfHostStage
New-Item -ItemType Directory -Force -Path $SelfHostStage | Out-Null
Copy-Item -Recurse (Join-Path $Root "infrastructure") (Join-Path $SelfHostStage "infrastructure")
New-Item -ItemType Directory -Force -Path (Join-Path $SelfHostStage "docs") | Out-Null
Copy-Item -Recurse (Join-Path $Root "docs\deployment") (Join-Path $SelfHostStage "docs\deployment")
Copy-Item (Join-Path $Root "LICENSE") $SelfHostStage
Copy-Item (Join-Path $Root "README.md") $SelfHostStage

$SelfHostZip = Join-Path $ServerOut "vox-server-selfhost-v${Version}.zip"
Compress-Archive -Path "$SelfHostStage\*" -DestinationPath $SelfHostZip -Force
Remove-Item -Recurse -Force -ErrorAction SilentlyContinue $SelfHostStage

$WinServerStage = Join-Path $Root "target\release-artifacts\winserver-stage"
Remove-Item -Recurse -Force -ErrorAction SilentlyContinue $WinServerStage
New-Item -ItemType Directory -Force -Path $WinServerStage | Out-Null
Copy-Item (Join-Path $Root "target\release\vox-server.exe") $WinServerStage
Copy-Item (Join-Path $Root "LICENSE") $WinServerStage
Copy-Item (Join-Path $Root "infrastructure\docker\.env.example") (Join-Path $WinServerStage ".env.example")

$WinServerZip = Join-Path $ServerOut "vox-server_${Version}_windows-x64.zip"
Compress-Archive -Path "$WinServerStage\*" -DestinationPath $WinServerZip -Force
Remove-Item -Recurse -Force -ErrorAction SilentlyContinue $WinServerStage

# 4. Server SHA256SUMS.txt
$ServerHashes = Get-ChildItem $ServerOut -File | Sort-Object Name | ForEach-Object {
  $h = (Get-FileHash $_.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
  "$h  $($_.Name)"
}
$ServerHashes | Set-Content -Encoding ASCII (Join-Path $ServerOut "SHA256SUMS.txt")

Write-Host "==> Release artifacts generated:"
Get-ChildItem $DesktopOut, $ServerOut | Select-Object FullName, Length
