# CampusSport – Manual de utilizare (versiunea 1.0)

CampusSport este aplicația de rezervare a bazei sportive a Universității „Ștefan cel Mare” din Suceava (USV). Studenții, profesorii și utilizatorii externi rezervă online terenuri, săli și culoare la bazin, iar administratorii gestionează resursele, regulile și accesul la intrare.

Manualul are trei părți:

1. [Instalarea](#1-instalarea) – pentru beneficiar: condiții, resurse necesare și pașii de instalare (pe un laptop sau pe un server).
2. [Datele inițiale](#2-datele-inițiale) – ce conține baza de date la prima pornire.
3. [Utilizarea](#3-utilizarea) – ghid pentru fiecare tip de utilizator: student, profesor, extern, administrator și personalul de la intrare.

---

## 1. Instalarea

Aplicația rulează în containere Docker: baza de date PostgreSQL, Redis, serverul (API), procesul de fundal (worker) și aplicația web, servită de Caddy. O singură comandă pornește tot.

### 1.1. Condiții și resurse necesare

| | Laptop (demonstrație) | Server (producție) |
|---|---|---|
| Sistem | Windows 10/11, macOS sau Linux | Ubuntu 24.04 sau Debian 12 |
| Software | Docker Desktop (pe Windows cu WSL 2), Git | Docker Engine cu Compose, Git |
| Memorie | minimum 4 GB RAM liberi | minimum 2 vCPU și 4 GB RAM |
| Disc | câțiva GB liberi (imaginile Docker și baza de date) | 20 GB |
| Rețea | internet la prima pornire (descărcarea imaginilor) | un domeniu (ex. `sport.usv.ro`) cu înregistrare DNS de tip A spre server |
| Porturi | 80 și 443 libere pe laptop | 80 și 443 deschise în firewall |
| Adresă | `http://localhost` | `https://<domeniu>` (certificat HTTPS automat) |

Utilizatorii au nevoie doar de un browser actual: Chrome, Firefox, Safari sau Edge, pe telefon (Android 10+, iOS 16+) sau pe calculator. Nu se instalează nimic din magazinul de aplicații; de pe telefon, aplicația se poate pune pe ecranul principal chiar din browser (3.2).

### 1.2. Instalarea pe un laptop (demonstrație)

1. **Descărcați proiectul**:
   ```
   git clone https://github.com/MaketaCampusSport/CampusSport.git
   cd CampusSport
   ```
2. **Porniți Docker Desktop** și așteptați mesajul „Engine running”.
3. **Creați fișierul de configurare** `.env` din exemplu:
   ```
   copy .env.docker.example .env        (Windows)
   cp .env.docker.example .env          (Linux / macOS)
   ```
4. **Completați în `.env`** valorile de mai jos și lăsați restul neschimbat:
   ```
   NODE_ENV=production
   DEV_LOGIN=false
   SEED_EXAMPLE_DATA=false
   SEED_PRODUCTION_DATA=true
   ADMIN_EMAIL=admin@usv.ro
   ADMIN_NAME=Administrator Baza Sportiva
   ADMIN_PASSWORD=<parola administratorului, minimum 8 caractere>
   POSTGRES_PASSWORD=<secret>
   JWT_ACCESS_SECRET=<secret>
   QR_HMAC_SECRET=<secret>
   ```
   Pe laptop rămân `PUBLIC_SCHEME=http`, `DOMAIN=localhost` și `COOKIE_SECURE=false`.

   **Secretele** trebuie să conțină doar litere și cifre și să aibă cel puțin 32 de caractere. `POSTGRES_PASSWORD` intră în adresa bazei de date, iar caracterele `/ + @ :` o strică. Generați câte unul pentru fiecare variabilă:
   ```
   PowerShell:      -join ((48..57) + (65..90) + (97..122) | Get-Random -Count 40 | ForEach-Object { [char]$_ })
   Linux / macOS:   openssl rand -hex 32
   ```
   **Notificările push** (opțional) au nevoie de o pereche de chei, generată o singură dată:
   ```
   docker compose run --rm --no-deps api node node_modules/web-push/src/cli.js generate-vapid-keys
   ```
   Copiați *Public Key* în `VAPID_PUBLIC_KEY` și *Private Key* în `VAPID_PRIVATE_KEY`, iar în `VAPID_SUBJECT` puneți un email real de contact (`mailto:...`). Cheia privată este secretă. Nu schimbați cheile ulterior: utilizatorii nu mai primesc notificări până când redeschid aplicația.
5. **Porniți aplicația**:
   ```
   docker compose up -d --build
   ```
   Prima pornire durează câteva minute, cât se construiesc imaginile. Ordinea este: baza de date și Redis → migrarea schemei → datele inițiale → API și worker → aplicația web.
6. **Verificați** că totul a pornit:
   ```
   docker compose ps -a
   docker compose logs seed
   ```
   `migrate` și `seed` trebuie să fie `Exited (0)`, iar `api`, `worker` și `web` să ruleze. În jurnalul `seed` apare `Seeded production data { sports: 6, resources: 9, adminCreated: true }`.
7. **Deschideți** `http://localhost` și autentificați-vă cu `ADMIN_EMAIL` și `ADMIN_PASSWORD`.

Pe laptop, emailurile trimise de aplicație (codul pentru contul nou, confirmări, remindere) se pot vedea în Mailpit, la `http://localhost:8025`. Aplicația răspunde doar la adresa `localhost`, deci se folosește din browserul laptopului. Pentru acces de pe telefoane, instalați-o pe un server (1.3).

### 1.3. Instalarea pe un server (producție)

Pașii sunt aceiași ca pe laptop, cu diferențele de mai jos.

1. Instalați Docker Engine cu pluginul Compose și Git pe server ([docs.docker.com/engine/install](https://docs.docker.com/engine/install/)).
2. Creați înregistrarea DNS de tip A pentru domeniu, spre adresa IP a serverului, înainte de prima pornire. Certificatul HTTPS se cere automat (Let's Encrypt) când pornește aplicația.
3. În `.env`, pe lângă valorile de la pasul 4 de mai sus:
   ```
   PUBLIC_SCHEME=https
   DOMAIN=sport.usv.ro
   ACME_EMAIL=<email pentru certificat>
   COOKIE_SECURE=true
   COMPOSE_PROFILES=
   SMTP_HOST=<serverul de email>
   SMTP_PORT=587
   SMTP_USER=<contul de email>
   SMTP_PASSWORD=<parola contului>
   SMTP_FROM=CampusSport <adresa contului>
   ```
   `COMPOSE_PROFILES` gol oprește Mailpit. În producție emailurile pleacă prin serverul de email al universității sau printr-un cont Gmail făcut pentru aplicație (vezi mai jos). Fără un server de email funcțional nu se pot crea conturi noi, pentru că nu ajunge codul de confirmare.
4. `docker compose up -d --build`, apoi deschideți `https://sport.usv.ro`.

**Emailuri prin Gmail.** Folosiți un cont separat, făcut doar pentru aplicație:
   1. Activați *Verificarea în doi pași* în contul Google, la *Securitate*.
   2. Creați o parolă la <https://myaccount.google.com/apppasswords>. Google arată 16 litere; scrieți-le fără spații.
   3. În `.env`: `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=587`, `SMTP_USER=<adresa Gmail>`, `SMTP_PASSWORD=<cele 16 litere>`, `SMTP_FROM=CampusSport <adresa Gmail>`.
   4. `docker compose up -d`, apoi `docker compose logs api`: trebuie să apară `Signed in to smtp.gmail.com:587`.

   Gmail limitează numărul de mesaje pe zi. Conturile demonstrative (adrese `.example`) nu primesc emailuri prin serverul real.

### 1.4. Operații uzuale

| Ce | Comanda |
|---|---|
| Oprirea aplicației (datele rămân) | `docker compose down` |
| Pornirea din nou | `docker compose up -d` |
| Actualizarea la o versiune nouă | `git pull`, apoi `docker compose up -d --build` |
| Jurnalul unui serviciu | `docker compose logs api` (sau `worker`, `web`, `seed`) |
| Copie a bazei de date (pe server sau în Git Bash) | `docker compose exec postgres pg_dump -U campussport campussport > backup.sql` |
| Ștergerea completă, inclusiv a datelor | `docker compose down -v` |

### 1.5. Probleme frecvente

| Problema | Cauza și rezolvarea |
|---|---|
| `localhost` nu se încarcă, iar `migrate` este `Exited (1)` cu `Invalid URL` | `POSTGRES_PASSWORD` conține `/`, `+`, `@` sau `:`. Alegeți o parolă doar din litere și cifre, apoi `docker compose down -v` și `docker compose up -d --build`. |
| `seed` se oprește cu `Cannot seed production data: ADMIN_...` | Lipsesc `ADMIN_EMAIL`, `ADMIN_NAME` sau `ADMIN_PASSWORD` (minimum 8 caractere) din `.env`. |
| Portul 80 sau 443 este ocupat | Opriți programul care îl folosește (IIS, XAMPP/Apache, alt server web). |
| Pozele resurselor nu apar | Aplicația web a fost construită înainte de actualizare: `docker compose up -d --build web`. |
| În Profil, la *Notificări push* scrie „Nu sunt disponibile momentan” | Lipsesc `VAPID_PUBLIC_KEY` și `VAPID_PRIVATE_KEY` din `.env` (pasul 4). |
| Nu ajung emailurile, iar în `docker compose logs api` apare `Cannot sign in to ...` | `SMTP_USER` sau `SMTP_PASSWORD` sunt greșite. La Gmail trebuie parola pentru aplicații, nu cea a contului. |
| Ați schimbat `.env`, dar nu se vede nimic | Rulați din nou `docker compose up -d`. Parola bazei de date se schimbă doar cu `docker compose down -v`, care șterge datele. |

---

## 2. Datele inițiale

Baza de date pornește doar cu datele necesare funcționării. Nu există utilizatori de test și nici rezervări.

- **Sporturi:** Baschet, Fitness, Fotbal, Înot, Tenis, Volei.
- **Resursele bazei sportive USV:**

  | Resursă | Sporturi | Capacitate | Durata unui interval |
  |---|---|---|---|
  | Teren acoperit (gazon sintetic) | Fotbal, Tenis | 22 | 90 min |
  | Sala de sport | Baschet, Volei | 30 | 90 min |
  | Sala de forță 1 | Fitness | 15 | 60 min |
  | Sala de forță 2 | Fitness | 15 | 60 min |
  | Bazin de înot (Complexul de Kinetoterapie și Natație), cu 4 culoare | Înot | 6 pe culoar | 60 min |

  Program: luni–vineri 07:00–22:00, sâmbătă 09:00–18:00. Utilizatorii externi au acces doar la locurile rămase libere. Toate aceste valori se pot schimba din panoul de administrare.
- **Dotări:** catalogul fix al dotărilor (panou baschet, fileu volei, fileu tenis, porți fotbal, mingi, rachete, vestiar, duș, tribună, culoar, aparate fitness, nocturnă).
- **Regulile implicite** (modificabile din *Reguli*):
  - 7 rezervări pe lună pentru studenți și externi; profesorii nu au cotă lunară;
  - maximum 3 rezervări viitoare active pentru studenți și externi, 5 pentru profesori;
  - cel mult 3 ore la rând într-o rezervare pentru studenți și externi, 6 pentru profesori;
  - rezervare cu cel mult 7 zile înainte (studenți), 14 zile (profesori) sau 24 de ore (externi);
  - anulare gratuită cu cel puțin 2 ore înainte;
  - check-in între 10 minute înainte și 15 minute după începerea intervalului;
  - suspendare de 14 zile după 3 neprezentări într-o lună;
  - pe lista de așteptare, oferta pentru un loc eliberat este valabilă 10 minute.
- **Un cont de administrator**, cu datele din `ADMIN_EMAIL`, `ADMIN_NAME` și `ADMIN_PASSWORD`.

---

## 3. Utilizarea

### 3.1. Autentificare și cont nou

![Autentificare](manual/01-autentificare.jpg)

Toți utilizatorii intră pe aceeași pagină, cu emailul și parola.

- **Cont nou:** fiecare utilizator își creează singur contul din fila *Cont nou*, cu numele, emailul și parola (minimum 8 caractere). Tipul contului depinde de email și nu se poate alege:

  | Email | Tipul contului |
  |---|---|
  | `@student.usv.ro` | Student |
  | `@usm.ro` | Profesor |
  | orice altă adresă | Extern; numărul de telefon este obligatoriu |

  După *Trimite codul*, pe email ajunge un cod de 6 cifre, valabil 10 minute. Contul se creează după introducerea lui. Dacă mesajul nu ajunge, verifică dosarul Spam sau apasă *Trimite alt cod*; merge doar ultimul cod.
- **Datele personale:** politica de confidențialitate se deschide de pe pagina de autentificare, din *Cont nou* și din *Profil → Setări*. Arată ce date se păstrează, cât timp și unde scrii pentru cereri despre ele.
- **Alt tip de cont:** dacă adresa nu corespunde (de exemplu, un profesor cu altă adresă), administratorul schimbă rolul din pagina *Utilizatori* (vezi [3.5](#35-administrator)).
- **Administratori:** intră pe aceeași pagină și ajung direct în panoul de administrare.
- **Parola uitată:** apasă *Am uitat parola* sub butonul *Intră*, scrie emailul contului și apoi codul de 6 cifre primit, împreună cu parola nouă. Codul este valabil 10 minute. După schimbare intri direct în cont, iar celelalte dispozitive sunt deconectate. Din motive de siguranță, pagina nu spune dacă adresa are sau nu cont. Dacă utilizatorul nu mai are acces la email, administratorul îi poate seta o parolă nouă din pagina *Utilizatori*.

### 3.2. Student

**Ecranul principal.** Arată câte intrări mai sunt disponibile luna aceasta, numărul de rezervări active și sporturile. Sub ele apare următoarea rezervare, cu codul QR.

![Ecranul principal al studentului](manual/02-student-acasa.jpg)

**Rezervarea, în 3 pași.**

1. **Alege sportul, ziua și ora.** Apasă pe un sport, apoi alege ziua din bara de zile. Fiecare oră arată starea ei:
   - *Liber*;
   - *Ocupat*;
   - *Indisponibil*, cu motivul afișat deasupra (de exemplu, în afara ferestrei de rezervare);
   - *Rezervarea mea*.

   La bazin, fiecare oră arată câte culoare sunt libere (ex. *Liber · 3/4*). Selectează o oră și apasă *Continuă*.

   ![Alegerea orei la bazin](manual/03-student-cauta.jpg)

2. **Confirmă.** Verifică data și ora. Dacă vrei să joci mai mult, alege *Durata*: apar doar duratele posibile, adică orele libere la rând. O rezervare de mai multe ore folosește o singură intrare din cotă, are un singur cod QR și se anulează toată odată. La bazin, alege și culoarul liber. Dacă vii cu colegi, setează numărul de participanți. Ecranul arată câte intrări rămân din cota lunii în care are loc rezervarea și regulile de anulare și check-in. Apasă *Confirmă rezervarea*.

   ![Confirmarea rezervării](manual/04-student-confirma.jpg)

3. **Gata!** Primești codul QR al rezervării, pe care îl arăți la intrare. Cu *Adaugă în calendar* descarci rezervarea ca fișier de calendar (.ics).

   ![Rezervarea confirmată, cu codul QR](manual/05-student-gata-qr.jpg)

**Rezervările mele** (*Rezervări* în bara de jos). Fila *Viitoare* conține rezervările care urmează, cu butoanele *Vezi codul QR* și *Anulează*. Fila *Istoric* le conține pe cele trecute. O anulare făcută cu cel puțin 2 ore înainte este gratuită și îți restituie intrarea din cotă.

![Rezervările mele](manual/06-student-rezervari.jpg)

**Lista de așteptare.** Dacă ora dorită este ocupată, aplicația îți propune să intri pe lista de așteptare.

- Când locul se eliberează, primești o notificare și ai 10 minute să confirmi locul.
- Dacă mai sunt mai puțin de 2 ore până la începere, oferta merge simultan la toți cei de pe listă și locul îl ia primul care confirmă.
- Înscrierile tale sunt în *Profil → Lista de așteptare*.

**Reguli pentru studenți:**
- maximum 7 rezervări pe lună;
- maximum 3 rezervări viitoare active în același timp;
- cel mult 3 ore la rând într-o rezervare, care contează ca o singură intrare din cotă;
- o singură rezervare la un moment dat: nu poți avea două rezervări care se suprapun, nici pe terenuri diferite;
- rezervare cu cel mult 7 zile înainte;
- cu cota lunară epuizată, poți lua în continuare locurile rămase libere în ultimele 24 de ore, câte unul;
- dacă nu faci check-in în cele 15 minute de la început, rezervarea devine neprezentare, iar intrarea se consumă;
- după 3 neprezentări într-o lună, contul se suspendă 14 zile.

**Profilul.** Aici găsești:
- datele contului, cota lunară și rezervările active;
- istoricul rezervărilor, cu filtre după stare și lună;
- lista de așteptare și notificările (push și email);
- butonul *Deconectare*.

![Profilul](manual/07-student-profil.jpg)

În secțiunea *Setări* poți schimba fotografia de profil, limba (română sau engleză), aspectul (luminos, întunecat sau după sistem) și limba mesajelor. Tot de aici îți poți șterge contul: rezervările viitoare se anulează, iar datele personale se anonimizează.

![Setările contului](manual/08-student-setari.jpg)

**Aplicația pe ecranul principal.** Pe Android, apasă *Instalează* în *Profil → Instalează aplicația*. Pe iPhone, deschide site-ul în Safari, apasă *Partajează*, apoi *Adaugă pe ecranul principal*. Dacă fereastra de instalare nu apare, același buton îți arată pașii pentru dispozitivul tău. Instalarea este posibilă doar când aplicația are o adresă `https://`. Când apare mesajul *Este disponibilă o versiune nouă*, apasă *Actualizează*.

**Notificările push.** Le pornești din *Profil → Notificări push* sau când aplicația te întreabă, după prima rezervare. Primești confirmarea, mementourile, anulările, locurile eliberate de pe lista de așteptare și anunțurile, chiar dacă aplicația e închisă. Fiecare telefon sau calculator se activează separat, iar la deconectare nu mai primește mesaje. Pe iPhone (iOS 16.4 sau mai nou), instalează întâi aplicația. Dacă scrie *Blocate*, permite notificările pentru site din setările browserului.

**Fără internet.** Rezervările viitoare și codurile lor QR rămân pe telefon după ce ai deschis aplicația cu internet, deci poți arăta codul la intrare și fără semnal. Sus apare *Fără internet* și ora datelor. Căutarea, rezervarea, anularea și deconectarea au nevoie de conexiune. La deconectare, datele se șterg de pe telefon.

### 3.3. Profesor

Profesorul folosește aceleași ecrane ca studentul. Diferențe:
- poate rezerva cu până la **14 zile** înainte;
- nu are cotă lunară;
- poate avea cel mult 5 rezervări viitoare active;
- poate rezerva cel mult 6 ore la rând;
- poate avea rezervări la aceeași oră pe mai multe terenuri sau culoare, de exemplu pentru o grupă.

### 3.4. Utilizator extern

Contul se creează din fila *Cont nou*, cu orice email din afara universității și cu număr de telefon obligatoriu; îl poate crea și administratorul. Utilizatorul extern folosește aceleași ecrane ca studentul. Diferențe:
- poate rezerva cu cel mult **24 de ore** înainte;
- cu cota lunară epuizată, poate rezerva din nou abia luna următoare;
- are acces doar la resursele deschise externilor, după setarea fiecărei resurse: *niciodată*, *într-un interval orar* sau *locurile rămase libere*.

### 3.5. Administrator

Panoul de administrare se deschide pe calculator. Meniul din stânga conține toate paginile.

**Panou.** Arată situația zilei: rezervări, check-in-uri, neprezentări, gradul de ocupare și grila resurselor pe ore. Ziua se schimbă din săgeți sau din calendarul care se deschide la click pe dată. Clepsidra cu un număr arată că la ora aceea există listă de așteptare. Din grilă se poate bloca o resursă (butonul *Blochează*). *Exportă* descarcă situația zilei.

![Panoul de administrare](manual/10-admin-panou.jpg)

**Resurse.** Aici gestionezi terenurile, sălile și bazinul:
- *Resursă nouă* adaugă o resursă; o resursă se editează din panoul din dreapta;
- câmpurile sunt: denumire, capacitate, tip, locație, fotografie (adresă `http(s)://`), sporturi permise, dotări, program, durata intervalului și accesul externilor;
- un bazin nou primește automat 4 culoare;
- o resursă dezactivată nu mai poate fi rezervată.

![Resursele](manual/11-admin-resurse.jpg)

**Sporturi.** Gestionezi lista sporturilor și dotările de care are nevoie fiecare (de exemplu, Tenis cere fileu de tenis). O resursă apare la un sport doar dacă are dotările cerute.

**Rezervări.** Vezi toate rezervările pe zile, cu filtru după resursă și stare. O rezervare anulată de administrator îi restituie titularului intrarea din cotă, iar titularul primește o notificare. Coloana *Așteaptă* arată câți sunt pe lista de așteptare a intervalului; la click vezi numele, în ordinea în care se oferă locul.

![Rezervările](manual/12-admin-rezervari.jpg)

**Blocări.** Aici blochezi resursele:
- *Blocare planificată* (curățenie, mentenanță): alegi resursa, motivul și intervalul;
- *blocare de urgență*: butonul *Blochează* din *Panou*.

În ambele cazuri, rezervările active suprapuse se anulează, iar titularii sunt anunțați. Blocarea întregului bazin blochează toate culoarele.

![Blocare planificată](manual/13-admin-blocare.jpg)

**Utilizatori.** Poți căuta un utilizator după nume sau email și filtra după rol și stare. *Adaugă utilizator* creează un cont: student, profesor, extern sau administrator. Pentru fiecare cont poți:
- *Editează*: schimbi datele sau setezi o parolă nouă;
- *Suspendă*: suspenzi contul temporar;
- șterge contul.

![Utilizatorii](manual/14-admin-utilizatori.jpg)

**Reguli.** Aici modifici regulile:
- cota lunară, numărul de rezervări active și numărul de ore la rând, pe roluri;
- ferestrele de rezervare pe rol;
- termenul de anulare gratuită;
- fereastra de check-in;
- pragul de neprezentări și durata suspendării;
- regulile listei de așteptare.

Modificările se aplică imediat.

![Regulile de rezervare](manual/15-admin-reguli.jpg)

**Evenimente.** Rezervi una sau mai multe resurse pentru un eveniment al universității, oricât de departe în viitor.

1. Scrie denumirea, alege resursele, ziua și orele, apoi apasă *Creează evenimentul*.
2. Dacă există rezervări în acel interval, le vezi într-o listă. Nu se anulează nimic până nu apeși *Creează și anulează*. Atunci titularii sunt anunțați, iar intrările lor revin în cotă.
3. Dacă pe o resursă există deja o oră de educație fizică, alt eveniment sau o blocare, evenimentul nu se creează pe niciuna.

Evenimentele programate apar în stânga, în ordinea în care încep. *Anulează* eliberează toate resursele evenimentului. Utilizatorii văd orele respective ca „Eveniment”, iar deasupra lor denumirea și intervalul; alege deci o denumire potrivită pentru toată lumea.

**Anunțuri.** Trimiți un mesaj, în română și opțional în engleză, utilizatorilor care au rezervări pe o resursă sau într-un interval. Mesajul pleacă pe canalele alese de fiecare utilizator (push, email).

![Anunțuri](manual/16-admin-anunturi.jpg)

**Rapoarte.** Arată ocuparea medie, rezervările, neprezentările și utilizatorii ajunși la limita cotei, pe lună. Există și grafice de ocupare pe ore și pe resurse. *Exportă CSV* descarcă raportul.

![Rapoartele](manual/17-admin-rapoarte.jpg)

**Jurnal audit.** Toate acțiunile administratorilor (inclusiv evenimentele create sau anulate), cu filtre după administrator, entitate și perioadă. Jurnalul este doar pentru citire și se poate exporta CSV.

**Contul meu.** Datele contului de administrator și ale sesiunii curente. Parola unui administrator se schimbă din *Utilizatori → Editează*.

**În lucru în versiunea 1.0:** pagina *Orar EF* (orele de educație fizică pe semestru) afișează deocamdată „Funcție indisponibilă”.

### 3.6. Personalul de la intrare (check-in)

Check-in-ul se face din panoul de administrare, pagina **Check-in**, de pe un telefon sau o tabletă cu cameră.

1. Apasă *Pornește camera* și scanează codul QR arătat de utilizator. Dacă nu se poate scana, scrie cele 8 caractere de sub codul QR, apasă *Verifică* și compară numele afișat cu persoana.
2. În dreapta apare rezultatul: check-in reușit sau motivul refuzului (cod invalid, check-in deja făcut, rezervare care nu mai este activă, în afara ferestrei de check-in).
3. Check-in-ul este permis între 10 minute înainte și 15 minute după începerea rezervării. Fără check-in în acest interval, rezervarea devine neprezentare.

![Check-in la intrare](manual/18-admin-checkin.jpg)
