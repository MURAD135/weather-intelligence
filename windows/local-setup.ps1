param(
    [Parameter(Mandatory)][string]$Archive,
    [Parameter(Mandatory)][string]$ReferenceFolder,
    [Parameter(Mandatory)][ValidatePattern('^[A-Fa-f0-9]{64}$')][string]$ExpectedArchiveSha256,
    [Parameter(Mandatory)][ValidatePattern('^[A-Fa-f0-9]{64}$')][string]$ExpectedExeSha256,
    [string]$Scratch,
    [string]$OutputFile,
    [switch]$ValidateOnly
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$stem = 'WeatherIntelligence-0.4.0-alpha.1-r11a10'
$revision = 'R11a10'
$version = '0.4.0.18'
$exeName = 'WeatherIntelligence.exe'
$sourceWeb = Join-Path (Split-Path $PSScriptRoot) 'web'

function Confirm-WeatherLocalPath([string]$Path) {
    if ($Path -match '^[\\/]{2}|::') { throw 'Use a local fixed disk' }
    $full = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Path)
    if ($full -notmatch '^[A-Za-z]:[\\/]' -or
        [IO.DriveInfo]::new([IO.Path]::GetPathRoot($full)).DriveType -ne [IO.DriveType]::Fixed) {
        throw 'Use a local fixed disk'
    }
    # Walk from the drive root so a redirected ancestor is rejected before its children are read.
    $parts = [Collections.Generic.Stack[string]]::new()
    for ($dir = [IO.DirectoryInfo]::new($full); $dir; $dir = $dir.Parent) { $parts.Push($dir.FullName) }
    foreach ($part in $parts) {
        if ([IO.File]::GetAttributes($part) -band [IO.FileAttributes]::ReparsePoint) { throw 'Linked path rejected' }
    }
}

function Get-WeatherMemberHash($Entry) {
    $reader = $Entry.Open()
    $bytes = [IO.MemoryStream]::new([int]$Entry.Length)
    try {
        $chunk = [byte[]]::new(65536)
        while ($bytes.Length -lt $Entry.Length) {
            $n = $reader.Read($chunk,0,[int][Math]::Min($chunk.Length,$Entry.Length-$bytes.Length))
            if (!$n) { throw 'Truncated ZIP member' }
            $bytes.Write($chunk,0,$n)
        }
        if ($reader.ReadByte() -ne -1) { throw 'Oversized ZIP member' }
        $bytes.Position = 0
        return (Get-FileHash -InputStream $bytes -Algorithm SHA256).Hash
    } finally { $bytes.Dispose(); $reader.Dispose() }
}

function Get-WeatherPayloadMap {
    # Pinned from the Microsoft.Web.WebView2 1.0.4370.26 SDK validated in build.ps1.
    # No digest below is inferred from the ZIP supplied for packaging.
    $files = [Collections.Generic.Dictionary[string,string]]::new([StringComparer]::Ordinal)
    $files.Add('Microsoft.Web.WebView2.Core.dll','43319ABB99F77A74CC7E05C987E8E3DC9029BFD95BB2BBB9EEF61C4976998313')
    $files.Add('Microsoft.Web.WebView2.WinForms.dll','AD7FA76950F997368C17E8CC83CBAA2E75F8F9B4E66AD793CED7DB82CB66CAEC')
    $files.Add('WebView2Loader.dll','37996D81F0F3A13E93549F74F722FCE25D70B00E93E4A470C34B75D7231BFD1D')
    $files.Add('LICENSE.txt','0AF8F1B807512AAE39C2AC1AA4D0CAE65CABECB6FD554B8439A5162A0D6ECA55')
    $files.Add('NOTICE.txt','106423785C5B7EBA0A8E61D1837F2132E9C828E20AD530F565D981C1DF60DD90')
    $files.Add($exeName,$ExpectedExeSha256.ToUpperInvariant())
    Confirm-WeatherLocalPath $sourceWeb
    foreach ($file in Get-ChildItem -LiteralPath $sourceWeb -Force) {
        if ($file.PSIsContainer -or $file.Attributes -band [IO.FileAttributes]::ReparsePoint -or
            $file.Name -cnotmatch '\A[A-Za-z0-9][A-Za-z0-9._-]*[A-Za-z0-9]\z' -or
            $file.Name -match '^(aux|con|nul|prn|com[1-9]|lpt[1-9])(\.|$)') { throw 'Invalid web asset' }
        $files.Add('web/'+$file.Name,(Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash)
    }
    if ($files.Count -ne 75 -or !$files.ContainsKey('web/index.html') -or !$files.ContainsKey('web/ui.js')) {
        throw 'Unexpected asset inventory'
    }
    return ,$files
}

function Verify-WeatherBuild([string]$Dir,$Expected) {
    Confirm-WeatherLocalPath $Dir
    $count = 0
    foreach ($subdir in '','web') {
        $path = if ($subdir) { Join-Path $Dir $subdir } else { $Dir }
        Confirm-WeatherLocalPath $path
        foreach ($f in Get-ChildItem -LiteralPath $path -Force) {
            if ($f.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Linked build input' }
            if ($f.PSIsContainer) {
                if ($subdir -or $f.Name -cne 'web') { throw 'Unexpected folder in build' }
                continue
            }
            $key = if ($subdir) { 'web/'+$f.Name } else { $f.Name }
            if (!$Expected.ContainsKey($key) -or (Get-FileHash -LiteralPath $f.FullName).Hash -cne $Expected[$key]) {
                throw "Build mismatch: $key"
            }
            $count++
        }
    }
    if ($count -ne $Expected.Count) { throw 'Incomplete build' }
    $exe = Join-Path $Dir $exeName
    $meta = [Diagnostics.FileVersionInfo]::GetVersionInfo($exe)
    $dot = [char]0xb7
    if ($meta.FileVersion -cne $version -or $meta.ProductVersion -cne '0.4.0-alpha.1' -or
        $meta.ProductName -cne 'Weather Intelligence' -or $meta.OriginalFilename -cne $exeName -or
        !$meta.Comments.StartsWith("Weather Intelligence $dot $revision $dot ",[StringComparison]::Ordinal)) {
        throw 'Wrong Windows executable version or product'
    }
    $manifest = [IO.File]::ReadAllText((Join-Path $PSScriptRoot 'app.manifest'))
    if (!$manifest.Contains('<assemblyIdentity version="'+$version+'" name="WeatherIntelligence.Alpha"') -or
        !$manifest.Contains('level="asInvoker" uiAccess="false"') -or
        ![Text.Encoding]::UTF8.GetString([IO.File]::ReadAllBytes($exe)).Contains($manifest)) {
        throw 'Windows application manifest mismatch'
    }
    $ui = [IO.File]::ReadAllText((Join-Path $Dir 'web/ui.js'))
    if (!$ui.Contains($revision) -or !$ui.Contains("Windows $dot $version")) { throw 'About version mismatch' }
}

Add-Type -AssemblyName System.IO.Compression.FileSystem
Confirm-WeatherLocalPath $Archive
$inputFile = (Resolve-Path -LiteralPath $Archive).Path
if ([IO.Path]::GetFileName($inputFile) -cne "$stem-win-x64.zip") { throw 'Wrong portable archive name' }
if (!$ValidateOnly) {
    if (!$Scratch -or !$OutputFile) { throw 'Missing scratch or output path' }
    Confirm-WeatherLocalPath $Scratch
    $OutputFile = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutputFile)
    Confirm-WeatherLocalPath (Split-Path $OutputFile)
    if ([IO.Path]::GetFileName($OutputFile) -cne "$stem-setup.exe") { throw 'Wrong installer name' }
    if (Test-Path -LiteralPath $OutputFile) { throw 'Use a new output path' }
}
$files = Get-WeatherPayloadMap
Confirm-WeatherLocalPath $ReferenceFolder
Verify-WeatherBuild (Resolve-Path -LiteralPath $ReferenceFolder).Path $files
$payload = [IO.File]::Open($inputFile,'Open','Read','Read')
try {
    if ($payload.Length -le 0 -or $payload.Length -gt 32MB -or
        (Get-FileHash -InputStream $payload -Algorithm SHA256).Hash -ne $ExpectedArchiveSha256) {
        throw 'Portable archive hash or size mismatch'
    }
    $payload.Position = 0
    $zip = [IO.Compression.ZipArchive]::new($payload,[IO.Compression.ZipArchiveMode]::Read,$true)
    try {
        if ($zip.Entries.Count -ne $files.Count) { throw 'Wrong file count' }
        $seen = [Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
        $total = 0L
        foreach ($entry in $zip.Entries) {
            if (!$entry.FullName.StartsWith('win-x64/',[StringComparison]::Ordinal)) { throw 'Wrong ZIP prefix' }
            $key = $entry.FullName.Substring(8)
            $type = ($entry.ExternalAttributes -shr 16) -band 0xf000
            $total += $entry.Length
            if (!$files.ContainsKey($key) -or !$seen.Add($key) -or $type -notin 0,0x8000 -or
                ($entry.ExternalAttributes -band 0x410) -or $entry.Length -le 0 -or $entry.Length -ge 16000000 -or
                $total -ge 32MB -or (Get-WeatherMemberHash $entry) -cne $files[$key]) {
                throw "ZIP member mismatch: $key"
            }
        }
    } finally { $zip.Dispose() }
    if ($ValidateOnly) {
        return [PSCustomObject]@{Revision=$revision;Version=$version;Files=$files.Count;Sha256=$ExpectedArchiveSha256}
    }
    $temp = (New-Item -ItemType Directory -Path (Join-Path $Scratch ([guid]::NewGuid().ToString('N')))).FullName
    Confirm-WeatherLocalPath $temp
    $source = Join-Path $temp 'Payload.cs'
    $candidate = Join-Path $temp "$stem-setup.exe"
    $lines = @(
        'using System;using System.Collections.Generic; static class Payload {'
        'internal const string Hash="'+$ExpectedArchiveSha256.ToUpperInvariant()+'";'
        'internal static readonly Dictionary<string,string> Files=new Dictionary<string,string>(StringComparer.Ordinal){'
        foreach ($key in $files.Keys) { '{"'+$key+'","'+$files[$key]+'"},' }
        '};}'
    )
    $lines | Out-File -LiteralPath $source -Encoding ascii -NoClobber
    $csc = Join-Path $env:WINDIR 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
    & $csc /nologo /target:winexe /platform:x64 /optimize+ /utf8output /codepage:65001 /warnaserror+ /reference:System.IO.Compression.dll /reference:System.Windows.Forms.dll "/out:$candidate" "/resource:$inputFile,Weather.zip" "$PSScriptRoot\LocalSetup.cs" $source
    if ($LASTEXITCODE) { throw 'Setup build failed' }
    $meta = [Diagnostics.FileVersionInfo]::GetVersionInfo($candidate)
    if ($meta.FileVersion -cne $version -or $meta.ProductVersion -cne '0.4.0-alpha.1' -or
        $meta.ProductName -cne 'Weather Intelligence' -or $meta.OriginalFilename -cne "$stem-setup.exe" -or
        !$meta.Comments.StartsWith("$revision ",[StringComparison]::Ordinal)) { throw 'Installer version mismatch' }
    # Promote only a complete build. File.Move refuses to replace an existing candidate.
    [IO.File]::Move($candidate,$OutputFile)
    Get-FileHash -LiteralPath $OutputFile
} finally { $payload.Dispose() }
