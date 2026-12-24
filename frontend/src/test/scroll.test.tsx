import { act, render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ScrollManager } from '@/app/ScrollManager';
import { BottomNav } from '@/components/BottomNav';
import '@/i18n';

function setup(initial = '/user') {
  const page = (name: string) => (
    <>
      <p>{name}</p>
      <BottomNav />
    </>
  );
  const router = createMemoryRouter(
    [
      {
        element: <ScrollManager />,
        children: [
          { path: '/user', element: page('acasă') },
          { path: '/user/search', element: page('caută') },
        ],
      },
    ],
    { initialEntries: [initial] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

/** jsdom nu derulează: ținem noi poziția, ca browserul. */
function scrolledTo(y: number) {
  Object.defineProperty(window, 'scrollY', { value: y, configurable: true });
  window.dispatchEvent(new Event('scroll'));
}

describe('derularea la schimbarea paginii', () => {
  const scrollTo = vi.fn();
  beforeEach(() => vi.stubGlobal('scrollTo', scrollTo));
  afterEach(() => {
    vi.unstubAllGlobals();
    scrollTo.mockReset();
    scrolledTo(0);
  });

  it('alt tab se deschide de sus, iar „Înapoi” revine unde erai', async () => {
    const router = setup();
    scrolledTo(420);
    await act(() => router.navigate('/user/search'));
    expect(screen.getByText('caută')).toBeInTheDocument();
    expect(scrollTo).toHaveBeenLastCalledWith(0, 0);
    scrolledTo(0);
    await act(() => router.navigate(-1));
    expect(scrollTo).toHaveBeenLastCalledWith(0, 420);
  });

  it('schimbarea filtrelor din adresă nu mișcă pagina', async () => {
    const router = setup('/user/search');
    scrolledTo(300);
    await act(() => router.navigate('/user/search?date=2026-12-28', { replace: true }));
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('atingerea tabului deja deschis duce pagina sus', () => {
    setup();
    act(() => screen.getByRole('link', { name: 'Acasă' }).click());
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });
  });
});
