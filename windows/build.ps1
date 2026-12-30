param([string]$Archive, [string]$Destination, [string]$Scratch)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
$version = '1.0.4370.26'
$hash = '1C0DACAC84B70109B3FD42F90C53A0BA942ABC3A87590D7A4E0CCD86E4A06CF4'
if (!$Destination) { $Destination = Join-Path $root 'build/alpha4/win-x64' }
if (!$Archive) {
    $Archive = Join-Path $root ".vendor/webview-$version.zip"
    if (!(Test-Path -LiteralPath $Archive)) {
        New-Item -ItemType Directory -Force (Split-Path $Archive) | Out-Null
        Invoke-WebRequest "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$version/microsoft.web.webview2.$version.nupkg" -OutFile $Archive
    }
}
# Scratch remains accepted for older invocations. Extract only the final files.
# Keep the validated archive open through extraction to bind both operations.
Add-Type -AssemblyName System.IO.Compression.FileSystem
$inputs = @(
    'lib/net462/Microsoft.Web.WebView2.Core.dll',
    'lib/net462/Microsoft.Web.WebView2.WinForms.dll',
    'runtimes/win-x64/native/WebView2Loader.dll',
    'LICENSE.txt','NOTICE.txt'
)
$stream = [IO.File]::Open((Resolve-Path -LiteralPath $Archive).Path,'Open','Read','Read')
try {
    if ((Get-FileHash -InputStream $stream -Algorithm SHA256).Hash -ne $hash) { throw 'Unexpected SDK checksum' }
    $stream.Position = 0
    $zip = [IO.Compression.ZipArchive]::new($stream,[IO.Compression.ZipArchiveMode]::Read,$true)
    try {
        if (Test-Path -LiteralPath $Destination) {
            $target = Get-Item -LiteralPath $Destination -Force
            if (!$target.PSIsContainer -or ($target.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
                (Get-ChildItem -LiteralPath $Destination -Force)) { throw 'Choose a new, empty output directory' }
        } else {
            $target = New-Item -ItemType Directory -Path $Destination
        }
        foreach ($entryName in $inputs) {
            $entry = $zip.GetEntry($entryName)
            if (!$entry -or !$entry.Length) { throw 'Missing SDK file' }
            $outPath = Join-Path $target.FullName ([IO.Path]::GetFileName($entryName))
            [IO.Compression.ZipFileExtensions]::ExtractToFile($entry,$outPath,$false)
        }
    } finally { $zip.Dispose() }
} finally { $stream.Dispose() }
$core = Join-Path $target.FullName 'Microsoft.Web.WebView2.Core.dll'
$forms = Join-Path $target.FullName 'Microsoft.Web.WebView2.WinForms.dll'
$loader = Join-Path $target.FullName 'WebView2Loader.dll'
foreach ($file in @($core,$forms,$loader)) {
    $signature = Get-AuthenticodeSignature -LiteralPath $file
    if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notmatch '^CN=Microsoft Corporation,') { throw 'SDK signature check failed' }
}
$exe = Join-Path $target.FullName 'WeatherIntelligence.exe'
$csc = Join-Path $env:WINDIR 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
& $csc /nologo /reference:System.Net.Http.dll /target:winexe /platform:x64 /optimize+ /utf8output /codepage:65001 /warnaserror+ "/win32manifest:$PSScriptRoot\app.manifest" "/out:$exe" "/reference:$core" "/reference:$forms" "$PSScriptRoot\OfflineReplay.cs" "$PSScriptRoot\Noaa.cs" "$PSScriptRoot\Probes.cs" "$PSScriptRoot\Features.cs" "$PSScriptRoot\PairedViews.cs" "$PSScriptRoot\RunReplay.cs" "$PSScriptRoot\SelectionChecks.cs" "$PSScriptRoot\ItineraryChecks.cs" "$PSScriptRoot\ResumeChecks.cs" "$PSScriptRoot\LocationChecks.cs" "$PSScriptRoot\ContrastChecks.cs" "$PSScriptRoot\AmountChecks.cs" "$PSScriptRoot\DisplayChecks.cs" "$PSScriptRoot\Survey.cs" "$PSScriptRoot\Cart.cs" "$PSScriptRoot\Host.cs" "$PSScriptRoot\Verification.cs" "$PSScriptRoot\Profile.cs"
if ($LASTEXITCODE -ne 0) { throw 'Compiler failed' }
$assets = New-Item -ItemType Directory -Force -Path (Join-Path $target.FullName 'web')
foreach ($file in 'guide.js','world6.bin','world9.bin','world12.bin','world15.bin','world18.bin','seed.js','cycles.js','updates.js','updates-worker.js','atlas.js','quality.js','verified-sample.js','provenance.js','gpu.js','gpuBench.js','lab-extra.js','trip.js','grid-data.js','region.js','hydro.bin','hydro-meta.js','stations.js','stations.css','grid-worker.js','grib.js','snapshot.js','flow.js','flowDraw.js','lab.js','lab-plots.js','models.js','explorer.js','explorer.css','lab.css','f009.bin','f012.bin','f015.bin','f018.bin','f021.bin','f024.bin','f027.bin','f030.bin','f033.bin','f036.bin','f039.bin','f042.bin','f045.bin','blank.html','index.html','style.css','ui.js','network.js','domain.js','art.js','open-meteo.js','application.js','air.js','insights.js','astronomy.js','visual.css','map.js','charts.js','geo.js','view.js','sky.js','workspace.js','Vazirmatn.ttf','Vazirmatn-OFL.txt') {
    Copy-Item -LiteralPath "$root/web/$file" -Destination $assets.FullName
}
Get-FileHash -LiteralPath $exe
