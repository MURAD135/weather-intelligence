# PowerShell 7. Run against the actual APK after building, before sharing it.
param([Parameter(Mandatory)][string]$Apk, [string]$Sdk=$env:ANDROID_HOME,
      [ValidatePattern('^[0-9a-fA-F]{64}$')][string]$ExpectedCertificate)
$ErrorActionPreference = 'Stop'
if (!$Sdk) { throw 'Supply -Sdk or set ANDROID_HOME in the build process.' }
$file = (Get-Item -LiteralPath $Apk).FullName
$tools = Join-Path $Sdk 'build-tools/35.0.0'
$hash = (Get-FileHash -LiteralPath $file).Hash
$signature = & "$tools/apksigner.bat" verify --verbose --print-certs $file
if ($LASTEXITCODE -ne 0 -or !($signature -match '^Verified using v(2|3) scheme .*: true$')) {
    throw 'Invalid signature or missing v2/v3 signature'
}
if (@($signature -match '^Signer #\d+ certificate SHA-256 digest:').Count -ne 1) {
    throw 'Expected exactly one QA signer'
}
if ($ExpectedCertificate -and !($signature -match "^Signer #1 certificate SHA-256 digest: $ExpectedCertificate$")) {
    throw 'Unexpected certificate'
}
& "$tools/zipalign.exe" -c 4 $file
if ($LASTEXITCODE -ne 0) { throw 'APK alignment failure' }
$details = & "$tools/aapt.exe" dump badging $file
if ($LASTEXITCODE -ne 0 -or
    !($details -match "^package: name='local\.weather\.intelligence' versionCode='17' versionName='0\.4\.0-alpha\.1'") -or
    $details -notcontains "sdkVersion:'26'" -or $details -notcontains "targetSdkVersion:'36'" -or
    !($details -match "^package: .*platformBuildVersionCode='36' compileSdkVersion='36'") -or
    !($details -match "^launchable-activity: name='local\.weather\.intelligence\.MainActivity'")) {
    throw 'APK identity, entry point or SDK mismatch'
}
$permissions = @($details | Where-Object {$_ -match '^uses-(implied-)?permission'})
if ($details -match '^application-debuggable') { throw 'Use the non-debuggable QA build' }
if ($permissions.Count -ne 1 -or $permissions[0] -notmatch "^uses-permission: name='android\.permission\.INTERNET'\s*$") {
    throw ('Unexpected merged permissions: '+($permissions -join ', '))
}
$tree = & "$tools/aapt.exe" dump xmltree $file AndroidManifest.xml
if ($LASTEXITCODE -ne 0 -or @($tree -match 'E: activity ').Count -ne 1 -or
    ($tree -match 'E: (activity-alias|provider|receiver|service) ') -or
    !($tree -match 'android:enableOnBackInvokedCallback\(.*\)=\(type 0x12\)0xffffffff$') -or
    !($tree -match 'android:supportsRtl\(.*\)=\(type 0x12\)0xffffffff$') -or
    !($tree -match 'android:windowSoftInputMode\(.*\)=\(type 0x11\)0x10$') -or
    !($tree -match 'android:allowBackup\(.*\)=\(type 0x12\)0x0$') -or
    !($tree -match 'android:usesCleartextTraffic\(.*\)=\(type 0x12\)0x0$') -or
    !($tree -match 'android:name.*"local\.weather\.intelligence\.BUILD_REVISION"') -or
    !($tree -match 'android:value.*"R11a11"') -or
    !($tree -match 'android:dataExtractionRules\(.*\)=@0x[0-9a-f]+$')) {
    throw 'Unexpected packaged components, backup or cleartext policy'
}
& "$PSScriptRoot/verify-resources.ps1" -Apk $file -Tools $tools
$web = (Get-Item -LiteralPath "$PSScriptRoot/../web").FullName
$source = [Collections.Generic.Dictionary[string,IO.FileInfo]]::new([StringComparer]::Ordinal)
foreach ($asset in Get-ChildItem -LiteralPath $web -Recurse -File -Force) {
    if ($asset.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Linked web asset' }
    $name = 'assets/' + [IO.Path]::GetRelativePath($web,$asset.FullName).Replace('\','/')
    $source.Add($name,$asset)
}
$seen = [Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
$count = 0
$inflated = 0
$apkZip = [IO.Compression.ZipFile]::OpenRead($file)
try {
    if ($apkZip.Entries.Count -gt 2048) { throw 'Unexpected APK entry count' }
    foreach ($entry in $apkZip.Entries) {
        $name = $entry.FullName
        if (!$seen.Add($name) -or $name -match '(^/|\\|:|(^|/)\.{1,2}(/|$))') {
            throw 'Duplicate or unsafe APK member'
        }
        $inflated += $entry.Length
        if ($entry.Length -gt 16MB -or $inflated -gt 64MB) { throw 'Unexpected APK expansion' }
        if ($name -match '^lib/|\.(so|jks|pfx|pem|keystore|exe|dll|apk|zip)$') {
            throw 'Unexpected native, nested or private APK content'
        }
        $reader = [IO.BinaryReader]::new($entry.Open())
        try {
            $bytes = $reader.ReadBytes([int]$entry.Length)
            if ($bytes.Length -ne $entry.Length -or $reader.BaseStream.ReadByte() -ne -1) {
                throw 'APK entry length mismatch'
            }
        } finally { $reader.Dispose() }
        foreach ($encoding in [Text.Encoding]::UTF8,[Text.Encoding]::Unicode) {
            if ($encoding.GetString($bytes) -match '-----BEGIN (RSA |OPENSSH |EC )?PRIVATE KEY-----|[A-Z]:[\\/]Users[\\/]|(gh[pousr]_|github_pat_|sk-proj-|AKIA|AIza)[\w-]{16,}|Bearer\s+[A-Za-z0-9._-]{20,}') {
                throw 'Review a possible private path or token in the APK'
            }
        }
        if (!$name.StartsWith('assets/',[StringComparison]::Ordinal) -or !$entry.Name) { continue }
        if ($name -match '\.(grb2|bin)$' -and $entry.Length -ne $entry.CompressedLength) {
            throw "Unexpected compression on grid data $name"
        }
        if (!$source.ContainsKey($name) -or $source[$name].Length -ne $entry.Length) {
            throw "Unexpected APK asset or size $name"
        }
        $digest=[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($bytes))
        if ($digest -ne (Get-FileHash -LiteralPath $source[$name].FullName).Hash) { throw "Asset mismatch $name" }
        $count++
    }
} finally { $apkZip.Dispose() }
if ($count -ne 69 -or $count -ne $source.Count) { throw 'APK asset set incomplete' }
if ((Get-FileHash -LiteralPath $file).Hash -ne $hash) { throw 'APK changed during verification' }
$signature | Where-Object {$_ -match 'certificate SHA-256 digest|^Verified using v[23] '}
"APK SHA256 $hash"
"Assets verified $count / $($source.Count)"
"APK members scanned $($seen.Count) / expanded bytes $inflated"
"Permission android.permission.INTERNET"
"Static APK checks only. Signature validity does not certify a release publisher or a device run."
