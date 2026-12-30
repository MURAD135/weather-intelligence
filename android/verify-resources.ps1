# Read-only, compiled resources. The manifest reader independently checks the flags.
param([Parameter(Mandatory)][string]$Apk,[Parameter(Mandatory)][string]$Tools)
$ErrorActionPreference='Stop'
$tree=& "$Tools/aapt.exe" dump xmltree $Apk AndroidManifest.xml
if($LASTEXITCODE){throw 'Manifest dump failed'}
$resources=& "$Tools/aapt2.exe" dump resources $Apk
if($LASTEXITCODE){throw 'Resource dump failed'}
$manifest=$tree -join "`n"
$map=$resources -join "`n"
foreach ($v in @(
    @{key='creator_name'; meta='DEVELOPER'; en='Murad Adnan Khayoon'; ar='مراد عدنان خيون'},
    @{key='original_copyright'; meta='ORIGINAL_COPYRIGHT'; en='© 2026 Murad Adnan Khayoon'; ar='حقوق النشر © 2026 مراد عدنان خيون'}
)) {
    $pattern='(?m)^\s*resource (0x[0-9a-f]+) string/'+$v.key+'\s+\(\) "'+[regex]::Escape($v.en)+'"\s+\(ar\) "'+[regex]::Escape($v.ar)+'"\s*$'
    $found=[regex]::Matches($map,$pattern)
    if($found.Count -ne 1){throw "Incorrect compiled credit $($v.key)"}
    $id=$found[0].Groups[1].Value
    $link='(?m)^\s*A: android:name\([^)]+\)="local\.weather\.intelligence\.'+$v.meta+'" [^\n]*\n\s*A: android:resource\([^)]+\)=@'+$id+'$'
    if([regex]::Matches($manifest,$link).Count -ne 1){throw 'Incorrect manifest credit mapping'}
}
foreach($v in @(
    @{key='retry_view'; en='Display interrupted. Tap to reopen Weather Intelligence.'; ar='توقّف عرض الطقس. اضغط لإعادة فتح التطبيق.'},
    @{key='webview_required'; en='WebView is unavailable. Enable or update Android System WebView, then tap here to retry.'; ar='مكوّن العرض غير متاح. فعّل Android System WebView أو حدّثه، ثم اضغط هنا للمحاولة مجددًا.'}
)) {
    $pattern='(?m)^\s*resource 0x[0-9a-f]+ string/'+$v.key+'\s+\(\) "'+[regex]::Escape($v.en)+'"\s+\(ar\) "'+[regex]::Escape($v.ar)+'"\s*$'
    if([regex]::Matches($map,$pattern).Count -ne 1){throw "Incorrect compiled recovery label $($v.key)"}
}
if(@($tree -match 'E: meta-data ').Count -ne 4){throw 'Unexpected metadata entries'}
foreach($v in @(
    @{meta='BUILD_REVISION'; value='R11a10'},
    @{meta='DEVELOPER_PROFILE'; value='https://github.com/MURAD135'}
)) {
    $key=[regex]::Escape('local.weather.intelligence.'+$v.meta)
    $word=[regex]::Escape($v.value)
    $link='(?m)^\s*A: android:name\([^)]+\)="'+$key+'" [^\n]*\n\s*A: android:value\([^)]+\)="'+$word+'" \(Raw: "'+$word+'"\)$'
    if([regex]::Matches($manifest,$link).Count -ne 1){throw "Incorrect metadata binding $($v.meta)"}
}
'Verified localized native recovery texts and revision/profile bindings.'
$rules=[regex]::Matches($map,'resource (0x[0-9a-f]+) xml/data_extraction_rules\s*\(\) \(file\) (res/[a-zA-Z0-9_/.]+\.xml) type=XML')
if($rules.Count -ne 1){throw 'Missing compiled transfer resource'}
$xml=$rules[0].Groups[2].Value
$ref=$rules[0].Groups[1].Value
if($xml.Contains('..') -or $manifest -cnotmatch ("(?m)android:dataExtractionRules\([^)]+\)=@"+$ref+'$')){
    throw 'Incorrect manifest transfer mapping'
}
$dump=& "$Tools/aapt.exe" dump xmltree $Apk $xml
if($LASTEXITCODE){throw 'Transfer resource dump failed'}
# This app ships only the two exclusion lists. Any new XML shape requires review.
$expected=@('database','device_database','device_file','device_root','device_sharedpref','external','file','root','sharedpref')
$raw=($dump -join "`n") -replace ' \(line=\d+\)',''
$parts=$raw -csplit '(?m)^  E: '
if($parts.Count -ne 3 -or $parts[0].Trim() -cne 'E: data-extraction-rules'){throw 'Unexpected rule root'}
foreach ($key in 'cloud-backup','device-transfer') {
    $part=@($parts|Where-Object {$_.StartsWith($key+"`n",[StringComparison]::Ordinal)})
    if($part.Count -ne 1){throw 'Missing backup channel'}
    $items=$part[0].Trim() -csplit '(?m)^    E: '
    if($items.Count -ne 10 -or $items[0].Trim() -cne $key){throw 'Transfer rule count'}
    $domains=foreach ($item in $items[1..9]) {
        if($item.Trim() -cnotmatch '^exclude\s+A: domain="([a-z_]+)" \(Raw: "\1"\)\s+A: path="\." \(Raw: "\."\)$'){
            throw 'Unexpected transfer exclusion'
        }
        $Matches[1]
    }
    if((($domains|Sort-Object) -join ',') -cne ($expected -join ',')){throw 'Incorrect transfer domains'}
}
'Verified both compiled language credits and all 18 cloud/device transfer exclusions.'
