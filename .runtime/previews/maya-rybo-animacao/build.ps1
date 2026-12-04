# Sample the approved transparent sheets onto the native sprite grid.
Add-Type -AssemblyName System.Drawing
foreach ($name in 'maya','rybo') {
  $column = if ($name -eq 'maya') {2} else {4}
  $sheet = [Drawing.Bitmap]::FromFile((Resolve-Path "$PSScriptRoot/../maya-rybo/$name.png"))
  $bytes = New-Object byte[] (46 * 53 * 4)
  for ($y=0; $y -lt 53; $y++) {
    for ($x=0; $x -lt 46; $x++) {
      $sampleX = if ($name -eq 'maya') {$x} else {45-$x}
      $color=$sheet.GetPixel(($column*434+[math]::Floor(($sampleX+.5)*434/46)), (100+[math]::Floor(($y+.5)*500/53)))
      $offset=4*($x+$y*46)
      if ($color.A -ge 128) {
        $bytes[$offset]=$color.R
        $bytes[$offset+1]=$color.G
        $bytes[$offset+2]=$color.B
        $bytes[$offset+3]=255
      }
    }
  }
  $sheet.Dispose()
  try {
    [IO.File]::WriteAllBytes("$PSScriptRoot/$name.rgba",$bytes)
    node "$PSScriptRoot/build.cjs" $name
    if ($LASTEXITCODE) {throw "Atlas generation failed for $name"}
  } finally {Remove-Item -LiteralPath "$PSScriptRoot/$name.rgba" -ErrorAction SilentlyContinue}
}
