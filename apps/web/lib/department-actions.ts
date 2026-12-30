export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };
export type FormData = Record<string, JsonValue>;

function operation(label: string, method: 'GET'|'POST'|'PATCH', path: string, body: FormData = {}) {
  return { label, method, path: '/tenants/current/engines/' + path, body, target: path.includes(':id') };
}

// The catalog has a dedicated editor and is not a generic process form.
export const ruleReviewAction=operation('Regras · Conferir versão','GET','rules/versions/:id');
export const catalogAction=operation('Fiscal · Preparar catálogo','POST','rules/catalog');
export const decisionActions={list:operation('Fiscal · Decisões por produto','GET','fiscal/decisions'),
  review:operation('Fiscal · Analisar decisão','POST','fiscal/decisions/:id/review'),end:operation('Fiscal · Encerrar decisão','POST','fiscal/decisions/:id/end')};
export const advanceActions={pay:operation('Fiscal · Registrar pagamento da antecipação','POST','fiscal/assessments/:id/payment'),undo:operation('Fiscal · Desfazer pagamento da antecipação','POST','fiscal/payments/:id/undo')};
export const statementLine = {lineCode:'', label:'', lineType:'DETAIL', accountCodes:[''], childLineCodes:[], sign:1};
export const movement = {id:'', amountCents:'0', date:'', reference:''};
export const specialEmployee = {
  employeeId:'', automaticDates:true,terminationDate:'',countThroughDate:'',excludedMonths:'',dependentCount:0, installment:'FINAL', advancePaidCents:'0', otherDeductionsCents:'0', alimonyCents:'0', alimonyThirteenthCents:'0', priorSocialBaseCents:'0', priorSocialWithheldCents:'0', fgtsFineBaseCents:'0', days:0, avos:12, workedDays:0, thirteenthAvos:0, vacationDays:0,
  noticeDays:0, averageVariableCents:'0', terminationCode:''
};

export const fiscalMetadata={operation:'',cfop:'',ncm:'',cest:'',cst:'',csosn:'',origin:'',destination:'',serviceCode:'',customerType:'',taxClass:'',reformCst:'',isClass:'',cnae:'',supplierRegime:''};
export const newTaxItem=():FormData=>({
  description:'',sku:'',direction:'',grossCents:'0',quantityMilli:'',unit:'',metadata:{...fiscalMetadata},
  accumulator:'',purpose:'',municipalityCode:'',openingStockMilli:'',
  reformBaseCents:'',isBaseCents:'',ibsCents:'',cbsCents:'',isCents:'',ibsSimplesCents:'',cbsSimplesCents:'',
  icmsBaseCents:'',ipiBaseCents:'',pisBaseCents:'',cofinsBaseCents:'',issBaseCents:'',
  taxableBaseCents:'',icmsCents:'',ipiCents:'',pisCents:'',cofinsCents:'',issCents:'',issWithheldCents:''
});
export const newFiscalDocument=():FormData=>({
  sourceDocumentId:'',documentType:'NFE',documentKey:'',documentNumber:'',series:'',issuerCnpj:'',recipientCnpj:'',
  issuedAt:'',competence:'',grossAmountCents:'0',taxAmountCents:'0',contentHash:'',normalizedPayload:{items:[newTaxItem()]}
});

/** The 12 months counted in the revenue of the Simples. From 2027 on they end two months before (CGSN 190/2026, art. 21, II, a). */
export function revenueWindow(month:string){
  const [year=0,number=0]=month.split('-').map(Number),shift=month>='2027-01'?2:1;
  const at=(back:number)=>{const n=year*12+number-1-back;return String(n%12+1).padStart(2,'0')+'/'+Math.floor(n/12);};
  return at(shift+11)+' a '+at(shift);
}

export const actions = {
  comparePeriod: operation('Contábil · Comparar competência fechada dos três módulos', 'POST', 'accounting/periods/compare', {establishmentId:'UUID-ESTABELECIMENTO',competence:'2026-12'}),
  accountingJournal: operation('Contábil · Validar lançamento', 'POST', 'accounting/journals/validate', {establishmentId:'UUID-ESTABELECIMENTO',competence:'2026-12',entryDate:'2026-12-31',description:'Lançamento contábil',lines:[{accountCode:'1.1.01',debitCents:'100000',creditCents:'0'},{accountCode:'3.1.01',debitCents:'0',creditCents:'100000'}]}),
  accountingReverse: operation('Contábil · Criar estorno', 'POST', 'accounting/journals/:id/reverse', {entryDate:'2027-01-05',reason:'Correção documentada'}),
  accountingFiscalPost: operation('Contábil · Integrar apuração fiscal aprovada', 'POST', 'accounting/source-postings/fiscal/:id', {entryDate:'2026-12-31',debitAccountCode:'',creditAccountCode:'',creditDebitAccountCode:'',creditCreditAccountCode:''}),
  accountingAdvancePost: operation('Contábil · Lançar crédito da antecipação paga', 'POST', 'accounting/source-postings/advance/:id', {icmsCreditAccount:'',anticipationAccount:''}),
  accountingPayrollPost: operation('Contábil · Integrar folha fechada', 'POST', 'accounting/source-postings/payroll/:id', {entryDate:'2026-12-31',advanceAccount:'',salaryExpenseAccount:'',employerChargeExpenseAccount:'',netPayableAccount:'',deductionsPayableAccount:'',employerChargesPayableAccount:''}),
  accountingDepreciationApprove: operation('Contábil · Aprovar depreciação', 'POST', 'accounting/depreciations/:id/approve', {}),
  accountingDepreciationPost: operation('Contábil · Integrar depreciação aprovada', 'POST', 'accounting/source-postings/depreciation/:id', {entryDate:'2026-12-31',expenseAccountCode:'5.1.3',accumulatedDepreciationAccountCode:'1.2.9'}),
  accountingClose: operation('Contábil · Fechar competência', 'POST', 'accounting/periods/close', {establishmentId:'UUID-ESTABELECIMENTO',competence:'2026-12'}),
  accountingAccounts: operation('Contábil · Consultar plano de contas', 'GET', 'accounting/chart-of-accounts'),
  accountingAccountCreate: operation('Contábil · Cadastrar conta', 'POST', 'accounting/chart-of-accounts', {
    accountCode:'', accountName:'', accountType:'ASSET', normalSide:'DEBIT'
  }),
  accountingJournals: operation('Contábil · Consultar lançamentos', 'GET', 'accounting/journals'),
  accountingApprove: operation('Contábil · Aprovar lançamento', 'POST', 'accounting/journals/:id/approve'),
  accountingExecutionApprove: operation('Contábil · Aprovar demonstrativo ou conciliação', 'POST', 'accounting/executions/:id/approve'),
  accountingPost: operation('Contábil · Postar lançamento aprovado', 'POST', 'accounting/journals/:id/post'),
  accountingBalance: operation('Contábil · Gerar balancete', 'POST', 'accounting/trial-balance', {
    establishmentId:'', competence:''
  }),
  accountingStatement: operation('Contábil · Calcular demonstrativo', 'POST', 'accounting/statements/calculate', {
    establishmentId:'', competence:'', statementType:'BALANCE_SHEET', mapping:[statementLine]
  }),
  accountingAsset: operation('Contábil · Cadastrar imobilizado', 'POST', 'accounting/fixed-assets', {
    establishmentId:'', assetCode:'', description:'', acquisitionDate:'', costCents:'0', residualCents:'0', usefulLifeMonths:1
  }),
  accountingDepreciate: operation('Contábil · Calcular depreciação', 'POST', 'accounting/fixed-assets/:id/depreciation', {
    competence:'', monthsInService:1
  }),
  accountingReconcile: operation('Contábil · Conciliar extrato e razão', 'POST', 'accounting/reconciliations/calculate', {
    establishmentId:'', competence:'', accountCode:'',dateToleranceDays:0, bank:[movement], replacesExecutionId:'',reason:''
  }),
  accountingDepreciations: operation('Contábil · Consultar depreciações', 'GET', 'accounting/depreciations'),
  accountingSourcePostings: operation('Contábil · Consultar integrações', 'GET', 'accounting/source-postings'),
  payrollCalculate: operation('DP · Calcular folha mensal ou complementar', 'POST', 'payroll/calculate', {employerId:'UUID-EMPREGADOR',rulePackCode:'PAYROLL-2026',competence:'2026-12',runType:'MONTHLY',originalRunId:'',includeApprovedTimeEntries:true,employees:[{employeeId:'UUID-COLABORADOR',dependentCount:0,advancePaidCents:'0',correctedSalaryCents:'0',events:[]}]}),
  partnerPay: operation('DP · Calcular pró-labore','POST','payroll/special-runs/calculate',{employerId:'',rulePackCode:'',competence:'2026-12',runType:'PRO_LABORE',employees:[{employeeId:'',grossCents:'0',otherContributionBaseCents:'0',dependentCount:0,otherDeductionsCents:'0'}]}),
  payrollSpecial: operation('DP · Calcular férias, 13º ou rescisão', 'POST', 'payroll/special-runs/calculate', {employerId:'UUID-EMPREGADOR',rulePackCode:'PAYROLL-2026',competence:'2026-12',runType:'VACATION',employees:[specialEmployee]}),
  payrollTimeEntry: operation('DP · Registrar apontamento', 'POST', 'payroll/employees/:id/time-entries', {workDate:'2026-12-01',rubricCode:'OVERTIME_50',quantityMilli:1000,notes:'Uma hora apontada em milésimos'}),
  payrollTimeReview: operation('DP · Aprovar/rejeitar apontamento', 'POST', 'payroll/time-entries/:id/review', {decision:'approved'}),
  payrollLeave: operation('DP · Solicitar férias/afastamento', 'POST', 'payroll/employees/:id/leave-periods', {leaveType:'VACATION',startsOn:'2027-01-10',endsOn:'2027-01-24',requestedDays:15}),
  payrollLeaveReview: operation('DP · Aprovar/rejeitar férias/afastamento', 'POST', 'payroll/leave-periods/:id/review', {decision:'approved'}),
  payrollClose: operation('DP · Fechar competência', 'POST', 'payroll/periods/close', {employerId:'UUID-EMPREGADOR',competence:'2026-12'}),
  payrollEmployee: operation('DP · Cadastrar colaborador e categoria laboral', 'POST', 'payroll/employers/:id/employees', {employeeCode:'EMP-0001',fullName:'Nome do colaborador',cpf:'00000000000',admissionDate:'2026-01-01',monthlySalaryCents:'250000',categoryCode:'ADMINISTRATIVO'}),
  payrollEmployeeCategory: operation('DP · Atualizar categoria laboral do colaborador', 'PATCH', 'payroll/employees/:id/category', {categoryCode:'ADMINISTRATIVO'}),
  collectiveAgreement: operation('DP · Cadastrar convenção/acordo coletivo', 'POST', 'payroll/collective-agreements', {employerId:'UUID-EMPREGADOR',agreementCode:'CCT-2026-01',instrumentType:'CCT',unionName:'Sindicato da categoria',categoryCode:'ADMINISTRATIVO',registrationNumber:'REGISTRO-MTE',validFrom:'2026-01-01',validTo:'2026-12-31',baseDate:'2026-05-01',sourceDocumentId:'UUID-DOCUMENTO-GED',rules:{generalAdjustmentBps:500,minimumSalaryCents:'180000',progressionMode:'CUMULATIVE',progressions:[{code:'BIENIO',minimumServiceMonths:24,adjustmentBps:200},{code:'TRIENIO',minimumServiceMonths:36,adjustmentBps:300}],additionalRubrics:[{code:'ADICIONAL_CCT',description:'Adicional previsto em CCT',rateBps:1000,minimumServiceMonths:0,repeatEveryMonths:0,maximumOccurrences:0,reflections:{VACATION:false,THIRTEENTH:false,TERMINATION:false},nature:'EARNING',incidences:{socialSecurity:true,incomeTax:true,fgts:true}}]}}),
  collectiveAgreementApprove: operation('DP · Aprovar convenção/acordo coletivo', 'POST', 'payroll/collective-agreements/:id/approve', {}),
  collectiveAgreementActivate: operation('DP · Ativar convenção/acordo coletivo', 'POST', 'payroll/collective-agreements/:id/activate', {}),
  salaryAdjustment: operation('DP · Simular reajuste salarial', 'POST', 'payroll/salary-adjustments', {employeeId:'UUID-COLABORADOR',agreementId:'UUID-ACORDO-ATIVO',effectiveDate:'2026-05-01',reason:'Reajuste e progressão previstos no instrumento coletivo'}),
  salaryAdjustmentApprove: operation('DP · Aprovar reajuste salarial', 'POST', 'payroll/salary-adjustments/:id/approve', {}),
  salaryAdjustmentApply: operation('DP · Aplicar reajuste aprovado', 'POST', 'payroll/salary-adjustments/:id/apply', {}),
  payrollEmployer: operation('DP · Cadastrar empregador', 'POST', 'payroll/employers', {establishmentId:'', payrollCode:''}),
  payrollAgreements: operation('DP · Consultar instrumentos coletivos', 'GET', 'payroll/collective-agreements'),
  payrollAdjustments: operation('DP · Consultar reajustes', 'GET', 'payroll/salary-adjustments'),
  payrollEmployeeEvent: operation('DP · Registrar evento trabalhista', 'POST', 'payroll/employees/:id/events', {
    eventCode:'', effectiveDate:'', sourceDocumentId:''
  }),
  payrollEvents: operation('DP · Consultar eventos do colaborador', 'GET', 'payroll/employees/:id/events'),
  payrollEventValidate: operation('DP · Validar evento', 'POST', 'payroll/employment-events/:id/validate'),
  payrollEventApprove: operation('DP · Aprovar evento', 'POST', 'payroll/employment-events/:id/approve'),
  payrollEmployees: operation('DP · Consultar colaboradores do empregador', 'GET', 'payroll/employers/:id/employees'),
  payrollRuns: operation('DP · Consultar folhas', 'GET', 'payroll/runs'),
  payrollDetails: operation('DP · Detalhar folha', 'GET', 'payroll/runs/:id'),
  payrollTimeEntries: operation('DP · Consultar apontamentos', 'GET', 'payroll/time-entries'),
  payrollLeaves: operation('DP · Consultar férias e afastamentos', 'GET', 'payroll/leave-periods'),
  payrollReconcile: operation('DP · Conferir folha fechada com eSocial, FGTS Digital e DCTFWeb', 'POST', 'payroll/runs/:id/reconcile', {competence:'2026-12',esocialInssCents:'0',esocialIrrfCents:'0',fgtsDigitalCents:'0',dctfPayrollCents:'0'}),
  fiscalReject: operation('Fiscal · Devolver apuração para correção', 'POST','fiscal/assessments/:id/reject',{reason:''}),
  payrollReject: operation('DP · Devolver folha para correção', 'POST','payroll/runs/:id/reject',{reason:''}),
  payrollRunApprove: operation('DP · Aprovar folha', 'POST', 'payroll/runs/:id/approve'),
  terminationClose: operation('DP · Fechar rescisão aprovada e encerrar vínculos', 'POST', 'payroll/runs/:id/close-termination',{confirmTermination:false}),
  payrollRunClose: operation('DP · Fechar folha aprovada', 'POST', 'payroll/runs/:id/close'),
  fiscalFromBatch: operation('Fiscal · Apurar tributo pelo lote validado','POST','fiscal/calculate',{establishmentId:'',rulePackCode:'',competence:'2026-12',regimeCode:'',jurisdiction:{type:'FEDERAL',code:'BR'},documentBatchId:'',taxCode:'',rbt12Cents:'0',fs12Cents:'0',sublimitStatus:'',useBatchItems:true}),
  fiscalCalculate: operation('Fiscal · Calcular apuração', 'POST', 'fiscal/calculate', {establishmentId:'UUID-ESTABELECIMENTO',rulePackCode:'FISCAL-2026',competence:'2026-12',regimeCode:'GENERAL',jurisdiction:{type:'FEDERAL',code:'BR'},items:[{lineId:'',ruleCode:'',amountCents:'0',rbt12Cents:'0',fs12Cents:'0',quantityMilli:'0',unit:'',accountingLossCents:'0',additionsCents:'0',exclusionsCents:'0',lossCarryforwardCents:'0',metadata:fiscalMetadata}]}),
  fiscalBatch: operation('Fiscal · Receber lote de documentos', 'POST', 'fiscal/documents/batches', {establishmentId:'UUID-ESTABELECIMENTO',competence:'2026-12',sourceCode:'PORTAL',documents:[newFiscalDocument()]}),
  fiscalReview: operation('Fiscal · Validar/rejeitar documento', 'POST', 'fiscal/documents/:id/review', {decision:'validated',message:''}),
  fiscalObligation: operation('Fiscal · Criar obrigação', 'POST', 'fiscal/obligations', {establishmentId:'UUID-ESTABELECIMENTO',competence:'2026-12',obligationCode:'OBRIGACAO-CODIGO',jurisdictionType:'FEDERAL',dueDate:'2027-01-20'}),
  fiscalObligationTransition: operation('Fiscal · Avançar obrigação', 'POST', 'fiscal/obligations/:id/transition', {status:'in_progress',preparedDocumentId:'',receiptDocumentId:'',externalProtocol:''}),
  fiscalClose: operation('Fiscal · Fechar competência', 'POST', 'fiscal/periods/close', {establishmentId:'UUID-ESTABELECIMENTO',competence:'2026-12'}),
  fiscalAssessments: operation('Fiscal · Consultar apurações', 'GET', 'fiscal/assessments'),
  fiscalApprove: operation('Fiscal · Aprovar apuração', 'POST', 'fiscal/assessments/:id/approve'),
  fiscalBatches: operation('Fiscal · Consultar lotes', 'GET', 'fiscal/documents/batches'),
  fiscalDocuments: operation('Fiscal · Consultar documentos', 'GET', 'fiscal/documents'),
  fiscalObligations: operation('Fiscal · Consultar obrigações', 'GET', 'fiscal/obligations'),
  rulesList: operation('Regras · Consultar pacotes e versões', 'GET', 'rules/packs'),
  rulesCreate: operation('Regras · Cadastrar pacote', 'POST', 'rules/packs', {
    code:'', name:'', departmentCode:'FISCAL', regimeCode:'GENERAL', jurisdictionType:'FEDERAL', jurisdictionCode:'BR'
  }),
  rulesVersion: operation('Regras · Adicionar versão', 'POST', 'rules/packs/:id/versions', {
    versionNumber:1, validFrom:'', validTo:'', sourceReferences:[{title:'',url:'',checkedAt:''}]
  }),
  rulesApprove: operation('Regras · Aprovar versão', 'POST', 'rules/versions/:id/approve'),
  rulesActivate: operation('Regras · Ativar versão', 'POST', 'rules/versions/:id/activate'),
  corporateValidate: operation('Societário · Abrir processo e validar checklist', 'POST', 'corporate/cases/validate', {establishmentId:'',rulePackCode:'CORPORATE-DEFAULT',caseType:'ALTERACAO_CONTRATUAL',openedAt:'2026-12-09',documents:[]}),
  corporateTransition: operation('Societário · Movimentar processo/protocolo', 'POST', 'corporate/cases/:id/transition', {status:'protocolled',externalSystem:'',externalProtocol:'',note:''}),
  corporateCases: operation('Societário · Consultar processos', 'GET', 'corporate/cases'),
  corporateDocument: operation('Societário · Anexar documento ao processo', 'POST', 'corporate/cases/:id/documents', {
    requirementCode:'', documentId:''
  }),
  corporateReview: operation('Societário · Revisar documento do processo', 'POST', 'corporate/cases/:id/documents/:documentId/review', {
    decision:'validated', notes:''
  }),
  corporateProtocols: operation('Societário · Consultar protocolos do processo', 'GET', 'corporate/cases/:id/protocols'),
};

/** Documents attached to a corporate case. Feeds the list of the review form. */
export const corporateDocumentsAction = operation('Societário · Documentos do processo', 'GET', 'corporate/cases/:id/documents');

export type ActionKey = keyof typeof actions;

function recordId(value: string) {
  const id = value.trim();
  if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id)) {
    throw new Error('Informe um UUID válido para cada identificador solicitado.');
  }
  return id;
}

export function payrollFields(key:ActionKey,form:FormData):FormData {
  if(!['payrollSpecial','payrollCalculate'].includes(key)||!Array.isArray(form.employees))return form;
  const run=String(form.runType);
  const common=['employeeId','dependentCount','advancePaidCents','averageVariableCents','otherDeductionsCents','alimonyCents'];
  const prior=['priorSocialBaseCents','priorSocialWithheldCents'];
  const visible:Record<string,string[]>={
    VACATION:[...common,...prior,'days'],
    THIRTEENTH:[...common,'automaticDates','countThroughDate','excludedMonths','installment','avos'],
    TERMINATION:[...common,...prior,'alimonyThirteenthCents','terminationDate','automaticDates','excludedMonths','fgtsFineBaseCents','workedDays','thirteenthAvos','vacationDays','noticeDays','terminationCode'],
    MONTHLY:['employeeId','dependentCount','events','advancePaidCents'],
    COMPLEMENTARY:['employeeId','correctedSalaryCents','events']
  };
  const fields=visible[run];
  if(!fields)throw new Error('Tipo de folha inválido.');
  const result:FormData={...form,employees:form.employees.map(item=>{
    const original=item as FormData;
    const hidden=original.automaticDates?['avos','thirteenthAvos','workedDays']:['countThroughDate','excludedMonths'];
    return Object.fromEntries(fields.filter(k=>k in original&&!hidden.includes(k)).map(k=>[k,original[k]!]));
  })};
  if(run!=='COMPLEMENTARY')delete result.originalRunId;
  if(run==='COMPLEMENTARY')delete result.includeApprovedTimeEntries;
  return result;
}

export function departmentRequest(key: ActionKey, target: string, document: string, data: JsonValue, attachment?: string) {
  const action = actions[key];
  let path = action.path;
  if (action.target) path = path.replace(':id', recordId(target));
  if (key === 'corporateReview') path = path.replace(':documentId', recordId(document));
  if (action.method === 'GET') return {path, method: action.method, body: undefined};
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Dados inválidos.');
  const body = payrollFields(key,{...data});
  if (key === 'comparePeriod' || key === 'rulesVersion' || key === 'payrollEmployeeEvent') {
    if (!attachment) throw new Error('Escolha o arquivo JSON com os dados da operação.');
    let content: JsonValue;
    try {
      content = JSON.parse(attachment);
    } catch {
      throw new Error('O conteúdo do arquivo precisa ser JSON válido.');
    }
    if (!content || Array.isArray(content) || typeof content !== 'object') {
      throw new Error('O arquivo precisa conter um objeto JSON.');
    }
    body[key === 'comparePeriod' ? 'reference' : key === 'rulesVersion' ? 'rules' : 'payload'] = content;
  }
  for (const field of ['replacesExecutionId','documentBatchId','preparedDocumentId','receiptDocumentId','sourceDocumentId','externalProtocol','validTo','sublimitStatus']) {
    if (body[field] === '') delete body[field];
  }
  if(key==='fiscalReview'&&(body.decision!=='validated'||!Array.isArray(body.corrections)||!body.corrections.length))delete body.corrections;
  if(key==='fiscalBatch'){
    body.documents=(body.documents as FormData[]).map(doc=>{
      const payload=doc.normalizedPayload as FormData;
      const result={...doc};
      for(const field of ['documentNumber','series','issuerCnpj','recipientCnpj']){
        if(!result[field])delete result[field];
      }
      if(Array.isArray(payload?.items)){
        if(!payload.items.length)throw new Error('Inclua os itens do documento.');
        const items=(payload.items as FormData[]).map(item=>{
          if(!String((item.metadata as FormData)?.operation??'').trim())throw new Error('Informe a natureza de cada operação.');
          return Object.fromEntries(Object.entries(item).filter(([,v])=>v!==''));
        });
        if(items.reduce((total,item)=>total+BigInt(String(item.grossCents)),0n)!==BigInt(String(doc.grossAmountCents)))
          throw new Error('A soma dos itens deve ser igual ao valor bruto do documento.');
        result.normalizedPayload={...payload,items};
      }
      return result;
    });
  }
  if (key === 'fiscalObligationTransition') {
    if (body.status !== 'prepared') delete body.preparedDocumentId;
    if (body.status !== 'transmitted') {
      delete body.receiptDocumentId;
      delete body.externalProtocol;
    }
  }
  return {path, method:action.method, body};
}
