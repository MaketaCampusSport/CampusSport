import { Body, Controller, HttpCode, Post, Req, Res } from '@nestjs/common';
import {
  ApiAcceptedResponse,
  ApiBody,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { IgnoreBearer, Public } from '../../common/auth/decorators';
import { TokenService } from '../../common/auth/token.service';
import { AppException } from '../../common/errors/app.exception';
import { SIGN_IN_THROTTLE } from '../../common/http/throttler';
import type { User } from '../../database/entities';
import {
  PasswordForgotDto,
  PasswordLoginDto,
  PasswordRegistrationDto,
  PasswordResetDto,
  PasswordResetStartedResponse,
  RegistrationStartedResponse,
  RegistrationVerifyDto,
  SessionResponse,
} from './dto/auth.dto';
import { PasswordAuthService } from './password-auth.service';
import { PasswordResetService } from './password-reset.service';
import { RegistrationService } from './registration.service';
// DISABLED with SSO / 2FA / external OTP (used by the commented-out handlers below):
// Get, Query, ApiFoundResponse, AuthFlowsService, ExternalLoginDto, ExternalRegistrationDto,
// ExternalVerifyDto, OtpSentResponse, SsoCallbackQueryDto, SsoLoginQueryDto, TwoFactorVerifyDto.
import { REFRESH_COOKIE, SessionsService } from './sessions.service';
import { UsersService } from './users.service';

@ApiTags('Auth')
@IgnoreBearer()
@Controller('auth')
export class AuthController {
  constructor(
    private readonly passwords: PasswordAuthService,
    private readonly registrations: RegistrationService,
    private readonly resets: PasswordResetService,
    // DISABLED: private readonly flows: AuthFlowsService,
    private readonly sessions: SessionsService,
    private readonly tokens: TokenService,
    private readonly users: UsersService,
  ) {}

  @Public()
  @Throttle(SIGN_IN_THROTTLE)
  @Post('register')
  @HttpCode(202)
  @ApiOperation({ operationId: 'registerWithPassword', summary: 'Înregistrare cu email și parolă' })
  @ApiAcceptedResponse({ type: RegistrationStartedResponse, description: 'Cod trimis pe email.' })
  @ApiConflictResponse({ description: 'Există deja un cont cu acest email (`EMAIL_ALREADY_USED`).' })
  @ApiTooManyRequestsResponse()
  register(@Body() dto: PasswordRegistrationDto): Promise<RegistrationStartedResponse> {
    return this.registrations.start(dto);
  }

  @Public()
  @Throttle(SIGN_IN_THROTTLE)
  @Post('register/verify')
  @HttpCode(201)
  @ApiOperation({ operationId: 'verifyRegistration', summary: 'Confirmă emailul și creează contul' })
  @ApiCreatedResponse({ type: SessionResponse, description: 'Cont creat, sesiune deschisă.' })
  @ApiUnauthorizedResponse({ description: 'Cod greșit sau expirat (`OTP_INVALID`).' })
  @ApiConflictResponse({ description: 'Există deja un cont cu acest email (`EMAIL_ALREADY_USED`).' })
  @ApiTooManyRequestsResponse()
  async verifyRegistration(
    @Body() dto: RegistrationVerifyDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SessionResponse> {
    return this.startSession(await this.registrations.verify(dto), res);
  }

  @Public()
  @Throttle(SIGN_IN_THROTTLE)
  @Post('login')
  @HttpCode(200)
  @ApiOperation({ operationId: 'loginWithPassword', summary: 'Autentificare cu email și parolă' })
  @ApiOkResponse({ type: SessionResponse, description: 'Sesiune deschisă.' })
  @ApiUnauthorizedResponse({ description: 'Email sau parolă greșită (`INVALID_CREDENTIALS`).' })
  @ApiTooManyRequestsResponse()
  async login(
    @Body() dto: PasswordLoginDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SessionResponse> {
    return this.startSession(await this.passwords.login(dto), res);
  }

  @Public()
  @Throttle(SIGN_IN_THROTTLE)
  @Post('password/forgot')
  @HttpCode(202)
  @ApiOperation({ operationId: 'forgotPassword', summary: 'Cere pe email un cod pentru parola nouă' })
  @ApiAcceptedResponse({
    type: PasswordResetStartedResponse,
    description: 'Același răspuns și când nu există cont cu acest email.',
  })
  @ApiTooManyRequestsResponse()
  forgotPassword(@Body() dto: PasswordForgotDto): Promise<PasswordResetStartedResponse> {
    return this.resets.start(dto);
  }

  @Public()
  @Throttle(SIGN_IN_THROTTLE)
  @Post('password/reset')
  @HttpCode(200)
  @ApiOperation({ operationId: 'resetPassword', summary: 'Setează parola nouă cu codul din email' })
  @ApiOkResponse({ type: SessionResponse, description: 'Parolă schimbată, sesiune deschisă.' })
  @ApiUnauthorizedResponse({ description: 'Cod greșit sau expirat (`OTP_INVALID`).' })
  @ApiTooManyRequestsResponse()
  async resetPassword(
    @Body() dto: PasswordResetDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SessionResponse> {
    return this.startSession(await this.resets.reset(dto), res);
  }

  // DISABLED: SSO, admin 2FA and the external OTP flow; sign-in is email + password (register/login above).
  // @Public()
  // @Get('sso/login')
  // @ApiOperation({ operationId: 'ssoLogin', summary: 'Redirecționare către SSO-ul universității' })
  // @ApiFoundResponse({ description: 'Redirecționare către furnizorul de identitate.' })
  // async ssoLogin(@Query() query: SsoLoginQueryDto, @Res() res: Response): Promise<void> {
  //   res.redirect(302, await this.flows.startSso(query.return_to));
  // }
  //
  // @Public()
  // @Get('sso/callback')
  // @ApiOperation({ operationId: 'ssoCallback', summary: 'Revenire de la furnizorul SSO' })
  // @ApiFoundResponse({ description: 'Redirecționare către PWA; administratorii trec întâi prin 2FA.' })
  // async ssoCallback(@Query() query: SsoCallbackQueryDto, @Res() res: Response): Promise<void> {
  //   const result = await this.flows.finishSso({ ...query } as Record<string, string>);
  //   if (result.kind === 'member') await this.startSession(result.user, res);
  //   res.redirect(302, result.redirectTo);
  // }
  //
  // @Public()
  // @Throttle(SIGN_IN_THROTTLE)
  // @Post('2fa/verify')
  // @HttpCode(200)
  // @ApiOperation({
  //   operationId: 'verifyTwoFactor',
  //   summary: 'Al doilea pas de autentificare pentru administratori',
  // })
  // @ApiOkResponse({ type: SessionResponse, description: 'Sesiune de administrator creată (valabilă 8 ore).' })
  // @ApiUnauthorizedResponse({ description: 'Cod greșit sau provocare expirată (`OTP_INVALID`).' })
  // @ApiTooManyRequestsResponse()
  // async verifyTwoFactor(
  //   @Body() dto: TwoFactorVerifyDto,
  //   @Res({ passthrough: true }) res: Response,
  // ): Promise<SessionResponse> {
  //   const user = await this.flows.verifySecondFactor(dto.challenge_id, dto.code);
  //   return this.startSession(user, res);
  // }
  //
  // @Public()
  // @Throttle(SIGN_IN_THROTTLE)
  // @Post('external/register')
  // @HttpCode(202)
  // @ApiOperation({ operationId: 'registerExternal', summary: 'Înregistrare extern' })
  // @ApiAcceptedResponse({ type: OtpSentResponse, description: 'Coduri OTP trimise.' })
  // @ApiConflictResponse({ description: 'Există deja un cont cu acest email (`EMAIL_ALREADY_USED`).' })
  // registerExternal(@Body() dto: ExternalRegistrationDto): Promise<OtpSentResponse> {
  //   return this.flows.registerExternal(dto);
  // }
  //
  // @Public()
  // @Throttle(SIGN_IN_THROTTLE)
  // @Post('external/login')
  // @HttpCode(202)
  // @ApiOperation({
  //   operationId: 'loginExternal',
  //   summary: 'Solicitare cod OTP pentru un extern deja înregistrat',
  // })
  // @ApiAcceptedResponse({ type: OtpSentResponse })
  // loginExternal(@Body() dto: ExternalLoginDto): Promise<OtpSentResponse> {
  //   return this.flows.requestExternalLogin(dto);
  // }
  //
  // @Public()
  // @Throttle(SIGN_IN_THROTTLE)
  // @Post('external/verify')
  // @HttpCode(200)
  // @ApiOperation({ operationId: 'verifyExternal', summary: 'Verifică OTP și emite JWT' })
  // @ApiOkResponse({ type: SessionResponse })
  // @ApiUnauthorizedResponse({ description: 'Cod OTP greșit sau expirat (`OTP_INVALID`).' })
  // async verifyExternal(
  //   @Body() dto: ExternalVerifyDto,
  //   @Res({ passthrough: true }) res: Response,
  // ): Promise<SessionResponse> {
  //   const user = await this.flows.verifyExternal(dto);
  //   return this.startSession(user, res);
  // }

  /** Authenticated by the refresh cookie, not by a bearer token. */
  @Public()
  @Post('refresh')
  @HttpCode(200)
  @ApiOperation({ operationId: 'refreshSession', summary: 'Emite un nou JWT de acces' })
  @ApiBody({ required: false, schema: {} })
  @ApiOkResponse({ type: SessionResponse, description: 'JWT nou; cookie-ul este rotit.' })
  @ApiUnauthorizedResponse()
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<SessionResponse> {
    const session = await this.sessions.rotate(req.cookies?.[REFRESH_COOKIE], async (userId) => {
      const user = await this.users.getById(userId).catch(() => null);
      return user?.role ?? null;
    });
    if (!session) {
      this.sessions.clearCookie(res);
      throw new AppException('UNAUTHENTICATED');
    }
    this.sessions.setCookie(res, session);
    const user = await this.users.getById(session.userId);
    await this.users.touch(user.id);
    return { ...(await this.tokens.signAccess(user)), user: this.users.toResponse(user) };
  }

  @Public()
  @Post('logout')
  @HttpCode(204)
  @ApiOperation({ operationId: 'logout', summary: 'Închide sesiunea' })
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    await this.sessions.revoke(req.cookies?.[REFRESH_COOKIE]);
    this.sessions.clearCookie(res);
  }

  private async startSession(user: User, res: Response): Promise<SessionResponse> {
    this.sessions.setCookie(res, await this.sessions.create(user));
    return { ...(await this.tokens.signAccess(user)), user: this.users.toResponse(user) };
  }
}
