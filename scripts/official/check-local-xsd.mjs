import {strict as assert} from 'node:assert';
import {resolve} from 'node:path';
import {OfficialXsdValidator} from '../../apps/api/dist/official/official-xsd-validator.js';

process.env.ORBE_OFFICIAL_SCHEMAS_DIR=resolve(import.meta.dirname,'../../var/official-schemas');
process.env.ORBE_LOCAL_XSD_DOCKER='1';
const validator=new OfficialXsdValidator();
const events=['evtAdmissao','evtRemun','evtPgtos','evtDeslig','evtFechaEvPer'];
for(const tag of events){
  const xml='<eSocial xmlns="http://www.esocial.gov.br/schema/evt/'+tag+'/v_S_01_03_00"><'+tag+'/></eSocial>';
  const check=await validator.validate('ESOCIAL',xml);
  assert.equal(check.schemaFile,tag+'.xsd');
  assert.equal(check.valid,false);
  assert.match(check.errors.join(' '),/missing child element|required but missing|attribute .* required/i);
  console.log(tag,'OK · estrutura incompleta rejeitada pelo esquema',check.schemaFile);
}
for(const version of ['1.01','1.02']){
  const xml='<DPS xmlns="http://www.sped.fazenda.gov.br/nfse" versao="'+version+'"/>';
  const check=await validator.validate('NFSE_NACIONAL',xml);
  assert.equal(check.schemaFile,'DPS_v'+version+'.xsd');
  assert.equal(check.valid,false);
  assert.match(check.errors.join(' '),/missing child element|required but missing/i);
  console.log('NFS-e',version,'OK · estrutura incompleta rejeitada pelo esquema',check.schemaFile);
}
