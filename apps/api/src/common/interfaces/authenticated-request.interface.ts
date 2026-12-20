import type { Request } from 'express';

export interface AuthenticatedUser {
  id: string;
  subject: string;
  email: string;
  fullName: string;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
}
