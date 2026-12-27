# Conferência da folha, do Fiscal e do Contábil

A atualização de 26/12/2026 trata os casos P1 a P3, F1 a F4 e C1 a C4 do diagnóstico local. Os controles valem para operações novas. O sistema preserva os fechamentos históricos e mantém a exigência de revisão independente.

## Folha

1. Selecione empresa e competência. Em **Férias e afastamentos**, abra a matrícula em **Dias por vínculo**. Confira as datas, aprove ou rejeite pedidos pendentes e evite intervalos sobrepostos. O calendário conta dias corridos e mostra as verbas após o cálculo.
2. Para conceder férias, use o pedido aprovado. Deixe os dias em zero para aproveitar o intervalo do mês. Termine as férias antes da mensal. Sem concessão, informar dias positivos produz apenas uma simulação, sem folha para aprovar. Separe concessões e simulações em envios diferentes.
3. Confira a memória da mensal. A licença `UNPAID` reduz o salário pelos dias dentro do vínculo e do mês. Um mês inteiro afastado zera o salário-base. O pacote define `unpaidProration` como `CALENDAR_DAYS` por padrão ou `FIXED_30`. A proporcionalidade das férias usa `vacationProration`. Para os demais motivos, o pacote precisa definir `leaveTreatment` por motivo como `PAID` ou `UNPAID`. Sem tratamento definido, o cálculo é bloqueado. O fechamento exige que a mensal fechada identifique os períodos aprovados.
4. No 13º automático, a primeira parcela usa o último dia da competência por padrão. A opção `events.thirteenth.advanceProjection` admite `COMPETENCE` ou `YEAR_END`. Uma data de corte explícita prevalece. Confira os avos e as exclusões na memória. A quitação recupera a primeira parcela fechada do mesmo ano e vínculo.

## Fiscal

- Revise cada documento. Rejeições exigem motivo. Em um lote com parte dos documentos rejeitada, somente os validados entram na apuração. Confira o arquivo ativo, sua verificação e o hash no GED.
- Use **Apurar tributo pelo lote validado** para que os itens venham da origem. A prévia é informativa. O fechamento exige cobertura dos lotes e tributos identificados e resolução das pendências. Um lançamento manual não comprova a apuração de um lote.
- Em lançamentos manuais, use um identificador estável para cada operação. O mesmo identificador com espaços externos ou diferenças de maiúsculas é tratado como reenvio no mesmo estabelecimento, mês, jurisdição e tributo. Operações distintas podem ter o mesmo valor. Se houver erro em uma apuração pendente, solicite devolução com motivo e recalcule pela mesma origem.
- O campo `roundingScope` do pacote define `PERIOD` ou `BATCH` por tributo. A regra progressiva do Simples usa a competência por padrão. Os demais métodos mantêm o agrupamento por lote e o arredondamento próprio de cada regra. Para o cálculo acumulado, a prévia agrupa lotes pendentes. Após aprovação, novos lotes aproveitam as bases anteriores da mesma versão e lançam apenas o acréscimo. Confira a receita e a folha de referência antes de aprovar.

## Contábil

1. Em **Revisão e fechamento**, verifique os links para os módulos com movimento em aberto. Feche essas origens, integre os valores pendentes, revise e poste os lançamentos. A ausência de movimento dispensa criar folhas ou apurações fictícias.
2. Em **Conciliação**, escolha uma conta com movimentos postados e informe o extrato. Use o sinal do razão, positivo para débito e negativo para crédito. Confira data, valor, referência e eventuais ambiguidades. Para corrigir, use **Substituir**, informe o motivo e encaminhe o novo resultado à revisão. O histórico preserva a tentativa anterior.
3. Confira balanço, DRE e fluxo de caixa. Se os lançamentos das contas mapeadas mudaram, confira a diferença, use **Gerar nova versão** e solicite nova aprovação. Um lançamento retroativo que afetaria uma demonstração já encerrada é bloqueado.
4. A nova versão mantém o vínculo com a anterior. Uma aprovação histórica permanece registrada. O fluxo de substituição opera em competência aberta e não reabre meses encerrados.

## Verificação técnica

Use o ambiente local de teste com os pacotes DEMO26 e dois usuários de controle. Aponte `DATABASE_URL` para uma cópia isolada da base antes dos testes de integração. Execute `pnpm build`, `pnpm typecheck` e `pnpm test`. Os comandos `pnpm test:closing` e `pnpm test:departments` usam a API compilada e revertem os dados dos cenários. O primeiro aceita um prefixo de caso, como `node scripts/check-closing.mjs C2`.

Com os serviços locais ativos, `pnpm test:ui` usa operações simuladas nos formulários de edição. `pnpm test:2026` usa dados de controle simulados e `pnpm test:2026:live` confere leituras e exportações das empresas de controle da instalação.

Os testes verificam os pacotes de exemplo e os cenários descritos. Tratamentos por faixa de dias ou mudança de responsável pelo pagamento, regras específicas de convenções e regimes, retificação de períodos fechados e transmissões oficiais exigem validação própria. Nenhuma regra ativa de cliente foi alterada pela atualização.
