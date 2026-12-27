import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { listDrafts, saveDraft, savedEnvironment, DraftError } from '../src/config/integration-settings.js';
import { PlatformAdminService } from '../src/admin/platform-admin.service.js';

test('Only platform admins can read or change drafts', async()=>{
  const service=new PlatformAdminService({
    withUserContext:(_:string,work:()=>unknown)=>work(),query:async()=>({rows:[{allowed:false}]})
  } as never);
  for(const change of [undefined,{section:'smtp',body:{}}])
    await assert.rejects(service.settings('user',change),{status:403});
});

test('Integration drafts protect secrets and isolate providers',t=>{
  const dir=mkdtempSync(join(tmpdir(),'orbe-settings-'));
  process.env.ORBE_SETTINGS_DIR=dir;
  process.env.ORBE_BILLING_ENCRYPTION_KEY=randomBytes(32).toString('base64');
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  assert.equal(listDrafts().length,3);
  for(const values of [{PORT:'25'},{HOST:'localhost'},{OTHER:'x'}])
    assert.throws(()=>saveDraft('smtp',{revision:'',values}),DraftError);
  const first=saveDraft('smtp',{revision:'',values:{HOST:'smtp.example.com',PASSWORD:'hidden-value',PORT:'587',USER:'hidden-login'}});
  assert.throws(()=>savedEnvironment('smtp'));
  assert.throws(()=>saveDraft('smtp',{revision:'',values:{}}),DraftError);
  assert.throws(()=>saveDraft('smtp',{revision:first.revision,values:{HOST:'smtp.example.net'}}),DraftError);
  const next=saveDraft('smtp',{revision:first.revision,values:{FROM:'mail@example.com',PASSWORD:''}});
  assert.equal(savedEnvironment('smtp').ORBE_SMTP_PASSWORD,'hidden-value');
  assert.doesNotMatch(JSON.stringify(listDrafts()),/hidden-/);
  const file=join(dir,'smtp.enc');
  const bytes=readFileSync(file);
  assert.ok(!bytes.includes('hidden-value'));
  saveDraft('smtp',{revision:next.revision,values:{PASSWORD:null}});
  assert.throws(()=>savedEnvironment('smtp'));
  const pix={MERCHANT_NAME:'TEST',MERCHANT_CITY:'BH',CERT_FILE:join(dir,'test.crt'),KEY_FILE:join(dir,'test.key'),CLIENT_ID:'hidden-id',CLIENT_SECRET:'hidden-secret'};
  assert.throws(()=>saveDraft('sandbox',{revision:'',values:{...pix,PIX_KEY:'prod'}}),DraftError);
  saveDraft('sandbox',{revision:'',values:{...pix,SANDBOX_KEY:'hidden-test'}});
  assert.equal(savedEnvironment('sandbox').ORBE_INTER_SANDBOX_KEY,'hidden-test');
  assert.doesNotMatch(JSON.stringify(listDrafts()),/hidden-/);
  assert.throws(()=>savedEnvironment('production',join(dir,'sandbox.enc')));
  bytes[0]=bytes[0]!^1;
  writeFileSync(file,bytes);
  assert.throws(()=>listDrafts());
});
