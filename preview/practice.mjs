// Protected preview only: no real sign-in, student records or server writes.
const canvas = document.createElement('canvas')
canvas.width = canvas.height = 400
const paint = canvas.getContext('2d')
paint.fillStyle = '#ffced5'
paint.fillRect(0, 0, 400, 400)
paint.textAlign = 'center'
paint.font = '200px system-ui'
paint.fillStyle = '#bd1239'
paint.fillText('♥', 200, 258)
let fixture = {
  displayName: 'Rowan', firstName: 'Rowan', lastName: 'Sample', age: 17,
  photo: canvas.toDataURL('image/jpeg'), interests: ['Music', 'Art', 'Tennis'],
  bio: 'Learning guitar, one slightly wrong chord at a time.',
  prompts: ['Film photography', 'Anything acoustic', 'Pancakes and a bike ride',
    'How to make pasta', 'Drawing tiny portraits', 'My top five albums'],
}

export const sample = () => fixture
export async function practiceRequest(path, options = {}) {
  if (path === '/api/profile' && options.method === 'PUT') {
    const draft = JSON.parse(options.body)
    fixture = { ...fixture, ...draft, firstName: draft.displayName }
    return Response.json({ profile: fixture })
  }
  if (path === '/api/daily-seven') return Response.json({ availability: 'pilot_closed', profiles: [] })
  if (path === '/api/verification') return Response.json({ verification: { status: 'pending' } })
  return Response.json({ status: 'unavailable' }, { status: 503 })
}
