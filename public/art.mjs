const icons = {
  settings: '<path d="M3 6h3m4 0h11M3 12h11m4 0h3M3 18h5m4 0h9"/><circle cx="8" cy="6" r="2"/><circle cx="16" cy="12" r="2"/><circle cx="10" cy="18" r="2"/>',
  discover: '<path d="M12 2c0 6-4 10-10 10 6 0 10 4 10 10 0-6 4-10 10-10C16 12 12 8 12 2Z"/>',
  matches: '<path d="M20 15a9 9 0 1 0-15 3L3 22l6-2a9 9 0 0 0 11-5Z"/><path d="M8 11h.2m3.5 0h.2m3.5 0h.2"/>',
  me: '<circle cx="12" cy="7" r="4"/><path d="M4 21a8 7 0 0 1 16 0"/>',
  heart: '<path d="M12 21C-5 10 4-3 12 6c8-9 17 4 0 15Z"/>',
  moon: '<path d="M20.5 14A9 9 0 0 1 10 3a9 9 0 1 0 10.5 11Z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1"/>',
  arrow: '<path d="M3 12h17m-7-7 7 7-7 7"/>',
  pack: '<path d="M5 3h14v18H5ZM5 6h14M5 18h14M10 12h4m-2-2v4"/>',
  swipe:
    '<rect x="8" y="3" width="12" height="17" rx="2" transform="rotate(10 14 11)"/><path d="M5 6 2 6l3 15h6"/>',
  grid: '<path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
}
export const icon = (key) =>
  '<svg class="icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2">' +
  icons[key] +
  '</svg>'

const shapes = {
  flower:
    '<path fill="#fff9ee" d="M80 36C59 0 24 26 41 54 0 44 2 97 41 88c-18 35 29 49 39 13 13 35 55 18 39-13 36 11 43-44 0-34 16-29-22-52-39-18Z"/><circle cx="80" cy="70" r="32" fill="#ffda54"/>',
  cat: '<path fill="#fff6de" d="M35 57 31 19 66 41q15-4 28 0l34-21-4 40c17 33-5 56-44 56S18 95 35 57Z"/><path d="m15 71 23 6m-24 11 23-3m86-8 23-7m-22 15 22 5"/>',
  sun:
    '<g stroke-width="5">' +
    Array.from(
      { length: 12 },
      (_, i) => '<path transform="rotate(' + i * 30 + ' 80 70)" d="M80 10v9"/>',
    ).join('') +
    '</g><circle cx="80" cy="70" r="42" fill="#ffda56"/>',
  frog: '<path fill="#9ce17e" d="M30 68C12 31 57 10 72 46h16c18-35 60-16 42 22 24 54-124 54-100 0Z"/>',
  star: '<path fill="#fff188" d="M72 22q8-14 16 0l13 28 32 4q17 1 4 14l-24 22 6 29q1 13-12 6l-27-15-29 15q-13 5-10-8l6-28-24-22q-10-12 5-13l31-4Z"/>',
  bear: '<g fill="#dc9157"><circle cx="45" cy="41" r="20"/><circle cx="115" cy="41" r="20"/><ellipse cx="80" cy="74" rx="51" ry="44"/></g><ellipse fill="#ffe3c1" stroke="none" cx="80" cy="85" rx="22" ry="15"/>',
  cloud: '<path fill="#fffaff" d="M38 105C4 105 4 55 37 55c9-44 67-47 76-2 43-7 46 55 4 52Z"/>',
}
export function portrait(shape) {
  return (
    '<svg class="portrait" aria-hidden="true" viewBox="0 0 160 140"><g stroke="#3e2230" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round" fill="none">' +
    shapes[shape] +
    '<g fill="#392130" stroke="none" transform="' +
    (shape === 'frog' ? 'translate(-12 -22) scale(1.15 1)' : '') +
    '"><ellipse cx="66" cy="67" rx="4" ry="7"/><ellipse cx="94" cy="67" rx="4" ry="7"/></g><path d="M73 78q7 10 14 0"/><path d="M55 78h4m42 0h4" stroke="#ff8496" stroke-width="6"/></g></svg>'
  )
}
