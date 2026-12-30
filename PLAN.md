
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
Depinde de S0. API Gateway → NestJS/Lambda → Cognito; DynamoDB pentru profil, SSM pentru ID-ul clientului (configurație, nu secret).

| Task | Implementare | Acceptare / probă QA |
|---|---|---|
| 1.1 Înregistrare | POST nume, e-mail, parolă; validare DTO, `SignUp`; răspuns fără token. | Adresa controlată primește cod; parolă slabă respinsă; repetarea nu creează al doilea cont și nu divulgă existența lui. |
| 1.2 Confirmare | Trimite codul la `ConfirmSignUp`; tratează cod expirat și retrimiterea cu limitare. | Cod valid confirmă; cod greșit/e-mail diferit nu confirmă; exercită resend. |
| 1.3 Profil persistent | După confirmare creează idempotent profil pe `sub`; reconciliere la retry dacă scrierea a eșuat. | GET `/me` întoarce numele după o nouă autentificare; două evenimente creează un singur profil; nu citim profilul vecinului. |
| 1.4 Login | Validează credențialele prin Cognito, returnează access/ID/refresh; clientul nu loghează tokenuri. | Token valid deschide `/me`; cont neconfirmat, token expirat sau issuer greșit nu îl deschid. |
| 1.5 Reînnoire sesiune | Schimbă refresh token valid prin Cognito; definește expirarea sesiunii. | Access token nou funcționează; refresh expirat sau revocat nu funcționează. |
| 1.6 Logout | Global sign-out, elimină sesiunea clientului. JWT deja emis poate rămâne acceptat până la expirare de un validator offline; expirare scurtă. | Nu mai putem reînnoi sesiunea; verificăm explicit comportamentul tokenului vechi, nu promitem revocare instantanee. |
| 1.7 Solicită resetare | `ForgotPassword`; răspuns neutru pentru cont existent/inexistent. | Utilizatorul real primește cod, răspunsul nu permite enumerarea conturilor. |
| 1.8 Confirmă parola nouă | `ConfirmForgotPassword`; validează codul și politica parolei. | Login cu parola nouă reușește, cea veche nu; cod greșit nu schimbă parola. |

### S2 — Bannere promoționale
Depinde de S1 (admin). API Gateway/Lambda, S3, DynamoDB, CloudFront.

| Task | Implementare | Acceptare / probă QA |
|---|---|---|
| 2.1 Emite permisiune temporară de upload | Creează intenție și cheie unică; preferăm POST S3 presemnat cu limită de mărime, tip și expirare. | Admin primește formular temporar; buyer 403; upload supradimensionat ori expirat refuzat de S3. |
| 2.2 Confirmă bannerul | Eveniment S3 → worker verifică intenția, dimensiunea și conținutul; persistă cheie, URL de livrare, nume, dată. | Upload real apare în DynamoDB; replay fără duplicat; tip fals nu devine public. |
| 2.3 Afișează bannere | Listează media activă prin API; distribuie doar obiectele publicate prin CloudFront. | Imagine accesibilă prin distribuție, accesul direct anonim la bucket/staging refuzat. |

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

`branch nou → teste locale → aprobarea ta pentru mesaj + commit + push → PR verde → aprobarea ta pentru merge/deploy dev → main → CI → AWS dev → toate probele → aprobarea ta explicită → același candidat în prod → smoke/rollback`.

1. Local: lint, typecheck, unitare, integrare de contract, build, CDK assertions/synth. httpYac cu URL și token din mediu, fără secrete în Git. Testele locale nu dovedesc IAM sau serviciile AWS.
2. PR repetă verificările fără deploy. Pe `main`, un singur workflow repetă verificările, construiește **o singură dată** pachetele și ansamblul CDK pentru dev/prod cu asset-uri comune; identifică SHA și digesturile. Login AWS prin GitHub OIDC cu roluri distincte și trust limitat la repo/ref/environment. Fără chei AWS permanente în GitHub.
3. Deploy CDK în dev cu rolul dev. În același run: unitare, integrare, CDK și **toată suita httpYac**; unitarele rulează pe runner, probele de integrare folosesc URL-ul AWS, rolul aplicației și date izolate pe run. Workers: produce evenimentul real (PUT în S3, mesaj SQS, job programat cu date scadente); verifică rezultatul prin citire cu polling limitat și probează retry/DLQ. Nu inventăm endpointuri de test pentru workers. Eșec = stop, fără promovare.
4. Aprobare manuală pentru digestul testat. Dacă planul GitHub nu permite required reviewers pentru repo privat, folosim workflow manual de promovare cu drepturi restrânse proprietarului, care verifică run-ul verde și digestul. Dacă restricția nu poate fi impusă, nu activăm deploy prod. Nicio promovare prin rebuild.
5. Prod: versiune Lambda publicată nouă, alias `live` mutat la noua versiune; păstrăm versiunea anterioară. Web static: asset-uri versionate și manifest anterior. Smoke nedistructiv prin API și browser; la regresie mutăm aliasul/manifestul înapoi. Schimbările de schemă trebuie să accepte ambele versiuni; rollback de cod nu inversează comenzile sau plățile.

## Calitate, operare și mentorat

- **Definition of Done pe task:** regulă testată întâi; DTO/auth/ownership/erori; separare handler–serviciu–adaptor; lint/typecheck/build și teste verzi; actualizăm OpenAPI/config doar când contractul se schimbă. Mesaj Conventional Commits propus, nu executat fără accept. Un review = un comportament demonstrabil. Arătăm separat: local / integrat dev / acceptat UAT / lansat prod.
- **Exercițiu la fiecare task:** tu execuți proba pozitivă și cea negativă din rândul respectiv; prezici ce serviciu va refuza cererea. Urmărim request ID → log → eveniment → date persistate, formulăm o ipoteză, schimbăm o singură variabilă și recitim. La final explici ce s-ar schimba la volum de 10× și ce compromis am ales. Fără rapoarte manuale pentru fiecare execuție.
- **Gate operațional înainte de frontend:** verifică OIDC, privilegii minime, CORS allowlist (nu este autorizare), throttling, acces la obiecte private, redacția PII, alarme și DLQ. Repetă o eroare de worker și redrive controlat; verifică idempotența. Activează PITR unde păstrăm comenzi/plăți și testează restaurarea într-o tabelă izolată, fără a înlocui producția. Testează rollback la candidatul anterior și compatibilitatea datelor. Backup fără probă de restaurare nu trece gate-ul.
- **Ștergere:** numai la aprobare separată. Inventar stack/tag; oprește trigger-ele, drenează cozile, exportă/păstrează ce cere proprietarul; `cdk diff` și apoi destroy numai pentru stackul vizat. Verifică versiunile și delete markers S3, log groups, alarme, DLQ, backupuri, distribuții și resurse cu Retain. Nu șterge bugetul comun sau bootstrap-ul CDK folosit de alte proiecte. Reverifică Billing după actualizarea consumului.
- **Repere de proiectare:** [AWS Well-Architected – cele șase perspective](https://docs.aws.amazon.com/wellarchitected/latest/framework/welcome.html); [tranzacții DynamoDB](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/transaction-apis.html); [Amazon Builders’ Library: retry și API-uri idempotente](https://aws.amazon.com/builders-library/making-retries-safe-with-idempotent-APIs/); [Lambda cu SQS](https://docs.aws.amazon.com/lambda/latest/dg/with-sqs.html); [GitHub OIDC pentru AWS](https://docs.github.com/en/actions/how-tos/secure-your-work/security-harden-deployments/oidc-in-aws). Adoptăm practica justificată de un risc concret, nu complexitatea unei companii mari.

**Primul pas după acceptarea planului:** 0.1, verificarea configurației bugetului și alegerea pragurilor. Nu presupune autorizarea vreunui deploy.
