$ErrorActionPreference = 'Stop'
$sourceRoot = Split-Path $PSScriptRoot -Parent
$runtime = Join-Path $sourceRoot 'runtime'
$expected = '04E1307997530F9CF2FE35CBA2CA7E8875CA91DA02F89D6C7243DF819C94AD00'
$destination = Join-Path $runtime 'ffmpeg.exe'
if ((Test-Path -LiteralPath $destination) -and (Get-FileHash $destination -Algorithm SHA256).Hash -eq $expected) { Write-Output 'FFmpeg already verified.'; exit 0 }
$staging = Join-Path ([System.IO.Path]::GetTempPath()) ('shiguang-runtime-' + [guid]::NewGuid())
New-Item -ItemType Directory -Force $staging,$runtime | Out-Null
try {
  $archive = Join-Path $staging 'ffmpeg.zip'
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  Invoke-WebRequest -UseBasicParsing 'https://github.com/GyanD/codexffmpeg/releases/download/6.1.1/ffmpeg-6.1.1-essentials_build.zip' -OutFile $archive
  Expand-Archive -LiteralPath $archive -DestinationPath (Join-Path $staging 'unpacked')
  $binary = @(Get-ChildItem (Join-Path $staging 'unpacked') -Filter ffmpeg.exe -File -Recurse)
  if ($binary.Count -ne 1 -or (Get-FileHash $binary[0].FullName -Algorithm SHA256).Hash -ne $expected) { throw 'FFmpeg checksum mismatch; installation stopped.' }
  Copy-Item -LiteralPath $binary[0].FullName -Destination $destination
  Write-Output 'FFmpeg installed and verified.'
} finally {
  $resolved = [System.IO.Path]::GetFullPath($staging)
  $tempRoot = [System.IO.Path]::GetFullPath([System.IO.Path]::GetTempPath()).TrimEnd('\') + '\'
  if ($resolved.StartsWith($tempRoot,[StringComparison]::OrdinalIgnoreCase) -and ([System.IO.Path]::GetFileName($resolved)).StartsWith('shiguang-runtime-')) { Remove-Item -LiteralPath $resolved -Recurse -Force }
}

