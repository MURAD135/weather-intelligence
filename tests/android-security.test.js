// Fast source/packaging checks. Do not treat these as an installed-device run.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'

const read = path => readFileSync(new URL('../android/'+path,import.meta.url))
const src = path => read('app/src/main/'+path).toString()

test('Android profile excluded from both Android 12 transfer paths',()=>{
  const manifest=src('AndroidManifest.xml')
  assert.match(manifest,/android:dataExtractionRules="@xml\/data_extraction_rules"/)
  assert.match(manifest,/android:fullBackupContent="false"/)
  const rules=src('res/xml/data_extraction_rules.xml')
  for(const tag of ['cloud-backup','device-transfer']){
    const block=rules.split('<'+tag+'>')[1].split('</'+tag+'>')[0]
    assert.doesNotMatch(block,/<include\b/)
    const exclusions=Array.from(block.matchAll(/<exclude domain="(\w+)" path="\."\s*\/>/g),m=>m[1])
    assert.deepEqual(exclusions.sort(),['database','device_database','device_file','device_root',
      'device_sharedpref','external','file','root','sharedpref'])
  }
})

test('Android bundled GRIB assets use a local, binary, fail-closed path',()=>{
  const s=src('java/local/weather/intelligence/MainActivity.java')
  assert.ok(s.includes('!ASSET_HOST.equals(uri.getEncodedAuthority())'))
  assert.ok(s.includes('!path.startsWith("/assets/")') && s.includes('path.contains("..")'))
  assert.match(s,/if \(asset\.getData\(\) == null\) return denied\(\)/)
  assert.ok(s.includes('asset.setMimeType("application/octet-stream")'))
  assert.ok(s.includes('asset.setEncoding(null)'))
  assert.match(read('app/build.gradle').toString(),/noCompress \+= \['grb2','bin'\]/)
  assert.ok(s.includes('path.endsWith(".bin")'))
  assert.ok(s.includes("default-src 'none'; script-src 'self'; connect-src 'self'"))
  assert.ok(s.includes('WebView.setWebContentsDebuggingEnabled(false)'))
})

test('Android wrapper JAR and distribution pinned to Gradle-published hashes',()=>{
  const dir='gradle/wrapper/gradle-wrapper.'
  const jar=read(dir+'jar')
  const properties=read(dir+'properties').toString().replaceAll('\\:',':')
  assert.equal(createHash('sha256').update(jar).digest('hex'),
    '2db75c40782f5e8ba1fc278a5574bab070adccb2d21ca5a6e5ed840888448046')
  for (const [key,value] of Object.entries({
    distributionUrl:'https://services.gradle.org/distributions/gradle-8.11.1-bin.zip',
    distributionSha256Sum:'f397b287023acdba1e9f6fc5ea72d22dd63669d59ed4a289a29b1a76eee151c6',
    validateDistributionUrl:'true'
  })) assert.deepEqual(properties.split(/\r?\n/).filter(l=>l.startsWith(key+'=')),[key+'='+value])
  assert.match(read('gradle.properties').toString(),/^android\.builder\.sdkDownload=false$/m)
})
