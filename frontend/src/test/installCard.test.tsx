import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '@/i18n';
import { InstallCard } from '@/features/user/profile/InstallCard';
import { usePwa } from '@/lib/pwa';
import { renderWithProviders } from './render';

afterEach(() => {
  usePwa.setState({ installPrompt: null });
  vi.unstubAllGlobals();
});
const button = () => screen.getByRole('button', { name: 'Instalează' });

describe('Instalează aplicația', () => {
  it('deschide fereastra browserului, iar butonul rămâne și arată apoi pașii', async () => {
    const prompt = vi.fn(async () => undefined);
    usePwa.setState({ installPrompt: Object.assign(new Event('beforeinstallprompt'), { prompt }) });
    renderWithProviders(<InstallCard />);
    await userEvent.click(button());
    expect(prompt).toHaveBeenCalledOnce();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();

    await userEvent.click(button());
    expect(prompt).toHaveBeenCalledOnce();
    expect(screen.getByRole('status')).toHaveTextContent(/bara de adrese.*Dacă ai instalat-o deja/);
  });

  it('pe http simplu spune de ce nu se poate instala', async () => {
    vi.stubGlobal('isSecureContext', false);
    renderWithProviders(<InstallCard />);
    await userEvent.click(button());
    expect(screen.getByRole('status')).toHaveTextContent('https://');
  });

  it('în aplicația instalată nu mai are ce instala', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    renderWithProviders(<InstallCard />);
    expect(screen.getByText('Folosești aplicația instalată.')).toBeInTheDocument();
  });
});
