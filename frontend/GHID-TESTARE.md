# Ghid de testare a front-end-ului pe propria mașină

Ghidul pornește de la zero. Front-end-ul are două moduri:

| Mod | Comandă | Ce îți trebuie |
|---|---|---|
| **Cu serverul real** (implicit) | `npm run dev` din rădăcina proiectului | Node.js 24, PostgreSQL 18, baza creată cu `npm run setup` (vezi `../INSTALL.md`). Redis nu este necesar. |
| **Demo, fără backend** | `npm run dev:mock` | Doar Node.js. Un server simulat (MSW) răspunde în browser, cu date demo. |

## 1. Ce îți trebuie

| Program | Versiune | Cum verifici |
|---|---|---|
| Node.js | 24 LTS (front-end-ul singur merge și cu 20.19+) | `node -v` |
| npm | vine cu Node | `npm -v` |
| PostgreSQL | 18, doar pentru modul cu serverul real | `psql -V` |
| Un browser modern | Chrome, Edge, Firefox sau Safari 16+ | – |

## 2. Instalare și pornire

**Cu serverul real**, din rădăcina depozitului:

```bash
npm install          # instalează rulatorul de scripturi
npm run setup        # backend + frontend + baza de date cu datele de exemplu
npm run dev          # API pe :3000, aplicația pe :5173
```

**Demo**, doar în `frontend/`:

```bash
npm install
npm run dev:mock
```

Deschide **<http://localhost:5173>**. Utilizatorii ajung în aplicația mobilă (`/user`), administratorii în panou (`/admin`).

## 3. Autentificare

### Cu serverul real
- Pe **/login** intri cu emailul și parola. Utilizatorii din datele de exemplu au parola **parola123**: Ion Popescu (student, `ion.popescu@student.example.edu`), Maria Ionescu (profesor, `maria.ionescu@example.edu`), Ana Rusu (extern, `ana.rusu@example.com`) și Andrei Rusu (admin, `andrei.rusu@example.edu`).
- Fila **Cont nou** creează un cont de student sau profesor și te autentifică imediat.
- Administratorii intră pe **/admin/login** cu email și parolă, fără al doilea pas.
- Serverul emite o sesiune reală, deci reîncărcarea paginii (F5) te păstrează autentificat. Fără Redis, sesiunile stau în memoria API-ului: dacă repornești API-ul, te autentifici din nou.
- Dacă baza a fost creată înainte de această schimbare, rulează o dată `npm run db:setup` în `backend/` (coloana `password_hash` și parolele de exemplu).
- **Dezactivate:** SSO (Keycloak), 2FA pentru administratori și OTP pentru externi; panoul „Autentificare de dezvoltare” nu mai apare pe paginile de autentificare.

### În demo (`dev:mock`)
- Conturile demo au parola **parola123**. Un cont creat în demo rămâne până la reîncărcarea paginii.
- Datele demo se resetează la reîncărcare; sesiunea rămâne până închizi fila.

## 4. Aplicația utilizatorilor (`/user`)

- **Acasă:** salutul, cota lunii (doar studenți), sporturile din catalog și următoarea rezervare cu butonul galben pentru QR.
- **Caută:** alege sportul și ziua (7 zile). Orele sunt afișate în fusul bazei (Europe/Bucharest). Sloturile:
  - *Liber* → **Continuă** deschide confirmarea;
  - *Listă de așteptare* (ocupat) → butonul devine **Intră pe lista de așteptare**;
  - *Rezervarea mea*, *Curs EF*, *Ocupat* nu se pot selecta.
  Grila se actualizează singură (SSE `slot-changed` și la 30 s).
- **Confirmă:** data, ora, participanții (dacă resursa are capacitate > 1), cota rămasă. Dacă slotul tocmai s-a ocupat (409), poți intra pe lista de așteptare din mesaj. Cota epuizată afișează mesajul dedicat.
- **Gata:** codul QR semnat de server, **Adaugă în calendar** descarcă `.ics`-ul de la server.
- **Rezervări:** Viitoare / Istoric, cod QR, calendar, **Anulează** (spune dacă intrarea a fost restituită). Sus apar listele de așteptare (acceptă oferta / renunță).
- **Profil:** datele contului, cota, notificările (push, email, SMS, limba mesajelor), limba și tema aplicației, deconectare, ștergerea contului. Exportul datelor (GDPR) apare ca indisponibil: serverul răspunde încă 501.
- Adresele se pot deschide direct și supraviețuiesc unui F5 (ex. `/user/search?sport=…&date=…`).

## 5. Panoul de administrare (`/admin`), pagină cu pagină

### Panou (FR-43, UI-08)
- Indicatori (rezervări și ocupare calculate din grilă, check-in-uri, neprezentări) și grila resurselor pe ore, cu titularii.
- **Blocare de urgență:** **Blochează** pe un rând → motiv → **Blochează acum**. Notificarea arată câte rezervări s-au anulat și câți utilizatori au fost anunțați; banda de urgență permite deblocarea.

### Rezervări
- Filtre după resursă, zi și stare, paginare. **Anulează** cere un motiv; titularul primește notificare, iar intrarea studentului se restituie.

### Resurse (FR-39)
- Selectează o resursă; editezi în panoul din dreapta: tip, locație, fotografie, capacitate, dotări, sporturi, program săptămânal, durata slotului, acces extern.
- **Validare dotări (FR-07):** un sport fără dotările cerute blochează salvarea.
- Programul are un singur interval pentru zilele bifate; pentru resursele cu ore diferite pe zile apare un avertisment.

### Sporturi (NFR-14)
- **Sport nou** și editare (denumiri RO/EN, pictogramă, dotări necesare). Contractul nu are ștergere.

### Blocări (FR-40…42)
- Lista blocărilor (curente și viitoare / istoric), **Blocare planificată** (mentenanță), **Deblochează**, raportul de livrare (anunțați / livrați / eșuați, pe canale).
- Blocările recurente nu sunt încă suportate de server (501), deci formularul nu le oferă.

### Orar EF (FR-42) și Evenimente (FR-44)
- Paginile există, dar afișează „încă indisponibil pe server”: rutele răspund 501. Butoanele de trimitere sunt dezactivate (`SERVER_READY` în fiecare pagină).

### Anunțuri
- Resursa și/sau intervalul, mesajul RO (și EN opțional). După trimitere vezi câți utilizatori au fost anunțați.

### Rapoarte (FR-45)
- Luna, ocuparea pe ore și pe resurse, neprezentări, rezervări pe categorii, utilizatori la limită. **CSV** descarcă raportul de la server. PDF-ul nu este încă implementat pe server.

### Reguli (FR-46)
- Valorile BR-01…BR-08; o valoare în afara limitelor blochează salvarea. Modificarea apare în *Jurnal audit*.

### Jurnal audit
- Filtre după administrator, entitate și perioadă, paginare, export CSV (generat în browser din toate paginile filtrului).

### Utilizatori (FR-05)
- Caută, filtrează după rol și stare. **Suspendă** (durată și motiv), **Reactivează**.
- **Adaugă utilizator**: nume, email, rol (oricare, inclusiv administrator), telefon (obligatoriu pentru externi), parolă și, opțional, fotografie.
- **Editează**: aceleași câmpuri; parola rămâne neschimbată dacă lași câmpul gol. Fotografia se schimbă sau se șterge imediat, din aceeași fereastră. Nu îți poți schimba propriul rol.
- **Șterge** (coșul): rezervările viitoare se anulează, istoricul rămâne anonimizat. Propriul cont nu are buton de ștergere; un cont care apare în jurnalul de audit (de ex. alt administrator) nu se poate șterge, se suspendă.

### Check-in (FR-03 / FR-15)
- Scanează QR-ul rezervării cu camera (HTTPS sau `localhost`) sau lipește conținutul codului (`<id>.<nonce>.<semnătură>`). Mesaje pentru cod invalid, check-in deja făcut, rezervare inactivă sau în afara ferestrei −10 / +15 min.
- Pentru un test complet: rezervă ca student pentru ziua curentă, deschide QR-ul din *Rezervări*, copiază conținutul și verifică-l ca admin.

### Contul meu (NFR-08)
- Datele sesiunii.

### Fotografia de profil (aplicația utilizatorilor)
- *Profil* → **Fotografia de profil** → **Adaugă fotografie** / **Schimbă fotografia** / **Șterge fotografia**. Imaginea se decupează pătrat și se micșorează la 512 px înainte de trimitere; apare imediat în profil, pe pagina de start și în panoul de administrare.

## 6. Teme, limbă, accesibilitate
- Panou: meniul din stânga-jos (**Limbă**, **Aspect**). Aplicația: **Profil**.
- Tastatură: `Tab` / `Shift+Tab`, `Esc` închide ferestrele, `Enter`/`Space` activează butoanele. Primul `Tab` arată „Sari la conținut” în panou.
- Panoul: de la 1366×768 (SYS-02). Aplicația: coloană de telefon, centrată pe ecranele mari.

## 7. Teste automate

```bash
npm run typecheck     # tipurile TypeScript
npm test              # Vitest + MSW
npm run test:browsers # Playwright: Chromium, Firefox, WebKit și două profiluri de telefon, pe serverul simulat
npm run test:cypress  # Cypress: testele de UI din cypress/e2e, fără fereastră, pe serverul simulat (portul 5175)
npm run cy:open       # Cypress cu fereastră: alegi browserul și testul și îl urmărești pas cu pas
npm run build         # build de producție (fără mock-uri)
npm run build:demo    # build static cu serverul simulat inclus
npm run api:generate  # regenerează src/api/generated din assets/livrabil05/openapi.yaml
```

Testele acoperă validările, maparea tipurilor din contract, exportul CSV, paritatea traducerilor RO/EN (inclusiv `member.*.json`), tema, contractul API pe serverul simulat (rutele adminului, autentificarea, blocarea de urgență, check-in), fluxul de rezervare al studentului (rezervă → listă → 409 → anulare → cotă restituită), orele în fusul bazei peste schimbarea de oră și accesibilitatea structurală (axe).

Testele Playwright sunt în `e2e/`: `smoke.spec.ts` (autentificare, navigare, acces) și `booking.spec.ts`, testul end-to-end în care studentul rezervă un interval, primește biletul cu cod QR și anulează rezervarea. Doar acesta: `npm run test:browsers -- booking`.

Testele Cypress sunt în `cypress/e2e/` (17 teste), pe serverul simulat:

- `booking.cy.ts`: formularul de autentificare (butonul inactiv până sunt completate câmpurile, mesajul la parolă greșită) și fluxul de rezervare al studentului (interval → confirmare → bilet QR → anulare);
- `register.cy.ts`: contul nou (validarea câmpurilor, email deja folosit, cont de student creat cu cota întreagă);
- `profile.cy.ts`: limba (păstrată după reîncărcare), tema, preferințele de notificare, deconectarea;
- `waitlist.cy.ts`: intrarea pe lista de așteptare pentru un interval ocupat și renunțarea;
- `admin.cy.ts`: studentul fără drepturi la `/admin/login`, crearea, căutarea și ștergerea unui utilizator, salvarea unei reguli, codul QR invalid la check-in, blocarea de urgență și deblocarea.

Ambele comenzi pornesc singure serverul simulat pe portul 5175, deci nu se încurcă cu `npm run dev`. Datele simulate se resetează la fiecare încărcare de pagină, așa că testele se mișcă după autentificare doar prin linkurile aplicației, iar cele de admin folosesc o fereastră de 1280×900. Comenzile comune (`cy.signIn`, `cy.field`) sunt în `cypress/support/e2e.ts`. La un test picat, captura rămâne în `cypress/screenshots/`. Un singur spec, fără fereastră: `npx start-server-and-test cy:server http://127.0.0.1:5175/login "cypress run --spec cypress/e2e/admin.cy.ts"`.

Problemă cunoscută, găsită de testul de blocare: după „Deblochează” din bannerul de pe panou, mesajul „… a fost deblocată” nu apare, fiindcă bannerul dispare înainte ca mesajul să fie afișat (`dashboard/EmergencyBanner.tsx`). Deblocarea în sine funcționează; testul verifică doar că bannerul dispare.

Cazurile de test pentru Testiny (cele nouă categorii din laborator) și încărcarea rezultatelor automate sunt descrise în `testing/testiny/README.md`.

## 8. Configurare

- `.env.development` (implicit pentru `npm run dev`): `VITE_USE_MOCKS=false`, cererile `/api/*` trec prin proxy-ul Vite spre `VITE_API_PROXY_TARGET` (implicit `http://localhost:3000`). Așa cookie-ul HttpOnly de refresh funcționează pe aceeași origine.
- `.env.mock` (pentru `npm run dev:mock`) și `.env.demo` (pentru `build:demo`): serverul simulat.
- Suprascrierile locale merg în **`.env.development.local`** (ignorat de git). Fișierele `.env` se citesc doar la pornire.

## 9. Probleme frecvente

| Simptom | Cauză / soluție |
|---|---|
| „Serverul nu răspunde” pe ecranul de autentificare | API-ul nu rulează pe :3000. Pornește totul cu `npm run dev` din rădăcină. |
| Panoul de dezvoltare spune că serverul nu permite autentificarea | Setează `NODE_ENV=development` și `DEV_LOGIN=true` în `backend/.env`, apoi repornește API-ul. |
| Te întoarce la login după repornirea API-ului | Fără Redis, sesiunile sunt în memoria API-ului. Autentifică-te din nou. |
| Pagina afișează „501” sau „încă indisponibil” | Ruta nu e încă implementată pe server (lista în `backend/README.md`). |
| Portul 5173 e ocupat | `npm run dev -- --port 5174` (și actualizează `PWA_URL` în `backend/.env`). |
| În demo, pagina e goală și consola arată `mockServiceWorker.js` | Fișierul e în `public/`; în Firefox privat service worker-ul poate fi blocat: folosește o fereastră normală. |

## 10. Aplicația instalabilă și modul fără internet

Service worker-ul există doar în build-ul real (nu în `npm run dev` și nici în `dev:mock`), iar browserele îl acceptă doar pe `https://` sau `localhost`. Pe adresa IP din rețea (`http://192.168…`) aplicația merge, dar fără instalare, fără modul offline și fără camera pentru scanat: e o regulă a browserelor, nu o problemă a aplicației.

1. Din rădăcină: `docker compose up -d --build`, apoi deschide `http://localhost` și intră cu un student care are o rezervare viitoare. Deschide o dată *Rezervări*.
2. **Fără internet:** în Chrome, F12 → *Network* → lista **No throttling** (lângă *Disable cache*, care rămâne nebifat) → **Offline**, apoi reîncarcă pagina cu Ctrl + R. Rezervările și codul QR rămân, cu bara „Fără internet · date de la …”. Alege din nou *No throttling*: bara dispare în cel mult 15 secunde.
3. **Instalare pe PC:** *Profil → Instalează aplicația*. Butonul rămâne vizibil și după instalare; atunci arată pașii. Aplicația instalată apare în meniul Start și în `chrome://apps`.
4. **Pe un telefon Android, prin cablu USB:** activează *Depanare USB* pe telefon; pe PC deschide `chrome://inspect/#devices` → *Port forwarding* → portul `8080` spre `localhost:80`; pe telefon deschide `http://localhost:8080`.
5. **Pe un telefon Android, fără cablu (doar pentru teste):** în Chrome, deschide `chrome://flags/#unsafely-treat-insecure-origin-as-secure` (în Brave, `brave://flags/…`), scrie adresa exactă, de exemplu `http://192.168.1.10`, alege *Enabled* și repornește browserul. După test, pune opțiunea înapoi pe *Default*.
6. **Pe iPhone:** doar după instalarea pe un server cu `https://`.

**Codul pentru un cont nou** se citește în Mailpit, pe PC, la `http://localhost:8025`, chiar dacă aplicația e deschisă pe telefon prin adresa IP. În varianta din Docker, Mailpit nu răspunde intenționat pe adresa IP.

### Notificările push

Merg în aceleași condiții ca modul offline: doar în build-ul real, pe `https://` sau `localhost`.

1. Generează cheile, o singură dată: `cd backend`, apoi `npx web-push generate-vapid-keys`. Pune-le în `.env` din rădăcină, la `VAPID_PUBLIC_KEY` și `VAPID_PRIVATE_KEY` (nu în git), apoi rulează `docker compose up -d --build`.
2. Intră cu un student și fă o rezervare. Pe ecranul „Gata!” apasă *Da, anunță-mă* și acceptă întrebarea browserului. Întrebarea apare o singură dată; altfel, *Profil → Notificări push*.
3. Închide fila. Într-un alt browser, ca administrator, anulează rezervarea sau trimite un anunț pentru resursa ei: notificarea apare în câteva secunde, iar la click se deschide aplicația.
4. Dacă nu apare: verifică *Setări Windows → Sistem → Notificări* pentru Chrome și `docker compose logs worker`. În Brave, activează *Use Google services for push messaging* din `brave://settings/privacy`.
