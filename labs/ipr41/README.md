# Crea IPR · V4.1 LAB
Evento UNEBDO di sviluppo separato dal registro locale del Chromebook. Orologio dell'ambiente 2026-12-23T17:16:32+01:00, senza attestazione temporale. Revisione verificata cc37282061b0252cd9fad53f05380c2dfb506f7a.

Con Node 24, dalla radice del repository:

```sh
node --test labs/ipr41/c07.test.mjs tests/ipr-service-choice.test.mjs
```

Risultato Node 24.24.0: 23 test C07 e 23 test di selezione servizio superati. Nessun modello AI. Test indipendenti fra le due suite, senza integrazione end-to-end. Nessuna build Next.js o verifica in browser.

Il test genera dati sintetici e chiavi Ed25519 temporanee. Scrive un composito TEST_ONLY in SQLite temporaneo e ne verifica la firma in un processo distinto. Il processo di test fornisce anche la fiducia e lo stato. Il database viene eliminato a fine test. Nessun certificato cliente, OPC o permesso di accesso. Non importare il laboratorio dalle route di produzione.

## Riconciliazione obbligatoria prima del collegamento
La mappa in lib/ipr-phase-map.ts descrive nove fasi. La creazione del soggetto non prova il contatto. Identità fiscale, documento e liveness richiedono riscontri firmati pertinenti a C02–C04. Il consenso privacy non prova C05. La revisione pendente non prova il controllo della credenziale C06. Né approvazione, né card, né certificato operativo legacy equivalgono a C07.

Il registro canonico deve fornire le sei attestazioni da produttori autorizzati con verifica delle fonti, vincolo soggetto/tenant/ciclo, stato e revoca aggiornati. Servono idoneità della credenziale, verifica dell'autorità umana quando richiesta, emittente autorizzato, tempo verificabile, trust bundle autenticato e profilo CCL con conformità JCS verificata. La serializzazione LAB copre solo un sottoinsieme chiuso. Ricontrollare nello stesso confine transazionale e qualificare concorrenza, recupero, download autenticato e revoca prima di abilitare l'emissione. Conservare separati autenticazione, mandato e scelta AI.

## UNEBDO · Avvio e ripresa della registrazione
2026-12-23T17:30:55+01:00 · orologio ambiente non attestato · codice verificato su GitHub alla revisione f4edf04f74d70a707c0b3a3dcdb7ae8dea0dfce0.
Node 24.24.0, esecuzione locale delle tre suite. 14 controlli di sessione, 23 C07 LAB, 23 selezione servizio superati. Ripetizione dalla radice con Node 24:

```sh
node --test labs/ipr41/registration.test.mjs labs/ipr41/c07.test.mjs tests/ipr-service-choice.test.mjs
```

Registro in memoria per i test della sessione. Lettura senza rinnovo sulle pagine di avvio e contatti. Controllare ancora build Next, cookie su HTTPS, query Neon e invio OTP in ambiente dedicato. Nessun collegamento tra la fase contatti legacy e un produttore C01 qualificato. C07 reale sospeso. Nessuna modifica al registro del Chromebook.
