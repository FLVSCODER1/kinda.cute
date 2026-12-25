import { test } from 'node:test'
import assert from 'node:assert/strict'
import { reportsGateway } from '../api/moderation.mjs'

const headers = { host:'staff.invalid', origin:'https://staff.invalid', 'sec-fetch-site':'same-origin',
  'content-type':'application/json', authorization:'Bearer sample' }
async function invoke(request, upstream, env = 'production') {
  const res = { setHeader() {}, status(code) { this.code = code; return this }, json(data) { this.data = data } }
  await reportsGateway(env,upstream)({ method:'GET', headers, url:'/api/moderation?status=open', ...request },res)
  return res
}

test('reports proxy forwards only approved status, authorization and resolution fields', async () => {
  const result = await invoke({}, (url, options) => {
    assert.equal(url,'https://kindawantu.vercel.app/api/moderation?status=open')
    assert.deepEqual(options.headers,{Authorization:headers.authorization})
    return Response.json({reports:[]})
  })
  assert.deepEqual(result.data,{reports:[]})
  const body = {reportId:'example', resolution:'dismissed', notes:''}
  const denied = await invoke({method:'POST',body}, (url, options) => {
    assert.equal(options.method,'POST')
    assert.deepEqual(JSON.parse(options.body),body)
    return new Response(null,{status:403})
  })
  assert.equal(denied.code,403)
})
test('reports proxy blocks previews, untrusted origins, missing tokens and invalid filters',async () => {
  const never = () => assert.fail()
  assert.equal((await invoke({},never,'preview')).code,404)
  assert.equal((await invoke({headers:{...headers,origin:'https://other.invalid'}},never)).code,403)
  assert.equal((await invoke({headers:{...headers,authorization:null}},never)).code,401)
  assert.equal((await invoke({url:'/api/moderation?status=invalid'},never)).code,400)
})
