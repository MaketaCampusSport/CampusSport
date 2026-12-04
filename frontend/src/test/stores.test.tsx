import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n, { setLanguage } from '@/i18n';
import { Toaster } from '@/components/ui/Toaster';
import { useScheduleWizardStore } from '@/features/admin/schedule/wizardStore';
import { toast, useToastStore } from '@/stores/toastStore';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('toastStore', () => {
  beforeEach(() => useToastStore.setState({ toasts: [] }));

  it('păstrează doar ultimele 4 notificări, cu id-uri crescătoare', () => {
    for (let i = 1; i <= 6; i++) toast.info(`Mesaj ${i}`);
    const toasts = useToastStore.getState().toasts;
    expect(toasts.map((t) => t.title)).toEqual(['Mesaj 3', 'Mesaj 4', 'Mesaj 5', 'Mesaj 6']);
    expect(toasts.map((t) => t.id)).toEqual([...toasts.map((t) => t.id)].sort((a, b) => a - b));
    expect(new Set(toasts.map((t) => t.id)).size).toBe(4);
  });

  it('scurtăturile pun tonul potrivit, iar dismiss scoate doar notificarea aleasă', () => {
    toast.success('Salvat', 'Detalii');
    toast.error('Eroare');
    const [ok, err] = useToastStore.getState().toasts;
    expect(ok).toMatchObject({ tone: 'success', title: 'Salvat', description: 'Detalii' });
    expect(err).toMatchObject({ tone: 'error', title: 'Eroare' });
    useToastStore.getState().dismiss(ok!.id);
    expect(useToastStore.getState().toasts).toEqual([err]);
  });
});

describe('Toaster', () => {
  beforeEach(() => useToastStore.setState({ toasts: [] }));

  it('dispare singur după 5 s, iar erorile după 8 s', () => {
    vi.useFakeTimers();
    render(<Toaster />);
    act(() => {
      toast.success('Rezervare confirmată');
      toast.error('Nu s-a putut anula');
    });
    expect(screen.getByRole('status')).toHaveTextContent('Rezervare confirmată');

    act(() => vi.advanceTimersByTime(5000));
    expect(screen.queryByText('Rezervare confirmată')).not.toBeInTheDocument();
    expect(screen.getByText('Nu s-a putut anula')).toBeInTheDocument();

    act(() => vi.advanceTimersByTime(3000));
    expect(screen.queryByText('Nu s-a putut anula')).not.toBeInTheDocument();
  });

  it('se poate închide imediat cu butonul', async () => {
    render(<Toaster />);
    act(() => toast.info('Info'));
    await userEvent.click(screen.getByRole('button', { name: i18n.t('common.close') }));
    expect(screen.queryByText('Info')).not.toBeInTheDocument();
  });
});

describe('Orar EF – pașii asistentului', () => {
  const preview = { kind: 'file' as const, preview: {} as never };

  beforeEach(() => useScheduleWizardStore.getState().reset());

  it('încarcă → verifică → rezultat, apoi înapoi la început', () => {
    const store = useScheduleWizardStore;
    store.getState().setResult({ created: 1 } as never);
    store.getState().setPending(preview);
    expect(store.getState()).toMatchObject({ step: 2, pending: preview, result: null });

    store.getState().setResult({ created: 3 } as never);
    expect(store.getState()).toMatchObject({ step: 3, result: { created: 3 } });

    store.getState().backToUpload();
    expect(store.getState()).toMatchObject({ step: 1, pending: null, result: null });
  });
});

describe('Tema salvată', () => {
  it.each([
    ['dark', 'dark'],
    ['light', 'light'],
    ['system', 'system'],
    ['purple', 'system'],
    [null, 'system'],
  ])('la pornire, „%s” din localStorage devine %s', async (saved, expected) => {
    localStorage.clear();
    if (saved) localStorage.setItem('cs-theme', saved);
    vi.resetModules();
    const { useUiStore } = await import('@/stores/uiStore');
    expect(useUiStore.getState().theme).toBe(expected);
  });

  it('initTheme urmează schimbarea temei sistemului doar pe „system”', async () => {
    let listener: (() => void) | undefined;
    let dark = false;
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({
        get matches() {
          return dark;
        },
        addEventListener: (_: string, fn: () => void) => {
          listener = fn;
        },
      })),
    );
    localStorage.setItem('cs-theme', 'system');
    vi.resetModules();
    const { initTheme, useUiStore } = await import('@/stores/uiStore');
    initTheme();
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');

    dark = true;
    listener!();
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');

    useUiStore.getState().setTheme('light');
    listener!();
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
  });
});

describe('Limba interfeței', () => {
  afterEach(async () => {
    await i18n.changeLanguage('ro');
  });

  it('setLanguage salvează alegerea și actualizează <html lang>', async () => {
    setLanguage('en');
    await vi.waitFor(() => expect(i18n.language).toBe('en'));
    expect(localStorage.getItem('cs-lang')).toBe('en');
    expect(document.documentElement.lang).toBe('en');
  });
});
