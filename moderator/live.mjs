export const preview = false
export async function call(queue, input, token) {
  const response = await fetch('/api/review', {
    method: 'POST', cache: 'no-store', redirect: 'error',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: JSON.stringify({ queue, input }),
  })
  if (!response.ok) throw Object.assign(new Error(), { status: response.status })
  return response.headers.get('content-type')?.startsWith('image/jpeg') ? response.blob() : response.json()
}
