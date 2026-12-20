import test from 'node:test';
import assert from 'node:assert/strict';
import { isValidCnpj, normalizeCnpj } from '../src/common/cnpj.js';

test('accepts a legacy numeric CNPJ', () => {
  assert.equal(isValidCnpj('11.222.333/0001-81'), true);
});

test('accepts the first official alphanumeric CNPJ example', () => {
  assert.equal(normalizeCnpj('00.000.000/E08G-12'), '00000000E08G12');
  assert.equal(isValidCnpj('00.000.000/E08G-12'), true);
});

test('rejects invalid check digits and repeated values', () => {
  assert.equal(isValidCnpj('00.000.000/E08G-13'), false);
  assert.equal(isValidCnpj('00.000.000/0000-00'), false);
});
