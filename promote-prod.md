# Promovarea unui release din AWS dev în prod

**Promovarea înseamnă un deploy nou în `store-prod` al aceleiași versiuni de aplicație verificate în `store-dev`. Nu reconstruim pachetul Lambda și nu copiem datele din dev.** Fluxul de mai jos este ținta pentru prod, nu automatizare activă.

1. **Construim o singură dată.** Fixăm commitul și digestul pachetului Lambda. Din aceeași versiune a codului CDK pregătim ansambluri separate pentru dev și prod, care folosesc același pachet al aplicației.
2. **Verificăm candidatul în dev.** Instalăm ansamblul dev și rulăm httpYac pe serviciile AWS reale, apoi QA. Păstrăm referința către rulare, SHA-ul și digestul candidatului. Dacă acceptarea nu trece, nu promovăm.
3. **Verificăm ținta prod și cerem aprobare.** Comparăm ansamblul prod cu stack-ul real `store-prod`. Prod are cont, roluri IAM, Cognito, DynamoDB, parametri SSM și URL distincte. Valorile mediului sunt furnizate de CDK și pipeline; nu edităm codul sau pachetul între deploy-uri.
4. **Instalăm candidatul aprobat.** După aprobarea explicită, folosim ansamblul prod și verificăm digestul pachetului față de cel acceptat în dev. Rulăm probe smoke nedistructive. Când volumul justifică, lansăm gradual și urmărim erorile și latența. Păstrăm versiunea anterioară pentru rollback; revenirea la cod nu inversează scrierile în date, deci schimbările de schemă trebuie să rămână compatibile.

Un ansamblu CDK sintetizat pentru `store-dev` nu se instalează ca atare în prod: se promovează **pachetul aplicației**, iar fiecare mediu își folosește ansamblul propriu. Înainte să activăm acest flux, demonstrăm primul release complet în AWS dev.
