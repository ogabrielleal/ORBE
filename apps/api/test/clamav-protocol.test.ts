import assert from 'node:assert/strict';
import test from 'node:test';
import { encodeClamAvChunk, encodeClamAvEnd, parseClamAvResponse } from '../src/production/antivirus/clamav-protocol.js';

test('ClamAV INSTREAM chunks use network byte order and preserve payload', () => {
  const payload = Buffer.from('ORBE test payload');
  const frame = encodeClamAvChunk(payload);
  assert.equal(frame.readUInt32BE(0), payload.length);
  assert.deepEqual(frame.subarray(4), payload);
});

test('ClamAV INSTREAM terminator is a four-byte zero length frame', () => {
  assert.deepEqual(encodeClamAvEnd(), Buffer.from([0, 0, 0, 0]));
});

test('ClamAV response distinguishes clean, infected and protocol errors', () => {
  assert.deepEqual(parseClamAvResponse('stream: OK'), { clean: true });
  assert.deepEqual(parseClamAvResponse('stream: Win.Test.EICAR FOUND'), { clean: false, signature: 'Win.Test.EICAR' });
  assert.throws(() => parseClamAvResponse('stream: ERROR'), /Unexpected ClamAV response/);
});
