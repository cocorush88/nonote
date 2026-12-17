Add-Type -AssemblyName System.Drawing

$src = "C:\Users\GeLab\Documents\Qoder\2026-12-12\4c5e2187\app\public\icons\icon-1024.png"
$img = [System.Drawing.Image]::FromFile($src)

function Save-Size($size, $outPath) {
  $bmp = New-Object System.Drawing.Bitmap($size, $size)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $g.DrawImage($img, 0, 0, $size, $size)
  $bmp.Save($outPath, [System.Drawing.Imaging.ImageFormat]::Png)
  $g.Dispose()
  $bmp.Dispose()
}

$icons = "C:\Users\GeLab\Documents\Qoder\2026-12-12\4c5e2187\app\public\icons"
Save-Size 180 "$icons\icon-180.png"
Save-Size 192 "$icons\icon-192.png"
Save-Size 512 "$icons\icon-512.png"

$assets = "C:\Users\GeLab\Documents\Qoder\2026-12-12\4c5e2187\desktop\assets"
Save-Size 32 "$assets\tray.png"
Save-Size 256 "$assets\icon-256.png"

$img.Dispose()
Write-Output "icons done"
