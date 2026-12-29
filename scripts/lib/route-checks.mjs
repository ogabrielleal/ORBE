import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
const require=createRequire(new URL('../../apps/api/package.json',import.meta.url));
const {Reflector}=require('@nestjs/core');
const {RequestMethod}=require('@nestjs/common');
const {PATH_METADATA,METHOD_METADATA}=require('@nestjs/common/constants');
const {lastValueFrom,of}=require('rxjs');

export async function checkRoutePolicies({db,user,tenant,interceptor}){
  const {OidcAuthGuard}=await import('../../apps/api/dist/common/guards/oidc-auth.guard.js');
  const reflector=new Reflector();
  const guard=new OidcAuthGuard(reflector,{});
  const matrix=readFileSync(new URL('../../docs/PERMISSOES_API.tsv',import.meta.url),'utf8')
    .trimEnd().split(/\r?\n/).slice(1).map(line=>line.split('\t'));
  const features=[...new Set(matrix.flatMap(row=>row[4].split(',')).filter(Boolean))];
  const entitled=await db.withTenantContext(user(1),tenant,async()=>new Set((await db.query(
    'SELECT code FROM unnest($1::text[]) t(code) WHERE saas.has_feature(code)',[features])).rows.map(row=>row.code)));
  const counts={public:0,platform:0,tenant:0,identity:0,member:0,anonymousRejected:0,
    restrictedRejected:0,planRejected:0,admitted:0};
  for(const [verb,url,scope,permissions,plans,path,name,method] of matrix){
    const mod=await import('../../apps/api/dist/'+path.replace(/\.ts$/,'.js'));
    const cls=mod[name],handler=cls.prototype[method];
    const targets=[handler,cls];
    const label=verb+' '+url;
    const actual='/'+[cls,handler].map(x=>Reflect.getMetadata(PATH_METADATA,x)).filter(x=>x && x!=='/').join('/');
    assert.equal(actual,url,label);
    assert.equal(RequestMethod[Reflect.getMetadata(METHOD_METADATA,handler)],verb,label);
    const values=key=>[...new Set(reflector.getAllAndMerge('orbe:'+key,targets))].sort().join(',');
    assert.equal(values('requiredPermissions'),permissions,label);
    assert.equal(values('requiredFeatures'),plans,label);
    assert.equal(reflector.getAllAndOverride('orbe:skipTenant',targets)??
      (reflector.getAllAndOverride('orbe:memberAccess',targets)?'member':'tenant'),scope,label);
    counts[scope]++;
    const request={headers:{'x-tenant-id':tenant}};
    const context={getHandler:()=>handler,getClass:()=>cls,switchToHttp:()=>({getRequest:()=>request})};
    // Stop at the access boundary: never call a business action or send an external request.
    let reached=0;
    const attempt=async()=>lastValueFrom(interceptor.intercept(context,{handle:()=>{reached++;return of(true);}}));
    if(scope==='public') assert.equal(await guard.canActivate(context),true,label);
    else {
      await assert.rejects(guard.canActivate(context),{status:401},label);
      await assert.rejects(attempt(),{status:401},label);
      counts.anonymousRejected++;
      if(scope!=='identity'){
        request.user={id:user(scope==='member'?3:5)};
        await assert.rejects(attempt(),{status:403},label);
        counts.restrictedRejected++;
      }
      request.user={id:user(1)};
    }
    assert.equal(reached,0,label);
    if(plans && plans.split(',').some(f=>!entitled.has(f))){
      await assert.rejects(attempt(),{status:403},label);
      assert.equal(reached,0,label);
      counts.planRejected++;
    } else {
      assert.equal(await attempt(),true,label);
      assert.equal(reached,1,label);
      counts.admitted++;
    }
  }
  assert.equal(counts.admitted+counts.planRejected,matrix.length);
  console.log('Route policies',matrix.length,counts);
}
