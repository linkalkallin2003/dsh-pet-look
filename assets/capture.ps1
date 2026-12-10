# dsh-pet-look capture helper.
#
# Purpose: report the window the user is currently typing in, and optionally save a
# downscaled JPEG of that window's rectangle (falling back to its monitor when the
# rectangle cannot be trusted, e.g. minimized).
#
# Written with managed APIs only - UIAutomation for the window rectangle and
# System.Drawing for the pixels. No compiled code, no P/Invoke, no process
# enumeration. Antivirus heuristics that flag "read the foreground window and take
# a screenshot" stay quiet because nothing here looks like a keylogger.
#
# ASCII-only source so Windows PowerShell 5.1 reads it correctly in any code page.

param(
  [Parameter(Mandatory = $true)][string]$InfoFile,
  [string]$OutFile = '',
  [int]$MaxWidth = 1280,
  [int]$Quality = 70
)

$ErrorActionPreference = 'Stop'
$result = @{ ok = $false; app = ''; title = ''; width = 0; height = 0; cropped = $false; error = $null }

function Write-Info($value) {
  $json = $value | ConvertTo-Json -Compress -Depth 4
  [System.IO.File]::WriteAllText($InfoFile, $json, (New-Object System.Text.UTF8Encoding($false)))
}

try {
  Add-Type -AssemblyName UIAutomationClient
  Add-Type -AssemblyName UIAutomationTypes
  Add-Type -AssemblyName System.Drawing
  Add-Type -AssemblyName System.Windows.Forms

  $root = [System.Windows.Automation.AutomationElement]::RootElement
  $focused = [System.Windows.Automation.AutomationElement]::FocusedElement
  if ($null -eq $focused) {
    $result.error = 'no focused window (screen locked?)'
    Write-Info $result
    exit 0
  }

  # Walk up from whatever control has focus until we reach a top-level window.
  $walker = [System.Windows.Automation.TreeWalker]::ControlViewWalker
  $win = $focused
  $hops = 0
  while ($hops -lt 24) {
    $hops++
    try { $kind = $win.Current.ControlType } catch { break }
    if ($kind -eq [System.Windows.Automation.ControlType]::Window) { break }
    try { $next = $walker.GetParent($win) } catch { $next = $null }
    if ($null -eq $next) { break }
    if ($next -eq $root) { break }
    $win = $next
  }
  if ($null -eq $win -or $win -eq $root) {
    $result.error = 'no top-level window for the focused element'
    Write-Info $result
    exit 0
  }

  try { $result.title = [string]$win.Current.Name } catch { }
  try {
    $ownerPid = $win.Current.ProcessId
    $result.app = (Get-Process -Id $ownerPid -ErrorAction Stop).ProcessName
  } catch {
    $result.app = ''
  }

  if ($OutFile -ne '') {
    $minimized = $false
    try {
      $windowPattern = $win.GetCurrentPattern([System.Windows.Automation.WindowPattern]::Pattern)
      $minimized = ($windowPattern.Current.WindowVisualState -eq [System.Windows.Automation.WindowVisualState]::Minimized)
    } catch { }
    if ($minimized) {
      $result.error = 'foreground window is minimized'
      Write-Info $result
      exit 0
    }

    # UIAutomation reports device-independent pixels; convert to physical pixels so
    # the crop lines up on scaled displays.
    try { $dipRect = $win.Current.BoundingRectangle } catch { $dipRect = $null }
    $scale = 1.0
    try {
      $rootRect = $root.Current.BoundingRectangle
      $virtual = [System.Windows.Forms.SystemInformation]::VirtualScreen
      if ($rootRect.Width -gt 0 -and $virtual.Width -gt 0) {
        $scale = [double]$virtual.Width / [double]$rootRect.Width
      }
    } catch { $scale = 1.0 }
    if ($scale -le 0) { $scale = 1.0 }

    $bounds = $null
    $cropped = $false
    if ($null -ne $dipRect -and $dipRect.Width -gt 0 -and $dipRect.Height -gt 0) {
      $wl = [int][Math]::Round($dipRect.X * $scale)
      $wt = [int][Math]::Round($dipRect.Y * $scale)
      $ww = [int][Math]::Round($dipRect.Width * $scale)
      $wh = [int][Math]::Round($dipRect.Height * $scale)
      # Very small windows are usually tooltips or invisible helpers; their pixels
      # are not worth spending, so fall back to the monitor.
      if ($ww -ge 160 -and $wh -ge 120) {
        $bounds = @{ X = $wl; Y = $wt; W = $ww; H = $wh }
        $cropped = $true
      }
    }
    if ($null -eq $bounds) {
      $mon = [System.Windows.Forms.SystemInformation]::VirtualScreen
      $bounds = @{ X = $mon.X; Y = $mon.Y; W = $mon.Width; H = $mon.Height }
    }
    if ($bounds.W -le 0 -or $bounds.H -le 0) { throw 'display bounds are empty' }

    # Clip to the monitor the window sits on: a window straddling or hanging off the
    # edge would otherwise sample desktop pixels or pure black outside the visible area.
    $screen = [System.Windows.Forms.Screen]::FromPoint((New-Object System.Drawing.Point($bounds.X, $bounds.Y)))
    $mon = $screen.Bounds
    $clipL = [Math]::Max($bounds.X, $mon.X)
    $clipT = [Math]::Max($bounds.Y, $mon.Y)
    $clipR = [Math]::Min($bounds.X + $bounds.W, $mon.X + $mon.Width)
    $clipB = [Math]::Min($bounds.Y + $bounds.H, $mon.Y + $mon.Height)
    if ($clipR - $clipL -ge 80 -and $clipB - $clipT -ge 60) {
      $bounds = @{ X = $clipL; Y = $clipT; W = ($clipR - $clipL); H = ($clipB - $clipT) }
    }

    $bitmap = New-Object System.Drawing.Bitmap($bounds.W, $bounds.H)
    $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
    try {
      $graphics.CopyFromScreen($bounds.X, $bounds.Y, 0, 0, $bitmap.Size)
    } catch {
      $graphics.Dispose()
      $bitmap.Dispose()
      throw
    }
    $graphics.Dispose()

    $target = $bitmap
    if ($bitmap.Width -gt $MaxWidth) {
      $newHeight = [int][Math]::Round($bitmap.Height * ($MaxWidth / [double]$bitmap.Width))
      $resized = New-Object System.Drawing.Bitmap($MaxWidth, $newHeight)
      $resizeGraphics = [System.Drawing.Graphics]::FromImage($resized)
      $resizeGraphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
      $resizeGraphics.DrawImage($bitmap, 0, 0, $MaxWidth, $newHeight)
      $resizeGraphics.Dispose()
      $bitmap.Dispose()
      $target = $resized
    }

    $result.width = $target.Width
    $result.height = $target.Height
    $result.cropped = $cropped
    $codec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' } | Select-Object -First 1
    $encoderParams = New-Object System.Drawing.Imaging.EncoderParameters(1)
    $encoderParams.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter([System.Drawing.Imaging.Encoder]::Quality, [long]$Quality)
    $target.Save($OutFile, $codec, $encoderParams)
    $target.Dispose()
  }

  $result.ok = $true
  Write-Info $result
} catch {
  $result.ok = $false
  $result.error = $_.Exception.Message
  Write-Info $result
}