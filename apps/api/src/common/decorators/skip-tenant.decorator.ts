import { SetMetadata } from '@nestjs/common';

export const SKIP_TENANT_KEY = 'orbe:skipTenant';
export const SkipTenant = () => SetMetadata(SKIP_TENANT_KEY, true);
