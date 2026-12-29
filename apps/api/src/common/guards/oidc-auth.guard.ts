import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { allowedOidcClients, env } from '../../config/env.js';
import { IdentityService } from '../../identity/identity.service.js';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator.js';
import type { AuthenticatedRequest } from '../interfaces/authenticated-request.interface.js';

@Injectable()
export class OidcAuthGuard implements CanActivate {
  private readonly jwks = createRemoteJWKSet(new URL(env.OIDC_JWKS_URL));

  constructor(
    private readonly reflector: Reflector,
    private readonly identityService: IdentityService
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass()
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const authorization = request.headers.authorization;
    if (!authorization?.startsWith('Bearer ')) {
      throw new UnauthorizedException('A valid Bearer access token is required.');
    }

    const token = authorization.slice('Bearer '.length).trim();
    if (!token) throw new UnauthorizedException('Bearer token is empty.');

    let subject = '';
    let email = '';
    let fullName = '';
    let emailVerified = false;
    try {
      const { payload } = await jwtVerify(token, this.jwks, {
        issuer: env.OIDC_ISSUER_URL,
        audience: env.OIDC_AUDIENCE,
        algorithms: ['RS256'],
        requiredClaims: ['exp', 'sub'],
        clockTolerance: 5
      });
      if (typeof payload.sub !== 'string' || payload.sub.length === 0) {
        throw new UnauthorizedException('The access token has no subject claim.');
      }
      if (typeof payload.azp !== 'string' || !allowedOidcClients.includes(payload.azp)) {
        throw new UnauthorizedException('The access token was issued to an unapproved client.');
      }
      subject = payload.sub;
      email = typeof payload.email === 'string' ? payload.email : '';
      fullName = typeof payload.name === 'string' ? payload.name : (typeof payload.preferred_username === 'string' ? payload.preferred_username : email);
      emailVerified = payload.email_verified === true;
      if (!email || !emailVerified) throw new UnauthorizedException('A verified email claim is required for ORBE access.');
    } catch (error) {
      if (error instanceof UnauthorizedException) throw error;
      throw new UnauthorizedException('Access token is invalid, expired or issued by an untrusted identity provider.');
    }

    let user = await this.identityService.findActiveUserBySubject(subject);
    if (!user) user = await this.identityService.provisionVerifiedIdentity(subject,email,fullName);
    if (!user) throw new ForbiddenException('This identity is not active in ORBE.');

    request.user = {
      id: user.id,
      subject,
      email: user.email,
      fullName: user.full_name
    };
    return true;
  }
}
