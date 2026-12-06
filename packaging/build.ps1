param([ValidateSet('all','simple','comic')][string]$Style = 'all')
$ErrorActionPreference = 'Stop'
$sourceRoot = Split-Path $PSScriptRoot -Parent
$buildRoot = Join-Path $sourceRoot '.build'
$releaseRoot = Join-Path $sourceRoot 'release'
$package = Get-Content (Join-Path $sourceRoot 'package.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$version = $package.version
$nodeBinary = (Get-Command node.exe).Source
foreach ($required in @('node_modules\playwright\package.json','runtime\ffmpeg.exe','packaging\NODE-LICENSE.txt')) {
  if (-not (Test-Path -LiteralPath (Join-Path $sourceRoot $required))) { throw "Missing $required. See README build steps." }
}
$launcherSource = Get-Content (Join-Path $PSScriptRoot 'Launcher.cs') -Raw -Encoding UTF8
if (-not $launcherSource.Contains('AssemblyVersion("' + $version + '.0")')) { throw 'Launcher version must match package.json' }
if (-not (Get-Content (Join-Path $sourceRoot 'server.cjs') -Raw -Encoding UTF8).Contains("APP_VERSION = '$version'")) { throw 'Server version must match package.json' }
New-Item -ItemType Directory -Force $buildRoot,$releaseRoot | Out-Null
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$payloadPath = Join-Path $buildRoot 'payload.zip'
$payloadStream = [System.IO.File]::Open($payloadPath,[System.IO.FileMode]::Create)
$zip = New-Object System.IO.Compression.ZipArchive($payloadStream,[System.IO.Compression.ZipArchiveMode]::Create)
try {
  $files = @('server.cjs','engine.cjs','lib.cjs','settings.cjs','windows.cjs','statistics.cjs','xlsx-export.cjs','storage.cjs','video-output.cjs','package.json','LICENSE','THIRD_PARTY_NOTICES.md') | ForEach-Object { Get-Item (Join-Path $sourceRoot $_) }
  foreach ($directory in @('runtime','public','node_modules')) { $files += Get-ChildItem (Join-Path $sourceRoot $directory) -File -Recurse }
  $files += Get-Item (Join-Path $sourceRoot 'assets\stats-template.xlsx')
  foreach ($file in $files) {
    $relative = $file.FullName.Substring($sourceRoot.Length + 1).Replace('\','/')
    [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,$file.FullName,$relative,[System.IO.Compression.CompressionLevel]::Optimal) | Out-Null
  }
  [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,$nodeBinary,'runtime/node.exe',[System.IO.Compression.CompressionLevel]::Optimal) | Out-Null
  [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,(Join-Path $PSScriptRoot 'NODE-LICENSE.txt'),'runtime/NODE-LICENSE.txt') | Out-Null
} finally { $zip.Dispose(); $payloadStream.Dispose() }
$compiler = Join-Path $env:SystemRoot 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path -LiteralPath $compiler)) { throw '.NET Framework C# compiler not found' }
$styles = if ($Style -eq 'all') { @('simple','comic') } else { @($Style) }
foreach ($edition in $styles) {
$exe = Join-Path $releaseRoot ('shiguang-download-v' + $version + '-' + $edition + '-windows-x64.exe')
$define = if ($edition -eq 'comic') { '/define:COMIC' } else { '/define:SIMPLE' }
& $compiler /nologo /target:winexe /platform:x64 /optimize+ $define "/out:$exe" "/resource:$payloadPath,payload.zip" /reference:System.Windows.Forms.dll /reference:System.Drawing.dll /reference:System.IO.Compression.dll /reference:System.IO.Compression.FileSystem.dll (Join-Path $PSScriptRoot 'Launcher.cs')
if ($LASTEXITCODE -ne 0) { throw 'Compiler failed' }
$share = Join-Path $releaseRoot ('shiguang-download-v' + $version + '-' + $edition + '-windows-x64.zip')
$shareStream = [System.IO.File]::Open($share,[System.IO.FileMode]::Create)
$shareZip = New-Object System.IO.Compression.ZipArchive($shareStream,[System.IO.Compression.ZipArchiveMode]::Create)
try {
  [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($shareZip,$exe,[System.IO.Path]::GetFileName($exe)) | Out-Null
  foreach ($file in @('README.md','LICENSE','THIRD_PARTY_NOTICES.md','runtime\FFMPEG-LICENSE.txt','runtime\FFMPEG-README.txt','packaging\NODE-LICENSE.txt','node_modules\playwright\LICENSE','node_modules\playwright\NOTICE','node_modules\playwright-core\ThirdPartyNotices.txt')) {
    [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($shareZip,(Join-Path $sourceRoot $file),$file.Replace('\','/')) | Out-Null
  }
} finally { $shareZip.Dispose(); $shareStream.Dispose() }
Get-Item $exe,$share | Select-Object Name,Length
}

