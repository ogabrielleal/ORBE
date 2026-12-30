// Official pages of the laws used in the calculation rules. The host must also be in OFFICIAL_HOSTS (apps/api/src/legal/fetch-source.ts).
const planalto = 'https://www.planalto.gov.br/ccivil_03/';
const saoPaulo = 'https://legislacao.fazenda.sp.gov.br/Paginas/';
const bahia = 'https://mbusca.sefaz.ba.gov.br/DITRI/';
export const LEGAL_SOURCES = [
  ['LC-214-2025', 'LC 214/2025 · IBS, CBS e Imposto Seletivo', planalto + 'leis/lcp/lcp214.htm', 'BR', ['IBS', 'CBS', 'IS']],
  ['LC-116-2003', 'LC 116/2003 · ISS', planalto + 'leis/lcp/lcp116.htm', 'BR', ['ISS']],
  ['LC-87-1996', 'LC 87/1996 · ICMS (Lei Kandir)', planalto + 'leis/lcp/lcp87.htm', 'BR', ['ICMS']],
  ['LC-123-2006', 'LC 123/2006 · Simples Nacional', planalto + 'leis/lcp/lcp123.htm', 'BR', ['SIMPLES']],
  ['CGSN-196-2026', 'Resolução CGSN 196/2026 · tabelas do Simples de 2027 e 2028', 'https://www.in.gov.br/web/dou/-/resolucao-cgsn-n-196-de-16-de-novembro-de-2026-745832719', 'BR', ['SIMPLES']],
  ['LEI-9249-1995', 'Lei 9.249/1995 · IRPJ e CSLL', planalto + 'leis/l9249.htm', 'BR', ['IRPJ', 'CSLL']],
  ['LEI-7689-1988', 'Lei 7.689/1988 · CSLL', planalto + 'leis/l7689.htm', 'BR', ['CSLL']],
  ['LC-224-2025', 'LC 224/2025 · acréscimo na presunção', planalto + 'leis/lcp/lcp224.htm', 'BR', ['IRPJ', 'CSLL']],
  ['LC-239-2026', 'LC 239/2026 · acréscimo na presunção', planalto + 'leis/lcp/lcp239.htm', 'BR', ['IRPJ', 'CSLL']],
  ['LEI-9715-1998', 'Lei 9.715/1998 · PIS', planalto + 'leis/l9715.htm', 'BR', ['PIS']],
  ['LEI-9718-1998', 'Lei 9.718/1998 · PIS e Cofins', planalto + 'leis/l9718.htm', 'BR', ['PIS', 'COFINS']],
  ['LEI-10637-2002', 'Lei 10.637/2002 · PIS não cumulativo', planalto + 'leis/2002/l10637.htm', 'BR', ['PIS']],
  ['LEI-10833-2003', 'Lei 10.833/2003 · Cofins não cumulativa', planalto + 'leis/2003/l10.833.htm', 'BR', ['COFINS']],
  ['RIPI-7212-2010', 'Decreto 7.212/2010 · Regulamento do IPI', planalto + '_ato2007-2010/2010/decreto/d7212.htm', 'BR', ['IPI']],
  ['LEI-11482-2007', 'Lei 11.482/2007 · tabela mensal do IRRF', planalto + '_ato2007-2010/2007/lei/l11482.htm', 'BR', ['IRRF']],
  ['LEI-15270-2025', 'Lei 15.270/2025 · redução do IRRF', planalto + '_ato2023-2026/2025/lei/l15270.htm', 'BR', ['IRRF']],
  ['RSF-22-1989', 'Resolução do Senado 22/1989 · ICMS interestadual', 'https://www2.camara.leg.br/legin/fed/ressen/1989/resolucao-22-19-maio-1989-481183-publicacaooriginal-1-pl.html', 'BR', ['ICMS']],
  ['RSF-13-2012', 'Resolução do Senado 13/2012 · ICMS de importados', planalto + '_ato2011-2014/2012/congresso/rsf-13-2012.htm', 'BR', ['ICMS']],
  ['RSF-61-2026', 'Resolução do Senado 61/2026 · CBS de referência', 'https://www2.camara.leg.br/legin/fed/ressen/2026/resolucao-61-10-dezembro-2026-800467-publicacaooriginal-182479-pl.html', 'BR', ['CBS']],
  ['COMUNICADO-CGIBS-2026', 'Comunicado da Receita e do Comitê Gestor de 23/12/2026', 'https://www.gov.br/fazenda/pt-br/canais_atendimento/imprensa/notas-conjuntas/comite-gestor-do-IBS-e-receita-federal-emitem-comunicado-conjunto-sobre-adiamento-da-reforma-tributaria', 'BR', ['IBS', 'CBS']],
  ['BA-LEI-7014-1996', 'Lei 7.014/1996 da Bahia · ICMS', bahia + 'leis/leis_estaduais/legest_1996_7014_icmscomnotas.pdf', 'BA', ['ICMS']],
  ['BA-RICMS-13780-2012', 'Decreto 13.780/2012 · RICMS da Bahia', bahia + 'normas_complementares/decretos/decreto_2012_13780_ricms_texto_2021.pdf', 'BA', ['ICMS']],
  ['BA-DEC-24942-2026', 'Decreto 24.942/2026 da Bahia · fim da substituição de produtos', bahia + 'normas_complementares/decretos/decreto_2026_24942.pdf', 'BA', ['ICMS']],
  ['SP-RICMS-ART-52', 'RICMS/SP · alíquotas (arts. 52 a 56-C)', saoPaulo + 'art052.aspx', 'SP', ['ICMS']],
  ['SP-RICMS-ART-63', 'RICMS/SP · crédito (art. 63)', saoPaulo + 'art063.aspx', 'SP', ['ICMS']],
  ['SP-RICMS-ART-115', 'RICMS/SP · recolhimentos especiais (art. 115)', saoPaulo + 'art115.aspx', 'SP', ['ICMS', 'DIFAL']],
  ['SP-RICMS-ART-268', 'RICMS/SP · substituição tributária (art. 268)', saoPaulo + 'art268.aspx', 'SP', ['ICMS']],
  ['SP-RICMS-ART-426A', 'RICMS/SP · antecipação (art. 426-A)', saoPaulo + 'art426a.aspx', 'SP', ['ICMS']],
  ['SP-SRE-59-2023', 'Portaria SRE 59/2023 · IVA-ST ajustado', saoPaulo + 'Portaria-SRE-59-de-2023.aspx', 'SP', ['ICMS']],
  ['SP-SRE-54-2026', 'Portaria SRE 54/2026 · fim da substituição de produtos', saoPaulo + 'Portaria-SRE-54-de-2026.aspx', 'SP', ['ICMS']],
  ['SP-CAPITAL-LEI-13701-2003', 'Lei 13.701/2003 da capital de São Paulo · ISS', 'https://legislacao.prefeitura.sp.gov.br/leis/lei-13701-de-24-de-dezembro-de-2003/consolidado', 'SP', ['ISS']]
].map(([code, title, url, jurisdiction, topics]) => ({code, title, url, jurisdiction, topics}));
