// All SVG strings are local artwork and numeric geometry. No remote markup.
const svg = (box, body, attrs='') => '<svg xmlns="http://www.w3.org/2000/svg" viewBox="'+box+'" '+attrs+'>'+body+'</svg>'
const cloud = '<path d="M12 35a9 9 0 0 1-1-18 12 12 0 0 1 23 2 8 8 0 0 1 0 16Z" fill="#93b9d6"/><path d="M11 32a7 7 0 0 1 1-14 11 11 0 0 1 21 1 6.6 6.6 0 0 1 0 13Z" fill="#d5e8f7"/>'
export function icon(kind, day) {
  const neutral='<path d="M6 22h21m-12-7h25M10 29h28M21 36h15" stroke="#72abc8" stroke-width="3.3" stroke-linecap="round"/>'
  const sun = day!==0&&day!==1 ? neutral : day === 0 ? '<path fill="#a499ef" d="M29 6a15 15 0 1 0 11 24Q18 34 29 6"/>' :
    '<circle cx="24" cy="22" r="11" fill="#ffb538"/>'+Array.from({length:8},(_,i)=>'<path d="M24 4v3" stroke="#ef9812" stroke-width="3" stroke-linecap="round" transform="rotate('+i*45+' 24 22)"/>').join('')
  const parts = {
    clear:sun,fair:sun+'<g transform="translate(11 17) scale(.65)">'+cloud+'</g>',
    partly:'<g transform="translate(10 -2) scale(.76)">'+sun+'</g><g transform="translate(2 6)">'+cloud+'</g>',
    cloud:'<g transform="translate(10 -1) scale(.84)">'+cloud+'</g><g transform="translate(0 5)">'+cloud+'</g>',
    fog:'<path d="M9 14h31M5 21h28M12 28h30M8 35h29" stroke="#80a6bf" stroke-width="4" stroke-linecap="round"/>',
    storm:cloud+'<path d="M23 25h10L22 36h6L16 47l4-12h-5Z" fill="#efa526"/>',
    drizzle:cloud+'<path d="M15 40h.1m8 3h.1m8-3h.1" stroke="#359be1" stroke-width="3.2" stroke-linecap="round"/>',
    ice:cloud+'<path d="M12 37l-2 6m10-6-2 6" stroke="#359be1" stroke-width="3" stroke-linecap="round"/><path d="M32 32v14m-6-11 12 8m0-8-12 8" stroke="#65ccef" stroke-width="2.7" stroke-linecap="round"/>',
    rain:cloud+'<path d="M15 37l-3 6m13-6-3 6m13-6-3 6" stroke="#359be1" stroke-width="3" stroke-linecap="round"/>',
    snow:cloud+'<path d="M13 38v8m-4-4h8m12-4v8m-4-4h8" stroke="#4bb3df" stroke-width="2.5"/>'
  }
  return svg('0 0 48 48',Object.hasOwn(parts,kind)?parts[kind]:'<path d="M12 24h24" stroke="currentColor" stroke-width="3"/>','width="40" height="40" aria-hidden="true"')
}
export function range(lo,hi,min,max) {
  if (lo == null || hi == null) return '<span class="range"></span>'
  const x = n=>4+92*(n-min)/(max-min || 1)
  return svg('0 0 100 10','<path d="M4 5H96" stroke="var(--line)"/><path d="M'+x(lo)+' 5H'+x(hi)+'" stroke="#e79d39"/>','class="range" stroke-width="7" stroke-linecap="round" width="100%" height="10" preserveAspectRatio="none" aria-hidden="true"')
}
