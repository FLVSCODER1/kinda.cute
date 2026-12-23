// All coordinates are relative to the wrapper, so the tear works at any viewport size.
export function pull(dx, dy, width) {
  const distance = Math.abs(dx)
  const horizontal = distance > Math.abs(dy) * 1.25
  return {
    direction: dx < 0 ? -1 : 1,
    progress: horizontal ? Math.min(1, distance / Math.max(1, width * 0.65)) : 0,
    moved: Math.max(distance, Math.abs(dy)) > 7,
  }
}

export function bindWrapper(packet, open, motion) {
  let start
  let suppressClick = false
  const deck = packet.parentElement
  function reset() {
    start = null
    deck.style.removeProperty('transform')
    packet.style.removeProperty('--light')
    packet.style.removeProperty('--cut')
    packet.classList.remove('pulling', 'reverse')
  }
  packet.addEventListener('pointerdown', (e) => {
    if (packet.classList.contains('breaking') || !e.isPrimary || e.button !== 0 || start) return
    suppressClick = false
    start = { id: e.pointerId, x: e.clientX, y: e.clientY, width: packet.offsetWidth }
    packet.setPointerCapture(e.pointerId)
  })
  packet.addEventListener('pointermove', (e) => {
    if (!e.isPrimary || packet.classList.contains('breaking') || !motion()) return
    if (!start) {
      if (e.pointerType !== 'mouse') return
      const box = packet.getBoundingClientRect()
      const x = (e.clientX - box.left) / box.width
      packet.style.setProperty('--light', x * 100 + '%')
      deck.style.transform = 'perspective(850px) rotate(5deg) rotateY(' + (x - 0.5) * 20 + 'deg)'
      return
    }
    const { progress, direction, moved } = pull(e.clientX - start.x, e.clientY - start.y, start.width)
    if (moved) suppressClick = true
    packet.classList.toggle('pulling', progress > 0)
    packet.classList.toggle('reverse', direction < 0)
    packet.style.setProperty('--cut', String(progress))
    deck.style.transform =
      'rotate(' + (6 + direction * progress * 4) + 'deg) scale(' + (1 + progress * 0.045) + ')'
  })
  packet.addEventListener('pointerup', (e) => {
    if (start?.id !== e.pointerId) return
    const { progress, direction, moved } = pull(e.clientX - start.x, e.clientY - start.y, start.width)
    suppressClick ||= moved
    start = null
    if (progress >= 0.55) open(direction, progress)
    else reset()
  })
  packet.addEventListener('pointerleave', () => {
    if (!start && !packet.classList.contains('breaking')) reset()
  })
  packet.addEventListener('lostpointercapture', (e) => {
    if (start?.id === e.pointerId) reset()
  })
  packet.addEventListener('pointercancel', reset)
  packet.addEventListener('click', (e) => {
    if (suppressClick && e.detail) e.stopPropagation()
  })
}

const ease = 'cubic-bezier(.2,.8,.24,1)'
function play(el, frames, duration, delay = 0, fill = 'both') {
  return el.animate(frames, { duration, delay, easing: ease, fill }).finished.catch(() => {})
}

export async function tear(packet, direction, progress) {
  const deck = packet.parentElement
  const seal = packet.querySelector('.seal')
  const seam = packet.querySelector('.rip')
  const delay = Math.max(55, 245 * (1 - progress))
  packet.classList.toggle('reverse', direction < 0)
  packet.classList.add('pulling', 'breaking')
  deck.style.transform = 'rotate(-2deg) scale(1.06)'
  play(seam, [{ transform: 'scaleX(' + progress + ')' }, { transform: 'scaleX(1)' }], delay)
  play(
    seal,
    [
      { transform: 'translate(0,0)' },
      { transform: 'translate(' + direction * 18 + '%,-50%) rotate(' + direction * 8 + 'deg)', offset: 0.45 },
      { transform: 'translate(' + direction * 75 + '%,-165%) rotate(' + direction * 27 + 'deg)', opacity: 0 },
    ],
    455,
    delay,
  )
  for (const [i, back] of [...deck.querySelectorAll('.behind')].entries()) {
    play(
      back,
      [
        { transform: getComputedStyle(back).transform },
        { transform: 'translateY(-14%) rotate(' + (i ? 8 : -8) + 'deg)', offset: 0.58 },
        { transform: 'translateY(-9%) scale(.94)', opacity: 0 },
      ],
      620,
      delay,
    )
  }
  for (let i = 0; i < 14; i++) {
    const fleck = document.createElement('i')
    fleck.className = 'fleck'
    const x = (i * 37) % 100
    fleck.style.left = x + '%'
    deck.append(fleck)
    play(
      fleck,
      [
        { transform: 'scale(0)' },
        { opacity: 1, transform: 'translateY(-5cqw) scale(1)', offset: 0.22 },
        {
          opacity: 0,
          transform:
            'translate(' + (x - 50) * 0.52 + 'cqw,' + (-12 - (i % 5) * 5) + 'cqw) rotate(' + i * 40 + 'deg)',
        },
      ],
      460 + (i % 3) * 55,
      delay,
    )
  }
  await play(
    packet.querySelector('.sleeve'),
    [
      { transform: 'translateY(0)' },
      { transform: 'translateY(3%) scaleX(1.04)', offset: 0.24 },
      { transform: 'translateY(60%) rotate(-10deg)', opacity: 0 },
    ],
    560,
    delay + 60,
  )
}

export function deal(cards, origin) {
  const boxes = cards.map((card) => card.getBoundingClientRect())
  cards.forEach((card, i) => {
    const box = boxes[i]
    const x = origin.left + origin.width / 2 - box.left - box.width / 2
    const y = origin.top + origin.height * 0.42 - box.top - box.height / 2
    play(
      card,
      [
        { transform: 'translate(' + x + 'px,' + y + 'px) rotate(-6deg) scale(.88)', opacity: 0.5 },
        { transform: 'translateY(-5px) rotate(1deg)', opacity: 1, offset: 0.82 },
        { transform: 'none' },
      ],
      460,
      i * 48,
      'backwards',
    )
  })
}

export function flip(front, back, index) {
  const duration = 165,
    delay = index * 48
  const shell = back.cloneNode(true)
  shell.removeAttribute('data-action')
  shell.inert = true
  shell.setAttribute('aria-hidden', 'true')
  const rect = front.getBoundingClientRect()
  Object.assign(shell.style, {
    position: 'absolute',
    left: rect.left + scrollX + 'px',
    top: rect.top + scrollY + 'px',
    width: rect.width + 'px',
    height: rect.height + 'px',
    pointerEvents: 'none',
  })
  const root = front.getRootNode()
  if (root instanceof ShadowRoot) {
    shell.style.position = 'fixed'
    shell.style.left = rect.left + 'px'
    shell.style.top = rect.top + 'px'
    root.append(shell)
  } else document.body.append(shell)
  front.style.opacity = '0'
  play(
    shell,
    [{ transform: 'perspective(750px) rotateY(0)' }, { transform: 'perspective(750px) rotateY(90deg)' }],
    duration,
    delay,
  ).then(() => {
    shell.remove()
    front.style.opacity = ''
    if (!front.isConnected) return
    play(
      front,
      [{ transform: 'perspective(750px) rotateY(-90deg)' }, { transform: 'perspective(750px) rotateY(0)' }],
      260,
      0,
      'backwards',
    )
  })
}
