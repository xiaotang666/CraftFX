<#
.SYNOPSIS
    对指定版本分组执行完整验证：生成工程 -> 编译 -> 专用服务器启动。

.DESCRIPTION
    分组边界由验证驱动。本脚本对 version-groups.json 中的分组：
      1. 用 ir/examples/healing_aura.json 生成完整工程到 verify/<groupId>；
      2. 执行 gradlew clean build --no-build-cache（真正的全量编译）；
      3. 写入 eula.txt 后启动专用服务器，等待日志出现 "Done (" 即视为通过；
      4. （可选）-UpdateManifest 回写 verification 字段。

.PARAMETER GroupId
    要验证的分组 ID，例如 neoforge-1211。

.PARAMETER All
    依次验证 version-groups.json 中的全部分组。

.PARAMETER JavaHome
    JDK 21 安装目录，默认取 $env:JAVA_HOME。

.PARAMETER ServerTimeoutSeconds
    等待专用服务器启动的超时时间，默认 420 秒。

.PARAMETER SkipServer
    只做生成与编译，跳过服务器启动（快速检查用）。

.PARAMETER IrPath
    自定义 IR 文件路径；默认使用 ir/examples/healing_aura.json。
    指定后输出目录为 verify/<groupId>-<IR 文件名>，避免覆盖默认验证产物。

.PARAMETER UpdateManifest
    验证通过后回写 version-groups.json 的 verification 字段。

.EXAMPLE
    powershell -File scripts/verify-group.ps1 -GroupId neoforge-1211 -UpdateManifest

.EXAMPLE
    powershell -File scripts/verify-group.ps1 -GroupId neoforge-1211 -IrPath ir/examples/beam_bolt.json -SkipServer

.EXAMPLE
    powershell -File scripts/verify-group.ps1 -All
#>
param(
    [string]$GroupId,
    [switch]$All,
    [string]$JavaHome = $env:JAVA_HOME,
    [int]$ServerTimeoutSeconds = 420,
    [switch]$SkipServer,
    [string]$IrPath = "",
    [switch]$UpdateManifest
)

$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
$manifestPath = Join-Path $root "version-groups.json"
$generatorDir = Join-Path $root "generator"
$generatorExe = Join-Path $generatorDir "target\debug\craftfx-gen.exe"
$exampleIr = Join-Path $root "ir\examples\healing_aura.json"

function Write-Step([string]$message) {
    Write-Host "==> $message" -ForegroundColor Cyan
}

function Write-Pass([string]$message) {
    Write-Host "[PASS] $message" -ForegroundColor Green
}

function Write-Fail([string]$message) {
    Write-Host "[FAIL] $message" -ForegroundColor Red
}

function Resolve-Groups {
    if (-not (Test-Path $manifestPath)) {
        throw "未找到 $manifestPath"
    }
    return (Get-Content $manifestPath -Raw -Encoding UTF8 | ConvertFrom-Json).groups
}

function Assert-Jdk {
    if ([string]::IsNullOrWhiteSpace($JavaHome)) {
        throw "未设置 JAVA_HOME，请通过 -JavaHome 指定 JDK 21 目录"
    }
    $javaExe = Join-Path $JavaHome "bin\java.exe"
    if (-not (Test-Path $javaExe)) {
        throw "JDK 路径无效（缺少 bin\java.exe）：$JavaHome"
    }
    $previousPreference = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    $versionLine = (& $javaExe -version 2>&1 | Select-Object -First 1).ToString()
    $ErrorActionPreference = $previousPreference
    if (-not $versionLine.Contains('"21.')) {
        throw "JDK 版本不是 21：$versionLine"
    }
    Write-Host "    JDK: $JavaHome ($versionLine)"
}

function Build-Generator {
    if (Test-Path $generatorExe) {
        $stamp = (Get-Item $generatorExe).LastWriteTime
        $dirty = Get-ChildItem (Join-Path $generatorDir "src") -Recurse -File |
            Where-Object { $_.LastWriteTime -gt $stamp }
        if (-not $dirty) {
            return
        }
    }
    Write-Step "构建生成器 craftfx-gen"
    Push-Location $generatorDir
    try {
        & cargo build --bin craftfx-gen
        if ($LASTEXITCODE -ne 0) {
            throw "cargo build 失败（退出码 $LASTEXITCODE）"
        }
    } finally {
        Pop-Location
    }
}

function Invoke-ServerCheck([string]$projectDir, [string]$groupId) {
    $serverDir = Join-Path $projectDir "run\server"
    New-Item -ItemType Directory -Force -Path $serverDir | Out-Null
    Set-Content -Path (Join-Path $serverDir "eula.txt") -Value "eula=true" -Encoding ASCII
    Set-Content -Path (Join-Path $serverDir "server.properties") -Value "online-mode=false" -Encoding ASCII

    $stdoutLog = Join-Path $projectDir "verify-server.out.log"
    $stderrLog = Join-Path $projectDir "verify-server.err.log"
    Remove-Item $stdoutLog, $stderrLog -ErrorAction SilentlyContinue

    Write-Step "启动专用服务器（最长等待 $ServerTimeoutSeconds 秒）"
    $process = Start-Process -FilePath (Join-Path $projectDir "gradlew.bat") `
        -ArgumentList "runServer", "--console=plain", "--no-daemon" `
        -WorkingDirectory $projectDir `
        -RedirectStandardOutput $stdoutLog `
        -RedirectStandardError $stderrLog `
        -PassThru -NoNewWindow

    $deadline = (Get-Date).AddSeconds($ServerTimeoutSeconds)
    $started = $false
    $failed = $false

    try {
        while ((Get-Date) -lt $deadline) {
            Start-Sleep -Seconds 3
            $content = ""
            if (Test-Path $stdoutLog) {
                $content = Get-Content $stdoutLog -Raw -ErrorAction SilentlyContinue
            }
            if ($content -and $content -match "Done \(") {
                $started = $true
                break
            }
            if ($content -and ($content -match "FAILURE: Build failed" -or $content -match "A fatal error has been detected")) {
                $failed = $true
                break
            }
            if ($process.HasExited -and $process.ExitCode -ne 0) {
                $failed = $true
                break
            }
        }
    } finally {
        if (-not $process.HasExited) {
            & taskkill.exe /PID $process.Id /T /F 2>$null | Out-Null
        }
    }

    if ($started) {
        Write-Pass "$groupId 专用服务器启动成功（日志: verify-server.out.log）"
        return $true
    }
    if (-not $failed) {
        Write-Fail "$groupId 服务器在 ${ServerTimeoutSeconds}s 内未完成启动（见 verify-server.out.log）"
    } else {
        Write-Fail "$groupId 服务器启动失败（见 verify-server.out.log / verify-server.err.log）"
    }
    return $false
}

function Update-Manifest([string]$groupId, [bool]$compiled, [bool]$serverStarted) {
    $json = Get-Content $manifestPath -Raw -Encoding UTF8 | ConvertFrom-Json
    $group = $json.groups | Where-Object { $_.id -eq $groupId }
    if (-not $group) {
        throw "回写失败：清单中不存在分组 $groupId"
    }
    $group.verification.compiled = $compiled
    $group.verification.serverStarted = $serverStarted
    $group.verification.templateGeneratedProjectCompiled = $compiled
    $group.verification.templateGeneratedProjectServerStarted = $serverStarted
    $group.verification.verifiedAt = (Get-Date -Format "yyyy-MM-dd")
    $group.verification.referenceProject = "verify/$groupId"
    $json | ConvertTo-Json -Depth 100 | Set-Content -Path $manifestPath -Encoding UTF8
    Write-Host "    已回写 version-groups.json（$groupId）"
}

function Invoke-GroupVerification($group) {
    $groupId = $group.id
    $ir = if ([string]::IsNullOrWhiteSpace($IrPath)) { $exampleIr } else { $IrPath }
    if (-not (Test-Path $ir)) {
        throw "IR 文件不存在：$ir"
    }
    $suffix = if ([string]::IsNullOrWhiteSpace($IrPath)) {
        ""
    } else {
        "-" + [System.IO.Path]::GetFileNameWithoutExtension($ir)
    }
    Write-Host ""
    Write-Step "验证分组 $groupId（$($group.displayName)）"

    if ($group.deprecationStatus -ne "active") {
        Write-Host "    注意：该分组状态为 $($group.deprecationStatus)：$($group.deprecationNote)" -ForegroundColor Yellow
    }

    $projectDir = Join-Path $root "verify\$($groupId)$suffix"
    if (Test-Path $projectDir) {
        Remove-Item $projectDir -Recurse -Force
    }

    Write-Step "生成工程 -> $projectDir"
    & $generatorExe --root $root --ir $ir --out $projectDir --group $groupId --mode project
    if ($LASTEXITCODE -ne 0) {
        Write-Fail "$groupId 生成失败"
        return $false
    }

    Write-Step "编译（clean build --no-build-cache）"
    Push-Location $projectDir
    try {
        & ".\gradlew.bat" clean build --no-build-cache --console=plain
        $compileOk = ($LASTEXITCODE -eq 0)
    } finally {
        Pop-Location
    }
    if (-not $compileOk) {
        Write-Fail "$groupId 编译失败"
        return $false
    }
    Write-Pass "$groupId 编译通过"

    $serverOk = $false
    if (-not $SkipServer) {
        $serverOk = Invoke-ServerCheck -projectDir $projectDir -groupId $groupId
    }

    $passed = $compileOk -and ($SkipServer -or $serverOk)
    if ($passed -and $UpdateManifest) {
        Update-Manifest -groupId $groupId -compiled $true -serverStarted $serverOk
    }
    return $passed
}

try {
    Assert-Jdk
    Build-Generator

    $groups = Resolve-Groups
    if ($All) {
        $targets = $groups
    } elseif ($GroupId) {
        $targets = $groups | Where-Object { $_.id -eq $GroupId }
        if (-not $targets) {
            throw "version-groups.json 中不存在分组：$GroupId"
        }
    } else {
        throw "请指定 -GroupId <id> 或 -All"
    }

    $results = @()
    foreach ($group in $targets) {
        $results += [pscustomobject]@{
            GroupId = $group.id
            Passed  = (Invoke-GroupVerification $group)
        }
    }

    Write-Host ""
    Write-Step "验证汇总"
    foreach ($row in $results) {
        if ($row.Passed) { Write-Pass $row.GroupId } else { Write-Fail $row.GroupId }
    }

    if ($results.Where({ -not $_.Passed }).Count -gt 0) {
        exit 1
    }
    exit 0
} catch {
    Write-Fail $_.Exception.Message
    exit 1
}
