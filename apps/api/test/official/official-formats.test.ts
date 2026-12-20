import test from 'node:test';
import assert from 'node:assert/strict';
import { parseFiscalXml, validateEsocialEventXml, validateSpedText } from '../../src/official/official-formats.js';

const nfeXml = `<?xml version="1.0" encoding="UTF-8"?>
<nfeProc xmlns="http://www.portalfiscal.inf.br/nfe"><NFe><infNFe Id="NFe35261211222333000181550010000001231123456780"><ide><mod>55</mod><nNF>123</nNF><serie>1</serie><dhEmi>2026-12-10T12:00:00-03:00</dhEmi></ide><emit><CNPJ>11222333000181</CNPJ></emit><dest><CNPJ>11444777000161</CNPJ></dest><total><ICMSTot><vNF>100.00</vNF><vICMS>18.00</vICMS></ICMSTot></total></infNFe></NFe></nfeProc>`;

function validSped() {
  const rows = [
    '|0000|LECD|2026|',
    '|0001|0|',
    '|I001|0|',
    '|J001|0|',
    '|9001|0|',
    '|9900|0000|1|',
    '|9900|0001|1|',
    '|9900|I001|1|',
    '|9900|J001|1|',
    '|9900|9001|1|',
    '|9900|9900|8|',
    '|9900|9990|1|',
    '|9900|9999|1|',
    '|9990|11|',
    '|9999|15|'
  ];
  return rows.join('\r\n');
}

test('parses NF-e XML and normalizes values in integer cents', () => {
  const result = parseFiscalXml(nfeXml);
  assert.equal(result.kind, 'NFE');
  assert.equal(result.documentNumber, '123');
  assert.equal(result.competence, '2026-12');
  assert.equal(result.grossAmountCents, '10000');
  assert.equal(result.taxAmountCents, '1800');
  assert.equal(result.taxAmountBasis, 'V_ICMS');
  assert.equal(result.issuerCnpj, '11222333000181');
  assert.equal(result.accessKey, '35261211222333000181550010000001231123456780');
  assert.equal(result.xmlHash.length, 64);
});


test('accepts alphanumeric CNPJ and access key format introduced in 2026', () => {
  const xml = nfeXml
    .replace('35261211222333000181550010000001231123456780', '35261200ABCDEF000157550010000001231123456780')
    .replace('<CNPJ>11222333000181</CNPJ>', '<CNPJ>00ABCDEF000157</CNPJ>');
  const result = parseFiscalXml(xml);
  assert.equal(result.issuerCnpj, '00ABCDEF000157');
  assert.equal(result.accessKey, '35261200ABCDEF000157550010000001231123456780');
});

test('identifies NFC-e from model 65 and rejects an expected-kind mismatch', () => {
  const xml = nfeXml.replace('<mod>55</mod>', '<mod>65</mod>');
  assert.equal(parseFiscalXml(xml).kind, 'NFCE');
  assert.throws(() => parseFiscalXml(xml, 'CTE'), /not the requested CTE/);
});


test('parses CT-e XML and normalizes transport values', () => {
  const xml = `<cteProc><CTe><infCte Id="CTe35261211222333000181570010000004561234567890"><ide><nCT>456</nCT><serie>1</serie><dhEmi>2026-12-10T10:00:00-03:00</dhEmi></ide><emit><CNPJ>11222333000181</CNPJ></emit><dest><CNPJ>11444777000161</CNPJ></dest><vPrest><vTPrest>200.00</vTPrest></vPrest><imp><ICMS><ICMS00><vICMS>24.00</vICMS></ICMS00></ICMS></imp></infCte></CTe></cteProc>`;
  const result = parseFiscalXml(xml);
  assert.equal(result.kind, 'CTE');
  assert.equal(result.documentNumber, '456');
  assert.equal(result.grossAmountCents, '20000');
  assert.equal(result.taxAmountCents, '2400');
});

test('parses ABRASF NFS-e dates and amounts', () => {
  const xml = `<CompNfse><Nfse><InfNfse><Numero>77</Numero><DataEmissao>10/12/2026</DataEmissao><CodigoVerificacao>ABCD1234</CodigoVerificacao><ValoresNfse><ValorLiquidoNfse>95.00</ValorLiquidoNfse><ValorIss>5.00</ValorIss></ValoresNfse><PrestadorServico><IdentificacaoPrestador><Cnpj>11222333000181</Cnpj></IdentificacaoPrestador></PrestadorServico><TomadorServico><IdentificacaoTomador><CpfCnpj><Cnpj>11444777000161</Cnpj></CpfCnpj></IdentificacaoTomador></TomadorServico></InfNfse></Nfse></CompNfse>`;
  const result = parseFiscalXml(xml);
  assert.equal(result.kind, 'NFSE_ABRASF');
  assert.equal(result.issuedAt, '2026-12-10');
  assert.equal(result.grossAmountCents, '9500');
  assert.equal(result.taxAmountCents, '500');
  assert.equal(result.taxAmountBasis, 'ISS');
});

test('rejects XML with DTD and malformed markup', () => {
  assert.throws(() => parseFiscalXml('<!DOCTYPE x [<!ENTITY a "x">]><x>&a;</x>'), /DTD and entity/);
  assert.throws(() => parseFiscalXml('<NFe><infNFe></NFe>'), /Malformed XML/);
});

test('rejects unsupported fiscal XML layout', () => {
  assert.throws(() => parseFiscalXml('<root><document>123</document></root>'), /Unsupported fiscal XML/);
});

test('validates SPED structural records, totals and block 9', () => {
  const result = validateSpedText('ECD', validSped());
  assert.equal(result.validStructure, true);
  assert.equal(result.totalRecords, 15);
  assert.deepEqual(result.missingRecords, []);
  assert.deepEqual(result.countMismatches, []);
  assert.equal(result.handoff, 'PVA_REQUIRED');
});

test('blocks SPED with wrong 9999 record count', () => {
  const result = validateSpedText('ECD', validSped().replace('|9999|15|', '|9999|14|'));
  assert.equal(result.validStructure, false);
  assert.ok(result.warnings.some((warning) => warning.includes('Record 9999 declares')));
});

test('blocks SPED when 9900 counts disagree', () => {
  const result = validateSpedText('ECD', validSped().replace('|9900|0000|1|', '|9900|0000|2|'));
  assert.equal(result.validStructure, false);
  assert.ok(result.countMismatches.some((item) => item.recordCode === '0000'));
});

test('rejects SPED with missing required records or invalid delimiters', () => {
  assert.throws(() => validateSpedText('ECF', '|0000|x|\n|9999|2|'), /too short/);
  assert.throws(() => validateSpedText('ECD', '0000|x|\n|0001|0|\n|9999|3|'), /start and end/);
});

test('validates eSocial event envelope and flags missing XML signature', () => {
  const id = `ID${'1'.repeat(34)}`;
  const xml = `<eSocial xmlns="http://www.esocial.gov.br/schema/evt/evtAdmissao/v_S_01_03_00"><evtAdmissao Id="${id}"><ideEvento><indRetif>1</indRetif></ideEvento></evtAdmissao></eSocial>`;
  const result = validateEsocialEventXml(xml, 'S-2200');
  assert.equal(result.eventId, id);
  assert.equal(result.signaturePresent, false);
  assert.equal(result.transmissionAllowed, false);
  assert.equal(result.nextStep, 'SIGN_WITH_ICP_BRASIL_CERTIFICATE');
});

test('rejects eSocial XML with wrong event, invalid ID or DTD', () => {
  const id = `ID${'2'.repeat(34)}`;
  const wrongEvent = `<eSocial><evtTabEmpregador Id="${id}"/></eSocial>`;
  assert.throws(() => validateEsocialEventXml(wrongEvent, 'S-2200'), /Expected eSocial event/);
  assert.throws(() => validateEsocialEventXml('<!DOCTYPE eSocial><eSocial/>', 'S-2200'), /DTD and entity/);
  assert.throws(() => validateEsocialEventXml('<eSocial><evtAdmissao Id="bad"/></eSocial>', 'S-2200'), /36-character/);
});

test('parses NFS-e Nacional v1.02 DPS/NFS-e XML', () => {
  const xml = `<NFSe xmlns="http://www.sped.fazenda.gov.br/nfse" versao="1.02"><infNFSe Id="NFS12345678901234567890123456789012345678901234567890"><nNFSe>987</nNFSe><dhProc>2026-12-15T10:30:00-03:00</dhProc><emit><CNPJ>11222333000181</CNPJ></emit><toma><CNPJ>11444777000161</CNPJ></toma><valores><vServPrest><vServ>150.00</vServ></vServPrest><trib><tribMun><tribISSQN><vISSQN>7.50</vISSQN></tribISSQN></tribMun></trib></valores></infNFSe></NFSe>`;
  const result = parseFiscalXml(xml);
  assert.equal(result.kind, 'NFSE_NACIONAL');
  assert.equal(result.documentNumber, '987');
  assert.equal(result.issuedAt, '2026-12-15T10:30:00-03:00');
  assert.equal(result.grossAmountCents, '15000');
  assert.equal(result.taxAmountCents, '750');
  assert.equal(result.taxAmountBasis, 'ISS');
  assert.equal(result.issuerCnpj, '11222333000181');
  assert.equal(result.recipientCnpj, '11444777000161');
});

test('NFS-e Nacional preserves competence at a UTC date boundary and rejects invalid time', () => {
  const xml = `<NFSe xmlns="http://www.sped.fazenda.gov.br/nfse" versao="1.02"><infNFSe Id="NFS12345678901234567890123456789012345678901234567890"><nNFSe>987</nNFSe><dhProc>2026-12-31T23:30:00-03:00</dhProc><emit><CNPJ>11222333000181</CNPJ></emit><toma><CNPJ>11444777000161</CNPJ></toma><valores><vServPrest><vServ>150.00</vServ></vServPrest><trib><tribMun><tribISSQN><vISSQN>7.50</vISSQN></tribISSQN></tribMun></trib></valores></infNFSe></NFSe>`;
  const result = parseFiscalXml(xml);
  assert.equal(result.competence, '2026-12');
  assert.equal(result.normalized.issuedAt, result.issuedAt);
  assert.throws(() => parseFiscalXml(xml.replace('23:30:00', '27:30:00')), /valid timestamp/);
  assert.equal(result.kind, 'NFSE_NACIONAL');
  assert.equal(result.documentNumber, '987');
  assert.equal(result.issuedAt, '2026-12-31T23:30:00-03:00');
  assert.equal(result.grossAmountCents, '15000');
  assert.equal(result.taxAmountCents, '750');
  assert.equal(result.taxAmountBasis, 'ISS');
  assert.equal(result.issuerCnpj, '11222333000181');
  assert.equal(result.recipientCnpj, '11444777000161');
});
