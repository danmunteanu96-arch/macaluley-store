
## Contractul comun al implementării

- Monorepo TypeScript: `apps/api/src/modules/<domeniu>/` (controller → serviciu de domeniu → port/repository → adaptor AWS), `apps/workers/` (handlere evenimente fără server HTTP), `infra/` (CDK), `tests/http/` (httpYac), `apps/web/` doar după backend. Refolosim regulile de domeniu, nu clasele controllerelor. Începem cu o aplicație NestJS pentru API și funcții distincte pentru consumatori; IAM separat la granițele privilegiate. Nu multiplicăm proiectele de deploy doar pentru că există mai multe module.
- HTTP JSON `/v1`; colecții plural, GET paginat cu cursor opac, POST creare → 201 sau 202 pentru procesare asincronă. Erori `application/problem+json` cu `status`, `title`, `code`, `requestId`, fără stack. DTO cu allowlist și validare; bani în unități minore întregi + monedă; cantități întregi pozitive; date UTC. OpenAPI urmărește contractul testat. Nume resurse `store-<mediu>-<domeniu>-<rol>` unde serviciul permite.
- Cognito autentifică; API Gateway verifică JWT (issuer/audience sau client ID, după tip), API-ul cere **access token**, scope/rol și proprietate. `buyer` implicit, `admin` atribuit numai administrativ. Identitatea este `sub`, nu e-mail furnizat de client. Cumpărătorul nu poate seta preț, stoc disponibil, rol sau stare. Pentru resursa altui cumpărător întoarcem 404 fără detalii. Aceeași autorizare în API indiferent de UI.
- DynamoDB: date separate dev/prod; modulele dețin cheile/tabelele lor. Excepție intenționată: serviciul de checkout are drepturi limitate pentru tranzacția stoc–rezervare–comandă. Comanda păstrează snapshot de preț, monedă, produs și adresă. Evenimente versionate cu `eventId`, `orderId`, `correlationId`. Livrare cel puțin o dată, niciodată presupusă exact o dată. Outbox = eveniment scris atomic cu schimbarea de stare, apoi publicat cu retry.
- Loguri structurate comune la runtime cu mediu, operație, ID cerere/eveniment, durată și rezultat; fără tokenuri, parole, adrese, corpuri de plată. Alarme pentru erori/latency, throttling, vârsta mesajelor și DLQ. Bucket privat cu Block Public Access; media publicată se livrează prin CloudFront OAC, nu prin bucket public ca în curs. Chei staging distincte; validăm fișierul înainte de publicare.

## Cum citim backlogul

**Un modul = un story. Un rând numerotat = un task și un review.** Coloana „Implementare” este planul taskului; serviciile și dependențele din antet se aplică rândurilor, iar dependențele interne sunt indicate prin ordine sau ID. Ultima coloană este proba de acceptare (normal / limită sau eroare) și exercițiul QA manual. Pentru fiecare rând: întâi testul unitar al regulii, apoi adaptorul; pentru contract HTTP, httpYac contra URL-ului real din dev; pentru infrastructură, assertions CDK. Nu marcăm integrarea demonstrată pe baza unui mock.

### S0 — Bază de livrare (înainte de module)
| Task | Implementare și tehnologii | Acceptare / probă QA |
|---|---|---|
| 0.1 Protejează bugetul | Inspectează bugetul și cotele regionale, configurează notificările aprobate. AWS Budgets/SNS dacă este necesar. | Pragurile și destinatarii confirmați; lipsa drepturilor blochează deploy; nu generăm cost intenționat pentru test. |
| 0.2 Publică prima rută dev | CDK, API Gateway, Lambda NestJS, CloudWatch, GitHub OIDC. Adoptă convențiile de mai sus și pipeline-ul de mai jos. | Test CDK pentru runtime/rol/log retention; httpYac obține 200 pe `/v1/health`, ruta inexistentă dă 404; găsim invocarea în logs. |

### S1 — Conturi și autentificare
**Rezultat BE:** utilizatorul își poate crea și confirma contul, se poate autentifica, își poate reciti profilul, își poate reînnoi sau închide sesiunea și își poate reseta parola. S1 livrează API-ul, nu interfața; Next.js îl consumă în 14.1. Depinde de S0. API Gateway → NestJS/Lambda → Cognito; DynamoDB pentru profil și SSM pentru ID-ul clientului Cognito.

**Roluri și permisiuni:** `guest` este vizitatorul anonim, fără rol Cognito: poate apela rute publice, nu rute protejate (`401`). `buyer` este utilizatorul autentificat implicit: poate accesa propriul profil, nu rute admin (`403`). `admin` poate executa operații administrative doar dacă a fost adăugat administrativ în grupul Cognito `admin`. API-ul stabilește rolul efectiv din access tokenul validat, nu din request, UI sau DynamoDB. Adminul citește tot propriul profil prin `/me`; această rută nu oferă acces la profilurile altora.

**Contract profil:** repository-ul expune creare dacă lipsește și citire după `sub`. În DynamoDB: `PK = USER#<sub>`, `SK = PROFILE`; câmpuri obligatorii `sub`, `email`, `name`, `createdAt`, `updatedAt`. Scrierea este condiționată; citirea este `GetItem` direct, fără `Scan`, LSI sau GSI. S1 nu include căutare administrativă după e-mail, editare de profil sau adresă. La editare se va folosi aceeași cheie; schimbarea de e-mail trece prin verificare în Cognito. Contractul public `/v1/me` nu expune cheile de stocare.

| Task | Implementare | Acceptare QA |
|---|---|---|
| 1.1 Creează API-ul de înregistrare și trimitere a codului | `POST /v1/accounts` validează numele, e-mailul și parola prin DTO; serviciul apelează Cognito `SignUp` și răspunde neutru, fără tokenuri. | E-mailul de test primește cod și API-ul dă `202`; parolă slabă → `400`; cererea repetată primește același răspuns public și nu creează alt cont. |
| 1.2 Creează API-urile de confirmare și retrimitere a codului | `POST /v1/accounts/confirm` trimite e-mailul și codul la Cognito `ConfirmSignUp`; `POST /v1/accounts/resend-confirmation` apelează `ResendConfirmationCode`. Mapează codul invalid, codul expirat și limitarea Cognito la erori API. | Cod valid → `204`; cod greșit, expirat sau pentru alt e-mail → `400` și contul rămâne neconfirmat. Retrimiterea dă `202` și ajunge în inboxul de test; când Cognito limitează cererile, API-ul dă `429`. |
| 1.3 Creează profilul persistent după confirmarea contului | Creează serviciul de profil și repository-ul DynamoDB după contractul de mai sus. Triggerul Cognito de confirmare a înregistrării folosește datele de cont de încredere și scrie condiționat profilul. Refolosește serviciul la recuperare în 1.10. În CDK, limitează rolul triggerului la scrierea în tabela de profiluri. Adaugă în acest task teste cu prag de 100% per fișier de producție nou sau modificat: linii, instrucțiuni, funcții și ramuri. | În dev, confirmarea creează un profil cu `sub`, e-mail și nume corecte; contul neconfirmat nu are profil. Două livrări, inclusiv concurente, lasă un singur item și nu rescriu profilul existent. După un eșec simulat la scriere, reluarea provizionării creează profilul fără cont sau confirmare nouă. Pragul per fișier trece. |
| 1.4 Creează API-ul de login și returnează tokenurile sesiunii | `POST /v1/accounts/login` validează DTO-ul, verifică datele prin Cognito și întoarce access, ID și refresh token cu `Cache-Control: no-store`, fără a loga credențiale sau tokenuri. | Cont confirmat și parolă corectă → `200` cu cele trei tokenuri; cont neconfirmat sau date greșite → `401`, fără tokenuri. În 1.10, access tokenul nou deschide `/me`. |
| 1.5 Creează API-ul de reînnoire a sesiunii | `POST /v1/accounts/refresh` schimbă refresh tokenul prin Cognito pe access și ID tokenuri noi; configurează 15 minute pentru access/ID token și 30 de zile pentru refresh token. | Refresh valid → `200` cu access și ID tokenuri; access tokenul reînnoit deschide `/me` după 1.10. Refresh expirat sau revocat → `401`, fără tokenuri noi. |
| 1.6 Creează API-ul de logout global | `POST /v1/accounts/logout` cere access token valid și apelează Cognito `GlobalSignOut`. FE va șterge sesiunea locală. Un JWT deja emis poate fi acceptat de un validator offline până la expirare. | Logout valid → `204`; anonim → `401`; nici refresh tokenul unei a doua sesiuni nu mai reînnoiește sesiunea. Verifică explicit comportamentul access tokenului vechi înainte și după expirare, fără a cere revocare offline instantanee. |
| 1.7 Creează API-ul de solicitare a resetării parolei | `POST /v1/accounts/password-reset` validează e-mailul, apelează Cognito `ForgotPassword` și întoarce un răspuns neutru fără detalii despre cont sau livrare. | Adresa controlată primește codul; adresa necunoscută și cea existentă primesc același `202` și același corp public. |
| 1.8 Creează API-ul de confirmare a parolei noi | `POST /v1/accounts/password-reset/confirm` validează e-mailul, codul și parola nouă; apelează Cognito `ConfirmForgotPassword` și mapează erorile. | Cod greșit sau expirat → `400`, parola veche încă funcționează. Cod valid și parolă conformă → `204`; într-un login nou parola nouă funcționează, cea veche este refuzată. |
| 1.9 Impune pragul de teste și acceptă fluxul complet în AWS dev | În CI la PR și pe `main`, păstrează pragul de 100% per fișier de producție S1, inclusiv surse neimportate, pentru linii, instrucțiuni, funcții și ramuri. După deploy-ul autorizat CDK/OIDC, rulează toată suita httpYac contra API-ului real din dev, cu date izolate și configurație/credențiale din mediu. Depinde de toate taskurile S1, inclusiv 1.10. | Un fișier sub prag sau un scenariu eșuat blochează acceptarea. Proba confirmă contul, face login nou, recitește profilul și verifică refresh, logout, resetarea și erorile de acces. Atașează raportul per fișier, rularea AWS și SHA-ul candidatului la story. Testele de încărcare rămân separate, cu praguri stabilite înainte. |
| 1.10 Creează API-ul de citire a profilului propriu și aplică rolurile | Creează `GET /v1/me` cu access token validat; derivă `sub` și rolul efectiv din token și întoarce `sub`, `email`, `name`, `role`. Dacă profilul lipsește, citește atributele verificate din Cognito pentru același `sub`, repară prin serviciul idempotent din 1.3 și recitește profilul. Configurează grupul `admin` și o regulă de autorizare reutilizabilă pentru rutele admin; fără endpoint de atribuire a rolului. Adaugă în acest task teste cu prag de 100% per fișier de producție nou sau modificat: linii, instrucțiuni, funcții și ramuri. | Login nou → `/v1/me` răspunde `200` cu profilul propriu și rolul corect (`buyer` implicit, `admin` doar din grup). Token lipsă, expirat, ID token sau token din alt pool → `401`. Parametrii furnizați nu pot selecta alt profil sau schimba rolul. Profil lipsă după o scriere eșuată → se repară și rămâne un singur item. Regula admin refuză guest/buyer și permite admin; pe rutele admin reale, S2 probează `401`/`403`/succes. Pragul per fișier trece. |

### S2 — Bannere promoționale
**Rezultat BE:** adminul încarcă o imagine, backendul o validează, o redimensionează și o publică, iar homepage-ul poate cere lista bannerelor active. S2 nu construiește formularul vizual, homepage-ul, caruselul sau personalizarea. Lista deservește toate cazurile: zero, unul sau mai multe bannere.

Depinde de S1 (rol `admin`). API Gateway → NestJS/Lambda emite formularul S3; S3 staging → SQS → Lambda worker procesează imaginea; DynamoDB păstrează intenția și starea bannerului; CloudFront cu OAC livrează numai imaginile din zona de livrare. Staging-ul este privat și versionat. În CDK, rolul API scrie intenții și autorizează upload doar în staging; rolul workerului citește/șterge versiunile din staging, scrie în livrare și actualizează bannerul.

| Task | Implementare | Acceptare QA |
|---|---|---|
| 2.1 Creează API-ul de upload în staging, doar pentru admin | Creează `POST /v1/banner-uploads` cu nume, tip declarat și `Idempotency-Key`. Verifică access tokenul și rolul din S1; salvează condiționat intenția în DynamoDB pe `sub` + cheie, cu `bannerId` și cheie S3 stabile. Returnează `201` cu ID, URL și câmpuri POST presemnate pentru staging privat (cheie exactă, tip permis, maximum 5 MiB, expirare 5 min). La retry întoarce aceeași intenție (`200`); o cheie reutilizată cu alte date dă `409`. | Prin API-ul real din dev: admin `201`, buyer `403`, fără token `401`; două cereri identice, inclusiv concurente, dau același ID și o singură intenție. Aceeași cheie cu alte date dă `409`. S3 acceptă formularul valid și refuză uploadul prea mare sau cu formular expirat. |
| 2.2 Validează, redimensionează și publică imaginea o singură dată | Workerul declanșat de upload verifică intenția și procesează versiunea exactă din staging. Decodează JPEG/PNG/WebP, limitează dimensiunea în pixeli înainte de procesarea completă, redimensionează proporțional la maximum 1920 px pe latura lungă, fără mărire, și encodează WebP. Scrie la o cheie de livrare stabilă și marchează bannerul `published` condiționat în DynamoDB numai după scrierea imaginii. Fixează versiunea de staging pe intenție ca evenimentele repetate sau întârziate să nu publice a doua oară. Un fișier invalid devine `rejected`, nu se publică. | În AWS dev: o imagine peste 1920 px produce un WebP de maximum 1920 px, cu proporții păstrate; un fișier cu tip declarat fals este respins; replay-ul, inclusiv concurent, lasă un singur banner și o singură cheie de livrare. Un eșec înainte de confirmarea în DynamoDB nu face bannerul vizibil în listă. |
| 2.3 Creează API-ul public pentru lista bannerelor active | Creează `GET /v1/banners` fără autentificare. Citește numai bannerele `published` din DynamoDB; returnează `id`, `name`, `imageUrl`, `width`, `height` în ordine deterministă, cu cursor opac. Servește imaginile de la CloudFront cu OAC; exclude staging-ul din livrare. | Cererea anonimă dă `200` cu listă goală, un banner sau mai multe. Paginile nu repetă bannere pentru date neschimbate; bannerele în procesare sau respinse lipsesc. URL-ul CloudFront returnează imaginea optimizată; accesul anonim direct la S3 și prin CloudFront la staging este refuzat. |
| 2.4 Recuperează procesarea fără upload nou și șterge originalul după succes | Configurează retry SQS și DLQ cu alarmă și reluare controlată; păstrează versiunea originală în staging cât timp bannerul nu e publicat. Șterge acea versiune numai după ce imaginea optimizată este salvată și starea `published` este confirmată. Dacă ștergerea eșuează, retry-ul vede `published` și reia numai curățarea. | În AWS dev: simulează o eroare de procesare, verifică originalul în staging, apoi reia mesajul și obține bannerul fără upload nou. După succes, originalul nu mai poate fi citit din staging. La o eroare de ștergere, retry-ul curăță staging-ul fără a dubla bannerul sau a pierde imaginea livrată. |

### S3 — Categorii
Depinde de S1 și modelul media S2. API Gateway/Lambda, DynamoDB, S3.

| Task | Implementare | Acceptare / probă QA |
|---|---|---|
| 3.1 Creează categoria | Admin creează nume normalizat și intenție de upload; stare `pendingImage`. | 201 și ID; nume gol 400; duplicat 409. |
| 3.2 Asociază imaginea | Upload S3 → actualizare condiționată după cheia intenției și versiune. | Citire nouă arată imaginea; eveniment vechi nu suprascrie înlocuirea. |
| 3.3 Listează categoriile | GET paginat peste categorii publicate; returnează nume și URL. | Listă goală 200 `[]`; două pagini fără duplicate pentru un catalog neschimbat; pending nu apare. |

### S4 — Produse
Depinde de S1–S3. API Gateway cu authorizer Cognito, Lambda, S3, DynamoDB.

| Task | Implementare | Acceptare / probă QA |
|---|---|---|
| 4.1 Creează produs | Admin trimite nume, categorie, preț, monedă, descriere, cantitate; generează ID și draft. | Persistă câmpurile; categorie inexistentă sau cantitate negativă respinsă fără scriere. |
| 4.2 Asociază fotografia | Rută cu JWT pentru intenție; S3 declanșează workerul care actualizează produsul. | Fotografie validă apare la recitire; fără token 401, buyer 403, cheie din alt produs ignorată. |
| 4.3 Citește catalogul aprobat | Echivalentul `GET /approved-products`: `/v1/products` interoghează indexul produselor aprobate; detaliul verifică starea. | Draft invizibil inclusiv după ID; aprobat vizibil după propagarea indexului; teste paginare. |

### S5 — Curățare automată a catalogului
Depinde de S3–S4. EventBridge Scheduler → Lambda → DynamoDB; SNS.

| Task | Implementare | Acceptare / probă QA |
|---|---|---|
| 5.1 Elimină intrări abandonate | La două minute caută în index doar pending de cel puțin o oră; delete condiționat pe stare și versiune. | Date de test de 59/61 minute: numai cea expirată dispare; upload confirmat între query și delete este păstrat. |
| 5.2 Notifică administratorul | După ștergeri publică sumar SNS; confirmă abonamentul, corelează cu execuția. | E-mail pentru ștergeri reale; zero ștergeri nu trimite; eroarea de publish apare în monitorizare. |

### S6 — Comenzi
Depinde de S1, S4 și, pentru acceptare concurentă, S9. API Gateway/Lambda, DynamoDB, Streams, SQS. Schimbare față de exemplul din curs: persistăm intenția și outbox înainte de răspuns; altfel un succes HTTP poate pierde comanda între două scrieri.

| Task | Implementare | Acceptare / probă QA |
|---|---|---|
| 6.1 Plasează comanda | Buyer trimite produs/cantitate sau liniile coșului; verifică aprobarea, derivează prețul și identitatea pe server; tranzacție pending + rezervare + outbox + cheie idempotentă. | ID stabil la retry cu aceeași cheie; aceeași cheie cu alt conținut → 409; preț fals ignorat/respins. |
| 6.2 Procesează asincron | Relay din stream → SQS; consumer validează versiunea evenimentului, actualizează condiționat starea/proiecția; partial batch failure și DLQ. | Mesaj real procesat și stare recitită; duplicatul nu dublează comanda; mesaj invalid ajunge în DLQ și poate fi investigat. |
| 6.3 Consultă comanda | GET detaliu și lista comenzilor proprii; afișează distinct primirea, plata și livrarea. | Persistă după o nouă sesiune; alt buyer primește 404. |

### S7 — Confirmare prin e-mail
Depinde de S6. Lambda, SES, IAM, DynamoDB.

| Task | Implementare | Acceptare / probă QA |
|---|---|---|
| 7.1 Verifică expeditor/destinatar de test | Configurează identitatea SES în regiunea dev; autorizează doar expeditorul aplicației. | Mesaj de test ajunge la adresa verificată; destinatar neverificat refuzat în sandbox, cu diagnostic fără PII. |
| 7.2 Trimite confirmarea comenzii | Worker pe eveniment durabil; include ID și produse, distinge „primită” de „plătită”. Înregistrează procesarea și tratează rezultatul incert al trimiterii. | Confirmare vizibilă; replay al unui eveniment deja finalizat nu retrimite; eroare SES nu pierde comanda. Nu garantăm exact un e-mail dacă SES acceptă și workerul cade înainte de confirmarea locală. |

## Completări comerciale: decizii și taskuri

| Story | Alternative | Alegere și motiv |
|---|---|---|
| S8 Aprobare | Flag editabil direct / tranziție administrativă auditată | Tranziție condiționată: știm cine și ce versiune a aprobat. |
| S9 Stoc | Serializare prin coadă / tranzacție DynamoDB cu condiții | Tranzacție: cumpărătorul află imediat dacă a prins ultima bucată; acceptăm costul scrierilor tranzacționale. |
| S10 Coș | Local în browser / coș persistent legat de cont | DynamoDB: coș regăsit și de pe alt dispozitiv; fără guest checkout în prima versiune. |
| S11 Plată | Formular propriu care gestionează date de card / checkout găzduit de PSP | Hosted checkout test: nu atingem datele cardului. [maib](https://docs.maibmerchants.md/) candidat local; [Stripe Global](https://stripe.com/global) nu listează Moldova pentru înregistrare directă. Nu confundăm țara cumpărătorului cu eligibilitatea comerciantului. |
| S12 Livrare | API de curier / expediere introdusă de operator | Manual cu tracking în prima versiune; nu depindem de contract extern. |
| S13 Retur/rambursare | Automat la cerere / aprobare și rambursare prin PSP | Aprobare umană înaintea rambursării test; trasabilitate și control contra rambursării duble. |
| S14 Frontend | Next.js SSR permanent / Next.js export static cu API separat | Static prin S3 privat + CloudFront: fără server web permanent; dacă SEO per produs devine cerință, reevaluăm SSR. |
| S15 Admin | Aplicație separată / zonă admin în același Next.js | Aceeași aplicație și același contract; autorizarea rămâne în backend, nu în meniu. |

| Task / dependență | Obiectiv și implementare (servicii) | Acceptare / probă QA |
|---|---|---|
| 8.1 Revizuire / S4 | GET admin pentru drafturi; POST approve/reject cu motiv, versiune și actor; DynamoDB + Cognito. | Admin aprobă produs complet sau refuză cu motiv; buyer 403; versiune veche 409; jurnalul identifică decizia. |
| 8.2 Retragere / 8.1 | Tranziție la retras, actualizează indexul; citire consistentă la checkout. | Produs retras nu mai poate fi cumpărat nici cu pagina veche deschisă. |
| 9.1 Rezervare / S4 | DynamoDB TransactWrite: `available >= qty`, mută available → reserved și creează rezervarea; toate liniile sau niciuna. | Două cereri simultane pentru ultima unitate: una reușește, cealaltă 409; comandă multilinii cu o lipsă nu rezervă parțial. |
| 9.2 Consum / 9.1 | La plată confirmată consumă reserved, marchează vândut cu condiție pe starea rezervării. | Două confirmări consumă o singură dată; stocul nu devine negativ. |
| 9.3 Eliberare / 9.1 | La expirare/anulare mută reserved → available condiționat; job programat, nu DynamoDB TTL ca ceas de precizie. | Expirare versus plată simultană: o singură tranziție câștigă; plată târzie merge la reconciliere/rambursare, nu vinde stocul altuia. |
| 10.1 Modifică coș / S1,S4 | NestJS + DynamoDB: adaugă, schimbă cantitatea, elimină; versiune pentru modificări concurente. | Recitire din a doua sesiune; cantitate invalidă respinsă; versiune veche 409. |
| 10.2 Recitește și validează coș / 10.1 | Prezintă prețul curent; checkout recalculează și cere reconfirmare când prețul s-a modificat. | Coș gol nu creează comandă; produs retras semnalat, coșul altui user inaccesibil. |
| 11.1 Deschide plata test / S6,S9,S10 | Gate: confirmă acces real la sandbox, monedă, semnare, callback, refund și reguli de retry în documentația PSP. Backend creează sesiunea hosted cu ID stabil; secret în Secrets Manager/SSM SecureString. | Redirecționare la sandbox pentru suma serverului; retry nu dublează plata; fără acces PSP marcăm blocat. |
| 11.2 Procesează webhook / 11.1 | Lambda/HTTP verifică autenticitatea conform protocolului PSP pe payload-ul cerut, suma, moneda și comanda; persistă identificator unic și tranziție atomică. | Callback autentic confirmă plata; duplicat răspuns de succes fără efect nou; semnătură/sumă greșită nu confirmă; redirectul browserului singur nu confirmă. |
| 11.3 Reconciliază / 11.2 | Worker consultă starea PSP pentru timeout, callback lipsă sau evenimente în ordine inversă. | Simulează întrerupere după acceptarea plății; status final concordă cu PSP fără a încasa din nou. |
| 12.1 Înregistrează expedierea / S6,S11 | Admin adaugă transportator și tracking la o comandă plătită; DynamoDB păstrează tranziția. | Devine expediată; comanda neplătită nu poate fi expediată; buyer nu poate expedia. |
| 12.2 Confirmă livrarea / 12.1 | Operator marchează livrată și buyer vede istoricul propriu. | Tranziție validă și datată; nu putem livra înainte de expediere. |
| 13.1 Solicită retur / S12 | Buyer cere retur pe linie/cantitate; regulă de eligibilitate configurată înainte de lansare. | Retur eligibil înregistrat; cantitate excesivă, termen depășit și comanda altuia respinse. |
| 13.2 Decide returul / 13.1 | Admin aprobă/refuză cu motiv, apoi confirmă recepția și dacă articolul este revandabil. | Motiv vizibil; produsul deteriorat nu reintră automat în stoc; replay fără efect dublu. |
| 13.3 Rambursează / 13.2,S11 | Rambursare sandbox cu referință stabilă, sumă limitată la plata netă; confirmare/reconciliere PSP. | Retry și timeout nu rambursează dublu; eroarea rămâne investigabilă, nu este afișată drept succes. |
| 14.1 Cont și sesiune / gate backend | Next.js consumă API real pentru înregistrare, confirmare, login, resetare și logout; pentru static, access token în memorie, fără refresh token persistent în localStorage. | Browser nou finalizează fluxul; sesiunea expirată cere reautentificare, fără token în URL. |
| 14.2 Catalog și coș / 14.1 | Pagini Next.js cu bannere, categorii, detaliu produs, editare coș și stări loading/empty/error. | De pe mobil și tastatură poți adăuga un produs; refresh recitește coșul din API după autentificare. |
| 14.3 Checkout și post-vânzare / 14.2 | Checkout hosted de test, revenire la status API, istoric, tracking și cerere retur. | Browser → API → PSP test → stare persistentă după refresh; anularea plății nu afișează succes. |
| 15.1 Admin catalog / gate backend | Next.js: formulare bannere, categorii, produse și coadă de aprobare, pe API-urile existente. | Admin încarcă și aprobă; buyer nu poate apela ruta direct nici dacă manipulează UI. |
| 15.2 Admin operațiuni / 15.1 | Next.js: căutare după ID, expediere, decizie retur, rambursare test; explică tranzițiile refuzate. | UAT în două sesiuni: schimbare admin → buyer vede la recitire; dublu click nu dublează efectul. |

## CI/CD simplu — GitHub Actions

`branch nou → teste locale (lint, typecheck, unitare, integrare de contract, build, CDK assertions/synth) → aprobarea ta pentru mesaj + commit + push → MR verde → aprobarea ta pentru merge main → deploy aws -> AWS test (httpYac tests, and test it in depth hard) → if ok, freeze version → promote to prod`.

1. Local: . httpYac cu URL și token din mediu, fără secrete în Git. Testele locale nu dovedesc IAM sau serviciile AWS.
2. PR repetă verificările fără deploy. Pe `main`, un singur workflow repetă verificările, construiește **o singură dată** pachetele și ansamblul CDK pentru dev/prod cu asset-uri comune; identifică SHA și digesturile. Login AWS prin GitHub OIDC cu roluri distincte și trust limitat la repo/ref/environment. Fără chei AWS permanente în GitHub.
3. Deploy CDK în dev cu rolul dev. În același run: unitare, integrare, CDK și **toată suita httpYac**; unitarele rulează pe runner, probele de integrare folosesc URL-ul AWS, rolul aplicației și date izolate pe run. Workers: produce evenimentul real (PUT în S3, mesaj SQS, job programat cu date scadente); verifică rezultatul prin citire cu polling limitat și probează retry/DLQ. Nu inventăm endpointuri de test pentru workers. Eșec = stop, fără promovare.


## Calitate, operare și mentorat

- **Corectitudine:** rulăm testele unitare și de integrare la PR, apoi scenariile httpYac în AWS dev pe același candidat care va fi promovat în prod. Verificăm atât fluxurile reușite, cât și erorile relevante, nu doar răspunsul `200`.
- **Capacitate:** separat de httpYac, rulăm teste de încărcare pe fluxurile critice, pornind de la traficul estimat. Stabilim înainte pragurile acceptabile pentru latența p95, rata de erori și throttling. Verificăm și comportamentul când traficul depășește capacitatea.

