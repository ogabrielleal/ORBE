# Projeto das telas departamentais do ORBE

Consulte também o [mapa de menus, integrações e acesso ao portal](MENUS_E_PORTAL.md).

## Como navegar

O início oferece os quatro departamentos. O [Societário](http://localhost:3000/departments/operations?view=corporateValidate) abre os processos de legalização. Os outros três abrem painéis por empresa e competência. No computador, escolha a rotina à esquerda. No celular, use a lista **Rotinas de** abaixo da competência. **Módulos** abre a navegação geral sem ocupar a área de trabalho do painel.

Cada rotina tem endereço próprio. Por exemplo, [Pessoal → Férias e afastamentos](http://localhost:3000/departments/operations?module=payroll&routine=vacations). O link identifica a rotina. Confira a empresa e o mês selecionados antes de agir. Em **Fechamento do mês**, cada atalho abre a revisão e exige ação explícita para concluir um fechamento.

Para conhecer os dois cadastros de teste e ver os valores por competência, consulte o [roteiro de conferência dos controles](HOMOLOGACAO_2026.md#onde-consultar-os-controles-gravados). Os atalhos **Meses com movimento** seguem a empresa e o módulo selecionados.

Na página inicial, escolha [Pessoal](http://localhost:3000/departments/operations?module=payroll), [Contábil](http://localhost:3000/departments/operations?module=accounting) ou [Fiscal](http://localhost:3000/departments/operations?module=fiscal). O topo reúne empresa, competência e troca de módulo. Em telas pequenas, escolha a rotina na lista do departamento.

- **Visão geral** reúne indicadores clicáveis. Cada indicador abre a rotina correspondente.
- **Todas as empresas** também fica no seletor de empresas. Compara os estabelecimentos ativos do escritório na mesma competência. Use **Abrir** na linha para consultar uma empresa.
- **Relatórios** permite alternar a consulta, filtrar os registros e exportar em CSV ou imprimir. Na impressão, escolha o destino PDF do navegador. O arquivo inclui todas as páginas do filtro. A carteira tem uma linha de total geral.
- **Relatórios → Conferência da competência** compara os valores da empresa com os detalhamentos e a carteira. O CSV inclui as diferenças. Para o confronto externo, consulte a [conferência de 2026](HOMOLOGACAO_2026.md).
- **Configurações** guarda os padrões por empresa. Em **Pacotes de regras**, confira o departamento, a vigência e a aprovação da versão. A configuração de padrões requer as permissões de folha e de gestão de regras.
- Um traço indica que o resultado está indisponível. A ausência de uma permissão específica pode limitar uma consulta. A consulta da carteira inclui valores em revisão e não substitui o fechamento.

## Pessoal

| Rotina | Fluxo e resultado |
|---|---|
| Funcionários e admissão | Cadastre o empregador, escolha **Admitir funcionário**, informe os dados e confira a matrícula em **Admissões**. Os relatórios usam matrículas e códigos de empregador. A remuneração exibida na lista é a atual do cadastro. |
| Folha mensal | Separe folha mensal e complementar. Confira a base, o empregado e as verbas. Consulte proventos, descontos, líquido e encargos por folha. |
| Adiantamento salarial | Informe o percentual em Configurações ou no simulador. Confira a base e o valor arredondado em centavos. Após o pagamento, marque a confirmação e leve o desconto à folha. A simulação não cria um pagamento bancário nem um título financeiro. |
| Férias e afastamentos | Solicite e revise o período. Para usar as férias aprovadas, deixe os dias em zero no cálculo. Confira os valores e o fechamento antes da folha mensal. |
| 13º salário | Escolha **Calcular 1ª parcela** ou **Calcular quitação**. A primeira parcela fechada é recuperada pelo motor. Os indicadores usam os líquidos das parcelas. |
| Rescisão | Selecione matrícula, data, perfil, médias e demais bases. Revise a memória antes de fechar o desligamento. |
| Pró-labore | Selecione a matrícula do sócio e o valor padrão. Confira base de outros vínculos e descontos. |
| Impostos e encargos | Compare INSS retido, IRRF e FGTS por processamento ou matrícula. O FGTS integra os encargos exibidos. Evite somá-lo novamente. |
| Jornada e eventos | Registre e revise apontamentos. Consulte as rubricas e os eventos registrados. |
| Sindicatos e convenções | Confira instrumento, categoria, vigência, progressões e adicionais. Configure biênio, triênio ou quinquênio conforme o instrumento aplicável. A simulação e a aplicação de reajuste têm ações independentes. |
| Revisão e fechamento | Confira o estado de cada processamento, devolva para correção ou aprove e feche com o responsável autorizado. |

O total de líquido mensal da carteira considera apenas as folhas mensais. Férias, complementares, rescisões, pró-labore e 13º têm consultas próprias. O total de vínculos ao fim do mês exclui sócios e desligamentos ocorridos até o fim daquela competência.

## Contábil

| Rotina | Fluxo e resultado |
|---|---|
| Lançamentos e plano de contas | Cadastre contas, valide partidas, revise e poste. O diário identifica a situação de cada lançamento. |
| Balancete e razão | Confira o movimento postado por conta e os débitos e créditos no razão. Para processar um balancete, use **Gerar balancete**. |
| Balanço, DRE e DFC | Escolha a demonstração e informe o mapeamento de contas e subtotais. |
| Conciliação e imobilizado | Compare extrato e razão, cadastre bens, calcule a depreciação e revise os valores. |
| Integrações e fechamento | Integre as origens aprovadas, confira pendências e execute o fechamento. |

Os indicadores representam o movimento postado na competência. O saldo de abertura e o mapeamento da demonstração dependem da configuração contábil.

## Fiscal

| Rotina | Fluxo e resultado |
|---|---|
| Documentos e lotes | Receba documentos do GED, confira a origem e revise o lote. Consulte chave, data e valor. |
| Impostos e créditos | Selecione o tributo na prévia, confira base, débito e crédito e abra a apuração. |
| Apurações | Processe por lote validado ou informe os dados da apuração consolidada. A prévia não cria lançamentos. |
| Obrigações e prazos | Acompanhe vencimento e situação, cadastre a obrigação e registre sua evolução. |
| Revisão e fechamento | Revise, aprove ou devolva apurações e confira o fechamento do período. |

Na carteira e na prévia, o movimento documental exige lote completo, documentos validados e origem íntegra. Os saldos registrados separam créditos por empresa e tributo. Prévias ainda não registradas ficam fora dos totais da carteira.

## Demonstração e validação

Sem empresa ativa, dois exemplos permitem comparar empresas e explorar relatórios. As simulações de folha, imposto percentual e lançamentos usam valores e parâmetros fictícios. A rescisão demonstrativa contém saldo salarial e 13º proporcional. Os formulários de cadastro na demonstração exigem uma empresa real para gravar.

A [conferência dos motores](GUIA_CALCULOS.md) descreve as premissas de cálculo, as verificações com dados isolados e as etapas de homologação ainda necessárias. Obrigações oficiais, integrações bancárias e casos reais exigem validação específica.
