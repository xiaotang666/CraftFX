param(
  [string]$Version = "",
  [string]$Notes = "",
  [string]$Repo = "xiaotang666/CraftFX",
  [string]$KeyPath = "",
  [switch]$SkipBuild,
  [switch]$Portable,
  [switch]$DryRun
)

$ErrorActionPreference = "Stop"
$root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$tool = Join-Path $root "tool"
$parent = Split-Path $root -Parent
$assetDir = Join-Path $parent "CraftFX-Assets"
$keysDir = Join-Path $parent ".keys"
New-Item -ItemType Directory -Force -Path $assetDir | Out-Null

$confPath = Join-Path $tool "src-tauri\tauri.conf.json"
$conf = Get-Content $confPath -Raw -Encoding UTF8 | ConvertFrom-Json
if (-not $Version) {
  $Version = $conf.version
}
if (-not $Notes) {
  $Notes = "CraftFX v$Version"
}
if (-not $KeyPath) {
  $KeyPath = Join-Path $keysDir "craftfx.key"
}

$setupName = "CraftFX_${Version}_x64-setup.exe"
$portableName = "CraftFX-v$Version-portable"
$tag = "v$Version"
$nsisDir = Join-Path $tool "src-tauri\target\release\bundle\nsis"
$setupPath = Join-Path $nsisDir $setupName
$exePath = Join-Path $tool "src-tauri\target\release\craftfx-tool.exe"
$sigPath = "$setupPath.sig"
$usagePath = Join-Path $PSScriptRoot "使用说明.txt"

function Get-SigningPassword {
  if ($env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD) {
    return $env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD
  }
  $bak = Join-Path $keysDir "craftfx.key.pw-bak"
  if (Test-Path $bak) {
    return (Get-Content $bak -Raw -Encoding UTF8).Trim()
  }
  return ""
}

if (-not $SkipBuild) {
  Write-Host "== 构建安装包 ==" -ForegroundColor Cyan
  & (Join-Path $PSScriptRoot "package-exe.ps1")
}

if (-not (Test-Path $setupPath)) {
  throw "未找到安装包：$setupPath"
}
if (-not (Test-Path $KeyPath)) {
  throw "未找到签名私钥：$KeyPath（请先运行 tauri signer generate）"
}

Write-Host "== 签名安装包 ==" -ForegroundColor Cyan
$password = Get-SigningPassword
$tauri = Join-Path $tool "node_modules\.bin\tauri.cmd"
Push-Location $tool
try {
  & $tauri signer sign -f $KeyPath -p $password --app-version $Version $setupPath
  if ($LASTEXITCODE -ne 0) {
    throw "签名失败，退出码 $LASTEXITCODE"
  }
} finally {
  Pop-Location
}
if (-not (Test-Path $sigPath)) {
  throw "未生成签名文件：$sigPath"
}

Write-Host "== 复制安装包与签名 ==" -ForegroundColor Cyan
[System.IO.File]::Copy($setupPath, (Join-Path $assetDir $setupName), $true)
[System.IO.File]::Copy($sigPath, (Join-Path $assetDir "$setupName.sig"), $true)

if ($Portable) {
  Write-Host "== 打包免安装版 ==" -ForegroundColor Cyan
  if (-not (Test-Path $exePath)) {
    throw "未找到发布版可执行文件：$exePath"
  }
  $portableDir = Join-Path $assetDir $portableName
  New-Item -ItemType Directory -Force -Path $portableDir | Out-Null
  [System.IO.File]::Copy($exePath, (Join-Path $portableDir "CraftFX.exe"), $true)
  [System.IO.File]::Copy((Join-Path $root "version-groups.json"), (Join-Path $portableDir "version-groups.json"), $true)
  robocopy (Join-Path $root "templates") (Join-Path $portableDir "templates") /E /NFL /NDL /NJH /NJS /NP | Out-Null
  if ($LASTEXITCODE -ge 8) {
    throw "复制 templates 失败，退出码 $LASTEXITCODE"
  }
  robocopy (Join-Path $root "ir") (Join-Path $portableDir "ir") /E /NFL /NDL /NJH /NJS /NP | Out-Null
  if ($LASTEXITCODE -ge 8) {
    throw "复制 ir 失败，退出码 $LASTEXITCODE"
  }
  if (Test-Path $usagePath) {
    [System.IO.File]::Copy($usagePath, (Join-Path $portableDir "使用说明.txt"), $true)
  }
  $zipPath = Join-Path $assetDir "$portableName.zip"
  Compress-Archive -Path (Join-Path $portableDir "*") -DestinationPath $zipPath -Force
  Write-Host "便携包：$zipPath"
}

if (Test-Path $usagePath) {
  [System.IO.File]::Copy($usagePath, (Join-Path $assetDir "USAGE.txt"), $true)
}

Write-Host "== 生成 update.json ==" -ForegroundColor Cyan
$signature = (Get-Content $sigPath -Raw -Encoding UTF8).Trim()
$downloadUrl = "https://ghfast.top/https://github.com/$Repo/releases/download/$tag/$setupName"
$update = [ordered]@{
  version = $Version
  notes = $Notes
  pub_date = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
  platforms = [ordered]@{
    "windows-x86_64" = [ordered]@{
      signature = $signature
      url = $downloadUrl
    }
  }
}
$updateJson = $update | ConvertTo-Json -Depth 6
[System.IO.File]::WriteAllText((Join-Path $assetDir "update.json"), $updateJson, (New-Object System.Text.UTF8Encoding($false)))

Write-Host "== 资产清单 ==" -ForegroundColor Green
Get-ChildItem $assetDir -File | ForEach-Object { "{0}  {1:N2} MB" -f $_.Name, ($_.Length / 1MB) }

if ($DryRun) {
  Write-Host "DryRun：已生成资产，未上传 GitHub。" -ForegroundColor Yellow
  return
}

if (-not $env:GITHUB_TOKEN) {
  throw "未设置 GITHUB_TOKEN，无法上传。可加 -DryRun 仅生成资产。"
}

Write-Host "== 创建/获取 GitHub Release ==" -ForegroundColor Cyan
$headers = @{
  Authorization = "Bearer $env:GITHUB_TOKEN"
  Accept = "application/vnd.github+json"
  "User-Agent" = "CraftFX-Release"
}
$release = $null
try {
  $release = Invoke-RestMethod -Uri "https://api.github.com/repos/$Repo/releases/tags/$tag" -Headers $headers -Method Get
} catch {
  $body = @{
    tag_name = $tag
    name = "CraftFX $tag"
    body = $Notes
    draft = $false
    prerelease = $false
  } | ConvertTo-Json
  $release = Invoke-RestMethod -Uri "https://api.github.com/repos/$Repo/releases" -Headers $headers -Method Post -ContentType "application/json" -Body $body
}

$uploadNames = @($setupName, "$setupName.sig", "update.json", "USAGE.txt")
if ($Portable) {
  $uploadNames += "$portableName.zip"
}

foreach ($name in $uploadNames) {
  $existing = $release.assets | Where-Object { $_.name -eq $name }
  if ($existing) {
    Invoke-RestMethod -Uri "https://api.github.com/repos/$Repo/releases/assets/$($existing.id)" -Headers $headers -Method Delete | Out-Null
  }
}

foreach ($name in $uploadNames) {
  $path = Join-Path $assetDir $name
  if (-not (Test-Path $path)) {
    continue
  }
  $uploadUrl = ($release.upload_url -replace '\{.*$', '') + "?name=" + [uri]::EscapeDataString($name)
  Invoke-RestMethod -Uri $uploadUrl -Headers $headers -Method Post -ContentType "application/octet-stream" -InFile $path | Out-Null
  Write-Host "已上传：$name"
}

Write-Host "发布完成：https://github.com/$Repo/releases/tag/$tag" -ForegroundColor Green
