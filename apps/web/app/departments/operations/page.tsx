'use client';
import { OfficeDefaults, withDefaults, type Office } from '../../../components/office-defaults';
import { SearchField } from '@/components/record-list';
import { matchesSearch } from '@/lib/record-list';
import { initialSelection } from '../../../lib/initial-selection';
import { useSearchParams } from 'next/navigation';
import { PageHeading, Submenu, changeQuery } from '@/components/workspace';
import { modules, processLabel, viewLink } from '@/lib/navigation';
import { runName, title as titleStatus, brl } from './reports';
import { Dashboard, type Scope } from './dashboard';
import { Suspense, createContext, useContext, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useAuth } from '../../../components/auth-provider';
import { apiRequest } from '../../../lib/api';

type Membership = { tenantId: string; legalName: string };
import { PeriodInput } from './period-workflow';
import { FiscalGrid, SavedReview } from './fiscal-grid';
import { GedPicker } from './ged-picker';
import { Picker } from '@/components/picker';
import { displayValue } from '@/lib/display-labels';
import type { Choice as ListChoice } from '@/lib/choices';
import { useCorporateLists } from './corporate-lists';
import { rememberedChanges,suggestOperation,type FiscalDocument } from '@/lib/item-analysis';
import { actions, ruleReviewAction, newFiscalDocument, newTaxItem, payrollFields, departmentRequest, movement, specialEmployee, statementLine, type FormData, type ActionKey, type JsonValue } from '../../../lib/department-actions';

const fieldLabels: Record<string,string> = {
  icmsBaseCents:'Base ICMS',pisBaseCents:'Base PIS',cofinsBaseCents:'Base Cofins',issBaseCents:'Base ISS',ipiBaseCents:'Base IPI',
  reformBaseCents:'Base IBS/CBS',isBaseCents:'Base do IS',ibsCents:'IBS informado',cbsCents:'CBS informada',isCents:'IS informado',
  reformCst:'CST IBS/CBS',isClass:'cClassTrib IS',
  jurisdiction:'Jurisdição',type:'Tipo',lineId:'Identificação da operação de origem',ruleCode:'Código da regra (vazio para automático)',rbt12Cents:'Receita bruta dos 12 meses (R$)',sublimitStatus:'ICMS, ISS e IBS no DAS',supplierRegime:'Regime do fornecedor',ibsSimplesCents:'IBS do Simples na nota',cbsSimplesCents:'CBS do Simples na nota',icmsSimplesCents:'ICMS do Simples com direito a crédito',icmsStCents:'ICMS-ST e FCP-ST na nota',icmsStBaseCents:'Base do ICMS-ST',stMarginBps:'IVA-ST (centésimos de %)',mvaBps:'IVA-ST (centésimos de %)',adjustedMargin:'Usou o IVA-ST ajustado',previousTaxCents:'ICMS do fornecedor descontado (R$)',totalTaxCents:'ICMS total até o consumidor (R$)',checkMargin:'Confirmar substituição tributária',divergent:'Diferente do calculado',icmsDifalCents:'DIFAL e FCP do destino na nota',icmsFcpCents:'FCP na nota',issTreatment:'Situação do ISS',goodsOrigin:'Origem da mercadoria (0 a 8)',internalRateBps:'Alíquota interna (centésimos de %)',interstateRateBps:'Alíquota interestadual (centésimos de %)',differenceBps:'Diferença de alíquotas (centésimos de %)',generalRate:'Usou a alíquota geral',excludedTaxes:'Tributos fora do DAS',exclusionNote:'Motivo do desconto',excludedCents:'Valor fora do DAS (R$)',dasICMSCents:'ICMS no DAS (R$)',dasISSCents:'ISS no DAS (R$)',dasIBSCents:'IBS no DAS (R$)',dasCBSCents:'CBS no DAS (R$)',dasIRPJCents:'IRPJ no DAS (R$)',dasCSLLCents:'CSLL no DAS (R$)',dasCPPCents:'CPP no DAS (R$)',dasOUTROSCents:'Demais tributos no DAS (R$)',taxSource:'Origem do valor',statedTaxCents:'Imposto na nota (R$)',separateCents:'ICMS-ST, DIFAL e FCP à parte (R$)',metadata:'Enquadramento automático',operation:'Natureza da operação',origin:'Origem',destination:'Destino',customerType:'Tipo de destinatário',serviceCode:'Código de serviço',
  requirementCode:'Código da exigência', documentId:'ID do documento',
  documentBatchId:'Lote fiscal validado (UUID, opcional)', receiptDocumentId:'ID do recibo (UUID)',
  absencePeriods:'Períodos considerados',treatment:'Tratamento',activeDays:'Dias de vínculo',remainingDays:'Dias remunerados na mensal',unpaidDays:'Dias sem remuneração',
  unpaidExcludedCents:'Licença descontada (R$)',unpaidProration:'Divisor da licença',policy:'Critério do corte',simulation:'Somente simulação',
  sourceReferences:'Fontes oficiais', title:'Título', url:'Endereço HTTPS', checkedAt:'Conferido em',
  versionNumber:'Versão', name:'Nome', departmentCode:'Departamento', regimeCode:'Regime', jurisdictionCode:'Código da jurisdição',
  accountCode:'Código da conta', accountName:'Nome da conta', accountType:'Tipo de conta', normalSide:'Natureza',
  replacesExecutionId:'Tentativa a substituir',bankTotalCents:'Total do extrato (R$)',ledgerTotalCents:'Total do razão (R$)',
  id:'Identificador', bank:'Extrato', ledger:'Razão', reference:'Referência', date:'Data', amountCents:'Valor (R$)', dateToleranceDays:'Tolerância em dias',
  statementType:'Demonstrativo', mapping:'Mapeamento', lineCode:'Código da linha', lineType:'Tipo de linha', label:'Descrição da linha',
  accountCodes:'Contas', childLineCodes:'Linhas do subtotal', sign:'Sinal (1 ou -1)', assetCode:'Código do ativo', acquisitionDate:'Data de aquisição',
  costCents:'Custo (R$)', residualCents:'Residual (R$)', usefulLifeMonths:'Vida útil em meses', monthsInService:'Meses de uso',
  eventCode:'Evento', payrollCode:'Código do empregador', runType:'Tipo de folha', days:'Dias de férias (0 usa período aprovado)', avos:'Avos do 13º',
  workedDays:'Dias trabalhados', thirteenthAvos:'Avos do 13º na rescisão', vacationDays:'Dias de férias na rescisão',
  noticeDays:'Dias de aviso', averageVariableCents:'Média variável (R$)', terminationCode:'Código da rescisão',
  establishmentId:'Estabelecimento / CNPJ', competence:'Competência', sourceCode:'Origem do lote', documents:'Documentos',
  documentNumber:'Número da nota',series:'Série',issuerCnpj:'CNPJ do emitente',recipientCnpj:'CNPJ do destinatário',
  direction:'Sentido',sku:'Código do produto',accumulator:'Acumulador',purpose:'Finalidade',openingStockMilli:'Estoque inicial (milésimos)',
  taxableBaseCents:'Base de cálculo',icmsCents:'ICMS',ipiCents:'IPI',pisCents:'PIS',cofinsCents:'COFINS',issCents:'ISS',issWithheldCents:'ISS retido',
  sourceDocumentId:'ID do documento', documentType:'Tipo documental', documentKey:'Chave do documento', issuedAt:'Data de emissão',
  grossAmountCents:'Valor bruto (R$)', taxAmountCents:'Tributos (R$)', contentHash:'Hash SHA-256', normalizedPayload:'Dados fiscais normalizados',
  decision:'Decisão', message:'Justificativa / observação', obligationCode:'Código da obrigação', jurisdictionType:'Jurisdição', dueDate:'Vencimento',
  status:'Situação', preparedDocumentId:'ID do documento preparado', entryDate:'Data do lançamento', reason:'Motivo',
  debitAccountCode:'Conta de débito', creditAccountCode:'Conta de crédito', icmsCreditAccount:'ICMS a recuperar · débito', anticipationAccount:'Conta em que a antecipação foi lançada · crédito', creditDebitAccountCode:'Conta de débito para crédito fiscal',
  creditCreditAccountCode:'Conta de crédito para crédito fiscal',
  expenseAccountCode:'Conta de despesa', accumulatedDepreciationAccountCode:'Depreciação acumulada', workDate:'Data trabalhada',
  rubricCode:'Código da rubrica', quantityMilli:'Quantidade (milésimos)', notes:'Observações', leaveType:'Tipo de afastamento', startsOn:'Início',
  endsOn:'Fim', requestedDays:'Dias solicitados', employerId:'Empregador', employeeCode:'Matrícula', fullName:'Nome completo', cpf:'CPF',
  admissionDate:'Data de admissão', monthlySalaryCents:'Salário mensal (R$)', categoryCode:'Categoria laboral', agreementCode:'Código do instrumento',
  instrumentType:'Tipo de instrumento', unionName:'Sindicato', registrationNumber:'Registro MTE', validFrom:'Início da vigência', validTo:'Fim da vigência',
  baseDate:'Data-base', rules:'Regras coletivas', generalAdjustmentBps:'Reajuste geral (pontos-base)',
  grossCents:'Pró-labore bruto (R$)',otherContributionBaseCents:'Base de outros vínculos (R$)',originalRunId:'ID da folha mensal fechada (só complementar)',correctedSalaryCents:'Novo salário contratual (complementar, zero mantém o original)',installment:'Parcela do 13º',priorSocialBaseCents:'Base anterior de INSS no mês (R$)',priorSocialWithheldCents:'INSS já descontado no mês (R$)',fgtsFineBaseCents:'Base da multa do FGTS (R$)',otherDeductionsCents:'Outros descontos (R$)',alimonyCents:'Pensão alimentícia (R$)',alimonyThirteenthCents:'Pensão alimentícia do 13º na rescisão (R$)',warnings:'Pontos a conferir',unmappedAccounts:'Contas fora do mapeamento',balanceDifferenceCents:'Diferença do balanço (R$)',hourlyBaseCents:'Base do valor-hora (R$)',incomeTaxPlan:'IRRF do recibo inteiro de férias',overtimeBase:'Integra a base das horas extras',advancePaidCents:'Adiantamento já pago (R$)', dependentCount:'Dependentes para IRRF',progressionMode:'Progressão salarial (somar ou usar apenas o último patamar)',repeatEveryMonths:'Repetir a cada N meses (0 = sem repetição)',maximumOccurrences:'Limite de adicionais (0 = sem limite)',minimumSalaryCents:'Piso salarial (R$)', progressions:'Progressões', additionalRubrics:'Rubricas adicionais', code:'Código', minimumServiceMonths:'Tempo mínimo (meses)',
  salaryExpenseAccount:'Despesa de remuneração',employerChargeExpenseAccount:'Despesa de encargos patronais',netPayableAccount:'Líquido a pagar',deductionsPayableAccount:'Descontos e retenções',employerChargesPayableAccount:'Encargos a recolher',
  advanceAccount:'Conta de adiantamentos a empregados',esocialInssCents:'eSocial · INSS retido nesta folha (R$)',esocialIrrfCents:'eSocial · IRRF dos pagamentos correspondentes (R$)',
  fgtsDigitalCents:'FGTS Digital · depósitos desta folha, sem multa (R$)',dctfPayrollCents:'DCTFWeb · INSS, CPP, RAT e terceiros desta folha antes de créditos (R$)',
  taxCode:'Tributo do pacote',useBatchItems:'Calcular a partir dos documentos do lote',
  confirmTermination:'Confirmo as datas e o encerramento de todos os vínculos desta rescisão aprovada',
  automaticDates:'Calcular avos e dias de vínculo pelas datas',terminationDate:'Data de desligamento',countThroughDate:'Contar até (vazio usa fim da competência)',
  excludedMonths:'Meses sem direito ao 13º (AAAA-MM separados por vírgulas)',calendar:'Memória das datas',annual:'Avos do ano',through:'Data final',eligible:'Conta para o 13º',
  leavePeriodIds:'Períodos de férias utilizados',combinedSocialBaseCents:'Base de INSS acumulada (R$)',salaryExcludedCents:'Parcela salarial já paga nas férias (R$)',
  periodStart:'Início do período',openingBalanceCents:'Saldo inicial (R$)',balanceCents:'Saldo final (R$)',
  totalDebitsCents:'Total de débitos (R$)',totalCreditsCents:'Total de créditos (R$)',
  cumulativeDebitsCents:'Débitos acumulados (R$)',cumulativeCreditsCents:'Créditos acumulados (R$)',
  payrollDetail:'Cobertura da conferência da folha',checked:'Valores conferidos',differences:'Divergências',section:'Seção',field:'Campo',key:'Identificação',matched:'Valores conferem',reportedCents:'Referência (R$)',calculatedCents:'Calculado (R$)',differenceCents:'Diferença (R$)',transmissionAttempted:'Tentativa de transmissão',
  reflections:'Integra a remuneração das seguintes verbas',VACATION:'Férias',THIRTEENTH:'13º salário',TERMINATION:'Rescisão',
  fs12Cents:'Folha dos 12 meses (R$)',accountingLossCents:'Prejuízo contábil (R$)',additionsCents:'Adições (R$)',exclusionsCents:'Exclusões (R$)',
  lossCarryforwardCents:'Saldo anterior de prejuízos (R$)',taxClass:'cClassTrib (6 dígitos)',unit:'Unidade do IS',
  collective:'Base coletiva',contractualSalaryCents:'Salário contratual (R$)',netCents:'Líquido (R$)',incomeTaxCents:'IRRF (R$)',socialSecurityCents:'INSS (R$)',
  adjustmentBps:'Percentual (pontos-base)', description:'Descrição', rateBps:'Percentual (pontos-base)', nature:'Natureza', incidences:'Incidências',
  socialSecurity:'INSS', incomeTax:'IRRF', fgts:'FGTS', employeeId:'Colaborador', agreementId:'Convenção / acordo', effectiveDate:'Data de efeito',
  caseType:'Tipo de processo', rulePackCode:'Pacote de regras', openedAt:'Data de abertura', externalSystem:'Órgão externo', externalProtocol:'Número do protocolo', note:'Observação'
};

function humanize(key:string){return fieldLabels[key]??key.replace(/([a-z0-9])([A-Z])/g,'$1 $2').replace(/^./,x=>x.toUpperCase());}
function isMoneyKey(key:string){return key.toLowerCase().endsWith('cents');}
function formatMoney(value:unknown){try{const cents=BigInt(String(value??'0'));const negative=cents<0n;const absolute=negative?-cents:cents;return `${negative?'-':''}${absolute/100n},${(absolute%100n).toString().padStart(2,'0')}`;}catch{return String(value??'');}}
function parseMoney(value:string){const raw=value.trim().replace(/\s/g,'');if(!raw)return '0';let normalized=raw;if(raw.includes(',')&&raw.includes('.'))normalized=raw.replace(/\./g,'').replace(',','.');else normalized=raw.replace(',','.');if(!/^-?\d+(\.\d{0,2})?$/.test(normalized))throw new Error('Informe um valor monetário válido.');const negative=normalized.startsWith('-');const unsigned=negative?normalized.slice(1):normalized;const [whole='0',fraction='']=unsigned.split('.');const cents=BigInt(whole)*100n+BigInt((fraction+'00').slice(0,2));return (negative?-cents:cents).toString();}

function arrayTemplate(path:string, actionKey:ActionKey):JsonValue {
  if(path==='mapping')return statementLine;
  if(path.endsWith('.accountCodes')||path.endsWith('.childLineCodes'))return '';
  if(path==='bank'||path==='ledger')return movement;
  if(path==='sourceReferences')return {title:'',url:'',checkedAt:''};
  if(path==='items')return {lineId:'',ruleCode:'',amountCents:'0',rbt12Cents:'0',fs12Cents:'0',quantityMilli:'0',unit:'',accountingLossCents:'0',additionsCents:'0',exclusionsCents:'0',lossCarryforwardCents:'0',metadata:{operation:'',cfop:'',ncm:'',cest:'',cst:'',csosn:'',origin:'',destination:'',serviceCode:'',customerType:'',taxClass:'',cnae:''}};
  if(path==='employees'&&actionKey==='partnerPay')return {employeeId:'',grossCents:'0',otherContributionBaseCents:'0',dependentCount:0,otherDeductionsCents:'0'};
  if(path==='employees'&&(actionKey==='payrollCalculate'||actionKey==='payrollSpecial'))return actionKey==='payrollSpecial'?specialEmployee:{employeeId:'',dependentCount:0,advancePaidCents:'0',correctedSalaryCents:'0',events:[]};
  if(path.endsWith('.events')||path==='events')return {rubricCode:'HORA_EXTRA',quantityMilli:1000,workDate:''};
  if(path==='documents'&&actionKey==='corporateValidate')return {requirementCode:'DOCUMENTO-OBRIGATORIO',documentId:''};
  if(path==='documents')return newFiscalDocument();
  if(actionKey==='fiscalBatch'&&path.endsWith('.items'))return newTaxItem();
  if(path==='rules.progressions')return {code:'BIENIO',minimumServiceMonths:24,adjustmentBps:200};
  if(path==='rules.additionalRubrics')return {code:'ADICIONAL_CCT',description:'Adicional previsto no instrumento',rateBps:1000,minimumServiceMonths:0,repeatEveryMonths:0,maximumOccurrences:0,reflections:{VACATION:false,THIRTEENTH:false,TERMINATION:false},nature:'EARNING',incidences:{socialSecurity:true,incomeTax:true,fgts:true}};
  if(actionKey==='accountingJournal'&&path==='lines')return {accountCode:'',debitCents:'0',creditCents:'0'};
  if(path.endsWith('.lines')||path==='lines')return {accountCode:'1.1.01',description:'Lançamento',debitCents:'0',creditCents:'0'};
  return {code:'NOVO-ITEM',description:'Descrição'};
}

function MoneyField({label,value,onChange,allowEmpty}:{allowEmpty?:boolean;label:string;value:unknown;onChange:(value:JsonValue)=>void}){
  const [optional]=useState(value==='');
  const [display,setDisplay]=useState(value===''?'':formatMoney(value));
  const [invalid,setInvalid]=useState(false);
  useEffect(()=>{setDisplay(value===''?'':formatMoney(value));setInvalid(false);},[value]);
  return <label className="engine-label">{label}
    <div className="engine-input-prefix"><span>R$</span>
      <input inputMode="decimal" value={display} aria-invalid={invalid} onChange={e=>{
        setDisplay(e.target.value);
        try{parseMoney(e.target.value);setInvalid(false);}catch{setInvalid(true);}
      }} onBlur={()=>{
        if((optional||allowEmpty)&&!display.trim()){onChange('');setDisplay('');setInvalid(false);return;}
        try{const cents=parseMoney(display);onChange(cents);setDisplay(formatMoney(cents));}
        catch{setInvalid(true);}
      }}/>
    </div>
    {invalid?<small role="alert">Valor inválido. Use até duas casas decimais.</small>:<small>Valor em reais, por exemplo 1250,90.</small>}
  </label>;
}

function FormEditor({label,value,onChange,path,actionKey}:{label:string;value:JsonValue;onChange:(value:JsonValue)=>void;path:string;actionKey:ActionKey}){
  const ctx=useContext(ScopeContext);
  const month=ctx?.scope.month;
  if(ctx){
    const field=path.split('.').at(-1)??'';
    const options=choices(ctx.scope,field,ctx.employer);
    if(options?.length||field==='replacesExecutionId')return <ChooseRecord label={label} options={options??[]} value={String(value??'')} change={onChange}/>;
    if(ctx.scope.intent.mode&&['runType','installment'].includes(field))return null;
    if(ctx.scope.intent.statement&&field==='statementType')return null;
  }
  if(month&&actionKey==='fiscalBatch'&&path==='documents')return <FiscalGrid
    guide={ctx?.scope.records.guidance} docs={value as FormData[]} period={month} change={onChange}
    details={(fields,p,save)=><FormEditor actionKey={actionKey} label="Dados" value={fields} path={p} onChange={v=>save(v as FormData)}/>}/>;
  if(actionKey==='fiscalReview'&&path==='corrections')return null;
  if(month&&(path==='establishmentId'||path==='competence'||path.endsWith('.competence')))return null;
  if(actionKey==='fiscalBatch'&&/\.items\.\d+$/.test(path)&&value&&typeof value==='object'&&!Array.isArray(value)){
    const extra=['reformBaseCents','isBaseCents','ibsCents','cbsCents','isCents','ibsSimplesCents','cbsSimplesCents','icmsBaseCents','pisBaseCents','cofinsBaseCents','issBaseCents','ipiBaseCents','openingStockMilli','taxableBaseCents','icmsCents','ipiCents','pisCents','cofinsCents','issCents','issWithheldCents','icmsSimplesCents','icmsStBaseCents','icmsStCents','icmsDifalCents','icmsFcpCents'];
    const labels:Record<string,string>={unit:'Unidade',grossCents:'Valor do item',quantityMilli:'Quantidade em milésimos (1 un. = 1000)',municipalityCode:'Município do ISS (IBGE)'};
    const fields=(secondary:boolean)=>Object.entries(value).filter(([k])=>extra.includes(k)===secondary).map(([k,v])=>
      <FormEditor key={k} label={labels[k]??humanize(k)} value={v} path={path+'.'+k} actionKey={actionKey} onChange={next=>onChange({...value,[k]:next})}/>);
    const hint=suggestOperation(String(value.description)+' '+String((value.metadata as FormData)?.operation??''));
    return <fieldset className="engine-nested"><legend>{label}</legend>{fields(false)}
      <p className="review-hint">Sugestão da IA local · {hint.label} {hint.terms.length?' · '+hint.terms.join(', '):''}</p>
      <details className="tax-extra"><summary>Tributos e estoque do item</summary>
        <p>Deixe em branco o que não consta no documento. Informe zero apenas se confirmado.</p>
        <div className="engine-department-grid">{fields(true)}</div></details>
    </fieldset>;
  }
  const lists=useContext(CorporateContext),listed=path.split('.').at(-1)??'';
  if(lists&&Object.hasOwn(lists,listed))return <Picker label={listLabels[listed]??label} value={String(value??'')} options={lists[listed]!} change={onChange} free
    placeholder={lists[listed]!.length?undefined:'Informe o código ou identificador'}/>;
  if(Array.isArray(value))return <fieldset className="engine-nested"><legend>{label}</legend>{value.map((item,index)=><div className="engine-array-item" key={`${path}-${index}`}><FormEditor label={`${label} ${index+1}`} value={item} path={`${path}.${index}`} actionKey={actionKey} onChange={next=>onChange(value.map((old,i)=>i===index?next:old))}/><button type="button" className="secondary" onClick={()=>{if(window.confirm('Remover o item '+(index+1)+' deste rascunho?'))onChange(value.filter((_,i)=>i!==index));}}>Remover item</button></div>)}<button type="button" className="secondary" onClick={()=>onChange([...value,month&&path==='documents'&&actionKey==='fiscalBatch'?{...(arrayTemplate(path,actionKey) as FormData),competence:month,issuedAt:month+'-01'}:arrayTemplate(path,actionKey)])}>Adicionar item</button></fieldset>;
  if(value!==null&&typeof value==='object')return <fieldset className="engine-nested"><legend>{label}</legend>{Object.entries(value).map(([key,child])=><FormEditor key={`${path}.${key}`} label={actionKey==='fiscalFromBatch'&&key==='documentBatchId'?'Lote fiscal validado (UUID)':humanize(key)} value={child} path={path?`${path}.${key}`:key} actionKey={actionKey} onChange={next=>onChange({...value,[key]:next})}/>)}</fieldset>;
  if(path==='useBatchItems'&&actionKey==='fiscalFromBatch')return null;
  if(label===fieldLabels.payrollDetail)return <span>{{complete:'Totais, INSS, IRRF e FGTS',none:'Sem referência de folha',totals_only_or_partial:'Parcial. A referência não contém INSS, IRRF e FGTS de todas as folhas.'}[String(value)]}</span>;
  if(typeof value==='boolean')return <label className="engine-check"><input type="checkbox" checked={value} onChange={e=>onChange(e.target.checked)}/><span>{label}</span></label>;
  if(typeof value==='number')return <label className="engine-label">{label}<input type="number" value={value} onChange={e=>onChange(e.target.value===''?0:Number(e.target.value))}/></label>;
  const stringValue=String(value??'');
  if(isMoneyKey(path.split('.').at(-1)??''))return <MoneyField allowEmpty={actionKey==='fiscalBatch'&&path.includes('.items.')&&!path.endsWith('.grossCents')} label={label} value={value} onChange={onChange}/>;
  const leaf=path.split('.').at(-1)??'';
  const type=/(Date|At|From|To|On|^date)$/.test(leaf)?'date':(leaf==='competence'||leaf==='periodStart')?'month':'text';
  const captions:Record<string,string>={FEDERAL:'Federal',STATE:'Estadual',MUNICIPAL:'Municipal',ADVANCE:'Adiantamento',FINAL:'Quitação',MONTHLY:'Mensal',COMPLEMENTARY:'Complementar',
    VACATION:'Férias',THIRTEENTH:'13º salário',TERMINATION:'Rescisão',PRO_LABORE:'Pró-labore'};
  if(actionKey==='fiscalBatch'&&leaf==='direction')return <label className="engine-label">{label}
    <select value={stringValue} onChange={e=>onChange(e.target.value)}>
      <option value="">Conferir pelas partes</option><option value="ENTRADA">Entrada ou serviço tomado</option>
      <option value="SAIDA">Saída ou serviço prestado</option>
    </select></label>;
  const optional:Record<string,[string,string][]>={
    sublimitStatus:[['','Não informado'],['WITHIN','Recolhidos no DAS'],['EXCEEDED','Fora do DAS (empresa impedida)']],
    supplierRegime:[['','Conferir pela nota'],['NORMAL','Regime regular'],['SIMPLES','Simples Nacional, IBS e CBS no DAS'],['MEI','MEI']]};
  if(optional[leaf])return <label className="engine-label">{label}<select value={stringValue} onChange={e=>onChange(e.target.value)}>{optional[leaf].map(([id,text])=><option key={id} value={id}>{text}</option>)}</select></label>;
  const options:Record<string,string[]>={
    ...(path==='jurisdiction.type'?{type:['FEDERAL','STATE','MUNICIPAL']}:{}),
    installment:['FINAL','ADVANCE'],
    progressionMode:['CUMULATIVE','HIGHEST_THRESHOLD'],
    departmentCode:['FISCAL','ACCOUNTING','PAYROLL','CORPORATE'],
    runType:actionKey==='partnerPay'?['PRO_LABORE']:actionKey==='payrollSpecial'?['VACATION','THIRTEENTH','TERMINATION']:['MONTHLY','COMPLEMENTARY'],
    accountType:['ASSET','LIABILITY','EQUITY','REVENUE','EXPENSE','COST','TRANSITORY'],
    normalSide:['DEBIT','CREDIT'], lineType:['DETAIL','SUBTOTAL'],
    statementType:['BALANCE_SHEET','INCOME_STATEMENT','CASH_FLOW'],
    documentType:['NFE','NFCE','NFSE','CTE','CFE','OTHER'],sourceCode:['PORTAL','MANUAL','INTEGRATION','MIGRATION'],decision:(actionKey==='fiscalReview'||actionKey==='corporateReview')?['validated','rejected']:['approved','rejected'],jurisdictionType:actionKey==='rulesCreate'?['NATIONAL','FEDERAL','STATE','MUNICIPAL','EMPLOYER','CUSTOM']:['FEDERAL','STATE','MUNICIPAL','OTHER'],instrumentType:['CCT','ACT','POLICY'],nature:['EARNING','DEDUCTION','EMPLOYER_CHARGE'],leaveType:['VACATION','SICK_LEAVE','MATERNITY','PATERNITY','UNPAID','OTHER'],status:actionKey==='corporateTransition'?['pending_documents','ready_review','protocolled','under_analysis','requirement','approved','rejected','closed','cancelled']:['in_progress','prepared','reviewed','approved','transmitted','cancelled']};
  if(options[leaf])return <label className="engine-label">{label}<select value={stringValue} onChange={e=>onChange(e.target.value)}>{options[leaf].map(option=><option key={option} value={option}>{captions[option]??(actionKey.startsWith('corporate')?displayValue('status',option):option)}</option>)}</select></label>;
  return <label className="engine-label">{label}<input type={type} value={stringValue} onChange={e=>onChange(e.target.value)} placeholder={type==='text'?'Preencha este campo':''}/></label>;
}

function ReadonlyResult({value,label}:{value:unknown;label:string}){
  if(Array.isArray(value)&&!value.length)return <p>{label===fieldLabels.differences?'Nenhuma divergência nos valores conferidos.':'Nenhum registro encontrado.'}</p>;
  if(Array.isArray(value))return <section className="engine-result-group"><h4>{label}</h4>{value.map((item,index)=><ReadonlyResult key={`${label}-${index}`} label={`${label} ${index+1}`} value={item}/>)}</section>;
  if(value!==null&&typeof value==='object')return <section className="engine-result-group"><h4>{label}</h4><dl>{Object.entries(value as Record<string,unknown>).map(([key,child])=><div key={key}><dt>{key==='grossCents'?'Valor bruto (R$)':humanize(key)}</dt><dd><ReadonlyResult label={humanize(key)} value={child}/></dd></div>)}</dl></section>;
  if(typeof value==='boolean')return <span>{value?'Sim':'Não'}</span>;
  if(value==null)return <span>—</span>;
  return <span>{label.toLowerCase().endsWith('cents')||label.includes('(R$)')?`R$ ${formatMoney(value)}`:String(value??'—')}</span>;
}

type Choice={value:string;text:string};
/** Lists of the corporate forms, by field name. */
const CorporateContext=createContext<Record<string,readonly ListChoice[]>|null>(null);
const listLabels:Record<string,string>={establishmentId:'Empresa',rulePackCode:'Pacote de regras',requirementCode:'Exigência',documentId:'Documento'};
const postingKinds:Partial<Record<string,string>>={accountingPayrollPost:'PAYROLL_RUN',accountingFiscalPost:'FISCAL_ASSESSMENT',accountingAdvancePost:'ADVANCE_CREDIT'};
const ScopeContext=createContext<{scope:Scope;employer:string}|null>(null);
function choices(scope:Scope,field:string,employer?:string):Choice[]|undefined{
  const r=scope.records;
  if(['accountingFiscalPost','accountingPayrollPost','accountingAdvancePost'].includes(scope.key)&&/Account(Code)?$/.test(field))
    return r.chart?.filter(a=>a.active).map(a=>({value:a.accountCode,text:a.accountCode+' · '+a.accountName}));
  if(field==='employeeId')return (r.staff??[]).filter(e=>(!employer||e.employerId===employer)&&(scope.key!=='partnerPay'||e.category==='PRO_LABORE')).map(e=>({value:e.id,text:e.employer+' · '+e.code+' · '+e.category}));
  if(field==='employerId')return r.employers?.map(e=>({value:e.id,text:e.code}));
  if(field==='documentBatchId')return r.lots?.filter(l=>['validated','partially_rejected'].includes(l.status)).map(l=>({value:l.id,text:l.id.slice(0,8)+' · '+l.count+' documento(s)'}));
  if(field==='originalRunId')return r.runs?.filter(run=>run.type==='MONTHLY'&&run.status==='closed').map(run=>({value:run.id,text:run.employer+' · '+run.id.slice(0,8)}));
  if(field==='agreementId')return r.agreements?.map(a=>({value:a.id,text:a.code+' · '+a.union}));
  if(field==='accountCode'&&scope.key==='accountingReconcile')return r.accounting?.accounts.map(a=>({value:a.code,text:a.code+' · '+a.name}));
  if(field==='replacesExecutionId')return r.reconciliations?.filter(row=>row.status!=='superseded')
    .map(row=>({value:row.id,text:(row.account??'Sem conta')+' · '+row.id.slice(0,8)+' · '+titleStatus(row.status)}));
  if(field==='accountCode'&&scope.key==='accountingJournal')return r.chart?.filter(a=>a.active).map(a=>({value:a.accountCode,text:a.accountCode+' · '+a.accountName}));
}
function targets(scope:Scope):Choice[]|undefined{
  const r=scope.records,key=scope.key;
  if(['payrollEmployee','payrollEmployees'].includes(key))return choices(scope,'employerId');
  if(['payrollEmployeeCategory','payrollTimeEntry','payrollLeave','payrollEmployeeEvent','payrollEvents'].includes(key))return choices(scope,'employeeId');
  if(['payrollDetails','payrollRunApprove','payrollRunClose','payrollReconcile','payrollReject','terminationClose'].includes(key))
    return r.runs?.filter(run=>{
      if(key==='payrollRunApprove'||key==='payrollReject')return run.status==='requires_review';
      if(key==='payrollRunClose'||key==='terminationClose')return run.status==='approved' && (run.type==='TERMINATION')===(key==='terminationClose');
      return true;
    }).map(run=>({value:run.id,text:[run.employer,runName(run),titleStatus(run.status),run.id.slice(0,8)].join(' · ')}));
  if(key==='payrollLeaveReview')return r.leaves?.filter(l=>l.status==='requested').map(l=>({value:l.id,text:l.code+' · '+l.start+' · '+titleStatus(l.status)}));
  if(key==='payrollTimeReview')return r.time?.filter(t=>t.status==='pending').map(t=>({value:t.id,text:t.code+' · '+t.date+' · '+t.rubric}));
  if(key==='collectiveAgreementActivate'||key==='collectiveAgreementApprove')return choices(scope,'agreementId');
  if(key==='fiscalReview')return r.fiscal?.closed?[]:r.documents?.filter(d=>d.status!=='posted'&&!(d.cancelled&&d.status==='rejected'))
    .sort((a,b)=>Number(awaitsReview(b))-Number(awaitsReview(a)))
    .map(d=>({value:d.id,text:[d.cancelled?'Cancelado':d.recheck?'Conferir de novo':titleStatus(d.status),d.type+' '+(d.number||d.key),d.date.slice(0,10).split('-').reverse().join('/'),brl(d.gross)].join(' · ')}));
  if(key==='fiscalObligationTransition')return r.obligations?.map(o=>({value:o.id,text:o.obligationCode+' · '+o.dueDate.slice(0,10)}));
  if(key==='fiscalReject'||key==='fiscalApprove')return r.fiscal?.taxes.filter(t=>t.id&&t.status==='requires_review').map(t=>({value:t.id!,text:[t.code,brl(t.tax),t.id!.slice(0,8)].join(' · ')}));
  if(['accountingApprove','accountingPost','accountingReverse'].includes(key))return r.accounting?.entries.map(e=>({value:e.id,text:e.number+' · '+e.description+' · '+titleStatus(e.status)}));
  if(key==='accountingExecutionApprove')return [
    ...(r.statements??[]).filter(st=>st.id&&st.status==='requires_review'&&!st.stale)
      .map(st=>({value:st.id!,text:st.type+' · '+brl(st.total)})),
    ...(r.reconciliations??[]).filter(row=>row.status==='requires_review'&&!row.stale&&row.outcome==='RECONCILED')
      .map(row=>({value:row.id,text:'Conciliação · '+row.account+' · '+row.id.slice(0,8)}))
  ];
  if(postingKinds[key])return r.postingSources
    ?.filter(src=>src.kind===postingKinds[key])
    .map(src=>({value:src.id,text:src.label+' · '+brl(src.amount)+' · '+src.id.slice(0,8)}));
  if(key==='accountingDepreciate')return r.assets?.map(a=>({value:a.id,text:a.code+' · '+a.description}));
  if(key==='accountingDepreciationApprove'||key==='accountingDepreciationPost')return r.assets?.filter(a=>a.runId).map(a=>({value:a.runId!,text:a.code+' · '+a.description}));
  if(key==='rulesVersion')return r.rules?.map(a=>({value:a.id,text:a.code+' · '+a.name}));
  if(key==='rulesApprove'||key==='rulesActivate')return r.rules?.flatMap(a=>(a.pending??[])
    .filter(v=>key==='rulesApprove'?['draft','in_review'].includes(v.status):v.status==='approved')
    .map(v=>({value:v.id,text:a.code+' · v'+v.number+' · '+v.validFrom})));
}
const awaitsReview=(d:FiscalDocument)=>!!d.recheck||d.status==='received'||(d.status==='validated'&&!!d.cancelled);
function ChooseRecord({label,options,value,change}:{label:string;options:Choice[];value:string;change:(v:string)=>void}){
  return <label className="engine-label">{label}<select value={value} onChange={e=>change(e.target.value)}>
    <option value="">Selecione</option>{value&&!options.some(o=>o.value===value)&&<option value={value}>{value}</option>}
    {options.map(o=><option key={o.value} value={o.value}>{o.text}</option>)}</select></label>;
}

function scopedForm(key:ActionKey,office?:Office,scope?:Scope){
  const form=withDefaults(key,office);
  if(!scope)return form;
  const {intent,month}=scope;
  if(intent.mode&&Array.isArray(form.employees)){
    form.runType=intent.mode==='ADVANCE'?'THIRTEENTH':intent.mode;
    const person=form.employees[0] as FormData;
    if(form.runType==='THIRTEENTH')person.installment=intent.mode==='ADVANCE'?'ADVANCE':'FINAL';
    if(intent.employee)person.employeeId=intent.employee;
    else if(key!=='partnerPay')person.employeeId='';
    if(intent.advance)person.advancePaidCents=intent.advance;
  }
  if('employerId' in form&&!office?.preferences.employerId)form.employerId='';
  if('rulePackCode' in form&&!office?.preferences[scope.department==='fiscal'?'fiscalPack':'payrollPack'])form.rulePackCode='';
  if(intent.statement)form.statementType=intent.statement;
  if(key==='accountingStatement'&&form.statementType!=='BALANCE_SHEET')form.periodStart=month;
  if(key==='accountingStatement'&&intent.revisionId){
    const previous=scope.records.statements?.find(st=>st.id===intent.revisionId);
    if(previous?.mapping)form.mapping=previous.mapping;
    if(previous?.start&&previous.start!=='INCEPTION')form.periodStart=previous.start;
  }
  if(key==='accountingReconcile'){
    const previous=scope.records.reconciliations?.find(row=>row.id===intent.revisionId);
    if(previous){form.accountCode=previous.account??'';form.replacesExecutionId=previous.id;}
    form.bank=[{...movement,date:month+'-01'}];
  }
  if(key==='fiscalReview'&&intent.target)Object.assign(form,rememberedChanges(scope.records.documents?.find(d=>d.id===intent.target)));
  if(key==='rulesCreate')form.departmentCode=scope.department.toUpperCase();
  if(key==='payrollEmployee')Object.assign(form,{employeeCode:'',fullName:'',cpf:'',admissionDate:month+'-01',monthlySalaryCents:'0',categoryCode:office?.preferences.categoryCode??''});
  if(key==='payrollLeave')Object.assign(form,{startsOn:month+'-01',endsOn:month+'-15'});
  if(key==='payrollTimeEntry')Object.assign(form,{workDate:month+'-01',rubricCode:'',notes:''});
  if('entryDate' in form)form.entryDate=month+'-01';
  if('effectiveDate' in form)form.effectiveDate=month+'-01';
  if('competence' in form)form.competence=scope.month;
  if(key==='accountingJournal'){
    form.description='';
    form.lines=['debitAccount','creditAccount'].map(k=>({accountCode:office?.preferences[k]??'',debitCents:'0',creditCents:'0'}));
  }
  if(key==='fiscalObligation'){form.dueDate='';form.obligationCode='';}
  if(key==='fiscalBatch'){
    if(!scope.demo)form.documents=[];
    for(const item of form.documents as FormData[])Object.assign(item,{competence:month,issuedAt:month+'-01',documentKey:'',sourceDocumentId:'',contentHash:'',grossAmountCents:'0',taxAmountCents:'0'});
  }
  if(key==='fiscalFromBatch'){
    const valid=scope.records.lots?.filter(l=>['validated','partially_rejected'].includes(l.status));
    if(valid?.length===1)form.documentBatchId=valid[0]!.id;
    if(scope.line){form.documentBatchId=scope.line.batch;form.taxCode=scope.line.code;}
    if(scope.history.rbt12Cents)form.rbt12Cents=scope.history.rbt12Cents;
    if(scope.history.fs12Cents)form.fs12Cents=scope.history.fs12Cents;
    if(scope.history.sublimitStatus)form.sublimitStatus=scope.history.sublimitStatus;
  }
  return form;
}

export default function DepartmentOperationsPage(){
  return <Suspense><ChooseDepartment/></Suspense>;
}
function ChooseDepartment(){
  const query=useSearchParams();
  const department=query.get('module');
  if(department==='accounting'||department==='payroll'||department==='fiscal')
    return <Dashboard key={department} department={department} render={scope=><Operations key={scope.key} scope={scope}/>}/>;
  return <Operations key={query.get('defaults')??''} view={query.get('view')} all={query.get('group')==='all'}/>;
}
const processGroups:Record<string,string>={'':'Todos',DP:'Pessoal',Fiscal:'Fiscal','Contábil':'Contábil','Societário':'Societário',Regras:'Regras'};
const groupOf=(key:ActionKey)=>actions[key].label.split(' · ')[0]!;
const processKeys=Object.keys(actions) as ActionKey[];
function Operations({scope,view=null,all=false}:{scope?:Scope;view?:string|null;all?:boolean}){
  const auth=useAuth();const [members,setMembers]=useState<Membership[]>([]);const [tenant,setTenant]=useState(scope?.tenant??'');const [actionKey,setActionKey]=useState<ActionKey>(() => scope?.key??initialSelection(Object.keys(actions) as ActionKey[], 'fiscalBatch',view));const [targetId,setTargetId]=useState(scope?.intent.target??(scope&&['payrollEmployee','payrollEmployees'].includes(scope.key)?scope.office.preferences.employerId??'':''));const [formData,setFormData]=useState<JsonValue>(() => scopedForm(actionKey,scope?.office,scope));const [result,setResult]=useState<unknown>(null);const [error,setError]=useState('');const [busy,setBusy]=useState(false);
  const [office,setOffice]=useState<Office|undefined>(scope?.office);
  const [reasons,setReasons]=useState<Record<string,string>>({});
  const [remember,setRemember]=useState<number[]>([]);
  const action=actions[actionKey];
  const routeKey=initialSelection(processKeys,'fiscalBatch',view);
  const group=!all&&view===routeKey?groupOf(routeKey):'';
  const [lookup,setLookup]=useState('');
  function chooseProcess(key:ActionKey,filter:string){
    setLookup('');
    changeQuery({view:key,group:filter?null:'all'});
  }
  const filtered=group?processKeys.filter(k=>groupOf(k)===group):processKeys;
  const suggestions=lookup.trim()?filtered.filter(key=>matchesSearch(actions[key].label+' '+processLabel(actions[key].label),lookup)):[];
  const preferenceScope=group==='DP'?'payroll':group==='Contábil'?'accounting':group==='Fiscal'?'fiscal':undefined;
  const current=formData && typeof formData==='object' && !Array.isArray(formData)?payrollFields(actionKey,formData):{};
  function editForm(next:JsonValue){
    setResult(null);
    if(actionKey==='partnerPay'&&next&&typeof next==='object'&&!Array.isArray(next)&&next.employerId!==current.employerId){
      next.employees=[{employeeId:'',grossCents:'0',otherContributionBaseCents:'0',dependentCount:0,otherDeductionsCents:'0'}];
    }
    if(!next || typeof next!=='object'||Array.isArray(next)||!Array.isArray(next.employees)||!['payrollSpecial','payrollCalculate'].includes(actionKey)){
      setFormData(next);
      return;
    }
    const changed=next.runType!==current.runType||next.employerId!==current.employerId;
    const defaults=withDefaults(actionKey,office);
    const blank=(defaults.employees as Record<string,JsonValue>[])[0]!;
    const employees=next.employees.map(e=>{
      const prior=e as Record<string,JsonValue>;
      // A different payroll event must not inherit a payment or hours from the previous form.
      if(next.employerId!==current.employerId)return {...blank,employeeId:''};
      if(changed)return {...blank,employeeId:prior.employeeId??'',dependentCount:prior.dependentCount??0};
      return {...blank,...prior};
    });
    setFormData({...defaults,...next,employees});
    setError('');
  }
  const [documentId,setDocumentId]=useState('');
  const [attachment,setAttachment]=useState<File>();
  const [formRevision,setFormRevision]=useState(0);
  const [listRevision,reloadLists]=useState(0);
  const corporate=useCorporateLists(scope?'':tenant,actionKey,targetId,listRevision);
  const reviewVersion=!!scope&&!scope.demo&&['rulesActivate','rulesApprove'].includes(actionKey);
  const [snapshot,inspect]=useState<{id:string;data:unknown}>();
  useEffect(()=>{
    let alive=true;
    inspect(undefined);
    if(!reviewVersion||!targetId)return;
    void auth.getAccessToken().then(token=>apiRequest(ruleReviewAction.path.replace(':id',targetId),token,{tenantId:tenant}))
      .then(data=>{if(alive){inspect({id:targetId,data});setError('');}})
      .catch(()=>{if(alive)setError('Não foi possível conferir o conteúdo da versão. Atualize a rotina.');});
    return ()=>{alive=false;};
  },[targetId,reviewVersion,tenant,auth.getAccessToken]);
  if(!scope&&routeKey!==actionKey)resetForm(routeKey);
  const refresh=useCallback(async()=>{if(scope||!auth.authenticated)return;const token=await auth.getAccessToken();const me=await apiRequest<{memberships:Membership[]}>('/me',token);setMembers(me.memberships);const saved=localStorage.getItem('orbe.activeTenant');setTenant(me.memberships.find(m=>m.tenantId===saved)?.tenantId??me.memberships[0]?.tenantId??'');},[auth]);
  useEffect(()=>{void refresh().catch(e=>setError(e instanceof Error?e.message:'Falha ao carregar escritórios.'));},[refresh]);
  function resetForm(next: ActionKey, selected:Office|null=office??null) {
    setActionKey(next);
    setFormData(scopedForm(next,selected??undefined,scope));
    setTargetId('');
    setDocumentId('');
    setAttachment(undefined);
    setFormRevision(n => n + 1);
    setResult(null);
    setError('');
  }

  async function execute() {
    if(scope?.demo)return;
    if(actionKey==='fiscalBatch'&&!(current.documents as FormData[]).length){setError('Anexe ou preencha uma nota.');return;}
    if(actionKey==='fiscalReview'&&Array.isArray(current.corrections)&&current.corrections.length&&!String(current.message??'').trim()){
      setError('Informe a justificativa e a fonte das correções.');return;
    }
    if(actionKey==='fiscalReview'&&reviewed&&!awaitsReview(reviewed)){
      if(current.decision==='validated'&&reviewed.status==='validated'&&!(current.corrections as FormData[]|undefined)?.length){setError('Altere algum dado da nota antes de validar novamente.');return;}
      if(!String(current.message??'').trim()){setError('Informe a justificativa para mudar uma nota já conferida.');return;}
    }
    if(actionKey==='corporateValidate'&&!current.establishmentId){setError('Escolha a empresa do processo.');return;}
    if(actionKey==='corporateReview'&&!documentId){setError('Escolha o documento que será revisado.');return;}
    if(actionKey==='corporateDocument'&&(!current.requirementCode||!current.documentId)){setError('Escolha a exigência e o documento.');return;}
    const invalid=document.querySelector<HTMLInputElement>('.engine-fields input[aria-invalid="true"]');
    if(invalid){invalid.focus();setError('Corrija o valor monetário destacado antes de calcular.');return;}
    setBusy(true);scope?.setBusy(true);
    setError('');
    setResult(null);
    try {
      const {path, method, body} = departmentRequest(actionKey, targetId, documentId, formData, await attachment?.text());
      if(body&&reviewed?.analysis&&current.decision==='validated'){
        if(reviewed.synced||remember.length)body.siegReview={key:reviewed.analysis.key,reasons};
        if(remember.length)body.remember=remember;
      }
      const token = await auth.getAccessToken();
      let url=path;
      if(scope&&['fiscalDocuments','fiscalBatches','fiscalObligations'].includes(actionKey)){
        url+='?'+new URLSearchParams({establishmentId:scope.office.id,competence:scope.month});
      }
      if(scope&&actionKey==='accountingJournals')url+='?establishmentId='+scope.office.id;
      if(scope&&actionKey==='payrollRuns'&&scope.office.preferences.employerId)url+='?employerId='+scope.office.preferences.employerId;
      const response = await apiRequest(url, token, {tenantId:tenant, method, body});
      setResult(response ?? 'Operação concluída.');
      if(actionKey.startsWith('corporate')&&action.method!=='GET')reloadLists(n=>n+1);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Falha ao executar operação.');
    } finally {
      setBusy(false);scope?.setBusy(false);
    }
  }
  if(!auth.authenticated)return <main className="engine-shell"><h1>{modules.processes.title}</h1><button onClick={()=>void auth.login()}>Entrar</button></main>;
  const title=scope?.intent.label||action.label.split(' · ').slice(1).join(' · ')||action.label;
  const records=scope?targets(scope):undefined;
  const reviewed=actionKey==='fiscalReview'?scope?.records.documents?.find(d=>d.id===targetId):undefined;
  const pendingNotes=scope?.records.documents?.filter(awaitsReview).length??0;
  const ledger=actionKey==='accountingReconcile'?scope?.records.ledger?.filter(l=>l.code===current.accountCode):undefined;
  const ledgerTotal=ledger?.reduce((sum,line)=>sum+BigInt(line.debit)-BigInt(line.credit),0n)??0n;
  const bankTotal=Array.isArray(current.bank)?(current.bank as FormData[]).reduce((sum,line)=>sum+BigInt(String(line.amountCents||'0')),0n):0n;

  const nextSteps:Partial<Record<ActionKey,[string,string]>>={
    fiscalBatch:['docs','Conferir documentos recebidos'],
    fiscalReview:(scope?.records.documents?.filter(d=>d.recheck||d.status==='received').length??0)>1?['docs','Revisar outras notas']:['assess','Conferir apurações'],
    fiscalFromBatch:['assess','Revisar apuração'],fiscalCalculate:['assess','Revisar apuração'],fiscalApprove:['obligations','Conferir obrigações'],
    payrollEmployee:['time','Conferir ponto e eventos'],payrollTimeReview:['monthly','Preparar folha'],
    payrollCalculate:['close','Revisar folha'],payrollSpecial:['close','Revisar folha'],payrollRunApprove:['close','Conferir fechamento'],
    accountingFiscalPost:['journal','Revisar lançamentos'],accountingPayrollPost:['journal','Revisar lançamentos'],accountingAdvancePost:['journal','Revisar lançamentos'],
    accountingJournal:['journal','Revisar lançamento'],accountingPost:['reconcile','Conferir conciliação'],
    accountingReconcile:['close','Revisar conciliação']
  };
  const next=nextSteps[actionKey];
  const editor=<ScopeContext.Provider value={scope?{scope,employer:String(current.employerId??'')}:null}><section className="engine-card"><h2>{title}</h2>
      {scope?.demo?<p>Modelo para consulta. A demonstração permite explorar os campos sem enviar dados.</p>:scope&&<p>{scope.line&&actionKey==='fiscalFromBatch'?'Lote e tributo preenchidos pela prévia. Confira os dados antes de registrar a apuração.':'Confira os dados e os valores para a empresa e a competência selecionadas antes de confirmar.'}</p>}
      {scope&&action.method==='GET'&&!['fiscalDocuments','fiscalBatches','fiscalObligations'].includes(actionKey)&&<p>Esta consulta pode incluir outras competências ou empresas do escritório.</p>}{!scope&&<label className="engine-label">Processo<select id="current-process" value={actionKey} disabled={busy} onChange={e=>chooseProcess(e.target.value as ActionKey,group)}>{filtered.map(key=><option key={key} value={key}>{processLabel(actions[key].label)}</option>)}</select></label>}
      {scope&&!scope.demo&&actionKey==='fiscalBatch'&&<GedPicker establishmentId={scope.office.id} key={scope.office.id+scope.month+formRevision}
        tenant={tenant} cnpj={scope.office.cnpj} period={scope.month} busy={busy}
        existing={current.documents as FormData[]} saved={scope.records.documents?.map(d=>d.key)??[]}
        lock={on=>{setBusy(on);scope.setBusy(on);}}
        add={(docs,remote)=>editForm({...current,
          sourceCode:remote&&!(current.documents as FormData[]).length?'INTEGRATION':current.sourceCode!,
          documents:[...current.documents as FormData[],...docs]})}/>}
      <fieldset key={formRevision} disabled={busy} className="engine-fields">
      {scope&&!scope.demo&&((actionKey==='payrollCalculate'&&current.runType==='MONTHLY')||actionKey==='accountingJournal'||actionKey==='accountingReconcile')&&
        <PeriodInput scope={scope} form={current} kind={actionKey} edit={editForm} lock={on=>{setBusy(on);scope.setBusy(on);}}/>}
      {action.target&&records!==undefined?<ChooseRecord label={actionKey==='payrollEmployee'?'Empregador':'Registro'} value={targetId} options={records} change={id=>{setTargetId(id);setReasons({});setRemember([]);if(actionKey==='fiscalReview')editForm({decision:'validated',message:'',...rememberedChanges(scope?.records.documents?.find(d=>d.id===id)) as FormData});}}/>:action.target&&actionKey.startsWith('corporate')?<Picker label="Processo societário" value={targetId} options={corporate.cases} free
        placeholder={corporate.cases.length?'Buscar por código, empresa ou tipo':'Identificador do processo'}
        change={id=>{setTargetId(id);setDocumentId('');setResult(null);if(actionKey==='corporateDocument')editForm({...current,requirementCode:''});}}/>:action.target&&<label className="engine-label">Identificador do registro<input value={targetId} onChange={e=>setTargetId(e.target.value)} placeholder="Informe o UUID do registro"/></label>}
      {actionKey==='fiscalReview'&&scope&&!targetId&&!!records?.length&&<p role="status">{pendingNotes
        ?pendingNotes+(pendingNotes===1?' nota aguarda':' notas aguardam')+' conferência e '+(pendingNotes===1?'aparece':'aparecem')+' primeiro na lista.'
        :'Todas as notas deste mês já foram conferidas. Escolha uma para corrigir.'}</p>}
      {reviewed&&!awaitsReview(reviewed)&&<p role="note">Esta nota já foi {reviewed.status==='rejected'?'rejeitada':'validada'}. A mudança exige justificativa e fica registrada no histórico.</p>}
      {reviewed&&reviewed.status!=='received'&&scope?.records.fiscal?.taxes.some(t=>!['preview','cancelled'].includes(t.status))&&<p role="alert">Este mês já tem apuração registrada. Devolva a apuração para correção em Apurações antes de alterar a nota.</p>}
      {reviewed?.recheck&&<p role="alert">O pacote fiscal mudou. Confira os códigos já registrados e valide novamente para usar a versão vigente.</p>}
      {reviewed?.cancelled&&<p role="alert">Há indicação de cancelamento. Confira a situação oficial antes de rejeitar e informe o motivo. Havendo apuração, regularize a competência primeiro.</p>}
      {reviewVersion&&targetId&&snapshot?.id===targetId&&<section className="engine-result-group">
        <h3>Revisão da versão</h3>
        <p>Confira as regras, produtos, referências e início da vigência. A ativação afeta todas as empresas que usam o pacote.</p>
        {((snapshot.data as {warnings?:string[]}|null)?.warnings??[]).map(text=><p role="alert" key={text}>{text}</p>)}
        <pre style={{maxHeight:390,overflow:'auto',whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{JSON.stringify(snapshot.data,null,2)}</pre>
      </section>}
      {actionKey==='corporateReview'&&<Picker label="Documento do processo" value={documentId} options={corporate.documents} change={setDocumentId} free disabled={!targetId||corporate.empty}
        placeholder={!targetId?'Escolha o processo primeiro':corporate.empty?'Nenhum documento anexado':corporate.documents.length?undefined:'Identificador do documento'}
        hint={corporate.empty?'Use “Anexar documento ao processo” antes de revisar.':undefined}/>}
      {(actionKey==='comparePeriod'||actionKey==='rulesVersion'||actionKey==='payrollEmployeeEvent')&&<label className="engine-label">
        {actionKey==='comparePeriod'?'Arquivo JSON de referência validada da empresa':actionKey==='rulesVersion'?'Arquivo JSON de regras com schemaVersion 1':'Arquivo JSON do evento'}
        <input type="file" accept=".json,application/json" onChange={e=>setAttachment(e.target.files?.[0])}/>
      </label>}
      {Object.keys(action.body).length>0&&formData!==null&&typeof formData==='object'&&!Array.isArray(formData)?<CorporateContext.Provider value={actionKey.startsWith('corporate')?corporate.fields:null}><FormEditor label="Dados da operação" value={current} path="" actionKey={actionKey} onChange={editForm}/></CorporateContext.Provider>:null}
      {reviewed&&scope&&current.decision==='validated'&&<SavedReview key={reviewed.id} edit={!!scope.intent.edit&&scope.intent.target===reviewed.id} doc={reviewed} reasons={reasons} remember={remember}
        keep={(index,on)=>{setRemember(prev=>on?[...prev,index]:prev.filter(n=>n!==index));setResult(null);}}
        explain={(index,value)=>{setReasons(prev=>({...prev,[index]:value}));setResult(null);}}
        amount={(label,value,save)=><MoneyField label={label} value={value} allowEmpty onChange={v=>save(String(v))}/>}
        guide={scope.records.guidance} period={scope.month} changes={(current.corrections??[]) as FormData[]}
        update={corrections=>editForm({...current,corrections})}/>}
      </fieldset>
      {actionKey==='payrollSpecial'&&<p role="note">Confira médias, adiantamentos e incidências do pacote aprovado. Sem concessão aprovada, informar os dias gera apenas uma simulação. Com aprovação, deixe os dias em zero e execute uma vez por competência, começando pelo mês de início, porque o IRRF incide sobre o recibo inteiro. Feche as férias antes da folha mensal. No 13º automático, o corte padrão é o fim da competência, salvo projeção anual no pacote da primeira parcela. Para projetar até dezembro, informe 31/12 do ano. A quitação recupera a primeira parcela fechada. Informe manualmente apenas adiantamentos externos.</p>}
      {records?.length===0&&<p role="status">{actionKey!=='fiscalReview'?'Nenhum registro elegível para esta ação na competência.':scope?.records.fiscal?.closed?'A competência fiscal está fechada. As notas não podem ser alteradas.':'Não há notas para corrigir nesta empresa e neste mês. Confira a seleção ou importe os documentos.'}</p>}
      {actionKey==='accountingReconcile'&&<section className="engine-result-group">
        <h3>Razão da conta selecionada</h3>
        <p>Informe a identificação e a data de cada movimento do extrato. Use valores positivos para débitos no razão e negativos para créditos. Ao substituir, informe o motivo.</p>
        {ledger?.map((line,i)=>
          <p key={i}>{line.date} · {line.number} · {line.description}{line.reference&&' · Ref. '+line.reference} · {brl(BigInt(line.debit)-BigInt(line.credit))}</p>)}
        {ledger&&ledger.length>0?<p>Extrato {brl(bankTotal)} · Razão {brl(ledgerTotal)} · Diferença {brl(bankTotal-ledgerTotal)}</p>:
          scope&&<p>Selecione uma conta com lançamentos postados no mês.</p>}
      </section>}
      {actionKey==='terminationClose'&&<p role="note">O fechamento registra o desligamento no cadastro. Confira a folha e as datas de cada colaborador. O envio ao eSocial é uma etapa separada.</p>}
      {actionKey==='payrollReconcile'&&<p role="note">Use os valores correspondentes apenas à folha selecionada. Exclua multas, compensações e débitos de outras origens. A conferência é local.</p>}
      {actionKey==='accountingBalance'&&<p role="note">Os débitos e créditos do mês correspondem ao painel. O saldo final inclui o saldo anterior, conforme a natureza da conta.</p>}
      {actionKey==='comparePeriod'&&<p role="note">Compare os movimentos da competência fechada. Inclua contas, tributos e folhas no arquivo de referência, em centavos. Para conferir as retenções e o FGTS, informe inssCents, irrfCents e fgtsCents em cada linha de folha.</p>}
      {actionKey==='fiscalFromBatch'&&<p role="note">Cada documento deve conter a natureza da operação e os campos de enquadramento. Use documentos validados. Rejeições justificadas ficam fora da base. Quando o pacote consolida por competência, a apuração inclui todos os lotes validados ainda sem o tributo. Os valores serão lidos dos documentos já cadastrados.</p>}
      {actionKey==='fiscalCalculate'&&<p role="note">Use um identificador estável por operação de origem. Faça uma apuração por tributo. Deixe o código da regra vazio para enquadramento automático. No lucro real informe o lucro contábil no valor da linha ou o prejuízo em campo próprio.</p>}
      <div className="engine-actions">{scope?.demo?<Link href="/admin/foundation?view=Carteira" className="engine-link">Cadastrar empresa para executar →</Link>:<button data-action="execute" disabled={busy||!tenant||(reviewVersion&&snapshot?.id!==targetId)||Boolean(scope&&result!==null&&action.method!=='GET')||Boolean(scope&&action.target&&!targetId)||Boolean(scope&&actionKey==='accountingReconcile'&&(!ledger?.length||(current.replacesExecutionId&&!String(current.reason??'').trim())))} onClick={()=>void execute()}>{busy?'Executando…':title}</button>}<button className="secondary" disabled={busy} onClick={()=>scope?scope.cancel():resetForm(actionKey)}>{scope?.demo||result!==null?'Voltar à rotina':'Cancelar edição'}</button>{scope&&next&&result!==null&&<button disabled={busy} onClick={()=>scope.next(next[0])}>{next[1]} →</button>}{!scope&&<Link href="/departments" className="engine-link">Voltar aos departamentos</Link>}</div>
      {error&&<div className="engine-alert error">{error}</div>}{result!==null&&<><h3>Resultado da operação</h3><ReadonlyResult label="Retorno" value={result}/></>}
    </section></ScopeContext.Provider>;
  if(scope)return editor;
  return <main className="engine-shell"><PageHeading id={group==='Societário'?'corporate':'processes'}/>
    <section className="engine-toolbar"><label>Escritório<select value={tenant} disabled={busy} onChange={e=>{localStorage.setItem('orbe.activeTenant',e.target.value);setTenant(e.target.value);setOffice(undefined);resetForm(actionKey,null);}}>{members.map(m=><option key={m.tenantId} value={m.tenantId}>{m.legalName}</option>)}</select></label><span>Escritórios disponíveis · {members.length}</span></section>
    <Submenu name="Filtrar processos" labels={processGroups} active={group} disabled={busy}
      select={id=>chooseProcess(id&&id!==groupOf(actionKey)?processKeys.find(k=>groupOf(k)===id)!:actionKey,id)}/>
    <div className="process-lookup">
      <div className="list-tools">
        <SearchField label="Buscar processo" query={lookup} change={setLookup}/>
        {lookup&&<button className="list-reset" type="button" onClick={()=>setLookup('')}>Limpar filtros</button>}
        <small role="status">{lookup.trim()?suggestions.length:filtered.length} processos</small>
      </div>
      {lookup.trim()&&<div className="process-options">{suggestions.length?suggestions.map(key=>
        <button key={key} type="button" disabled={busy} onClick={()=>{
          chooseProcess(key,group);
          requestAnimationFrame(()=>document.getElementById('current-process')?.focus());
        }}>{processLabel(actions[key].label)}</button>):<p>Nenhum processo encontrado nesta área.</p>}</div>}
    </div>
    {tenant&&group!=='Societário'&&group!=='Regras'&&<OfficeDefaults department={preferenceScope} key={tenant} tenant={tenant} busy={busy} onSelect={o=>{setOffice(o);resetForm(actionKey,o??null);}}/>}
    {editor}
    {group==='Societário'&&<section className="engine-card"><h2>Documentos e protocolos</h2><p>Envie os arquivos em Documentos, no departamento Societário ou Geral, e anexe-os ao processo pelo nome. Registre o protocolo após o envio ao órgão responsável.</p><Link className="engine-link" href={viewLink('tasks','documents')}>Abrir documentos →</Link></section>}
    {group===''&&<section className="engine-card"><h2>Controles de produção</h2><ul><li>Fechamentos bloqueiam novas operações na competência encerrada.</li><li>Estornos criam novos lançamentos; não alteram lançamentos postados.</li><li>Depreciações exigem aprovação independente e lançamento contábil postado antes do fechamento.</li><li>Apontamentos de jornada precisam ser aprovados antes de integrar a folha.</li><li>Protocolos societários são registrados; transmissões a órgãos públicos dependem de conectores homologados.</li><li>Convenções coletivas exigem documento-fonte, aprovação independente e vigência válida.</li><li>Documentos fiscais devem estar armazenados no GED e passar pelo antivírus; o lote recebe metadados normalizados.</li></ul></section>}
    <footer>Operações sujeitas a revisão, aprovação e homologação.</footer>
  </main>;
}
