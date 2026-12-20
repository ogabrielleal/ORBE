import test from 'node:test';
import assert from 'node:assert/strict';
import { canTransition, WORKFLOW_TRANSITIONS } from '../src/production/workflow-rules.js';

test('workflow allows the intended happy path',()=>{
  const path=['received','triage','in_progress','in_review','approved','delivered','completed'];
  for(let i=0;i<path.length-1;i++) assert.equal(canTransition(path[i]!,path[i+1]!),true,`${path[i]} -> ${path[i+1]}`);
});
test('workflow blocks skipped review and invalid backward transitions',()=>{
  assert.equal(canTransition('in_progress','approved'),false);
  assert.equal(canTransition('completed','in_progress'),false);
  assert.equal(canTransition('cancelled','triage'),false);
  assert.equal(canTransition('received','completed'),false);
});
test('every declared state has a transition definition',()=>{
  for(const state of Object.keys(WORKFLOW_TRANSITIONS)) assert.ok(Array.isArray(WORKFLOW_TRANSITIONS[state]));
});
