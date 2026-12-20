# P3 Official Homologation Checklist — ORBE ERP 0.20.0

## Common prerequisites
- [ ] Node 26 and pnpm 12.26.0 installed; frozen install, typecheck and build pass.
- [ ] Migration 017 applied to a clean database and an upgraded database.
- [ ] RLS/FORCE RLS tested with two tenants and unauthorized cross-tenant reads/writes rejected.
- [ ] `xmlstarlet`, `xmlsec1`, OpenSSL and unzip available in API/worker runtime.
- [ ] Official schema packages installed and hashes recorded in `var/official-schemas/manifest.json`.
- [ ] ICP-Brasil CA trust bundle and current CRL bundle installed.
- [ ] `ORBE_GOVERNMENT_ALLOWED_HOSTS` contains only exact hosts used by the tenant.
- [ ] Certificates uploaded, validity checked, revocation status `good`, and connector test successful.
- [ ] Procurations uploaded to GED, scoped, approved by an authorized reviewer and linked to the certificate where required.

## XML / NF-e / NFC-e / CT-e
- [ ] Validate real NF-e model 55 and NFC-e model 65 XML against official XSD.
- [ ] Validate alphanumeric CNPJ in emitter/recipient and document key.
- [ ] Validate CT-e XML against current CT-e 4.00 XSD package including applicable NT 2026.004/2026.005 updates.
- [ ] Test duplicate detection and fiscal-period lock.
- [ ] Configure each UF's homologation and production endpoint, SOAPAction and body namespace.
- [ ] Test mTLS, signed `enviNFe`/`enviCTe` transmission, protocol, rejection and authorization responses.
- [ ] Confirm only official authorization protocol/receipt marks the package accepted.

## NFS-e Nacional / municipal
- [ ] Validate DPS and NFSe XML with the connector-selected v1.01 or v1.02 XSD.
- [ ] Test production and homologation endpoints separately.
- [ ] Test municipal agreement, service and taxpayer parameter lookups.
- [ ] Test DPS consultation and NFS-e consultation.
- [ ] Test signed event submission and event protocol/receipt.
- [ ] For ABRASF, install the exact provider XSD and configure SOAP body element, namespace and action.
- [ ] Test each municipal provider independently; do not assume a universal endpoint.

## eSocial
- [ ] Install the current S-1.3 XSD package for the applicable NT.
- [ ] Sign real events with A1 certificate and verify XMLDSig against the ICP-Brasil trust bundle/CRL.
- [ ] Validate each event against its event-specific XSD.
- [ ] Test production-restricted and production send/consult endpoints with the same client certificate.
- [ ] Test lot protocol extraction, consultation, event receipt, rejection and retry.
- [ ] Confirm no duplicate event submission after timeout/ambiguous response.

## SPED / ECD / ECF
- [ ] Generate EFD/ECD/ECF file from approved source data and record source snapshot hash.
- [ ] Open in the official PVA/PGE version applicable to the period.
- [ ] Resolve blocking validation errors and archive the validation report.
- [ ] Sign in the official PVA with authorized certificate.
- [ ] Transmit in the official PVA and archive the receipt.
- [ ] Register PVA version, report, signed file and receipt through the ORBE evidence endpoint.
- [ ] Confirm the package cannot be marked accepted without a receipt number and receipt evidence.

## Societário / Redesim / Juntas / Prefeituras
- [ ] Configure provider-specific endpoint, schema, certificate and authorized scopes.
- [ ] Test viability, registration, protocol consultation and exigency response.
- [ ] Verify grantor CNPJ and procuration scope before submission.
- [ ] Archive official protocol and final registration evidence.

## Security and audit
- [ ] Confirm certificate fingerprint, subject, serial, validity and CRL status.
- [ ] Confirm credential ciphertext is tenant-bound and never returned by API.
- [ ] Confirm test-before-activation and certificate/procuration binding.
- [ ] Confirm DNS pinning and private/reserved IP rejection.
- [ ] Confirm all connector actions, approvals, protocols and receipts appear in audit trail.
- [ ] Confirm secrets, PFX files, passphrases and private keys do not appear in logs or backups unencrypted.

A checked item requires an attached test result or official protocol. Code presence alone is not evidence of homologation.
