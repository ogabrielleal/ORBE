'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useAuth } from '../app/providers';
import { apiRequest } from '../lib/api';
import s from './integration-settings.module.css';

const titles = {smtp:'E-mail de cadastro',sandbox:'Pix · Homologação',production:'Pix · Produção'};
type Section = keyof typeof titles;
type Draft = {section:Section; revision:string; missing:string[]; configured:string[]; values:Record<string,string>};
type Field = [string,string,string,number?];
const smtp:Field[] = [
  ['HOST','Servidor SMTP','smtp.empresa.com.br',253], ['PORT','Segurança e porta','Selecione'],
  ['USER','Usuário SMTP','Login no provedor'], ['PASSWORD','Senha SMTP','Senha de aplicativo'],
  ['FROM','Remetente','cadastro@empresa.com.br',254], ['TEST_TO','Destinatário de teste (opcional)','Seu e-mail',254]
];
const pix:Field[] = [
  ['MERCHANT_NAME','Recebedor','Até 25 caracteres sem acentos',25],
  ['MERCHANT_CITY','Cidade','Até 15 caracteres sem acentos',15],
  ['AUTO_CNPJ','Pix Automático · CNPJ do recebedor','14 números',14],
  ['AUTO_BRANCH','Pix Automático · Agência','Só números',5],
  ['ACCOUNT','Conta com dígito','Só números, sem zero inicial',20],
  ['CLIENT_ID','Client ID','Identificador da aplicação'],['CLIENT_SECRET','Client Secret','Segredo da aplicação'],
  ['CERT_FILE','Certificado mTLS','Caminho absoluto no servidor (.crt)'],
  ['KEY_FILE','Chave privada mTLS','Caminho absoluto no servidor (.key)']
];
const path='/admin/platform/integration-settings';

const actions={
  create:'Gerar QR de teste',authorize:'Simular pagamento e autorização',verify:'Conferir autorização e emitir mensalidade',
  pay:'Simular pagamento da mensalidade',settle:'Conferir liquidação',done:'Mensalidade confirmada pelo sandbox',
  review:'Confira a operação no Inter antes de repetir o teste.'
};
type Run={step:keyof typeof actions;id?:string;code?:string;due?:string};
function Trial(){
  const auth=useAuth();
  const [run,set]=useState<Run>({step:'create'});
  const [busy,lock]=useState(false);
  const [note,notify]=useState('');
  const [qr,image]=useState('');
  async function advance(){
    lock(true);notify('');
    try{
      const next=await apiRequest<Run>('/admin/platform/pix-automatic-trial',await auth.getAccessToken(),{
        method:'POST',body:{step:run.step,id:run.id}
      });
      set(next);image('');
      if(next.step===run.step)notify('Confirmação pendente. Aguarde antes de consultar novamente.');
      if(next.code)image(await (await import('qrcode')).default.toDataURL(next.code,{width:240,margin:4}));
    }catch(e){notify(e instanceof Error?e.message:'Teste indisponível.');}
    finally{lock(false);}
  }
  return <div>
    <p>Usa a configuração de homologação ativa no servidor. Cada etapa é simulada no Inter por R$ 1,00, sem alterar faturas ou acessos. Conclua o teste sem sair desta tela.</p>
    {qr&&<img src={qr} alt="Pix Automático de homologação" width="240" height="240"/>}
    {run.code&&<p><label>Pix Copia e Cola de teste <input readOnly value={run.code} onFocus={e=>e.target.select()}/></label></p>}
    {run.due&&<p>Mensalidade prevista para {run.due.split('-').reverse().join('/')}.</p>}
    {run.step==='done'||run.step==='review'?<p role="status">{actions[run.step]}</p>:
      <button type="button" disabled={busy} onClick={advance}>{busy?'Consultando…':actions[run.step]}</button>}
    {note&&<p role="status">{note}</p>}
  </div>;
}

export function IntegrationSettings(){
  const auth=useAuth();
  const [drafts,setDrafts]=useState<Draft[]>([]);
  const [section,select]=useState<Section>('smtp');
  const [busy,setBusy]=useState(false);
  const [notice,message]=useState('');
  const [error,fail]=useState('');
  const [remove,clear]=useState<string[]>([]);
  const [dirty,changed]=useState(false);
  const current=drafts.find(d=>d.section===section);
  useEffect(()=>{
    let stop=false;
    void auth.getAccessToken().then(token=>apiRequest<Draft[]>(path,token))
      .then(data=>{if(!stop)setDrafts(data);})
      .catch(()=>{if(!stop)fail('Não foi possível ler as integrações. Verifique a configuração do servidor.');});
    return ()=>{stop=true;};
  },[]);
  const test=section==='sandbox';
  const fields:Field[]=section==='smtp'?smtp:[...pix,[test?'SANDBOX_KEY':'PIX_KEY',test?'Chave Pix de teste':'Chave Pix de produção',test?'Use a chave exclusiva do sandbox':'Chave do recebedor',77]];
  async function save(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(!current||busy)return;
    const form=new FormData(event.currentTarget);
    const values:Record<string,string|null>={};
    for(const [k] of fields){
      const value=String(form.get(k)??'');
      if(remove.includes(k)) values[k]=null;
      else if(value) values[k]=k==='PASSWORD'||k==='CLIENT_SECRET'?value:value.trim();
      else if(current.values[k]) values[k]=null;
    }
    setBusy(true); fail(''); message('');
    try{
      setDrafts(await apiRequest<Draft[]>(path+'/'+section,await auth.getAccessToken(),{
        method:'PATCH',body:{revision:current.revision,values}
      }));
      changed(false);clear([]);message('Rascunho salvo. A integração em uso permanece igual.');
    }catch(e){fail(e instanceof Error?e.message:'Não foi possível salvar.');}
    finally{setBusy(false);}
  }
  return <section className={s.panel} aria-label="Integrações da plataforma">
    <h2>Integrações da plataforma</h2>
    <p>Estas configurações valem para todos os escritórios. Salvar não envia e-mails, gera cobranças ou ativa serviços.</p>
    <div className={s.actions}>{drafts.map(d=><button type="button" key={d.section} disabled={busy}
      aria-pressed={section===d.section} onClick={()=>{
        if(section===d.section||(dirty&&!window.confirm('Descartar alterações sem salvar?')))return;
        select(d.section);clear([]);changed(false);message('');fail('');
      }}>{titles[d.section]}</button>)}</div>
    {current?<form key={section+current.revision} onSubmit={save} autoComplete="off" onChange={()=>{changed(true);message('');}}>
      <p><strong>{!current.configured.length?'Sem dados':current.missing.length?'Rascunho incompleto':'Preenchido · validação externa pendente'}</strong>
      {' · '}{section==='smtp'?'Confirmação de novos cadastros via SMTP.':test?'Banco Inter. Use credenciais de homologação com cob.read, cob.write, pix.read e pix.write para simular o pagamento.':'Banco Inter. Use credenciais de produção. A liberação é feita no servidor.'}</p>
      <div className={s.grid}>{fields.map(([key,label,hint,max])=>{
        const hidden=!['HOST','PORT','FROM','MERCHANT_NAME','MERCHANT_CITY'].includes(key);
        const saved=hidden&&current.configured.includes(key);
        return <div key={key}><label htmlFor={'integration-'+key}>{label}</label>
          {key==='PORT'?<select id={'integration-'+key} name={key} defaultValue={current.values[key]??''}>
            <option value="">Selecione</option><option value="587">STARTTLS · 587</option><option value="465">TLS · 465</option>
          </select>:<input id={'integration-'+key} name={key} type={hidden?'password':key==='FROM'?'email':'text'}
            maxLength={max??1024} autoComplete={hidden?'new-password':'off'} disabled={remove.includes(key)}
            defaultValue={current.values[key]??''} placeholder={saved?'Salvo · preencha para substituir':hint}/>}
          {saved&&<label><input type="checkbox" checked={remove.includes(key)} onChange={e=>clear(e.target.checked?[...remove,key]:remove.filter(k=>k!==key))}/> Remover ao salvar</label>}
        </div>;
      })}</div>
      <p>{current.missing.length?'Falta salvar '+fields.filter(([k])=>current.missing.includes(k)).map(([,label])=>label).join(', ')+'.':'Todos os campos obrigatórios foram salvos.'}</p>
      <button disabled={busy||!dirty} type="submit">{busy?'Salvando…':'Salvar rascunho'}</button>
    </form>:!error&&<p>Carregando integrações…</p>}
    {current&&section!=='smtp'&&<details key={section}>
      <summary>Pix Automático · Mensalidades</summary>
      <p>Jornada 3 do Banco Inter. O cliente paga a primeira mensalidade e autoriza as próximas pelo mesmo QR Code. Sem retentativas após o vencimento.</p>
      <p>Para o teste, salve também agência, conta corrente e CNPJ do recebedor. Permissões adicionais do Inter incluem payloadlocationrec.write, rec.read, rec.write, cobr.read e cobr.write.</p>
      {test?<Trial/>:<p>A oferta no checkout depende da liberação no servidor. Salvar este rascunho mantém a configuração ativa atual.</p>}
    </details>}
    {notice&&<p role="status">{notice}</p>}{error&&<p role="alert">{error}</p>}
  </section>;
}
