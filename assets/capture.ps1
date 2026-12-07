# dsh-pet-look capture helper: reports the foreground window and, unless -OutFile
# is omitted, writes a downscaled JPEG of that window's own rectangle (falling back
# to its whole monitor when the rectangle cannot be trusted, e.g. minimized or maximized oddities).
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
  Add-Type -AssemblyName System.Drawing
  Add-Type -AssemblyName System.Windows.Forms

  $signature = @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class PetLookWin32 {
  [StructLayout(LayoutKind.Sequential)]
  public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
  [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr hwnd, int attr, out RECT value, int size);
  [DllImport("kernel32.dll", SetLastError = true)] public static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
  [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)] public static extern bool QueryFullProcessImageName(IntPtr process, uint flags, StringBuilder name, ref uint size);
  [DllImport("kernel32.dll")] public static extern bool CloseHandle(IntPtr handle);
}
'@
  try { Add-Type -TypeDefinition $signature -ErrorAction Stop } catch { }

  function Get-ProcessName([uint32]$procId) {
    try { return (Get-Process -Id $procId -ErrorAction Stop).ProcessName } catch { }
    try {
      $handle = [PetLookWin32]::OpenProcess(0x1000, $false, $procId)
      if ($handle -ne [IntPtr]::Zero) {
        try {
          $buffer = New-Object System.Text.StringBuilder 1024
          [uint32]$size = 1024
          if ([PetLookWin32]::QueryFullProcessImageName($handle, 0, $buffer, [ref]$size)) {
            return [System.IO.Path]::GetFileNameWithoutExtension($buffer.ToString())
          }
        } finally {
          [void][PetLookWin32]::CloseHandle($handle)
        }
      }
    } catch { }
    return ''
  }

  [void][PetLookWin32]::SetProcessDPIAware()
  $hwnd = [PetLookWin32]::GetForegroundWindow()
  if ($hwnd -eq [IntPtr]::Zero) {
    $result.error = 'no foreground window (screen locked?)'
    Write-Info $result
    exit 0
  }

  $titleBuffer = New-Object System.Text.StringBuilder 1024
  [void][PetLookWin32]::GetWindowText($hwnd, $titleBuffer, 1024)
  [uint32]$procId = 0
  [void][PetLookWin32]::GetWindowThreadProcessId($hwnd, [ref]$procId)
  $result.title = $titleBuffer.ToString()
  $result.app = Get-ProcessName -procId $procId

  if ($OutFile -ne '') {
    if ([PetLookWin32]::IsIconic($hwnd)) {
      $result.error = 'foreground window is minimized'
      Write-Info $result
      exit 0
    }

    # Preferred: DWM extended frame bounds, which exclude the invisible resize border
    # and drop shadow that GetWindowRect includes on Windows 10/11.
    $rect = New-Object PetLookWin32+RECT
    $gotRect = $false
    try {
      if ([PetLookWin32]::DwmGetWindowAttribute($hwnd, 9, [ref]$rect, 16) -eq 0) { $gotRect = $true }
    } catch { }
    if (-not $gotRect) {
      try { $gotRect = [PetLookWin32]::GetWindowRect($hwnd, [ref]$rect) } catch { }
    }

    $bounds = $null
    $cropped = $false
    if ($gotRect) {
      $w = $rect.Right - $rect.Left
      $h = $rect.Bottom - $rect.Top
      # Very small windows are usually tooltips / invisible helpers; their pixels are not worth spending.
      if ($w -ge 160 -and $h -ge 120) {
        $bounds = @{ X = $rect.Left; Y = $rect.Top; W = $w; H = $h }
        $cropped = $true
      }
    }
    if ($null -eq $bounds) {
      $screen = [System.Windows.Forms.Screen]::FromHandle($hwnd)
      $sb = $screen.Bounds
      $bounds = @{ X = $sb.X; Y = $sb.Y; W = $sb.Width; H = $sb.Height }
    }
    if ($bounds.W -le 0 -or $bounds.H -le 0) { throw 'display bounds are empty' }

    # Clip to the monitor rectangle: a window straddling or hanging off the edge would
    # otherwise sample desktop pixels / pure black outside the visible area.
    $screen = [System.Windows.Forms.Screen]::FromHandle($hwnd)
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