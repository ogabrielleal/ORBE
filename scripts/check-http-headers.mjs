import assert from 'node:assert/strict';

const api = 'http://127.0.0.1:3001/api/v1';
const web = 'http://127.0.0.1:3000';
for (const [url, status, frame, referrer, sensitive] of [
  [api+'/health/ready',200,'DENY','no-referrer',true],
  [api+'/me',401,'DENY','no-referrer',true],
  [web+'/',200,'SAMEORIGIN','strict-origin-when-cross-origin',false],
  [web+'/sieg-callback.html',200,'DENY','no-referrer',true]
]) {
  const response = await fetch(url, {redirect:'manual', signal:AbortSignal.timeout(8000)});
  await response.body?.cancel();
  assert.equal(response.status,status,url);
  const headers = response.headers;
  assert.equal(headers.get('x-powered-by'),null,url);
  assert.equal(headers.get('x-content-type-options'),'nosniff',url);
  assert.equal(headers.get('x-frame-options'),frame,url);
  assert.equal(headers.get('referrer-policy'),referrer,url);
  if(sensitive) assert.match(headers.get('cache-control')??'',/\bno-store\b/,url);
  console.log(status,url,'OK');
}
