import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail, IsOptional, IsString, IsUUID, Matches, MaxLength, MinLength } from 'class-validator';
import { E164, phone, UserResponse } from './user.dto';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const lower = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;

/** `Session` schema. */
export class SessionResponse {
  @ApiProperty({ example: 'eyJhbGciOiJSUzI1NiJ9.e30.c2lnbmF0dXJl' })
  access_token: string;

  @ApiProperty({ enum: ['Bearer'] })
  token_type: 'Bearer';

  @ApiProperty({ example: 900, description: 'Durata de viață în secunde.' })
  expires_in: number;

  @ApiProperty({ type: UserResponse })
  user: UserResponse;
}

/** `PasswordRegistration` schema. The role is not accepted here: it comes from the email domain (email-role.ts). */
export class PasswordRegistrationDto {
  @ApiProperty({ maxLength: 120, example: 'Ion Popescu' })
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  full_name: string;

  @ApiProperty({
    format: 'email',
    example: 'ion.popescu@student.usv.ro',
    description: 'Domeniul stabilește rolul contului.',
  })
  @Transform(lower)
  @IsEmail()
  @MaxLength(254)
  email: string;

  @ApiProperty({ format: 'password', minLength: 8, maxLength: 128, example: 'parola123' })
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  password: string;

  @ApiPropertyOptional({
    nullable: true,
    pattern: E164.source,
    example: '+40740000001',
    description: 'Obligatoriu pentru conturile externe.',
  })
  @Transform(phone)
  @IsOptional()
  @Matches(E164)
  phone?: string | null;
}

/** `RegistrationStarted` schema. */
export class RegistrationStartedResponse {
  @ApiProperty({ format: 'uuid', description: 'Identifică înregistrarea la confirmare.' })
  registration_id: string;

  @ApiProperty({ example: 600, description: 'Valabilitatea codului, în secunde.' })
  expires_in: number;
}

/** `RegistrationVerify` schema. */
export class RegistrationVerifyDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  registration_id: string;

  @ApiProperty({ pattern: '^\\d{6}$', example: '583021', description: 'Codul din email.' })
  @IsString()
  @Matches(/^\d{6}$/)
  code: string;
}

/** `PasswordLogin` schema. */
export class PasswordLoginDto {
  @ApiProperty({ format: 'email', example: 'ion.popescu@student.example.edu' })
  @Transform(lower)
  @IsEmail()
  email: string;

  @ApiProperty({ format: 'password', example: 'parola123' })
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  password: string;
}

/** `PasswordForgot` schema. */
export class PasswordForgotDto {
  @ApiProperty({ format: 'email', example: 'ion.popescu@student.usv.ro' })
  @Transform(lower)
  @IsEmail()
  @MaxLength(254)
  email: string;
}

/** `PasswordResetStarted` schema. */
export class PasswordResetStartedResponse {
  @ApiProperty({ format: 'uuid', description: 'Identifică cererea la schimbarea parolei.' })
  reset_id: string;

  @ApiProperty({ example: 600, description: 'Valabilitatea codului, în secunde.' })
  expires_in: number;
}

/** `PasswordReset` schema. */
export class PasswordResetDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  reset_id: string;

  @ApiProperty({ pattern: '^\\d{6}$', example: '583021', description: 'Codul din email.' })
  @IsString()
  @Matches(/^\d{6}$/)
  code: string;

  @ApiProperty({ format: 'password', minLength: 8, maxLength: 128, example: 'parola456' })
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  password: string;
}

// DISABLED: SSO, admin 2FA and the external OTP flow are commented out; sign-in is email + password.
// /** `OtpSent` schema. */
// export class OtpSentResponse {
//   @ApiProperty({ example: 600, description: 'Valabilitatea codului, în secunde.' })
//   expires_in: number;
// }
//
// export class SsoLoginQueryDto {
//   @ApiPropertyOptional({
//     example: '/start',
//     description: 'Ruta din PWA la care se revine după autentificare.',
//   })
//   @IsOptional()
//   @IsString()
//   @MaxLength(500)
//   return_to?: string;
// }
//
// export class SsoCallbackQueryDto {
//   @ApiProperty()
//   @IsString()
//   @MinLength(1)
//   code: string;
//
//   @ApiProperty()
//   @IsString()
//   @MinLength(1)
//   state: string;
//
//   @ApiPropertyOptional({ description: 'Parametru adăugat de unii furnizori (RFC 9207).' })
//   @IsOptional()
//   @IsString()
//   iss?: string;
//
//   @ApiPropertyOptional()
//   @IsOptional()
//   @IsString()
//   session_state?: string;
// }
//
// export class TwoFactorVerifyDto {
//   @ApiProperty({ format: 'uuid' })
//   @IsUUID()
//   challenge_id: string;
//
//   @ApiProperty({ example: '482913' })
//   @IsString()
//   @Matches(/^\d{6}$/)
//   code: string;
// }
//
// /** `ExternalRegistration` schema. */
// export class ExternalRegistrationDto {
//   @ApiProperty({ maxLength: 120, example: 'Ana Rusu' })
//   @Transform(trim)
//   @IsString()
//   @MinLength(2)
//   @MaxLength(120)
//   full_name: string;
//
//   @ApiProperty({ format: 'email', example: 'ana.rusu@example.com' })
//   @Transform(lower)
//   @IsEmail()
//   @MaxLength(254)
//   email: string;
//
//   @ApiProperty({ pattern: '^\\+[1-9]\\d{7,14}$', example: '+37360000001', description: 'Format E.164.' })
//   @Transform(trim)
//   @Matches(/^\+[1-9]\d{7,14}$/)
//   phone: string;
// }
//
// export class ExternalLoginDto {
//   @ApiProperty({ format: 'email', example: 'ana.rusu@example.com' })
//   @Transform(lower)
//   @IsEmail()
//   email: string;
// }
//
// export class ExternalVerifyDto {
//   @ApiProperty({ format: 'email', example: 'ana.rusu@example.com' })
//   @Transform(lower)
//   @IsEmail()
//   email: string;
//
//   @ApiProperty({ example: '583021' })
//   @IsString()
//   @Matches(/^\d{6}$/)
//   email_code: string;
//
//   @ApiPropertyOptional({ example: '190274', description: 'Obligatoriu doar la prima verificare a contului.' })
//   @IsOptional()
//   @IsString()
//   @Matches(/^\d{6}$/)
//   phone_code?: string;
// }
