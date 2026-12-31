import { useMutation } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { client } from '@/api/client';
import type { PasswordRegistration, Session } from '@/api/generated';
import { ApiError } from '@/api/http';
import { useSession } from '@/auth/sessionStore';
import { Button } from '@/components/ui/Button';
import { Field, Input, PasswordInput } from '@/components/ui/fields';
import { accountTypeFor, toE164 } from './emailRole';

/** Aceeași limită ca `PasswordRegistration.password` (minLength) din specificație. */
export const MIN_PASSWORD_LENGTH = 8;

function errorText(error: unknown, fallback: string): string | undefined {
  if (!error) return undefined;
  return error instanceof ApiError ? error.message : fallback;
}

const linkClasses = 'rounded-lg px-2 py-1 text-sm font-semibold text-brand-text hover:underline disabled:opacity-60';

const looksLikeEmail = (v: string) => /^\S+@\S+\.\S+$/.test(v.trim());

/** Autentificare cu email și parolă (POST /auth/login), pentru toate rolurile. */
export function PasswordLoginForm({ onSignedIn }: { onSignedIn: (s: Session) => void }) {
  const { t } = useTranslation();
  const signIn = useSession((s) => s.signIn);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [forgot, setForgot] = useState(false);

  const login = useMutation({
    mutationFn: () => client.auth.login({ email: email.trim(), password }),
    onSuccess: (session) => {
      signIn(session);
      onSignedIn(session);
    },
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    login.mutate();
  };

  if (forgot) return <ForgotPasswordForm initialEmail={email} onBack={() => setForgot(false)} onSignedIn={onSignedIn} />;

  return (
    <form onSubmit={submit} className="mt-6 space-y-4" noValidate>
      <Field label={t('auth.password.email')}>
        {(control) => (
          <Input {...control} type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" autoFocus />
        )}
      </Field>
      <Field label={t('auth.password.password')} error={errorText(login.error, t('errors.generic'))}>
        {(control) => (
          <PasswordInput
            {...control}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
          />
        )}
      </Field>
      <Button
        type="submit"
        variant="accent"
        size="lg"
        className="w-full"
        loading={login.isPending}
        disabled={!looksLikeEmail(email) || password.length === 0}
      >
        {t('auth.password.submitSignIn')}
      </Button>
      <div className="flex justify-center">
        <button
          type="button"
          onClick={() => {
            login.reset();
            setPassword('');
            setForgot(true);
          }}
          className={linkClasses}
        >
          {t('auth.password.forgot')}
        </button>
      </div>
    </form>
  );
}

/**
 * Parolă uitată: emailul (POST /auth/password/forgot), apoi codul primit și parola nouă (POST /auth/password/reset).
 * Serverul răspunde la fel și pentru o adresă fără cont, deci nici mesajul de aici nu spune dacă ea există.
 */
function ForgotPasswordForm({
  initialEmail,
  onBack,
  onSignedIn,
}: {
  initialEmail: string;
  onBack: () => void;
  onSignedIn: (s: Session) => void;
}) {
  const { t } = useTranslation();
  const signIn = useSession((s) => s.signIn);
  const [email, setEmail] = useState(initialEmail.trim());
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [resent, setResent] = useState(false);

  // Ultima cerere reușită; un cod nou vine cu alt `reset_id`, iar codul vechi nu mai este bun aici.
  const [resetId, setResetId] = useState<string | null>(null);
  const request = useMutation({
    mutationFn: () => client.auth.forgotPassword({ email: email.trim() }),
    onSuccess: (started) => {
      setResent(resetId !== null);
      setResetId(started.reset_id);
      setCode('');
      reset.reset();
    },
  });
  const reset = useMutation({
    mutationFn: () => client.auth.resetPassword({ reset_id: resetId ?? '', code, password }),
    onSuccess: (session) => {
      signIn(session);
      onSignedIn(session);
    },
  });

  if (resetId === null) {
    const submit = (e: FormEvent) => {
      e.preventDefault();
      request.mutate();
    };
    return (
      <form key="email" onSubmit={submit} className="mt-6 space-y-4" noValidate>
        <p className="text-sm text-muted">{t('auth.password.forgotBody')}</p>
        <Field label={t('auth.password.email')} error={errorText(request.error, t('errors.generic'))}>
          {(control) => (
            <Input {...control} type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" autoFocus />
          )}
        </Field>
        <Button type="submit" variant="accent" size="lg" className="w-full" loading={request.isPending} disabled={!looksLikeEmail(email)}>
          {t('auth.password.submitForgot')}
        </Button>
        <div className="flex justify-center">
          <button type="button" onClick={onBack} className={linkClasses}>
            {t('auth.password.backToSignIn')}
          </button>
        </div>
      </form>
    );
  }

  const submit = (e: FormEvent) => {
    e.preventDefault();
    reset.mutate();
  };
  return (
    <form key="code" onSubmit={submit} className="mt-6 space-y-4" noValidate>
      <p role="status" className="text-sm text-muted">
        {t(resent ? 'auth.password.resetCodeResent' : 'auth.password.resetCodeSent', { email: email.trim() })}
      </p>
      <Field
        label={t('auth.password.code')}
        hint={t('auth.password.codeHint')}
        error={errorText(reset.error ?? request.error, t('errors.generic'))}
      >
        {(control) => (
          <Input
            {...control}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder="000000"
            autoFocus
          />
        )}
      </Field>
      <Field label={t('auth.password.newPassword')} hint={t('auth.password.passwordHint', { min: MIN_PASSWORD_LENGTH })}>
        {(control) => (
          <PasswordInput
            {...control}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="new-password"
          />
        )}
      </Field>
      <Button
        type="submit"
        variant="accent"
        size="lg"
        className="w-full"
        loading={reset.isPending}
        disabled={code.length !== 6 || password.length < MIN_PASSWORD_LENGTH}
      >
        {t('auth.password.submitReset')}
      </Button>
      <div className="flex flex-wrap justify-center gap-x-4 gap-y-1">
        <button type="button" onClick={onBack} className={linkClasses}>
          {t('auth.password.backToSignIn')}
        </button>
        <button type="button" onClick={() => request.mutate()} disabled={request.isPending || reset.isPending} className={linkClasses}>
          {t('auth.password.resendCode')}
        </button>
      </div>
    </form>
  );
}

/**
 * Cont nou: nume, email și parolă, plus telefonul pentru externi (POST /auth/register), apoi codul primit pe email.
 * Rolul îl stabilește serverul după domeniul emailului; aici doar îl anunțăm.
 */
export function PasswordRegisterForm({ onSignedIn }: { onSignedIn: (s: Session) => void }) {
  const { t } = useTranslation();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [phone, setPhone] = useState('');
  const accountType = accountTypeFor(email);
  const isExternal = accountType === 'external';
  const phoneNumber = toE164(phone);

  const register = useMutation({
    mutationFn: (input: PasswordRegistration) => client.auth.register(input),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    register.mutate({
      full_name: fullName.trim(),
      email: email.trim(),
      password,
      ...(isExternal ? { phone: phoneNumber } : {}),
    });
  };
  const ready =
    fullName.trim().length >= 2 &&
    accountType !== null &&
    password.length >= MIN_PASSWORD_LENGTH &&
    (!isExternal || phoneNumber !== null);

  if (register.data) {
    return (
      <RegistrationCodeForm
        registration={register.variables}
        registrationId={register.data.registration_id}
        onBack={() => register.reset()}
        onSignedIn={onSignedIn}
      />
    );
  }

  return (
    <form onSubmit={submit} className="mt-6 space-y-4" noValidate>
      <Field label={t('auth.password.fullName')}>
        {(control) => (
          <Input {...control} value={fullName} onChange={(e) => setFullName(e.target.value)} autoComplete="name" autoFocus />
        )}
      </Field>
      <Field label={t('auth.password.email')} hint={t(accountType ? `auth.password.accountType.${accountType}` : 'auth.password.emailHint')}>
        {(control) => <Input {...control} type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />}
      </Field>
      {isExternal ? (
        <Field label={t('auth.password.phone')} hint={t('auth.password.phoneHint')}>
          {(control) => <Input {...control} type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} autoComplete="tel" />}
        </Field>
      ) : null}
      <Field label={t('auth.password.password')} hint={t('auth.password.passwordHint', { min: MIN_PASSWORD_LENGTH })}>
        {(control) => (
          <PasswordInput
            {...control}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="new-password"
          />
        )}
      </Field>
      {register.error ? (
        <p role="alert" className="text-sm font-semibold text-danger-ink">
          {errorText(register.error, t('errors.generic'))}
        </p>
      ) : null}
      <Button type="submit" variant="accent" size="lg" className="w-full" loading={register.isPending} disabled={!ready}>
        {t('auth.password.submitRegister')}
      </Button>
      {/* Filă nouă, ca datele completate să rămână în formular. */}
      <p className="text-center text-xs text-muted">
        {t('privacy.registerNotice')}{' '}
        <a href="/privacy" target="_blank" rel="noreferrer" className="font-semibold text-brand-text underline">
          {t('privacy.registerLink')}
        </a>
        .
      </p>
    </form>
  );
}

/** Pasul 2: codul din email (POST /auth/register/verify) creează contul și deschide sesiunea. */
function RegistrationCodeForm({
  registration,
  registrationId,
  onBack,
  onSignedIn,
}: {
  registration: PasswordRegistration;
  registrationId: string;
  onBack: () => void;
  onSignedIn: (s: Session) => void;
}) {
  const { t } = useTranslation();
  const signIn = useSession((s) => s.signIn);
  const [code, setCode] = useState('');

  const resend = useMutation({
    mutationFn: () => client.auth.register(registration),
    onSuccess: () => {
      setCode('');
      verify.reset();
    },
  });
  // Un cod nou înseamnă o înregistrare nouă: codul vechi nu mai este bun aici.
  const currentId = resend.data?.registration_id ?? registrationId;
  const verify = useMutation({
    mutationFn: () => client.auth.verifyRegistration({ registration_id: currentId, code }),
    onSuccess: (session) => {
      signIn(session);
      onSignedIn(session);
    },
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    verify.mutate();
  };

  return (
    <form onSubmit={submit} className="mt-6 space-y-4" noValidate>
      <p role="status" className="text-sm text-muted">
        {t(resend.isSuccess ? 'auth.password.codeResent' : 'auth.password.codeSent', { email: registration.email })}
      </p>
      <Field
        label={t('auth.password.code')}
        hint={t('auth.password.codeHint')}
        error={errorText(verify.error ?? resend.error, t('errors.generic'))}
      >
        {(control) => (
          <Input
            {...control}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder="000000"
            autoFocus
          />
        )}
      </Field>
      <Button type="submit" variant="accent" size="lg" className="w-full" loading={verify.isPending} disabled={code.length !== 6}>
        {t('auth.password.submitCode')}
      </Button>
      <div className="flex flex-wrap justify-center gap-x-4 gap-y-1">
        <button type="button" onClick={onBack} className={linkClasses}>
          {t('auth.password.changeDetails')}
        </button>
        <button type="button" onClick={() => resend.mutate()} disabled={resend.isPending || verify.isPending} className={linkClasses}>
          {t('auth.password.resendCode')}
        </button>
      </div>
    </form>
  );
}
