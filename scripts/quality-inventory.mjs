// Local inventory of production TypeScript. Imports only the static module registry, never the app.
import { MODULES } from '../apps/api/src/modules/registry.ts';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const ts = createRequire(new URL('../apps/api/package.json', import.meta.url))('typescript');
process.chdir(fileURLToPath(new URL('..', import.meta.url)));
const check = process.argv.indexOf('--check');
const scope = check === -1 ? 'all' : process.argv[check+1];
const roots = {api:['apps/api/src'], web:['apps/web/app','apps/web/components','apps/web/lib','apps/web/next.config.ts'],
  shared:['packages/contracts/src','packages/ui/src']};
if (scope !== 'all' && !Object.hasOwn(roots,scope)) throw Error('Use --check api, web, shared or all');
const files=[], routes=[], functions=[], errors=[], bodies=new Map();
const verbs = new Set(['Get','Post','Patch','Put','Delete','Head','Options','All']);
const decorators = node => (ts.getDecorators(node) ?? []).map(d => {
  const call=d.expression;
  if (!ts.isCallExpression(call)) return {name:call.getText(),args:[]};
  const literal=arg=>ts.isStringLiteralLike(arg)?arg.text:null;
  const args=call.arguments.flatMap(arg=>{
    if(!ts.isSpreadElement(arg) || !ts.isIdentifier(arg.expression)) return [literal(arg)];
    const declaration=node.getSourceFile().statements.filter(ts.isVariableStatement)
      .filter(s=>s.declarationList.flags & ts.NodeFlags.Const)
      .flatMap(s=>s.declarationList.declarations).find(d=>d.name.getText()===arg.expression.text);
    const value=declaration?.initializer;
    return value && ts.isArrayLiteralExpression(value)?value.elements.map(literal):[null];
  });
  return {name:call.expression.getText(),path:args[0]??'',args};
});
function scan(path) {
  const source=readFileSync(path,'utf8');
  const sf=ts.createSourceFile(path,source,ts.ScriptTarget.Latest,true);
  const line=node=>sf.getLineAndCharacterOfPosition(node.getStart(sf)).line+1;
  const report=(node,message)=>errors.push(path+':'+line(node)+' '+message);
  for(const diagnostic of sf.parseDiagnostics) {
    const location=sf.getLineAndCharacterOfPosition(diagnostic.start??0).line+1;
    errors.push(path+':'+location+' '+ts.flattenDiagnosticMessageText(diagnostic.messageText,' '));
  }
  const stats={path,chars:source.length,longLines:source.split(/\r?\n/).filter(s=>s.length>300).length,any:0};
  files.push(stats);
  function visit(node) {
    if(node.kind===ts.SyntaxKind.AnyKeyword) stats.any++;
    if(ts.isDebuggerStatement(node)) report(node,'debugger');
    if(ts.isClassDeclaration(node)){
      const cls=decorators(node), prefix=cls.find(d=>d.name==='Controller');
      const methods=new Set();
      for(const member of node.members){
        if(!ts.isMethodDeclaration(member)||!member.body) continue;
        const name=member.name.getText(sf);
        const key=Boolean(ts.getCombinedModifierFlags(member)&ts.ModifierFlags.Static)+':'+name;
        if(methods.has(key)) report(member,'Duplicate method '+name);
        methods.add(key);
        if(!prefix) continue;
        const metadata=decorators(member);
        const has=key=>[...metadata,...cls].some(d=>d.name===key);
        for(const verb of metadata.filter(d=>verbs.has(d.name))) {
          const route={path,line:line(member),name,verb:verb.name,prefix:prefix.path,endpoint:verb.path,
            public:has('Public'),skipTenant:has('SkipTenant'),permissions:has('RequirePermissions'),features:has('RequireFeatures')};
          const all=[...metadata,...cls];
          const values=key=>[...new Set(all.filter(d=>d.name===key).flatMap(d=>d.args))].sort();
          const global=values('SkipTenant');
          route.controller=node.name.getText(sf);
          route.required=values('RequirePermissions');
          route.plans=values('RequireFeatures');
          route.scope=global[0]??(has('MemberAccess')?'member':'tenant');
          route.url='/'+[prefix.path,verb.path].filter(Boolean).join('/');
          if([...route.required,...route.plans,...global,...verb.args,...prefix.args].some(v=>!v))
            report(member,'Use literal, nonempty route and access keys');
          if(route.skipTenant && (has('MemberAccess') || all.filter(d=>d.name==='SkipTenant').length!==1 || global.length!==1 || !['public','platform','identity'].includes(route.scope)))
            report(member,'Unknown global scope');
          if(route.scope==='tenant' && !route.required.length) report(member,'Missing tenant permission');
          if(route.public !== (route.scope==='public')) report(member,'Public scope mismatch');
          if(/^\/(admin\/platform|platform)(\/|$)/.test(route.url)!==(route.scope==='platform'))
            report(member,'Platform scope mismatch');
          routes.push(route);
          if(route.skipTenant && (route.permissions || route.features)) report(member,'Tenant metadata skipped by interceptor');
          if(route.public && !route.skipTenant) report(member,'Review public route with tenant context');
        }
      }
    }
    if ((ts.isFunctionDeclaration(node)||ts.isMethodDeclaration(node)||ts.isArrowFunction(node)||ts.isFunctionExpression(node)) && node.body) {
      const name=node.name?.getText(sf)??(ts.isVariableDeclaration(node.parent)?node.parent.name.getText(sf):undefined);
      if(name){
        const body=node.body.getText(sf);
        const entry={path,name,line:line(node),chars:body.length};
        functions.push(entry);
        if(body.length>=100){
          if(!bodies.has(body)) bodies.set(body,[]);
          bodies.get(body).push(entry);
        }
      }
    }
    ts.forEachChild(node,visit);
  }
  visit(sf);
}
function walk(path) {
  if(/\.tsx?$/.test(path)) return scan(path);
  for(const item of readdirSync(path,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name,'en'))){
    if(item.isDirectory() || (item.isFile() && /(?<!\.d)\.tsx?$/.test(item.name))) walk(path+'/'+item.name);
  }
}
for(const root of scope==='all'?Object.values(roots).flat():roots[scope]) walk(root);
if(scope==='api'||scope==='all'){
  const path='docs/PERMISSOES_API.tsv';
  const lines=routes.map(r=>[r.verb.toUpperCase(),r.url,r.scope,r.required.join(','),r.plans.join(','),
    r.path.slice('apps/api/src/'.length),r.controller,r.name].join('\t')).sort();
  const keys=new Set(routes.map(r=>r.verb+' '+r.url));
  if(keys.size!==routes.length) errors.push('Duplicate method and route');
  const matrix=['Método\tRota\tEscopo\tPermissões\tPlano\tArquivo\tControlador\tFunção',...lines,''].join('\n');
  if(process.argv.includes('--write-routes') && !errors.length) writeFileSync(path,matrix);
  else if(!errors.length && readFileSync(path,'utf8').replaceAll('\r','')!==matrix)
    errors.push('Route contract changed. Review permissions and regenerate docs/PERMISSOES_API.tsv.');
}
const modules=JSON.parse(readFileSync('docs/modules/catalog.json','utf8'));
for(const list of [modules,MODULES]){
  const ids=new Set();
  for(const module of list){
    if(ids.has(module.slug) || new Set(module.resources).size!==module.resources.length)
      errors.push('Duplicate module or resource in '+module.slug);
    ids.add(module.slug);
  }
}
const catalogKey=items=>items.flatMap(m=>m.resources.map(r=>m.slug+'/'+r)).sort().join('\n');
if(catalogKey(modules)!==catalogKey(MODULES)) errors.push('Module resources differ between docs and API');
const duplicates=[...bodies.values()].filter(group=>group.length>1).sort((a,b)=>b[0].chars-a[0].chars);
const countBy=(list,key)=>Object.fromEntries([...new Set(list.map(key))].sort().map(k=>[k,list.filter(r=>key(r)===k).length]));
const summary={scope,catalogModules:modules.length,resources:modules.reduce((n,m)=>n+m.resources.length,0),
  files:files.length,pages:files.filter(f=>f.path.endsWith('/page.tsx')).length,
  routes:routes.length,byFolder:countBy(routes,r=>r.path.split('/')[3]),byVerb:countBy(routes,r=>r.verb),
  public:routes.filter(r=>r.public).length,skipTenant:routes.filter(r=>r.skipTenant).length,
  permissions:routes.filter(r=>r.permissions).length,features:routes.filter(r=>r.features).length,
  any:files.reduce((n,f)=>n+f.any,0),linesOver300:files.reduce((n,f)=>n+f.longLines,0),
  namedFunctions:functions.length,bodiesOver5000:functions.filter(f=>f.chars>5000).length,
  duplicateGroups:duplicates.length,errors:errors.length};
files.sort((a,b)=>b.chars-a.chars);
functions.sort((a,b)=>b.chars-a.chars);
if(process.argv.includes('--json')) console.log(JSON.stringify({summary,modules,files,functions,routes,duplicates,errors},null,2));
else {
  console.log(summary);
  console.table(files.slice(0,5));
  console.table(functions.slice(0,5));
  for(const error of errors) console.error(error);
}
if(check!==-1 && errors.length) process.exitCode=1;
