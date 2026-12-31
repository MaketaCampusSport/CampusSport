# Alinierea front-end-ului la contractul API

Contractul este `assets/livrabil05/openapi.yaml` (64 de operații sub `/api/v1`). Front-end-ul nu mai folosește rute „presupuse”:

- tipurile se generează din contract în `src/api/generated/` (`npm run api:generate`, rezultatul se versionează);
- `src/api/client.ts` are o metodă pentru fiecare operație, cu JSON snake_case exact ca în specificație;
- serverul simulat (`src/mocks/*Handlers.ts`, `handlers.ts`) răspunde pe aceleași rute și cu aceleași forme, inclusiv corpurile de eroare `{ code, message_ro, message_en, details? }`.

Singurele rute în afara contractului sunt `GET /auth/dev/users` și `POST /auth/dev/login`: autentificarea de dezvoltare, care există doar când API-ul rulează cu `NODE_ENV=development` (altfel 404).

## Autentificare

| Pas | Rută |
|---|---|
| Pornire la încărcare | `POST /auth/refresh` (cookie HttpOnly `refresh_token`, path `/api/v1/auth`) → `Session` |
| Autentificare (toate rolurile, inclusiv administratori) | `POST /auth/login` `{email, password}` → `Session` + cookie |
| Cont nou (rolul vine din domeniul emailului) | `POST /auth/register` `{full_name, email, password, phone?}` → `{registration_id, expires_in}` și cod pe email; apoi `POST /auth/register/verify` `{registration_id, code}` → `Session` + cookie |
| Parolă uitată | `POST /auth/password/forgot` `{email}` → `{reset_id, expires_in}`, la fel și pentru o adresă fără cont; apoi `POST /auth/password/reset` `{reset_id, code, password}` → `Session` + cookie |
| Dezactivate | SSO (`/auth/sso/*`), 2FA (`/auth/2fa/verify`) și OTP pentru externi (`/auth/external/*`), comentate în spec și în cod |
| Ieșire | `POST /auth/logout` |

Tokenul de acces stă doar în memorie. La un `401`, `http.ts` încearcă o singură dată `POST /auth/refresh`; dacă nici acesta nu reușește, gărzile de rută trimit la `/login` sau `/admin/login`. Rutele publice (ex. `/availability`) răspund tot cu `401` la un token expirat, ca rezervările proprii să rămână marcate. Un `429` sau o eroare a serverului la refresh nu încheie sesiunea. Tokenul de refresh vechi mai este acceptat 60 de secunde, deci mai multe file pot cere refresh în același timp.

## Funcții ale machetelor care nu au rută în contract

Au fost scoase din interfață sau înlocuite. Dacă sunt necesare, se adaugă întâi în `assets/livrabil05/openapi.yaml`, apoi în backend și aici.

| Pagină | Ce lipsește |
|---|---|
| Sporturi | ștergerea unui sport |
| Resurse | indicatorul „blocată” vine din `GET /admin/blocks`; un singur interval orar pentru zilele bifate |
| Blocări | previzualizarea rezervărilor afectate, editarea, recurența (serverul răspunde 501), tipul „curățenie”, alegerea canalelor |
| Panou | variația față de săptămâna trecută; numărul de rezervări anulate în banda de urgență |
| Rapoarte | variațiile față de luna trecută; exportul PDF (501 pe server) |
| Jurnal audit | căutarea text liber; lista administratorilor vine din `GET /admin/users` |
| Utilizatori | coloana „neprezentări luna aceasta” |
| Anunțuri | istoricul, estimarea audienței, categoria, titlul și canalele |
| Check-in | resursa și ora în rezultat (`CheckInResult` are doar titularul, categoria și ora check-in-ului) |
| Evenimente | lista evenimentelor, recurența, previzualizarea conflictelor (rămâne confirmarea la `409 CONFLICTS_NEED_CONFIRMATION`) |
| Rezervări (admin) | numele titularului: contractul `Booking` nu îl are; se ia din grila zilei |
| Cont admin | configurarea TOTP din interfață (se face cu `npm run admin:enroll-totp`) |
| Profil utilizator | exportul datelor (`GET /me/export` răspunde 501) |

## Rute încă 501 pe server

Lista actuală este în `backend/README.md`. În interfață, paginile Orar EF și Evenimente sunt dezactivate (`SERVER_READY = false`), iar exportul PDF și exportul datelor personale apar ca indisponibile.
