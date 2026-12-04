import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';

/** Afișează locația curentă, ca testele să poată verifica redirecționările. */
export function LocationProbe() {
  const location = useLocation();
  return (
    <output data-testid="location" data-state={JSON.stringify(location.state ?? null)}>
      {location.pathname + location.search}
    </output>
  );
}

export interface RenderOptions {
  /** Adresa de pornire (implicit `/`). */
  path?: string;
  /** Rutele aplicației; fără ele, `ui` se afișează la orice adresă. */
  routes?: ReactNode;
  /** `history.state` inițial (ex. `{ from, expired }` pentru paginile de autentificare). */
  state?: unknown;
}

/**
 * Pagina în QueryClient (fără reîncercări) + MemoryRouter. Orice adresă fără rută proprie afișează
 * `LocationProbe`, deci după o redirecționare `screen.getByTestId('location')` arată unde s-a ajuns.
 */
export function renderWithProviders(ui: ReactNode, { path = '/', routes, state }: RenderOptions = {}) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const [pathname, search] = path.split('?');
  const result = render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[{ pathname, search: search ? `?${search}` : '', state }]}>
        <Routes>
          {routes ?? <Route path="*" element={ui} />}
          <Route path="*" element={<LocationProbe />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { ...result, queryClient };
}

/** Text și state ale locației curente (după `LocationProbe`). */
export function currentLocation(container: HTMLElement = document.body) {
  const el = container.querySelector('[data-testid="location"]');
  return el ? { path: el.textContent ?? '', state: JSON.parse(el.getAttribute('data-state') ?? 'null') } : null;
}
