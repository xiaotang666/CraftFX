param(
  [switch]$NoBundle
)

$ErrorActionPreference = "Stop"
$root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$tool = Join-Path $root "tool"
Set-Location $tool

$cargoBin = Join-Path $env:USERPROFILE ".cargo/bin"
if (Test-Path $cargoBin) {
  $env:PATH = "$cargoBin;$env:PATH"
}

if (-not (Get-Command cargo -ErrorAction SilentlyContinue)) {
  throw "未找到 cargo，请先安装 Rust 工具链。"
}

if (-not (Test-Path (Join-Path $tool "node_modules"))) {
  npm install
  if ($LASTEXITCODE -ne 0) {
    throw "npm install 失败"
  }
}

$tauri = Join-Path $tool "node_modules\.bin\tauri.cmd"
if (-not (Test-Path $tauri)) {
  throw "未找到 Tauri CLI：$tauri"
}

if ($NoBundle) {
  & $tauri build --no-bundle
} else {
  & $tauri build --bundles nsis
}
if ($LASTEXITCODE -ne 0) {
  throw "Tauri 构建失败，退出码 $LASTEXITCODE"
}
