import test from 'node:test';
import assert from 'node:assert/strict';
import { retryDelaySeconds,canRetryIntegration,canPublishKnowledgeVersion,canApproveChange,validCompetence } from '../src/technology/technology.rules.js';

test('retry backoff is exponential and capped',()=>{
 assert.equal(retryDelaySeconds(1),30);assert.equal(retryDelaySeconds(2),60);assert.equal(retryDelaySeconds(3),120);assert.equal(retryDelaySeconds(99),3600);
});
test('only failed and dead letter integration runs can be retried',()=>{
 assert.equal(canRetryIntegration('failed'),true);assert.equal(canRetryIntegration('dead_letter'),true);assert.equal(canRetryIntegration('succeeded'),false);assert.equal(canRetryIntegration('running'),false);
});
test('knowledge article publish requires independent approval',()=>{
 assert.equal(canPublishKnowledgeVersion('approved'),true);assert.equal(canPublishKnowledgeVersion('draft'),false);
});
test('change approval requires a different actor and pending state',()=>{
 assert.equal(canApproveChange('a','b','pending_approval'),true);assert.equal(canApproveChange('a','a','pending_approval'),false);assert.equal(canApproveChange('a','b','approved'),false);
});
test('competence accepts YYYY-MM only',()=>{
 assert.equal(validCompetence('2026-12'),true);assert.equal(validCompetence('2026-13'),false);assert.equal(validCompetence('26-12'),false);
});
