$missing = @()
foreach ($tool in 'java','javac','gradle') {
    if (!(Get-Command $tool -ErrorAction SilentlyContinue)) { $missing += $tool }
}
$sdk = $env:ANDROID_HOME
if (!$sdk) { $sdk = $env:ANDROID_SDK_ROOT }
if (!$sdk) { $sdk = Join-Path $env:LOCALAPPDATA 'Android/Sdk' }
foreach ($part in 'platforms/android-36/android.jar','build-tools/35.0.0/aapt2.exe',
         'build-tools/35.0.0/apksigner.bat','build-tools/35.0.0/zipalign.exe',
         'platform-tools/adb.exe','cmdline-tools/latest/bin/sdkmanager.bat') {
    if (!(Test-Path -LiteralPath (Join-Path $sdk $part))) { $missing += $part }
}
if ($missing.Count) { Write-Output ('BLOCKED - missing: ' + ($missing -join ', ')); exit 2 }
$properties = Get-Content -LiteralPath (Join-Path $sdk 'platforms/android-36/source.properties')
if ($properties -notcontains 'AndroidVersion.ApiLevel=36' -or
    $properties -notcontains 'AndroidVersion.IsBaseSdk=true') {
    throw 'Require the Android 36 base platform.'
}
$wrapper=Join-Path $PSScriptRoot 'gradle/wrapper/gradle-wrapper.jar'
if (!(Test-Path -LiteralPath $wrapper) -or (Get-FileHash -LiteralPath $wrapper).Hash -ne
        '2db75c40782f5e8ba1fc278a5574bab070adccb2d21ca5a6e5ed840888448046') {
    throw 'Missing or unexpected Gradle wrapper'
}
$distribution=Get-Content -LiteralPath (Join-Path $PSScriptRoot 'gradle/wrapper/gradle-wrapper.properties')
if ($distribution -cnotcontains 'distributionSha256Sum=f397b287023acdba1e9f6fc5ea72d22dd63669d59ed4a289a29b1a76eee151c6' -or
    $distribution -cnotcontains 'distributionUrl=https\://services.gradle.org/distributions/gradle-8.11.1-bin.zip' -or
    @($distribution | Where-Object {$_ -match '^\s*distribution(Sha256Sum|Url)\b'}).Count -ne 2) {
    throw 'Unexpected Gradle distribution'
}
$javaVersion = & javac -version 2>&1 | Out-String
if ($LASTEXITCODE -ne 0 -or $javaVersion -notmatch '(?m)^javac 17\.') {throw 'JDK 17 required'}
$gradleVersion = & gradle --version 2>&1 | Out-String
if ($LASTEXITCODE -ne 0 -or $gradleVersion -notmatch '(?m)^Gradle 8\.11\.1\s*$') {throw 'Gradle 8.11.1 required'}
Write-Output 'Tools and wrapper present. SDK licence authorization, build and device acceptance are separate.'
