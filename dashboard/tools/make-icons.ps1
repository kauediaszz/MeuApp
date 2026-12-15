<#
  Gera o icone do Meuapp (assets\meuapp.ico com 7 tamanhos + PNGs para o navegador).
  Uso (PowerShell no Windows):  powershell -ExecutionPolicy Bypass -File tools\make-icons.ps1
  O desenho: fundo azul cobalto, janela retro com sombra dura e um "M" (mesmo estilo do app).
#>
param([string]$Root = (Split-Path -Parent $PSScriptRoot))

Add-Type -AssemblyName System.Drawing

function New-Icon([int]$S) {
  $bmp = New-Object System.Drawing.Bitmap $S, $S, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'
  $g.PixelOffsetMode = 'HighQuality'
  $g.TextRenderingHint = 'AntiAliasGridFit'
  $g.Clear([System.Drawing.Color]::Transparent)

  $cobalt = [System.Drawing.ColorTranslator]::FromHtml('#0A47A9')
  $paper = [System.Drawing.ColorTranslator]::FromHtml('#F4F4F6')
  $ink = [System.Drawing.Color]::Black
  $u = $S / 64.0                                   # unidade: tudo e desenhado numa grade de 64
  $lw = [Math]::Max(1.0, 2.6 * $u)                 # espessura do contorno (nunca menos de 1 px)

  # fundo arredondado
  $r = 12 * $u
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $path.AddArc(0, 0, 2 * $r, 2 * $r, 180, 90); $path.AddArc($S - 2 * $r - 1, 0, 2 * $r, 2 * $r, 270, 90)
  $path.AddArc($S - 2 * $r - 1, $S - 2 * $r - 1, 2 * $r, 2 * $r, 0, 90); $path.AddArc(0, $S - 2 * $r - 1, 2 * $r, 2 * $r, 90, 90)
  $path.CloseFigure()
  $g.FillPath((New-Object System.Drawing.SolidBrush $cobalt), $path)

  # janela com sombra dura
  $x = 9 * $u; $y = 13 * $u; $w = 46 * $u; $h = 38 * $u; $o = 4 * $u
  $g.FillRectangle([System.Drawing.Brushes]::Black, $x + $o, $y + $o, $w, $h)
  $g.FillRectangle((New-Object System.Drawing.SolidBrush $paper), $x, $y, $w, $h)
  $pen = New-Object System.Drawing.Pen $ink, $lw
  $pen.LineJoin = 'Miter'
  $g.DrawRectangle($pen, $x, $y, $w, $h)
  $barH = 10 * $u
  $g.DrawLine($pen, $x, $y + $barH, $x + $w, $y + $barH)

  # tres bolinhas na barra de titulo (so quando ha espaco)
  if ($S -ge 32) {
    $d = [float](3.2 * $u)
    $dotPen = [System.Drawing.Pen]::new($ink, [float][Math]::Max(1.0, 1.4 * $u))
    foreach ($i in 0..2) { $g.DrawEllipse($dotPen, [float]($x + (4 + 5.2 * $i) * $u), [float]($y + ($barH - $d) / 2), $d, $d) }
    $dotPen.Dispose()
  }

  # "M" no corpo da janela
  $font = New-Object System.Drawing.Font 'Consolas', ([float](22 * $u)), ([System.Drawing.FontStyle]::Bold), ([System.Drawing.GraphicsUnit]::Pixel)
  $fmt = New-Object System.Drawing.StringFormat
  $fmt.Alignment = 'Center'; $fmt.LineAlignment = 'Center'
  $body = New-Object System.Drawing.RectangleF $x, ($y + $barH), $w, ($h - $barH)
  $g.DrawString('M', $font, (New-Object System.Drawing.SolidBrush $cobalt), $body, $fmt)

  $g.Dispose()
  return $bmp
}

function Get-PngBytes($bmp) {
  $ms = New-Object System.IO.MemoryStream
  $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
  return , $ms.ToArray()
}

$sizes = 16, 24, 32, 48, 64, 128, 256
$pngs = @{}
foreach ($s in $sizes) { $b = New-Icon $s; $pngs[$s] = Get-PngBytes $b; $b.Dispose() }

# ICO com PNG dentro de cada tamanho (Windows Vista+)
$ms = New-Object System.IO.MemoryStream
$bw = New-Object System.IO.BinaryWriter $ms
$bw.Write([uint16]0); $bw.Write([uint16]1); $bw.Write([uint16]$sizes.Count)
$offset = 6 + 16 * $sizes.Count
foreach ($s in $sizes) {
  $dim = if ($s -ge 256) { 0 } else { $s }
  $bw.Write([byte]$dim); $bw.Write([byte]$dim); $bw.Write([byte]0); $bw.Write([byte]0)
  $bw.Write([uint16]1); $bw.Write([uint16]32)
  $bw.Write([uint32]$pngs[$s].Length); $bw.Write([uint32]$offset)
  $offset += $pngs[$s].Length
}
foreach ($s in $sizes) { $bw.Write($pngs[$s]) }
$bw.Flush()
$ico = $ms.ToArray()

$assets = Join-Path $Root 'assets'
$public = Join-Path $Root 'client\public'
New-Item -ItemType Directory -Force $assets, $public | Out-Null
[IO.File]::WriteAllBytes((Join-Path $assets 'meuapp.ico'), $ico)
[IO.File]::WriteAllBytes((Join-Path $public 'favicon.ico'), $ico)
$b = New-Icon 192; [IO.File]::WriteAllBytes((Join-Path $public 'icon-192.png'), (Get-PngBytes $b)); $b.Dispose()
$b = New-Icon 512; [IO.File]::WriteAllBytes((Join-Path $public 'icon-512.png'), (Get-PngBytes $b)); $b.Dispose()
$b = New-Icon 256; $b.Save((Join-Path $assets 'preview-256.png'), [System.Drawing.Imaging.ImageFormat]::Png); $b.Dispose()
Write-Host ("icones gerados: ico {0} bytes, {1} tamanhos" -f $ico.Length, $sizes.Count)
