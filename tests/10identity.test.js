import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const web=file=>readFileSync(new URL('../web/'+file,import.meta.url),'utf8')
const ui=web('ui.js'),css=web('style.css')
const link=ui.slice(ui.indexOf('function aboutLinks('),ui.indexOf('function showIdentity('))
const dialog=ui.slice(ui.indexOf('function showIdentity('),ui.indexOf('function settings('))

test('About entry points follow navigation and page content without exposing personal details',()=>{
  const page=web('index.html')
  assert.equal(page.split('class="app-about"').length,3)
  assert.match(page,/<nav id="menu">[\s\S]+id="pins"[\s\S]+class="side-end"><button type="button" class="app-about"/)
  assert.match(page,/<footer>.*class="app-about"><\/button><\/footer>/)
  assert.doesNotMatch(page+link,/Murad|مراد|MURAD135|0\.4\.0|mk-mark|developerCredit|mk-picker/)
  assert.ok(link.includes("t('حول التطبيق','About')"))
  assert.match(link,/open\.onclick=\(\)=>showIdentity\(open\)/)
  assert.match(link,/aria-haspopup','dialog'/)
  assert.match(css,/footer \.app-about\{display:none\}/)
  assert.match(css,/@media\(max-width:900px\)[^@]+footer \.app-about\{display:flex/)
  assert.match(css,/\.brand,\.side-end,#pins\{display:none\}/)
})
test('Only the open About dialog builds a local static seal and credits, with no picker or launch wait',()=>{
  assert.ok(dialog.includes("t('مراد عدنان خيون','Murad Adnan Khayoon')"))
  assert.match(dialog,/const seal=el\(owner,'span','mk-mark'\)/)
  const svg=JSON.parse(dialog.split('seal.innerHTML=')[1].split('\n')[0])
  assert.match(svg,/<path /)
  assert.doesNotMatch(svg,/script|href|url\(|image|on\w+=|foreignObject/i)
  assert.doesNotMatch(ui,/mk-picker|mk-option|previewMarks/)
  assert.doesNotMatch(dialog,/localStorage|sessionStorage|setTimeout|fetch\(|indexedDB/)
  assert.match(dialog,/d\.onclose=[\s\S]+d\.replaceChildren\(\)[\s\S]+target\?\.focus/)
})
test('About retains public identity and limits the rights notice to original parts',()=>{
  for(const phrase of ['Founder & Developer','المؤسس والمطوّر','https://github.com/MURAD135','Mesopotamia Systems','© 2026 Murad Adnan Khayoon','Applies only to original, owned portions.','للأجزاء الأصلية المملوكة فقط'])assert.ok(ui.includes(phrase),phrase)
})
