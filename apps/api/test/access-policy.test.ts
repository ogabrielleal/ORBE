import 'reflect-metadata';
import assert from 'node:assert/strict';
import test from 'node:test';
import type {ExecutionContext} from '@nestjs/common';
import {Reflector} from '@nestjs/core';
import {of,lastValueFrom} from 'rxjs';
import {SkipTenant,MemberAccess} from '../src/common/decorators/skip-tenant.decorator.js';
import {Public} from '../src/common/decorators/public.decorator.js';
import {RequirePermissions} from '../src/common/decorators/require-permissions.decorator.js';
import {RequireFeatures} from '../src/common/decorators/require-features.decorator.js';
import type {TenantDatabaseService} from '../src/database/tenant-database.service.js';

Object.assign(process.env,{
  NODE_ENV:'test',ORBE_ENV_FILE:'nonexistent.test.env',ORBE_CONTEXT_HMAC_SECRET:'a'.repeat(64),
  DATABASE_URL:'postgres://localhost/test',OIDC_ISSUER_URL:'http://localhost',OIDC_JWKS_URL:'http://localhost/jwks',
  ORBE_DEPLOYMENT_MODE:'dedicated',ORBE_ALLOWED_TENANT_ID:'10000000-0000-4000-8000-000000000001'
});
const {TenantContextInterceptor}=await import('../src/common/interceptors/tenant-context.interceptor.js');
class Fixture {
  missing(){}
  @Public() mislabeled(){}
  @SkipTenant('identity') @RequirePermissions('read') mixed(){}
  @MemberAccess() own(){}
  @SkipTenant('platform') admin(){}
}
@RequirePermissions('read')
@RequireFeatures('base')
class Layered {
  @RequirePermissions('edit') @RequireFeatures('detail') change(){}
}
function setup(){
  const calls:unknown[]=[];
  const db={
    async assertPlatformAdmin(){throw new Error('admin refused');},
    async withTenantContext(_user:string,_tenant:string,work:()=>Promise<unknown>,access:unknown){
      calls.push(access);
      return work();
    }
  };
  const interceptor=new TenantContextInterceptor(new Reflector(),db as unknown as TenantDatabaseService);
  function invoke(cls:typeof Fixture|typeof Layered,name:string,tenant=process.env.ORBE_ALLOWED_TENANT_ID){
    const ctx={getClass:()=>cls,getHandler:()=>Reflect.get(cls.prototype,name),
      switchToHttp:()=>({getRequest:()=>({user:{id:'fixture'},headers:{'x-tenant-id':tenant}})})} as unknown as ExecutionContext;
    return lastValueFrom(interceptor.intercept(ctx,{handle:()=>{calls.push('handled');return of(true);}}));
  }
  return {calls,invoke};
}
test('declarações ausentes ou conflitantes impedem a execução',async()=>{
  const {calls,invoke}=setup();
  for(const method of ['missing','mislabeled','mixed']) assert.throws(()=>invoke(Fixture,method),{status:403});
  await assert.rejects(invoke(Fixture,'admin'),/admin refused/);
  assert.deepEqual(calls,[]);
});
test('vínculo explícito ainda exige o escritório da instalação dedicada',async()=>{
  const {calls,invoke}=setup();
  assert.throws(()=>invoke(Fixture,'own',''),{status:400});
  assert.throws(()=>invoke(Fixture,'own','10000000-0000-4000-8000-000000000002'),{status:403});
  assert.deepEqual(calls,[]);
  assert.ok(await invoke(Fixture,'own'));
  assert.deepEqual(calls,[{permissions:[],features:[]},'handled']);
});
test('permissões e recursos do método acumulam os requisitos do controlador',async()=>{
  const {calls,invoke}=setup();
  assert.ok(await invoke(Layered,'change'));
  assert.deepEqual(calls,[{permissions:['edit','read'],features:['detail','base']},'handled']);
});
