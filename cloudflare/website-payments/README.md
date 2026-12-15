# BESTEMD / Destination Known — Stripe betaalintegratie (kandidaat, niet actief)

**Status:** alleen broncode op GitHub. Geen routes gepubliceerd, geen D1 database aangemaakt, geen betalingen gestart en geen API-sleutels opgeslagen.

## Gecontroleerd live Stripe-account

- Account: **Destination Known B.V.**; alleen dit account is via Stripe aangesloten.
- Live Stripe Tax Settings: **active**, hoofdkantoor Nederland.
- Nederlandse Stripe Tax-registratie: **active**.
- Bestaande Stripe-producten en payment links: **0** (op moment van inspectie).
- Dit bewijst **niet** dat btw-codes, btw-tarieven of productprijzen juist zijn ingesteld. Controleer per product voor activatie.

## Producten en catalogus (zoals nu op de website)

| Product SKU | Prijs in centen | Voorlopige prijsweergave |
| --- | ---: | --- |
| masterclass_2027_01_25 | 2950 | € 29,50 |
| book_ebook | 1399 | € 13,99 |
| book_paperback | 2399 | € 23,99 incl. btw + € 4,40 incl. btw verzendkosten per bestelling = € 28,39 bij 1 exemplaar |
| book_bundle | 3798 | **€ 37,98 inclusief btw, gratis verzending**; intern gesplitst in paperback € 23,99 en e-book € 13,99 |

De kosten voor de masterclass staan maar één keer op de masterclasspagina. Prijzen worden **server-side** bepaald, niet uit de browser overgenomen.

## Voordat er kan worden gepubliceerd

1. **Belastingconfiguratie:** gebruiker heeft bevestigd dat alle bedragen **inclusief btw** zijn. Stripe Checkout vereist nu `STRIPE_TAX_BEHAVIOR=inclusive`. Controleer vóór activatie de juiste Stripe Tax-productcodes voor de online masterclass, het e-book en het gedrukte boek. Het pakket bestaat uit 2 regels (paperback + e-book) met hun eigen btw-code. Volgens de Belastingdienst vallen gewone boeken en vergelijkbare e-books meestal onder 9%; de btw-behandeling van een live online masterclass kan afhankelijk zijn van onderwijsvrijstellingsvoorwaarden. Niet automatisch afleiden uit de bestaande Stripe-standaardcode.
2. **Verzendkosten:** bevestigd **€ 4,40 incl. btw per bestelling** voor alleen paperback, niet per exemplaar. Het pakket boek + e-book en het losse e-book hebben **€ 0,00 verzendkosten**. De server berekent dit uitsluitend aan de hand van SKU.
3. **Ontvangende onderneming:** bevestig dat Destination Known B.V. daadwerkelijk de verkoopopbrengsten van BESTEMD's openbare pagina mag ontvangen en zorg dat het klantdocument de juiste contracterende partij noemt.
4. **D1:** maak afzonderlijke database voor betalingsorders, draai de migratie `migrations/0001_orders.sql`, configureer Worker-binding `DB`.
5. **Cloudflare Worker secrets:** `STRIPE_API_KEY` (bij voorkeur een beperkte live-sleutel met alleen Checkout-lees/schrijfrechten), `STRIPE_WEBHOOK_SECRET`, `TURNSTILE_SECRET_KEY`. Nooit in GitHub zetten.
6. **Worker vars:** `STRIPE_TAX_BEHAVIOR=inclusive`, `STRIPE_TAX_CODE_MASTERCLASS`, `STRIPE_TAX_CODE_EBOOK`, `STRIPE_TAX_CODE_BOOK`. Verzendkosten 440 eurocent zijn server-side gecodeerd en hoeven niet meer als variabele te worden ingevuld.
7. **Stripe webhook:** configureer `https://www.mijnbestemd.nl/api/payments/stripe-webhook` met `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired`. Controleer getekende payloads en replayveiligheid.
8. **Routing:** eigen Worker `bestemd-website-payments` op exact `www.mijnbestemd.nl/api/payments/*` en `mijnbestemd.nl/api/payments/*`. Laat de bestaande `/api/website/*` intake en Wize routes ongemoeid. Controleer routeprecedentie in Cloudflare.
9. **Betalingsbevestiging:** voeg pas daarna frontend-checkoutcode en statuspagina toe. Maak een afzonderlijke authentieke fulfilment/outbox-stroom voor e-bookdownload, verzending en masterclassdeelnemers. Een browser-return of `checkout.session.completed` met `unpaid` is **geen** betaalbewijs.
10. **Tests:** controleer bedragen en btw met echte productcodes; maak Stripe Checkout-sessies in een **sandbox** voordat de live-route geactiveerd wordt. Test dubbele webhooks, geweigerde betaling, delayed payment, bankbetaling en beveiligingscontrole. Controleer webhook-eventregistratie in D1.
11. **Activeren:** pas als bovenstaand is bevestigd en getest zet je `PAYMENTS_ENABLED=true`. Daarna pas de bestaande aanvraagformulieren vervangen door checkout. Laat ze voorlopig intact.

## Technische opzet

- `worker.mjs`: `POST /api/payments/checkout`, `POST /api/payments/stripe-webhook`, `GET /api/payments/status?session_id=...`.
- `migrations/0001_orders.sql`: ordertabel en gededupliceerde webhook-events.
- Stripe Checkout met dynamische betaalmethoden; geen client-side prijsinput; beperkingen per artikel en alleen fysieke verzending binnen NL. Paperback verzendt voor 440 cent per bestelling; het boek + e-book-pakket verzendt gratis. Alle prijzen zijn `tax_behavior=inclusive`.
- Stripe Tax wordt alleen geactiveerd als een vooraf geverifieerde tax behavior en tax code per product als Worker-variabele bestaan.
- **Hard fail-closed:** Zonder `PAYMENTS_ENABLED=true`, D1, juiste btw-configuratie, webhooks en live Stripe-sleutel: checkout HTTP 503; nooit een nep-betaalbevestiging.

### Bekende implementatiepunten

- `readiness` controleert een live sleutel, maar bij uitrol moet er ook account-isolatie worden gevalideerd zodat niet onbedoeld via een ander Stripe-account wordt betaald.
- Fulfillment wordt nog **niet** automatisch uitgevoerd: `paid` zet orders op `pending`; e-mails/downloads/verzending moeten separaat gebouwd en getest worden.
- Website-frontend gebruikt momenteel nog de bestaande, werkende aanvraagformulieren en meldt correct dat betaling nog niet actief is. De nieuwe prijzen en totaalsommen zijn wel verwerkt op de boekpagina.
- Er is nog geen Wrangler-config meegeleverd omdat de juiste D1 database-ID en Cloudflare routekeuzes bekend moeten zijn.

