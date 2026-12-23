import { Catch, createParamDecorator, HttpException, Inject, Injectable, Logger, SetMetadata, UnauthorizedException, type ArgumentsHost, type CanActivate, type ExceptionFilter, type ExecutionContext } from '@nestjs/common';
import type { Request, Response } from 'express';
import type { SignedInUser } from '@qms/access';
import { DomainError, type Actor } from '@qms/kernel';
import { Services } from './services.ts';

export type Session = { user: SignedInUser; token: string; actor: Extract<Actor, { kind: 'user' }> };
type SignedInRequest = Request & { session: Session };

export const Public = () => SetMetadata('public', true);
export const CurrentSession = createParamDecorator((_: unknown, context: ExecutionContext) => context.switchToHttp().getRequest<SignedInRequest>().session);

/** Every route needs a signed-in user unless it is marked Public. */
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(@Inject(Services) private readonly services: Services) {}
  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (Reflect.getMetadata('public', context.getHandler())) return true;
    const request = context.switchToHttp().getRequest<SignedInRequest>();
    const token = /^Bearer (\S+)$/.exec(request.headers.authorization ?? '')?.[1];
    const user = token ? await this.services.accounts.userForSession(token) : null;
    if (!token || !user) throw new UnauthorizedException('sign in first');
    request.session = { user, token, actor: { kind: 'user', id: user.id, name: user.name } };
    return true;
  }
}

/** Refusals are explained to the user. Unexpected errors are logged and never described in the response. */
@Catch()
export class ErrorFilter implements ExceptionFilter {
  readonly #log = new Logger('Errors');
  catch(error: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();
    if (error instanceof DomainError) {
      const status = { rule: 409, forbidden: 403, not_found: 404 }[error.kind];
      response.status(status).json({ message: error.message, rule: error.rule ?? null });
    } else if (error instanceof HttpException) {
      response.status(error.getStatus()).json(error.getResponse());
    } else {
      this.#log.error(error instanceof Error ? error.stack : String(error));
      response.status(500).json({ message: 'something went wrong' });
    }
  }
}
