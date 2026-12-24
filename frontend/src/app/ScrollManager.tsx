import { useEffect, useLayoutEffect, useRef } from 'react';
import { Outlet, useLocation, useNavigationType } from 'react-router';

/**
 * Fiecare pagină nouă se deschide de sus; „Înapoi” și „Înainte” revin unde era derulată pagina.
 * Filtrele din URL (aceeași cale, alți parametri) nu mișcă pagina.
 */
export function ScrollManager() {
  const { key, pathname } = useLocation();
  const type = useNavigationType();
  const positions = useRef(new Map<string, number>());
  const lastPath = useRef<string | null>(null);

  // Browserul ar încerca și el să refacă poziția, înainte ca pagina să fie randată.
  useEffect(() => {
    const previous = window.history.scrollRestoration;
    window.history.scrollRestoration = 'manual';
    return () => {
      window.history.scrollRestoration = previous;
    };
  }, []);

  useLayoutEffect(() => {
    if (lastPath.current !== null && lastPath.current !== pathname) {
      window.scrollTo(0, type === 'POP' ? (positions.current.get(key) ?? 0) : 0);
    }
    lastPath.current = pathname;
    const save = () => positions.current.set(key, window.scrollY);
    window.addEventListener('scroll', save, { passive: true });
    return () => window.removeEventListener('scroll', save);
  }, [key, pathname, type]);

  return <Outlet />;
}
