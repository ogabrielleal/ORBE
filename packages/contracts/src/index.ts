export type DeploymentMode = 'shared' | 'dedicated';

export interface AuthenticatedUser {
  id: string;
  subject: string;
  email: string;
  fullName: string;
}

export interface TenantMembership {
  tenantId: string;
  slug: string;
  legalName: string;
  status: 'active' | 'invited' | 'suspended' | 'revoked';
  /** Person of a client company, who sees only the portal. */
  client: boolean;
}

export interface MeResponse {
  user: AuthenticatedUser;
  memberships: TenantMembership[];
}

export interface ClientAccount {
  id: string;
  legalName: string;
  tradeName: string | null;
  externalCode: string | null;
  status: string;
  createdAt: string;
}

export interface Establishment {
  id: string;
  clientAccountId: string;
  cnpj: string;
  legalName: string;
  tradeName: string | null;
  taxRegimeCode: string | null;
  state: string | null;
  status: string;
}

export interface ApiError {
  statusCode: number;
  message: string | string[];
  error?: string;
  requestId?: string;
}
