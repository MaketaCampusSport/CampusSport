import { http as mswHttp, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/i18n';
import { server } from '@/mocks/node';
import { useMockServer } from '@/test/msw';
import { API_BASE } from './config';
import {
  ApiError,
  getAccessToken,
  http,
  refreshSession,
  setAccessToken,
  setSessionListener,
  setUnauthorizedHandler,
} from './http';

useMockServer();

const url = (path: string) => `${API_BASE}${path}`;
const session = (token: string) => ({
  access_token: token,
  token_type: 'Bearer',
  expires_in: 900,
  user: { id: 'u1', full_name: 'Ion', email: 'ion@x.md', role: 'student', status: 'active' },
});

/** Răspunde cu antetele primite, ca să le putem verifica. */
function echo(path: string, method: 'get' | 'post' = 'get') {
  const seen: Request[] = [];
  server.use(
    mswHttp[method](url(path), ({ request }) => {
      seen.push(request.clone());
      return HttpResponse.json({ ok: true });
    }),
  );
  return seen;
}

beforeEach(async () => {
  await i18n.changeLanguage('ro');
});
afterEach(() => {
  setAccessToken(null);
  setUnauthorizedHandler(null);
  setSessionListener(null);
});

describe('http – cererea', () => {
  it('trimite Bearer doar când există un token', async () => {
    const seen = echo('/things');
    await http.get('/things');
    setAccessToken('abc');
    await http.get('/things');
    expect(seen[0].headers.get('authorization')).toBeNull();
    expect(seen[1].headers.get('authorization')).toBe('Bearer abc');
  });

  it('Accept-Language urmează limba interfeței', async () => {
    const seen = echo('/things');
    await http.get('/things');
    await i18n.changeLanguage('en');
    await http.get('/things');
    expect(seen.map((r) => r.headers.get('accept-language'))).toEqual(['ro', 'en']);
  });

  it('JSON-ul are Content-Type; formularele nu primesc unul impus', async () => {
    const seen = echo('/things', 'post');
    await http.post('/things', { a: 1 });
    await http.upload('/things', new FormData());
    expect(seen[0].headers.get('content-type')).toBe('application/json');
    expect(await seen[0].json()).toEqual({ a: 1 });
    expect(seen[1].headers.get('content-type') ?? '').not.toContain('application/json');
  });

  it('omite din query valorile goale, null și undefined', async () => {
    const seen = echo('/things');
    await http.get('/things', { a: 'x', b: '', c: null, d: undefined, e: 0, f: false });
    expect(new URL(seen[0].url).search).toBe('?a=x&e=0&f=false');
  });

  it('204 întoarce undefined', async () => {
    server.use(mswHttp.delete(url('/things/1'), () => new HttpResponse(null, { status: 204 })));
    await expect(http.delete('/things/1')).resolves.toBeUndefined();
  });

  it('blob întoarce conținutul fișierului', async () => {
    server.use(mswHttp.get(url('/export'), () => new HttpResponse('a;b', { headers: { 'content-type': 'text/csv' } })));
    const blob = await http.blob('/export');
    expect(blob.size).toBe(3);
    expect(blob.type).toBe('text/csv');
  });
});

describe('http – 401 și reîmprospătarea sesiunii', () => {
  /** /things cere tokenul `fresh`; /auth/refresh îl emite de câte ori e apelat. */
  function protectedApi(refreshOk = true) {
    const calls = { refresh: 0, things: 0 };
    server.use(
      mswHttp.post(url('/auth/refresh'), () => {
        calls.refresh++;
        return refreshOk
          ? HttpResponse.json(session('fresh'))
          : HttpResponse.json({ code: 'UNAUTHENTICATED' }, { status: 401 });
      }),
      mswHttp.get(url('/things'), ({ request }) => {
        calls.things++;
        return request.headers.get('authorization') === 'Bearer fresh'
          ? HttpResponse.json({ ok: true })
          : HttpResponse.json({ code: 'UNAUTHENTICATED' }, { status: 401 });
      }),
      mswHttp.get(url('/me'), () => HttpResponse.json({ code: 'UNAUTHENTICATED' }, { status: 401 })),
    );
    return calls;
  }

  it('un token expirat se reîmprospătează o dată, iar cererea se repetă cu cel nou', async () => {
    const calls = protectedApi();
    const listener = vi.fn();
    setSessionListener(listener);
    setAccessToken('stale');
    await expect(http.get('/things')).resolves.toEqual({ ok: true });
    expect(calls).toEqual({ refresh: 1, things: 2 });
    expect(getAccessToken()).toBe('fresh');
    expect(listener).toHaveBeenCalledWith(expect.objectContaining({ access_token: 'fresh' }));
  });

  it('dacă reîmprospătarea eșuează: tokenul se uită și aplicația află că sesiunea a expirat', async () => {
    const calls = protectedApi(false);
    const onUnauthorized = vi.fn();
    setUnauthorizedHandler(onUnauthorized);
    setAccessToken('stale');
    await expect(http.get('/things')).rejects.toMatchObject({ status: 401, code: 'UNAUTHENTICATED' });
    expect(calls.refresh).toBe(1);
    expect(getAccessToken()).toBeNull();
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });

  it('/me fără sesiune nu declanșează „sesiune expirată” (e doar verificarea de la pornire)', async () => {
    protectedApi(false);
    const onUnauthorized = vi.fn();
    setUnauthorizedHandler(onUnauthorized);
    await expect(http.get('/me')).rejects.toBeInstanceOf(ApiError);
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it('rutele /auth/* nu se reîncearcă (o parolă greșită nu e o sesiune expirată)', async () => {
    const calls = protectedApi();
    const onUnauthorized = vi.fn();
    setUnauthorizedHandler(onUnauthorized);
    server.use(mswHttp.post(url('/auth/login'), () => HttpResponse.json({ code: 'INVALID_CREDENTIALS' }, { status: 401 })));
    await expect(http.post('/auth/login', {})).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    expect(calls.refresh).toBe(0);
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it('un al doilea 401 după reîmprospătare nu mai reîncearcă', async () => {
    const calls = { refresh: 0, things: 0 };
    server.use(
      mswHttp.post(url('/auth/refresh'), () => {
        calls.refresh++;
        return HttpResponse.json(session('fresh'));
      }),
      mswHttp.get(url('/things'), () => {
        calls.things++;
        return HttpResponse.json({ code: 'UNAUTHENTICATED' }, { status: 401 });
      }),
    );
    await expect(http.get('/things')).rejects.toMatchObject({ status: 401 });
    expect(calls).toEqual({ refresh: 1, things: 2 });
  });

  it('refreshSession: cereri simultane împart o singură cerere', async () => {
    const calls = protectedApi();
    const [a, b] = await Promise.all([refreshSession(), refreshSession()]);
    expect(a).toBe(b);
    expect(calls.refresh).toBe(1);
    // După încheiere se poate cere din nou.
    await refreshSession();
    expect(calls.refresh).toBe(2);
  });

  it('refreshSession: null fără sesiune, eroare când serverul nu răspunde', async () => {
    server.use(mswHttp.post(url('/auth/refresh'), () => HttpResponse.json({})));
    await expect(refreshSession()).resolves.toBeNull();
    server.use(mswHttp.post(url('/auth/refresh'), () => HttpResponse.error()));
    await expect(refreshSession()).rejects.toMatchObject({ code: 'NETWORK' });
    server.use(mswHttp.post(url('/auth/refresh'), () => new HttpResponse(null, { status: 502 })));
    await expect(refreshSession()).rejects.toMatchObject({ status: 502 });
    server.use(mswHttp.post(url('/auth/refresh'), () => HttpResponse.json({ code: 'RATE_LIMITED' }, { status: 429 })));
    await expect(refreshSession()).rejects.toMatchObject({ status: 429 });
    expect(getAccessToken()).toBeNull();
  });

  it('prea multe cereri nu încheie sesiunea', async () => {
    const onUnauthorized = vi.fn();
    setUnauthorizedHandler(onUnauthorized);
    server.use(
      mswHttp.get(url('/things'), () => HttpResponse.json({ code: 'UNAUTHENTICATED' }, { status: 401 })),
      mswHttp.post(url('/auth/refresh'), () => HttpResponse.json({ code: 'RATE_LIMITED' }, { status: 429 })),
    );
    await expect(http.get('/things')).rejects.toMatchObject({ status: 429 });
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it('fără rețea, un token expirat nu încheie sesiunea', async () => {
    const onUnauthorized = vi.fn();
    setUnauthorizedHandler(onUnauthorized);
    server.use(
      mswHttp.get(url('/things'), () => HttpResponse.json({ code: 'UNAUTHENTICATED' }, { status: 401 })),
      mswHttp.post(url('/auth/refresh'), () => HttpResponse.error()),
    );
    await expect(http.get('/things')).rejects.toMatchObject({ code: 'NETWORK' });
    expect(onUnauthorized).not.toHaveBeenCalled();
  });
});

describe('http – erori', () => {
  const fail = (status: number, body: unknown, init: ResponseInit = {}) =>
    server.use(
      mswHttp.get(url('/fail'), () =>
        typeof body === 'string'
          ? new HttpResponse(body, { status, ...init })
          : HttpResponse.json(body as Record<string, unknown>, { status, ...init }),
      ),
    );

  it('alege mesajul în limba interfeței și păstrează codul, detaliile și corpul', async () => {
    const body = {
      code: 'SLOT_TAKEN',
      message_ro: 'Intervalul e ocupat.',
      message_en: 'The slot is taken.',
      details: { x: 1 },
      waitlist_offer: { available: true },
    };
    fail(409, body);
    await expect(http.get('/fail')).rejects.toMatchObject({
      status: 409,
      code: 'SLOT_TAKEN',
      message: 'Intervalul e ocupat.',
      details: { x: 1 },
      body,
    });
    await i18n.changeLanguage('en');
    await expect(http.get('/fail')).rejects.toMatchObject({ message: 'The slot is taken.' });
  });

  it('lipsa traducerii cade pe cealaltă limbă', async () => {
    await i18n.changeLanguage('en');
    fail(422, { code: 'X', message_ro: 'Doar în română' });
    await expect(http.get('/fail')).rejects.toMatchObject({ message: 'Doar în română' });
  });

  it('acceptă și `message` ca text sau ca obiect {ro, en}', async () => {
    fail(400, { message: 'simplu' });
    await expect(http.get('/fail')).rejects.toMatchObject({ message: 'simplu' });
    fail(400, { message: { en: 'only english' } });
    await expect(http.get('/fail')).rejects.toMatchObject({ message: 'only english' });
  });

  it('un corp care nu e JSON păstrează textul de stare HTTP', async () => {
    fail(502, '<html>Bad gateway</html>', { statusText: 'Bad Gateway' });
    const err = await http.get('/fail').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 502, message: 'Bad Gateway', code: undefined });
  });

  it('o eroare de rețea devine ApiError(0, NETWORK) cu mesaj tradus', async () => {
    server.use(mswHttp.get(url('/fail'), () => HttpResponse.error()));
    await expect(http.get('/fail')).rejects.toMatchObject({ status: 0, code: 'NETWORK', message: i18n.t('errors.network') });
  });

  it('o cerere anulată se propagă ca AbortError, nu ca eroare de rețea', async () => {
    // Sub jsdom, fetch (din Node) aruncă DOMException-ul lui Node, nu pe cel global al jsdom; un browser
    // are unul singur. Folosim clasa din Node, ca `instanceof DOMException` să se comporte ca în browser.
    const probe = new AbortController();
    const pendingProbe = fetch(url('/probe'), { signal: probe.signal }).catch((e: unknown) => e);
    probe.abort();
    vi.stubGlobal('DOMException', ((await pendingProbe) as object).constructor);
    server.use(mswHttp.get(url('/slow'), () => new Promise(() => undefined)));
    const controller = new AbortController();
    const pending = http.get('/slow', undefined, controller.signal);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    vi.unstubAllGlobals();
  });
});
