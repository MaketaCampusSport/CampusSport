import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Role } from '../../database/enums';
import type { AuthUser } from './auth.types';

export const IS_PUBLIC_KEY = 'campussport:isPublic';
export const IGNORE_BEARER_KEY = 'campussport:ignoreBearer';
export const ROLES_KEY = 'campussport:roles';

/**
 * `x-min-role: public`. A bearer token is still read, so the handler can tailor the response; an expired one
 * answers 401 (the client renews the session) instead of the anonymous version of the page.
 */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

/** Sign-in routes: they must work with an old token still in the header. */
export const IgnoreBearer = () => SetMetadata(IGNORE_BEARER_KEY, true);

/** Restricts a route to the given roles (`x-min-role: admin`, `student`, ...). */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);

/** The authenticated user; `undefined` on public routes called anonymously. */
export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthUser | undefined => ctx.switchToHttp().getRequest().user,
);
