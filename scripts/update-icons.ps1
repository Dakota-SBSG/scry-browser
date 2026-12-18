param(
  [Parameter(Mandatory = $true)]
  [string]$SourcePng
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$root = Split-Path -Parent $PSScriptRoot
$assetsDir = Join-Path $root 'assets'
$rendererAssetsDir = Join-Path $root 'src\renderer\assets'
New-Item -ItemType Directory -Force -Path $assetsDir, $rendererAssetsDir | Out-Null

function Save-ResizedPng {
  param([System.Drawing.Image]$Img, [int]$Size, [string]$OutPath)
  $bmp = New-Object System.Drawing.Bitmap($Size, $Size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $g.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
  $g.Clear([System.Drawing.Color]::Transparent)
  $g.DrawImage($Img, 0, 0, $Size, $Size)
  $g.Dispose()
  $bmp.Save($OutPath, [System.Drawing.Imaging.ImageFormat]::Png)
  $bmp.Dispose()
}

function Get-ResizedPngBytes {
  param([System.Drawing.Image]$Img, [int]$Size)
  $bmp = New-Object System.Drawing.Bitmap($Size, $Size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $g.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
  $g.Clear([System.Drawing.Color]::Transparent)
  $g.DrawImage($Img, 0, 0, $Size, $Size)
  $g.Dispose()
  $ms = New-Object System.IO.MemoryStream
  $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
  $bmp.Dispose()
  $bytes = $ms.ToArray()
  $ms.Dispose()
  return ,$bytes
}

function Write-MultiFrameIco {
  param([System.Drawing.Image]$Img, [int[]]$Sizes, [string]$OutPath)
  $frames = @()
  foreach ($s in $Sizes) {
    $frames += [PSCustomObject]@{
      Size = $s
      Bytes = (Get-ResizedPngBytes -Img $Img -Size $s)
    }
  }

  $ms = New-Object System.IO.MemoryStream
  $bw = New-Object System.IO.BinaryWriter($ms)
  # ICONDIR header
  $bw.Write([UInt16]0)
  $bw.Write([UInt16]1)
  $bw.Write([UInt16]$frames.Count)

  $offset = 6 + (16 * $frames.Count)
  foreach ($f in $frames) {
    $dim = if ($f.Size -ge 256) { [byte]0 } else { [byte]$f.Size }
    $bw.Write($dim)          # width
    $bw.Write($dim)          # height
    $bw.Write([byte]0)       # color palette
    $bw.Write([byte]0)       # reserved
    $bw.Write([UInt16]1)     # color planes
    $bw.Write([UInt16]32)    # bits per pixel
    $bw.Write([UInt32]$f.Bytes.Length)
    $bw.Write([UInt32]$offset)
    $offset += $f.Bytes.Length
  }
  foreach ($f in $frames) {
    $bw.Write($f.Bytes)
  }
  $bw.Flush()
  [System.IO.File]::WriteAllBytes($OutPath, $ms.ToArray())
  $bw.Dispose()
  $ms.Dispose()
}

$srcImg = [System.Drawing.Image]::FromFile($SourcePng)
try {
  Save-ResizedPng -Img $srcImg -Size 512 -OutPath (Join-Path $assetsDir 'scry.png')
  Save-ResizedPng -Img $srcImg -Size 512 -OutPath (Join-Path $rendererAssetsDir 'scry-icon.png')
  $icoPath = Join-Path $assetsDir 'scry.ico'
  $freshIcoPath = Join-Path $assetsDir 'scry-orb.ico'
  Write-MultiFrameIco -Img $srcImg -Sizes @(16, 24, 32, 48, 64, 256) -OutPath $icoPath
  Copy-Item -Force $icoPath $freshIcoPath
} finally {
  $srcImg.Dispose()
}

# Update SCRY.lnk shortcut to point to fresh uncached icon
$lnkPath = Join-Path $root 'SCRY.lnk'
if (Test-Path $lnkPath) {
  $wsh = New-Object -ComObject WScript.Shell
  $sc = $wsh.CreateShortcut($lnkPath)
  $sc.IconLocation = "$freshIcoPath,0"
  $sc.Save()
}

# Notify Windows Explorer to refresh icons immediately
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class ShellRefresh {
  [DllImport("shell32.dll")]
  public static extern void SHChangeNotify(int wEventId, int uFlags, IntPtr dwItem1, IntPtr dwItem2);
}
"@
[ShellRefresh]::SHChangeNotify(0x08000000, 0x0000, [IntPtr]::Zero, [IntPtr]::Zero)

Write-Host "[update-icons] Updated scry.png, scry-icon.png, scry.ico (6 frames), and SCRY.lnk."
