import { SetMetadata } from '@nestjs/common';

export const SKIP_TENANT_KEY = 'orbe:skipTenant';
export type GlobalScope = 'public' | 'identity' | 'platform';
export const SkipTenant = (scope: GlobalScope) => SetMetadata(SKIP_TENANT_KEY, scope);

// Only for self-service operations explicitly available to active members.
export const MEMBER_ACCESS_KEY = 'orbe:memberAccess';
export const MemberAccess = () => SetMetadata(MEMBER_ACCESS_KEY, true);
