import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { relative,dirname,resolve } from 'node:path';
import { modules, groups, views, clientGroup, activeModule, selectedView, directory, findDestinations, viewLink, processLabel } from '../lib/navigation.ts';
import { displayLabel,displayValue } from '../lib/display-labels.ts';

const local=href=>new URL(href,'http://localhost');
const active=href=>activeModule(local(href).pathname, local(href).searchParams);

test('todas as páginas e módulos têm um único destino principal',()=>{
  const pages=resolve(import.meta.dirname,'../app');
  const paths=readdirSync(pages,{recursive:true}).filter(p=>p.endsWith('page.tsx'))
    .map(p=>'/'+relative(pages,dirname(resolve(pages,p))).replaceAll('\\','/'));
  assert.deepEqual(new Set(paths.filter(path=>path!=="/"&&path!=="/admissao")),new Set(Object.values(modules).map(m=>local(m.href).pathname)));
  assert.equal(active("/"),"services");
  assert.deepEqual(groups.flatMap(g=>g.ids).sort(),Object.keys(modules).sort());
  for(const [id,module] of Object.entries(modules))assert.equal(active(module.href),id);
});

test('links salvos e abas têm o mesmo módulo e mantêm seus identificadores',()=>{
  for(const [id,labels] of Object.entries(views)){
    assert.equal(selectedView(id,'__proto__'),Object.keys(labels)[0]);
    assert.equal(selectedView(id,'inexistente'),Object.keys(labels)[0]);
    for(const key of Object.keys(labels)){
      const href=viewLink(id,key);
      assert.equal(active(href),id);
      assert.equal(selectedView(id,local(href).searchParams.get('view')),key);
      assert.ok(directory(false).some(item=>item.href===href&&item.title===labels[key]));
    }
  }
  assert.equal(active('/departments/operations?view=corporateReview'),'corporate');
  assert.equal(active('/departments/operations?view=corporateReview&group=all'),'processes');
  assert.equal(active('/departments/operations?module=payroll&routine=vacations'),'payroll');
  assert.equal(active('/departments/operations?module=unknown'),'processes');
});

test('nomes anteriores, acentos e termos fora de ordem levam ao submenu certo',()=>{
  for(const [text,id,key] of [['ged','tasks','documents'],['CRM','admin','CRM'],['onboarding','admin','Onboarding'],
    ['permissoes','admin','Usuários'],['bpo','expansion','bpo'],['relatorios BI','technology','bi'],
    ['ativos ITSM','management','itsm'],['propostas Comercial','admin','CRM']]){
    assert.equal(findDestinations(directory(false),text)[0]?.href,viewLink(id,key),text);
  }
  assert.equal(processLabel('DP · Calcular folha'),'Pessoal · Calcular folha');
  assert.equal(findDestinations(directory(false),'inexistente').length,0);
});

test('busca do cliente contém só destinos do cliente e separa as faturas da gestão de planos',()=>{
  const items=directory(true);
  assert.deepEqual(new Set(items.map(x=>x.id)),new Set(clientGroup.ids));
  assert.equal(findDestinations(items,'CRM').length,0);
  assert.equal(findDestinations(items,'Faturas')[0].href,viewLink('billing','invoices'));
  assert.equal(findDestinations(directory(false),'Faturas')[0].title,'Faturas');
});

test('indicadores usam nomes em português e conservam o valor original em centavos',()=>{
  assert.equal(displayLabel('open_tickets'),'Chamados abertos');
  assert.equal(displayLabel('pendingReviews'),'Revisões pendentes');
  assert.equal(displayValue('incomeCents','125047').replace(/\s/g,''),'R$1.250,47');
  assert.equal(displayValue('expense_cents',0).replace(/\s/g,''),'R$0,00');
  assert.equal(displayValue('incomeCents',null),'—');
  assert.equal(displayValue('id','001'),'001');
});
