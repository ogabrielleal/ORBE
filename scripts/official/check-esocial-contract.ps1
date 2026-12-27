# Uses only synthetic identifiers and the downloaded government WSDL/XSD archive. No network calls.
param([Parameter(Mandatory=$true)][string]$Archive)
$ErrorActionPreference='Stop'
$path=(Resolve-Path -LiteralPath $Archive).Path
if((Get-FileHash -Algorithm SHA256 -LiteralPath $path).Hash -ne '8F1ED77472DF9EE749B489BD981443D89664EA164F1AD24E8BEEEBD2F1FB5996'){
  throw 'Review the new communication package and its hash before testing.'
}
Add-Type -AssemblyName System.IO.Compression.FileSystem
function Read-OrbeContractXml([string]$Name) {
  $entry=@($zip.Entries | Where-Object { $_.Name -eq $Name })
  if($entry.Count -ne 1){throw "Expected exactly one contract file for $Name"}
  $stream=$entry[0].Open()
  try{
    $doc=[System.Xml.XmlDocument]::new()
    $doc.XmlResolver=$null
    $doc.Load($stream)
    return $doc
  }finally{$stream.Dispose()}
}
Push-Location (Join-Path $PSScriptRoot '../..')
try{
  $json=@'
import {esocialSend,esocialConsult} from './apps/api/dist/official/esocial-communication.js';
const xml='<eSocial xmlns="http://www.esocial.gov.br/schema/evt/evtRemun/v_S_01_03_00">'+
  '<evtRemun Id="ID'+'1'.repeat(34)+'"><ideEvento><tpAmb>2</tpAmb></ideEvento>'+
  '<ideEmpregador><tpInsc>1</tpInsc><nrInsc>11222333</nrInsc></ideEmpregador></evtRemun></eSocial>';
const send=esocialSend({eventCode:'S-1200',xml,grantorCnpj:'11222333000181'},'HOMOLOGATION','CN=Simulado:11222333000181');
console.log(JSON.stringify([send,esocialConsult('1.2.202612.00000000001')]));
'@ | node --input-type=module
  if($LASTEXITCODE -ne 0){throw 'Compile the API before running the contract checks.'}
  $messages=$json|ConvertFrom-Json
  $zip=[System.IO.Compression.ZipFile]::OpenRead($path)
  try{
    $contracts=@(
      @{Name='WsEnviarLoteEventos-v1_1_0.wsdl'; Schema='EnvioLoteEventos-v1_1_1.xsd'},
      @{Name='WsConsultarLoteEventos-v1_1_0.wsdl'; Schema='ConsultaLoteEventos-v1_0_0.xsd'}
    )
    for($i=0;$i -lt 2;$i++){
      $wsdl=Read-OrbeContractXml $contracts[$i].Name
      $xsd=Read-OrbeContractXml $contracts[$i].Schema
      $expected=$wsdl.SelectSingleNode("//*[@soapAction]").GetAttribute('soapAction')
      if($messages[$i].headers.soapaction -cne ('"'+$expected+'"')){throw 'Wrong SOAPAction'}
      [xml]$soap=$messages[$i].body
      if($soap.DocumentElement.NamespaceURI -ne 'http://schemas.xmlsoap.org/soap/envelope/'){throw 'Expected SOAP 1.1'}
      [xml]$method=$soap.DocumentElement.Item('soap:Body').FirstChild.OuterXml
      $schemas=[System.Xml.Schema.XmlSchemaSet]::new()
      $schemas.XmlResolver=$null
      foreach($schema in @($wsdl.SelectSingleNode("//*[local-name()='schema']"),$xsd.DocumentElement)){
        $reader=[System.Xml.XmlNodeReader]::new($schema)
        try{$null=$schemas.Add($schema.GetAttribute('targetNamespace'),$reader)}finally{$reader.Close()}
      }
      $schemas.Compile()
      $method.Schemas=$schemas
      $method.Validate($null)
      Write-Output ('OK '+$contracts[$i].Name+' + '+$contracts[$i].Schema)
    }
  }finally{$zip.Dispose()}
}finally{Pop-Location}
