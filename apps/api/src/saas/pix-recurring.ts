import { env } from '../config/env.js';
import { isValidCnpj } from '../common/cnpj.js';
import { InterPix, decimal, type Order } from './inter-pix.js';
import { validCode } from './pix-code.js';

export type Contract=Order & {rec_id:string;first_due:string;contract:string;state:string;
  subscription_id:string;tenant_id:string;stop:boolean;active:boolean};
export type Renewal={txid:string;due:string;state:string;invoice_id:string;eligible:boolean;days:number;amount_cents:number};
type Rec={idRec:string;status:string;vinculo:{contrato:string;devedor:{cnpj:string}};
  calendario:{periodicidade:string;dataInicial:string};valor:{valorRec?:string;valorMinimoRecebedor?:string};
  politicaRetentativa:string;dadosQR?:{jornada:string;pixCopiaECola:string}};
type Bill={idRec:string;txid:string;status:string;valor:{original:string};calendario:{dataDeVencimento:string}};

// The variable mandate covers the two prices disclosed at checkout. Legacy agreements stay fixed.
export function mandateValue(o:Order){
  if(o.regular_cents!==undefined&&(!Number.isSafeInteger(o.regular_cents)||o.regular_cents<o.amount_cents))throw Error('Preço inválido.');
  return o.regular_cents&&o.regular_cents>o.amount_cents
    ?{valorMinimoRecebedor:decimal(o.regular_cents)}:{valorRec:decimal(o.amount_cents)};
}
export class RecurringInter extends InterPix {
  protected override get scope(){
    return 'payloadlocationrec.write rec.write rec.read cobr.write cobr.read pix.read';
  }
  get enabled(){
    return this.ready&&env.ORBE_INTER_AUTOMATIC==='true'&&!!env.ORBE_INTER_AUTO_CNPJ&&
      isValidCnpj(env.ORBE_INTER_AUTO_CNPJ)&&/^\d{1,5}$/.test(env.ORBE_INTER_AUTO_BRANCH??'')&&
      /^[1-9]\d*$/.test(env.ORBE_INTER_ACCOUNT??'')&&
      (this.mode==='production'||this.key!==env.ORBE_INTER_PIX_KEY?.trim());
  }
  private async api<T>(path:string,method='GET',data?:unknown){
    return this.call<T>('/pix/v2/'+path,method,data?JSON.stringify(data):undefined,await this.token());
  }
  async create(o:Order,due:string){
    if(!this.enabled||this.mode!==o.environment)throw Error('Ambiente inválido.');
    const loc=await this.api<{id:number}>('locrec','POST');
    if(!Number.isSafeInteger(loc.id)||loc.id<=0)throw Error('Location inválida.');
    const rec=await this.api<Rec>('rec','POST',{loc:loc.id,
      vinculo:{contrato:o.txid,devedor:{cnpj:o.cnpj,nome:o.legal_name},objeto:'Assinatura mensal ORBE'},
      calendario:{dataInicial:due,periodicidade:'MENSAL'},valor:mandateValue(o),
      politicaRetentativa:'NAO_PERMITE',ativacao:{dadosJornada:{txid:o.txid}}});
    if(!/^RN\d{16}[A-Za-z0-9]{11}$/.test(rec.idRec))throw Error('Identificação inválida.');
    return rec.idRec;
  }
  async read(o:Contract,qr=false){
    const rec=await this.api<Rec>('rec/'+o.rec_id+(qr?'?txid='+o.contract:''));
    if(rec.idRec!==o.rec_id||rec.vinculo.contrato!==o.contract||rec.vinculo.devedor.cnpj!==o.cnpj||
      rec.valor?.valorRec!==mandateValue(o).valorRec||
      rec.valor?.valorMinimoRecebedor!==mandateValue(o).valorMinimoRecebedor||rec.calendario.periodicidade!=='MENSAL'||
      rec.calendario.dataInicial!==o.first_due||rec.politicaRetentativa!=='NAO_PERMITE'){
      if(qr)throw Error('Recorrência divergente.');
      return 'review';
    }
    if(qr){
      if(rec.status!=='CRIADA'||rec.dadosQR?.jornada!=='JORNADA_3'||!validCode(rec.dadosQR.pixCopiaECola))
        throw Error('QR de recorrência indisponível.');
      return rec.dadosQR.pixCopiaECola;
    }
    return rec.status;
  }
  async cancel(o:Contract){await this.api('rec/'+o.rec_id,'PATCH',{status:'CANCELADA'});}
  async issue(o:Contract,r:Renewal){
    if(!this.enabled||this.mode!==o.environment||![o.amount_cents,o.regular_cents].includes(r.amount_cents))throw Error('Cobrança bloqueada.');
    await this.api('cobr/'+r.txid,'PUT',{idRec:o.rec_id,calendario:{dataDeVencimento:r.due},
      valor:{original:decimal(r.amount_cents)},ajusteDiaUtil:false,
      recebedor:{agencia:env.ORBE_INTER_AUTO_BRANCH,conta:env.ORBE_INTER_ACCOUNT,
        nome:env.ORBE_INTER_MERCHANT_NAME,cnpj:env.ORBE_INTER_AUTO_CNPJ,tipoConta:'CORRENTE'},
      infoAdicional:'ORBE · '+o.legal_name.slice(0,85)+' · '+o.cnpj+' · '+r.due});
  }
  async bill(o:Contract,r:Renewal){
    const bill=await this.api<Bill>('cobr/'+r.txid);
    if(bill.idRec!==o.rec_id||bill.txid!==r.txid||bill.valor.original!==decimal(r.amount_cents)||
      bill.calendario.dataDeVencimento!==r.due)return 'review';
    return bill.status;
  }
  async cancelBill(r:Renewal){await this.api('cobr/'+r.txid,'PATCH',{status:'CANCELADA'});}
  async receipt(r:Renewal){
    const query=new URLSearchParams({txId:r.txid,inicio:new Date(Date.parse(r.due)-864000000).toISOString(),fim:new Date().toISOString()});
    const {pix}=await this.api<{pix:{txid:string;valor:string;endToEndId:string;horario:string;devolucoes?:unknown[]}[]}>('pix?'+query);
    if(!pix?.length)throw Error('Aguardando recebimento.');
    const p=pix[0]!;
    if(pix.length!==1||p.txid!==r.txid||p.valor!==decimal(r.amount_cents)||p.devolucoes?.length||
       !/^E[A-Za-z0-9]{31}$/.test(p.endToEndId)||!Number.isFinite(Date.parse(p.horario))||
       Date.parse(p.horario)<Date.parse(r.due)||Date.parse(p.horario)>Date.now()+60000)return null;
    return p;
  }
}
