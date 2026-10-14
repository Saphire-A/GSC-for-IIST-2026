$subs = @(
  @('#F2A33A','#FFEEDB'), @('#140E09','#0A0604'), @('#1A110B','#0F0906'),
  @('#21150D','#160C07'), @('#2A1C12','#1E1109'), @('#3A2616','#3D2A1E'),
  @('#4A3220','#96705B'), @('#E8E2D9','#FFEEDB'), @('#9A8F82','#C9A88E'),
  @('#6B6159','#96705B'), @('#C17A3A','#96705B'), @('#E2B078','#C9A88E'),
  @('#8A5535','#96705B'), @('#100B07','#000000'), @('#0F2A18','#0A1A0D'),
  @('#0A2030','#050F18'), @('#2A1010','#160707'), @('#7A2020','#5A1A1A'),
  @('#1E5C30','#1A4A28'), @('#1A4E6A','#153A50'), @('#FFF9F0','#FFEEDB'),
  @('#F5E6D3','#FFEEDB'), @('#2A1B18','#160C07'), @('#2A1E10','#1E1109'),
  @('#1c1410','#0F0906'), @('#1C1410','#0F0906')
)
$files = @(
  'src\components\Header.tsx',
  'src\components\GnssColumn.tsx',
  'src\components\StateColumn.tsx',
  'src\components\Charts.tsx',
  'src\components\FocusPanel.tsx',
  'src\components\SensorPanel.tsx',
  'src\components\StatCard.tsx',
  'src\components\NoLinkBanner.tsx',
  'src\App.tsx'
)
foreach ($f in $files) {
  if (Test-Path $f) {
    $c = Get-Content $f -Raw
    foreach ($s in $subs) { $c = $c.Replace($s[0], $s[1]) }
    [System.IO.File]::WriteAllText((Resolve-Path $f).Path, $c)
    Write-Host "Done: $f"
  }
}
