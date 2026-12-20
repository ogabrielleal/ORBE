import { SetMetadata } from '@nestjs/common';

export const REQUIRED_FEATURES_KEY = 'orbe:requiredFeatures';
export const RequireFeatures = (...features: string[]) => SetMetadata(REQUIRED_FEATURES_KEY, features);
