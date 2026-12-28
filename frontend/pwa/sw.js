/*
 * Service worker-ul CampusSport (MAKETA-4). La build, `pwa/plugin.ts` pune versiunea și lista de fișiere.
 * Păstrează doar aplicația (HTML, JS, CSS, fonturi, imagini). Răspunsurile API nu trec pe aici:
 * rezervările fără internet sunt ținute de aplicație (`src/lib/offline.ts`), care le șterge la deconectare.
 */
const VERSION = '__VERSION__';
const FILES = ['__FILES__'];
const APP = `cs-app-${VERSION}`;
const IMAGES = 'cs-images';
const MAX_IMAGES = 80;
// `Vary` (compresie, CORS) nu contează aici: conținutul unui fișier depinde doar de adresa lui.
const MATCH = { ignoreVary: true };

self.addEventListener('install', (event) => {
  // `reload` ocolește cache-ul HTTP, ca pagina păstrată să fie cea din versiunea aceasta.
  event.waitUntil(caches.open(APP).then((cache) => cache.addAll(FILES.map((url) => new Request(url, { cache: 'reload' })))));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('cs-app-') && k !== APP).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Versiunea nouă așteaptă până când utilizatorul apasă „Actualizează”.
self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') void self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || /^\/(api|health)(\/|$)/.test(url.pathname)) return;

  if (request.mode === 'navigate') event.respondWith(page());
  else if (url.pathname.startsWith('/assets/')) event.respondWith(asset(request));
  else if (url.pathname.startsWith('/images/')) event.respondWith(image(event));
});

/** Mesajul trimis de server (`messages.ts`): titlu, text și pagina de deschis. */
self.addEventListener('push', (event) => {
  let message = {};
  try {
    message = event.data?.json() ?? {};
  } catch {
    /* conținut invalid: apare notificarea generică, pentru că browserele cer una la fiecare push */
  }
  event.waitUntil(
    self.registration.showNotification(message.title || 'CampusSport', {
      body: message.body || '',
      icon: '/icons/icon-192.png',
      badge: '/icons/badge-96.png',
      data: { url: message.url },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(openPage(event.notification.data?.url));
});

/** Folosește fereastra deja deschisă a aplicației; doar adrese din aplicație. */
async function openPage(path) {
  const target = new URL(path || '/', self.location.origin);
  const url = target.origin === self.location.origin ? target.href : self.location.origin;
  const [open] = await self.clients.matchAll({ type: 'window' });
  if (!open) return self.clients.openWindow(url);
  await open.focus().catch(() => undefined);
  return open.navigate(url);
}

/** Orice adresă a aplicației primește aceeași pagină; ruta o alege React Router. */
async function page() {
  const cache = await caches.open(APP);
  return (await cache.match('/', MATCH)) ?? fetch('/');
}

/** Numele conține hash-ul conținutului, deci fișierul din cache e mereu cel bun. */
async function asset(request) {
  const cache = await caches.open(APP);
  const hit = await cache.match(request, MATCH);
  if (hit) return hit;
  const res = await fetch(request);
  // Un server care răspunde cu pagina aplicației la un fișier lipsă nu trebuie să strice cache-ul.
  if (res.ok && !res.headers.get('content-type')?.includes('text/html')) await cache.put(request, res.clone());
  return res;
}

/** Imaginea din cache apare imediat și se reîmprospătează în fundal. */
async function image(event) {
  const cache = await caches.open(IMAGES);
  const hit = await cache.match(event.request, MATCH);
  const fresh = fetch(event.request).then(async (res) => {
    if (res.ok) {
      await cache.put(event.request, res.clone());
      const keys = await cache.keys();
      await Promise.all(keys.slice(0, Math.max(0, keys.length - MAX_IMAGES)).map((k) => cache.delete(k)));
    }
    return res;
  });
  if (!hit) return fresh;
  event.waitUntil(fresh.catch(() => undefined));
  return hit;
}
