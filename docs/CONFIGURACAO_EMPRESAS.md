# Configuração das empresas

Como preencher as configurações de cálculo e o cadastro com listas, notas já importadas e, se liberada, a consulta pública de CNPJ.

## Listas e busca

Em **Departamento → Configurações de cálculo**, clique no campo para ver as opções ou digite parte do nome ou do código.

| Campo | Origem da lista |
|---|---|
| Município do ISS | Tabela do IBGE guardada no ORBE |
| Pacote fiscal, regra e tributo | Pacotes com versão ativa. Os do regime da empresa aparecem primeiro |
| Regime e jurisdição | Preenchidos pelo pacote escolhido |
| Contas contábeis | Contas ativas do plano. As mais usadas em cada caso aparecem primeiro |
| Pacote de folha, rescisão e categoria | Pacotes ativos e categorias dos colaboradores |
| Obrigação estadual | Obrigações estaduais já cadastradas. Aceita um código novo |

Empregador e sócio são escolhidos pelo sistema quando há apenas um. Se uma lista não carregar ou estiver vazia, o campo aceita o código digitado.

O município do ISS é o padrão da empresa. O município informado em cada nota prevalece.

**Saldo credor inicial (Fiscal):** informe o mês e o saldo de cada imposto se a empresa já tinha crédito antes do primeiro mês apurado no ORBE. O modelo em lote não copia esse saldo.

## Configurar automaticamente

No Fiscal, o botão **Configurar automaticamente** lê até cinco NF-e/NFC-e e cinco NFS-e recentes emitidas pela empresa, além do cadastro. O popup mostra o valor, a nota de origem e o valor atual.

- Nada é gravado antes de **Confirmar e salvar**. A confirmação inclui as alterações já feitas no formulário.
- Um valor existente nunca vem marcado para troca.
- Se as notas divergem entre si ou do cadastro, a pessoa escolhe.
- **Lucro Real e Lucro Presumido sempre pedem confirmação.** A nota indica apenas regime normal.
- Município e inscrições da empresa só aparecem para quem pode alterar a carteira.

São ignoradas notas de outro emitente, rejeitadas, sem verificação de segurança concluída, maiores que 2 MB ou com XML inválido. Dados do destinatário não são usados.

## Configurar várias empresas

Em **Departamento → Configurações de cálculo**, abra **Situação das empresas**. A lista mostra o que falta em cada empresa ativa e o que merece conferência, como pacote de outro regime, pacote que vence em até 60 dias ou conta fora do plano ativo. **Configuração completa** indica só o preenchimento. Apurações e fechamentos são conferidos no painel de cada departamento.

**Aplicar modelo a várias empresas** copia os padrões já salvos de uma empresa para outras com o mesmo regime no cadastro. O popup mostra o valor atual e o novo antes de **Confirmar e salvar**.

| Grupo | Vem marcado | Origem |
|---|---|---|
| Pacote fiscal, regime, jurisdição e tributo | Sim | Modelo |
| Município do ISS e UF do livro | Sim | Cadastro de cada empresa |
| Pacote de folha, categoria e rescisão | Sim | Modelo |
| Empregador | Sim | Cadastro, quando há apenas um |
| Contas contábeis | Sim | Modelo |
| Regra fiscal | Não | Modelo. Depende da atividade da empresa |
| Percentual de adiantamento | Não | Modelo. Depende da convenção coletiva |

- Só os campos vazios são preenchidos. Para trocar valores, marque **Substituir valores diferentes do modelo** e escolha as empresas.
- Sócio e pró-labore nunca são copiados. Município, UF e empregador já preenchidos não são trocados.
- Pacote sem versão ativa, de outro regime ou de outra UF ou município não é copiado.
- São aceitas até 200 empresas por vez. Se uma for recusada ou tiver sido alterada em outra sessão, nenhuma é gravada.
- Cada departamento vê e aplica apenas os próprios campos. O histórico registra a empresa modelo e os campos alterados, sem os valores.
- Obrigação estadual, saldo a recuperar, rescisão, regra fiscal, sócio e município do ISS não contam como pendência, porque nem toda empresa usa.

## Outros módulos

| Onde | O que mudou |
|---|---|
| Comercial e Implantação | Oportunidade, item do checklist, lote, responsável, comprovante e pedido de Go-live escolhidos pelo nome |
| Contratos | Conta do cliente e serviço em lista. O prazo de atendimento é informado em horas; sem valor, o padrão é 72 |
| Escopo, questionário, centros de custo e outros campos livres | Linhas para preencher, no lugar do JSON |
| Perfis fiscal, contábil e de pessoal | Ao escolher o estabelecimento, o perfil salvo é carregado. CNAE com busca na tabela do IBGE |
| Usuários e parceiros | Pessoa, perfil e departamento em lista. Ao revogar, aparecem só os que a pessoa tem |
| Financeiro de clientes | Banco com busca por nome ou código, comprovante pelo nome do arquivo e contas do lote marcadas na lista, com o total |
| Tecnologia | Destinatário e relatório pelo nome |
| Regras do IRPF | Faixas, descontos e limites em reais e percentuais, no lugar do JSON |
| Societário | Processo, documento, exigência, empresa e pacote de regras em lista |

- Conteúdo salvo em formato mais complexo aparece bloqueado e é mantido como está.
- Quem não tem acesso a uma lista pode digitar o identificador.
- A lista de pessoas da plataforma mostra quem administra e as pessoas dos escritórios em que essa pessoa gere usuários. Para as demais, informe o identificador.
- As autorizações de suporte listadas são as vigentes do escritório escolhido no topo da tela.
- O campo de comprovante lista os 100 arquivos mais recentes. Para um arquivo anterior, informe o identificador.

### Regras anuais do IRPF

Em **Serviços adicionais → Regras do IRPF**, preencha o ano, o desconto simplificado, as faixas da tabela anual e as fontes. A última faixa nunca tem limite.

- **O sistema não sugere alíquotas.** Os valores vêm da fonte oficial e passam pela aprovação de outra pessoa antes da ativação.
- É obrigatório informar ao menos uma fonte, com título, endereço HTTPS e data da conferência.
- Um aviso aparece quando a parcela a deduzir difere em mais de R$ 1,00 da calculada pelas faixas. Ele não impede o cadastro.
- **Usar como base** copia uma versão salva para um novo rascunho. A data de conferência das fontes precisa ser informada de novo.
- O popup de cada versão mostra a tabela em reais, para quem aprova. Uma versão antiga com conteúdo fora do formulário aparece como foi salva.

### Societário

Ao revisar um documento, escolha o processo e depois um dos documentos anexados a ele. Os que aguardam revisão aparecem primeiro. A lista de processos traz os 200 mais recentes e só os que aceitam a ação.

O nome de um arquivo sensível ou de outro departamento aparece como **Documento restrito** para quem não tem acesso a ele. Para anexar, a lista mostra arquivos dos departamentos Societário e Geral, entre os 100 mais recentes a que a pessoa tem acesso.

## Quem pode alterar

A pessoa precisa gerir regras e calcular no departamento. Uma coordenação só do Fiscal altera os campos fiscais, sem receber nem modificar folha, pró-labore e contas. O histórico registra os campos alterados, sem os valores.

## Consulta de CNPJ

Em **Administração → Carteira → Novo estabelecimento**, a consulta preenche razão social, nome fantasia, município, UF, CNAEs e a opção pelo Simples ou MEI.

**Vem desligada.** Cada consulta informa a um terceiro, a BrasilAPI, qual empresa o escritório está cadastrando. Antes de ativar, obtenha a validação de Segurança, Jurídico e Compliance. Depois, defina no servidor e reinicie a API:

```dotenv
ORBE_CNPJ_LOOKUP=brasilapi
```

Sócios, telefone, e-mail e endereço são descartados na leitura e não são gravados nem enviados à tela. Um CPF no fim da razão social de empresário individual é removido. Há limite de cinco consultas por minuto por escritório, em cada processo da API, e cada consulta concluída fica na auditoria. A consulta não informa Lucro Real ou Presumido.

## Manutenção e testes

```powershell
node scripts/update-cities.mjs
```

Atualiza a lista de municípios pelo [serviço do IBGE](https://servicodados.ibge.gov.br/api/docs/localidades). Confira a diferença antes de publicar.

```powershell
node scripts/update-lists.mjs
```

Atualiza os bancos pelo [arquivo de participantes do STR](https://www.bcb.gov.br/content/estabilidadefinanceira/str1/ParticipantesSTR.csv), do Banco Central, e os CNAEs pelo [serviço do IBGE](https://servicodados.ibge.gov.br/api/docs/CNAE?versao=2).

```powershell
node scripts/check-sieg-disposable.mjs --setup
```

Verifica listas, permissões, sugestões e cadastro em uma cópia temporária do banco. Compile a API antes.

```powershell
node scripts/check-sieg-disposable.mjs --admin
```

Verifica as consultas usadas pelas listas da Administração e da Tecnologia, também em cópia temporária.

```powershell
node scripts/check-forms-ui.mjs
```

Percorre os formulários no navegador com registros fictícios, sem gravar. Exige a interface e a API em execução.

```powershell
node scripts/check-batch-ui.mjs
```

Verifica a configuração de várias empresas no navegador, com as mesmas condições.

```powershell
node scripts/check-irpf-corporate-ui.mjs
```

Verifica as regras do IRPF e as listas do Societário no navegador, também com registros fictícios.
