<#
  dsh-pet-look 一键安装脚本（Windows / PowerShell）

  前提：DSH 里已经装了 dsh-pet（桌宠本体）
  用法：
    1. 把整个文件夹解压到任意位置（路径尽量不含空格）
    2. 在本文件夹打开 PowerShell，执行：
         powershell -ExecutionPolicy Bypass -File .\install.ps1
    3. 完成后重启 DSH

  可选参数：
    -DshCli  手动指定 dsh.cmd 的完整路径（脚本自动找不到时用）
    -Profile 目标 profile 名，默认 desktop
#>
param(
  [string]$DshCli = '',
  [string]$Profile = 'desktop'
)

$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot

Write-Host ''
Write-Host '=== dsh-pet-look 安装 ===' -ForegroundColor Cyan

function Find-DshCli {
  param([string]$Given)
  if ($Given) {
    if (Test-Path $Given) { return $Given }
    throw "指定的 dsh.cmd 不存在：$Given"
  }
  $list = New-Object System.Collections.Generic.List[string]
  # 优先从正在运行的 DSH 推断安装位置，这样换盘符/换安装目录也能找到
  $proc = Get-Process 'DeepSeek Harness' -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($proc -and $proc.Path) {
    $list.Add((Join-Path (Split-Path $proc.Path) 'resources\runtime\cli\bin\dsh.cmd'))
  }
  $list.Add((Join-Path $env:ProgramFiles 'DeepSeek Harness\resources\runtime\cli\bin\dsh.cmd'))
  if ($env:LOCALAPPDATA) {
    $list.Add((Join-Path $env:LOCALAPPDATA 'Programs\DeepSeek Harness\resources\runtime\cli\bin\dsh.cmd'))
  }
  $list.Add('D:\DSH\resources\runtime\cli\bin\dsh.cmd')
  $list.Add('C:\DSH\resources\runtime\cli\bin\dsh.cmd')
  foreach ($p in $list) {
    if ($p -and (Test-Path $p)) { return $p }
  }
  throw '没找到 dsh.cmd。请用 -DshCli "安装目录\resources\runtime\cli\bin\dsh.cmd" 手动指定。'
}

$cli = Find-DshCli -Given $DshCli
Write-Host "dsh CLI: $cli"

$profileDir = Join-Path $env:USERPROFILE ".dsh\profiles\$Profile"
if (-not (Test-Path (Join-Path $profileDir 'package.json'))) {
  throw "profile 目录不存在：$profileDir。先把 DSH 启动一次，让它初始化 profile，再运行本脚本。"
}

if (-not (Test-Path (Join-Path $profileDir 'node_modules\dsh-pet'))) {
  Write-Host '警告：没检测到 dsh-pet（桌宠本体）。插件能装上，但不会有宠物说话。请先装 dsh-pet。' -ForegroundColor Yellow
}

if ($here -match ' ') {
  Write-Host '提示：当前路径含空格。如果安装失败，把文件夹移到不含空格的路径（如 D:\plugins\dsh-pet-look）再试。' -ForegroundColor Yellow
}

Write-Host '正在安装插件…'
& $cli plugin --profile $Profile add ("link:" + $here)
if ($LASTEXITCODE -ne 0) { throw "安装命令失败（退出码 $LASTEXITCODE）。可以把上面的输出发给我看看。" }

# 装完还要登记进 bundles，DSH 才会把它当插件加载
$pkgPath = Join-Path $profileDir 'package.json'
$json = (Get-Content $pkgPath -Raw -Encoding UTF8) | ConvertFrom-Json
if (-not $json.dsh) { $json | Add-Member -NotePropertyName dsh -NotePropertyValue ([pscustomobject]@{}) -Force }
if (-not $json.dsh.profile) { $json.dsh | Add-Member -NotePropertyName profile -NotePropertyValue ([pscustomobject]@{}) -Force }
$bundles = @($json.dsh.profile.bundles) | Where-Object { $_ }
if ($bundles -notcontains 'dsh-pet-look') {
  $json.dsh.profile | Add-Member -NotePropertyName bundles -NotePropertyValue (@($bundles) + 'dsh-pet-look') -Force
  ($json | ConvertTo-Json -Depth 10) | Set-Content $pkgPath -Encoding UTF8
  Write-Host '已登记进 profile 的 bundles。'
} else {
  Write-Host 'bundles 里已经有 dsh-pet-look，跳过登记。'
}

Write-Host ''
Write-Host '安装完成。重启 DSH 后到「设置 → 桌宠偷看」看一下。' -ForegroundColor Green
Write-Host '想立刻试：右键桌宠 →「更多」→「看看我在干嘛」。'
Write-Host ''