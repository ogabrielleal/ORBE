export interface ModuleDefinition { slug: string; title: string; area: string; resources: string[]; implementationVersion?: string; status?: string; adminOnly?: boolean; }
export const MODULES: ModuleDefinition[] = [
  {
    "slug": "platform",
    "title": "Plataforma e parceiros",
    "area": "admin",
    "resources": [
      "tenants",
      "settings",
      "support-access"
    ]
  },
  {
    "slug": "identity",
    "title": "Identidade e permissões",
    "area": "security",
    "resources": [
      "users",
      "roles",
      "permissions",
      "memberships"
    ]
  },
  {
    "slug": "crm",
    "title": "CRM comercial B2B",
    "area": "commercial",
    "resources": [
      "leads",
      "contacts",
      "opportunities",
      "activities",
      "diagnostics",
      "proposals"
    ]
  },
  {
    "slug": "contracts",
    "title": "Contratos e precificação",
    "area": "commercial",
    "resources": [
      "service-catalog",
      "contracts",
      "price-tables",
      "sla-policies"
    ]
  },
  {
    "slug": "onboarding",
    "title": "Onboarding e migração",
    "area": "operations",
    "resources": [
      "projects",
      "checklists",
      "migration-batches",
      "go-live"
    ]
  },
  {
    "slug": "portfolio",
    "title": "Carteira e CNPJs",
    "area": "operations",
    "resources": [
      "client-accounts",
      "establishments",
      "tax-profiles",
      "accounting-profiles",
      "payroll-profiles"
    ]
  },
  {
    "slug": "portal",
    "title": "Portal do parceiro",
    "area": "portal",
    "resources": [
      "intake",
      "approvals",
      "deliveries"
    ]
  },
  {
    "slug": "documents",
    "title": "GED documental",
    "area": "operations",
    "resources": [
      "documents",
      "versions",
      "retention"
    ]
  },
  {
    "slug": "workflow",
    "title": "Workflow e PCP",
    "area": "operations",
    "resources": [
      "processes",
      "work-items",
      "assignments",
      "dependencies",
      "status-history"
    ]
  },
  {
    "slug": "fiscal",
    "title": "Departamento Fiscal",
    "area": "fiscal",
    "resources": [
      "batches",
      "documents",
      "entries",
      "calculations",
      "obligations",
      "guides",
      "filings",
      "reviews",
      "document-batches",
      "period-closures",
      "xml-imports",
      "sped-efd-icms-ipi",
      "sped-efd-contribuicoes",
      "official-submissions",
      "xsd-validation-runs",
      "government-connectors",
      "certificate-credentials",
      "integration-procurations",
      "nfse-submissions",
      "sefaz-submissions"
    ],
    "implementationVersion": "0.20.0",
    "status": "partial-operational"
  },
  {
    "slug": "accounting",
    "title": "Departamento Contábil",
    "area": "accounting",
    "resources": [
      "chart-of-accounts",
      "journal-entries",
      "reconciliations",
      "fixed-assets",
      "closing-periods",
      "trial-balances",
      "statements",
      "journal-reversals",
      "depreciation-reviews",
      "source-postings",
      "period-closures",
      "ecd-packages",
      "ecf-packages",
      "official-submissions",
      "pva-validation-evidence",
      "certificate-credentials",
      "integration-procurations"
    ],
    "implementationVersion": "0.20.0",
    "status": "partial-operational"
  },
  {
    "slug": "payroll",
    "title": "Departamento Pessoal",
    "area": "payroll",
    "resources": [
      "employers",
      "employees",
      "employee-categories",
      "employment-events",
      "payroll-runs",
      "vacations",
      "terminations",
      "benefits",
      "esocial-events",
      "time-entries",
      "leave-periods",
      "collective-agreements",
      "salary-adjustments",
      "salary-history",
      "period-closures",
      "esocial-event-packages",
      "official-submissions",
      "esocial-signatures",
      "certificate-credentials",
      "integration-procurations",
      "esocial-transmission-results"
    ],
    "implementationVersion": "0.20.0",
    "status": "partial-operational"
  },
  {
    "slug": "corporate",
    "title": "Societário e legalização",
    "area": "corporate",
    "resources": [
      "cases",
      "events",
      "protocols",
      "licenses",
      "certificates",
      "protocol-history",
      "case-transitions",
      "external-protocol-tracking",
      "government-connectors",
      "certificate-credentials",
      "integration-procurations",
      "redesim-submissions"
    ],
    "implementationVersion": "0.20.0",
    "status": "partial-operational"
  },
  {
    "slug": "support",
    "title": "Partner Success e chamados",
    "area": "support",
    "resources": [
      "tickets",
      "messages",
      "ticket-sla",
      "customer-health",
      "surveys"
    ]
  },
  {
    "slug": "quality",
    "title": "Qualidade e compliance",
    "area": "quality",
    "resources": [
      "reviews",
      "workflow-approvals",
      "nonconformities",
      "corrective-actions",
      "effectiveness-verification",
      "risk-register"
    ]
  },
  {
    "slug": "finance",
    "title": "Financeiro ORBE",
    "area": "finance",
    "resources": [
      "billing-cycles",
      "invoices",
      "receivables",
      "payables",
      "bank-transactions",
      "bank-reconciliation",
      "company-entries",
      "cashflow",
      "budgets",
      "cost-centers",
      "period-close"
    ]
  },
  {
    "slug": "hr",
    "title": "RH interno ORBE",
    "area": "hr",
    "resources": [
      "employees",
      "positions",
      "requisitions",
      "training",
      "performance",
      "lifecycle-events",
      "offboarding"
    ]
  },
  {
    "slug": "itsm",
    "title": "TI e ativos",
    "area": "technology",
    "resources": [
      "it-tickets",
      "assets",
      "licenses",
      "changes",
      "change-history",
      "incidents",
      "asset-movements",
      "license-assignments",
      "backups"
    ]
  },
  {
    "slug": "integrations",
    "title": "Hub de integrações",
    "area": "technology",
    "resources": [
      "connections",
      "runs",
      "webhooks",
      "mappings",
      "dead-letters",
      "government-connectors",
      "connector-certificates",
      "integration-procurations",
      "official-schema-packages",
      "pva-validation-evidence"
    ]
  },
  {
    "slug": "bi",
    "title": "BI e indicadores",
    "area": "analytics",
    "resources": [
      "dashboards",
      "reports",
      "report-jobs",
      "data-marts"
    ]
  },
  {
    "slug": "knowledge",
    "title": "Base de conhecimento",
    "area": "operations",
    "resources": [
      "articles",
      "pops",
      "read-acknowledgements"
    ]
  },
  {
    "slug": "notifications",
    "title": "Notificações",
    "area": "operations",
    "resources": [
      "templates",
      "notifications",
      "deliveries",
      "preferences"
    ]
  },
  {
    "slug": "bpo-finance",
    "title": "BPO Financeiro",
    "area": "expansion",
    "resources": [
      "client-payables",
      "client-receivables",
      "bank-accounts",
      "bank-imports",
      "bank-transactions",
      "bank-reconciliations",
      "payment-batches",
      "cash-forecasts",
      "payment-events",
      "receipt-events"
    ],
    "implementationVersion": "0.8.0",
    "status": "partial-operational"
  },
  {
    "slug": "special-services",
    "title": "IRPF, Consultoria, Auditoria e Projetos",
    "area": "expansion",
    "resources": [
      "irpf-cases",
      "irpf-items",
      "irpf-rule-versions",
      "consulting-projects",
      "audit-engagements",
      "expert-engagements",
      "specialized-projects",
      "engagements",
      "workpapers",
      "findings",
      "recommendations",
      "deliverables",
      "time-entries",
      "audit-procedures",
      "expert-cases",
      "expert-questions"
    ],
    "implementationVersion": "0.8.0",
    "status": "partial-operational"
  },
  {
    "slug": "saas-billing",
    "title": "Gestão SaaS, assinaturas e monetização",
    "area": "platform-admin",
    "resources": [
      "plans",
      "plan-versions",
      "features",
      "addons",
      "subscriptions",
      "invoices",
      "payment-attempts",
      "payment-refunds",
      "promo-codes",
      "usage",
      "entitlements",
      "billing-cycle-runs"
    ],
    "implementationVersion": "0.13.0",
    "status": "partial-operational",
    "adminOnly": true
  }
];

export const MODULE_BY_SLUG = new Map(MODULES.map(module => [module.slug, module]));
