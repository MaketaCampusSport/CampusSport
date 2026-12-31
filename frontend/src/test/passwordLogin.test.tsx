import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import '@/i18n';
import { client } from '@/api/client';
import { useSession } from '@/auth/sessionStore';
import MemberLoginPage from '@/features/auth/MemberLoginPage';
import { resetDb } from '@/mocks/db';
import { server } from '@/mocks/node';
import { MOCK_PASSWORD, MOCK_USERS, setCurrentUser } from '@/mocks/session';

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());
beforeEach(() => {
  resetDb();
  setCurrentUser(null);
  useSession.setState({ status: 'unknown', user: null });
});

function renderLogin(path = '/login') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/login" element={<MemberLoginPage />} />
          <Route path="/user" element={<p>pagina membrului</p>} />
          <Route path="/admin" element={<p>panoul de administrare</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

async function enterCode(user: ReturnType<typeof userEvent.setup>, code: string) {
  await user.type(await screen.findByLabelText('Codul din email'), code);
  await user.click(screen.getByRole('button', { name: 'Creează contul' }));
}

describe('Autentificare cu email și parolă (FR-01)', () => {
  it('intră cu parola corectă și arată eroarea pentru una greșită', async () => {
    const student = MOCK_USERS.find((u) => u.role === 'student')!;
    const user = userEvent.setup();
    renderLogin();

    await user.type(await screen.findByLabelText('Email'), student.email);
    await user.type(screen.getByLabelText('Parolă'), 'gresita1');
    await user.click(screen.getByRole('button', { name: 'Intră' }));
    expect(await screen.findByText(/emailul sau parola nu sunt corecte/i)).toBeInTheDocument();

    await user.clear(screen.getByLabelText('Parolă'));
    await user.type(screen.getByLabelText('Parolă'), MOCK_PASSWORD);
    await user.click(screen.getByRole('button', { name: 'Intră' }));
    expect(await screen.findByText('pagina membrului')).toBeInTheDocument();
  });

  it('creează un cont de profesor și deschide sesiunea', async () => {
    const user = userEvent.setup();
    renderLogin('/login?mode=register');

    await user.type(await screen.findByLabelText('Nume complet'), 'Elena Munteanu-Test');
    await user.type(screen.getByLabelText('Email'), 'elena.ui.test@usm.ro');
    await user.type(screen.getByLabelText('Parolă'), 'parola-noua');
    expect(screen.getByText('Vei avea cont de profesor.')).toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: 'Profesor' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Telefon')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Trimite codul' }));
    await enterCode(user, '123456');

    expect(await screen.findByText('pagina membrului')).toBeInTheDocument();
    expect(useSession.getState().user).toMatchObject({ email: 'elena.ui.test@usm.ro', role: 'teacher' });
  });

  it('cere telefonul doar pentru un cont extern', async () => {
    const user = userEvent.setup();
    renderLogin('/login?mode=register');

    await user.type(await screen.findByLabelText('Nume complet'), 'Ana Extern-Test');
    await user.type(screen.getByLabelText('Email'), 'ana.ui.test@gmail.com');
    await user.type(screen.getByLabelText('Parolă'), 'parola-noua');
    expect(screen.getByText('Vei avea cont extern.')).toBeInTheDocument();
    const submit = screen.getByRole('button', { name: 'Trimite codul' });
    expect(submit).toBeDisabled();

    await user.type(screen.getByLabelText('Telefon'), '0740 000 001');
    await user.click(submit);
    await enterCode(user, '123456');
    expect(await screen.findByText('pagina membrului')).toBeInTheDocument();
    expect(useSession.getState().user).toMatchObject({ role: 'external', phone: '+40740000001' });
  });

  it('nu creează contul cu un cod greșit și poate cere altul', async () => {
    const user = userEvent.setup();
    renderLogin('/login?mode=register');
    await user.type(await screen.findByLabelText('Nume complet'), 'Ion Cod-Test');
    await user.type(screen.getByLabelText('Email'), 'ion.cod.test@student.usv.ro');
    await user.type(screen.getByLabelText('Parolă'), 'parola-noua');
    await user.click(screen.getByRole('button', { name: 'Trimite codul' }));

    await enterCode(user, '000000');
    expect(await screen.findByText('Cod incorect sau expirat.')).toBeInTheDocument();
    expect(useSession.getState().user).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Trimite alt cod' }));
    expect(await screen.findByText(/am trimis un cod nou la ion\.cod\.test@student\.usv\.ro/i)).toBeInTheDocument();
    expect(screen.getByLabelText('Codul din email')).toHaveValue('');

    // Datele rămân completate la întoarcere.
    await user.click(screen.getByRole('button', { name: 'Schimbă datele' }));
    expect(screen.getByLabelText('Email')).toHaveValue('ion.cod.test@student.usv.ro');
    await user.click(screen.getByRole('button', { name: 'Trimite codul' }));
    await enterCode(user, '123456');
    expect(await screen.findByText('pagina membrului')).toBeInTheDocument();
  });

  it('schimbă parola uitată cu codul din email și intră direct', async () => {
    const teacher = MOCK_USERS.find((u) => u.role === 'teacher')!;
    const user = userEvent.setup();
    renderLogin();
    await user.type(await screen.findByLabelText('Email'), teacher.email);
    await user.click(screen.getByRole('button', { name: 'Am uitat parola' }));
    // Emailul scris deja se păstrează.
    expect(screen.getByLabelText('Email')).toHaveValue(teacher.email);
    await user.click(screen.getByRole('button', { name: 'Trimite codul' }));

    const submit = await screen.findByRole('button', { name: 'Schimbă parola' });
    await user.type(screen.getByLabelText('Codul din email'), '000000');
    expect(submit).toBeDisabled();
    await user.type(screen.getByLabelText('Parola nouă'), 'parola-schimbata');
    await user.click(submit);
    expect(await screen.findByText('Cod incorect sau expirat.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Trimite alt cod' }));
    expect(await screen.findByText(/am trimis acolo un cod nou/)).toBeInTheDocument();
    expect(screen.getByLabelText('Codul din email')).toHaveValue('');
    await user.type(screen.getByLabelText('Codul din email'), '123456');
    await user.click(submit);
    expect(await screen.findByText('pagina membrului')).toBeInTheDocument();
    await expect(client.auth.login({ email: teacher.email, password: MOCK_PASSWORD })).rejects.toMatchObject({ status: 401 });
    await expect(client.auth.login({ email: teacher.email, password: 'parola-schimbata' })).resolves.toBeDefined();
  });

  it('nu spune că o adresă nu are cont și permite întoarcerea la autentificare', async () => {
    const user = userEvent.setup();
    renderLogin();
    await user.click(await screen.findByRole('button', { name: 'Am uitat parola' }));
    await user.type(screen.getByLabelText('Email'), 'nimeni@usm.ro');
    await user.click(screen.getByRole('button', { name: 'Trimite codul' }));
    expect(await screen.findByText(/Dacă există un cont cu adresa nimeni@usm\.ro/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Înapoi la autentificare' }));
    expect(screen.getByRole('button', { name: 'Intră' })).toBeInTheDocument();
  });

  it('trimite la politica de confidențialitate, fără să piardă datele contului nou', async () => {
    const user = userEvent.setup();
    renderLogin();
    expect(await screen.findByRole('link', { name: 'Politica de confidențialitate' })).toHaveAttribute('href', '/privacy');
    await user.click(screen.getByRole('radio', { name: 'Cont nou' }));
    const link = screen.getByRole('link', { name: 'politica de confidențialitate' });
    expect(link).toHaveAttribute('href', '/privacy');
    expect(link).toHaveAttribute('target', '_blank');
  });

  it('nu mai arată SSO, externii sau legătura spre panoul de administrare', async () => {
    renderLogin();
    await screen.findByLabelText('Email');
    expect(screen.queryByText(/contul universității/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/extern/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/ești administrator/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/autentificare de dezvoltare/i)).not.toBeInTheDocument();
  });
});
