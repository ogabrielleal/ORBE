import { BadRequestException, ConflictException, ServiceUnavailableException } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { env } from '../config/env.js';
import { isValidCnpj } from '../common/cnpj.js';
import { InterPix, inspectCharge, type Order } from './inter-pix.js';
import { validCode } from './pix-code.js';
import { addBillingInterval } from './saas-billing.rules.js';

type Receiver={agencia:string;conta:string;nome:string;cnpj:string};
type Rec={idRec:string;status:string;vinculo:{contrato:string;devedor:{cnpj:string}};
  valor:{valorRec:string};calendario:{dataInicial:string;periodicidade:string};
  dadosQR?:{jornada:string;pixCopiaECola:string}};
type Bill={idRec:string;txid:string;status:string;valor:{original:string};calendario:{dataDeVencimento:string}};
export class AutomaticSandbox extends InterPix {
  protected override get scope(){
    return super.scope+' pix.write payloadlocationrec.write rec.write rec.read cobr.write cobr.read';
  }
  get receiver():Receiver|undefined {
    const {ORBE_INTER_AUTO_BRANCH:agencia,ORBE_INTER_AUTO_CNPJ:cnpj,ORBE_INTER_ACCOUNT:conta,ORBE_INTER_MERCHANT_NAME:nome}=env;
    if(this.mode!=='sandbox'||!this.ready||this.key===env.ORBE_INTER_PIX_KEY?.trim()||
      !agencia||!/^\d{1,5}$/.test(agencia)||!cnpj||!isValidCnpj(cnpj)||!nome||!conta||!/^[1-9]\d*$/.test(conta))return;
    return {agencia,cnpj,conta,nome};
  }
  async requestPix<T>(path:string,method='GET',data?:unknown){
    if(!this.receiver)throw new Error('Sandbox indisponível.');
    return this.call<T>('/pix/v2/'+path,method,data?JSON.stringify(data):undefined,await this.token());
  }
}
const id=()=>randomBytes(16).toString('hex');
type Step='create'|'authorize'|'verify'|'pay'|'settle'|'done'|'review';
const requireMatch=(ok:boolean)=>{if(!ok)throw new Error('Dados divergentes.');};

// Each run owns a single synthetic contract and a single renewal, never an ERP subscription.
export class AutomaticTrial {
  readonly order:Order={txid:id(),environment:'sandbox',amount_cents:100,created_at:new Date(),
    expires_at:new Date(Date.now()+1800000),legal_name:'ORBE TESTE DE HOMOLOGACAO',cnpj:'11222333000181',
    owner_id:'',plan_version_id:'',status:'pending',tenant_id:null,pix_code:null};
  private readonly renewal=id();
  private readonly due=addBillingInterval(new Date(this.order.created_at.toLocaleDateString('sv-SE',
    {timeZone:'America/Sao_Paulo'})+'T00:00:00Z'),'month').toISOString().slice(0,10);
  private rec='';
  private code='';
  private step:Step='create';
  private busy=false;
  constructor(private readonly bank:AutomaticSandbox){}
  private async readRec(){
    const rec=await this.bank.requestPix<Rec>('rec/'+this.rec+'?txid='+this.order.txid);
    requireMatch(rec.idRec===this.rec&&rec.vinculo.contrato===this.order.txid&&
      rec.vinculo.devedor.cnpj===this.order.cnpj&&rec.valor.valorRec==='1.00'&&
      rec.calendario.dataInicial===this.due&&rec.calendario.periodicidade==='MENSAL');
    return rec;
  }
  private async bill(){
    const b=await this.bank.requestPix<Bill>('cobr/'+this.renewal);
    requireMatch(b.txid===this.renewal&&b.idRec===this.rec&&b.valor.original==='1.00'&&
      b.calendario.dataDeVencimento===this.due);
    return b.status;
  }
  private async advance(receiver:Receiver){
    const o=this.order,bank=this.bank;
    if(this.step==='create'){
      const loc=await bank.requestPix<{id:number}>('locrec','POST');
      requireMatch(Number.isSafeInteger(loc.id)&&loc.id>0);
      requireMatch(inspectCharge(o,await bank.charge(o,true),bank.key).state==='pending');
      const created=await bank.requestPix<Rec>('rec','POST',{
        loc:loc.id,vinculo:{contrato:o.txid,devedor:{cnpj:o.cnpj,nome:o.legal_name},objeto:'ORBE mensal de teste'},
        calendario:{dataInicial:this.due,periodicidade:'MENSAL'},valor:{valorRec:'1.00'},
        politicaRetentativa:'NAO_PERMITE',ativacao:{dadosJornada:{txid:o.txid}}
      });
      requireMatch(/^RN\d{16}[a-zA-Z0-9]{11}$/.test(created.idRec));
      this.rec=created.idRec;
      const rec=await this.readRec();
      const qr=rec.dadosQR;
      if(rec.status!=='CRIADA'||qr?.jornada!=='JORNADA_3'||!validCode(qr.pixCopiaECola))throw Error();
      this.code=qr.pixCopiaECola;
      this.step='authorize';
    }else if(this.step==='authorize'){
      this.step='verify';
      await bank.requestPix('sandbox/cob/pagamento','POST',{qrCode:this.code,valor:1});
    }else if(this.step==='verify'){
      const payment=inspectCharge(o,await bank.charge(o),bank.key);
      const rec=await this.readRec();
      if(!['APROVADA','CRIADA'].includes(rec.status)||!['paid','pending'].includes(payment.state)){
        this.step='review';return;
      }
      if(payment.state!=='paid'||rec.status!=='APROVADA')return;
      this.step='review';
      await bank.requestPix('cobr/'+this.renewal,'PUT',{idRec:this.rec,
        calendario:{dataDeVencimento:this.due},valor:{original:'1.00'},ajusteDiaUtil:false,
        recebedor:{...receiver,tipoConta:'CORRENTE'},infoAdicional:'ORBE · mensalidade de teste'});
      this.step='pay';
    }else if(this.step==='pay'){
      const status=await this.bill();
      if(status==='CONCLUIDA'){this.step='done';return;}
      if(!['CRIADA','ATIVA'].includes(status)||(await this.readRec()).status!=='APROVADA'){
        this.step='review';return;
      }
      this.step='settle';
      await bank.requestPix('sandbox/cobr/pagamento','POST',{txId:this.renewal,valor:1,cpfCnpj:o.cnpj,chave:bank.key});
    }else if(this.step==='settle'){
      const status=await this.bill();
      if(status==='CONCLUIDA')this.step='done';
      else if(!['ATIVA','CRIADA'].includes(status))this.step='review';
    }
  }
  async run(expected:unknown){
    const receiver=this.bank.receiver;
    if(!receiver)throw new BadRequestException('Ative o sandbox do Inter com agência, conta, CNPJ e chave de teste no servidor.');
    if(this.busy||this.step!==expected||this.order.expires_at.getTime()<=Date.now())
      throw new ConflictException('Etapa inválida ou expirada. Atualize o teste.');
    this.busy=true;
    try{
      await this.advance(receiver);
    }catch{
      if(this.step==='create')this.step='review';
      else if(this.step!=='verify'&&this.step!=='settle')this.step='review';
      if(this.step==='review')throw new ServiceUnavailableException('Falha no Pix Automático. Confira no sandbox antes de iniciar outro teste.');
      // A timeout while simulating payment must only be followed by a read.
    }finally{this.busy=false;}
    return {id:this.order.txid,step:this.step,due:this.due,code:this.step==='authorize'?this.code:undefined};
  }
}
