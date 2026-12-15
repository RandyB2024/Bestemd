# STRIPE_INTEGRATION_TODO — BESTEMD Checkout Form

**Status: alleen code op feature-branch; nog NIET live.**
Branch: `feature/stripe-embedded-form-20261215`

## Geconfigureerde Checkout Studio-parameters

**Serverbestand:** [cloudflare/website-payments/worker.mjs](cloudflare/website-payments/worker.mjs).

| Parameter | Nieuwe waarde | Betekenis |
| --- | --- | --- |
| `ui_mode` | `form` | Ingesloten Stripe Checkout Form (Dahlia+) |
| `mode` | `payment` | Eenmalige masterclass-/boekbetalingen (bestaande waarde behouden) |
| `billing_address_collection` | `auto` | Zoals in Stripe Studio geselecteerd |
| `phone_number_collection.enabled` | `false` | Telefoon niet verplicht |
| `automatic_tax.enabled` | `false` | **Stripe Tax berekent géén btw automatisch** |
| `submit_type` | `auto` | Stripe kiest de knoptekst |
| `integration_identifier` | `custom_embedded_web_0001` | Exact vanuit Checkout Studio |
| `return_url` | `https://www.mijnbestemd.nl/betaling-status.html?session_id={CHECKOUT_SESSION_ID}` | Bestaande success-URL hergebruikt |
| `line_items` | Bestaande server-side prijsgegevens behouden | Geen nieuwe placeholderprijzen |
| `payment_method_collection` | Niet opgenomen | Niet van toepassing bij `mode=payment` |

### Verwijderde parameters (met oude waarde)

- `success_url`: `https://www.mijnbestemd.nl/betaling-status.html?session_id={CHECKOUT_SESSION_ID}` — in `ui_mode=form` vervangen door dezelfde URL als `return_url`.
- `cancel_url`: `sku.startsWith('book_') ? 'https://www.mijnbestemd.nl/boek.html#bestellen' : 'https://www.mijnbestemd.nl/masterclass-geld.html#aanmelden'` — niet geldig voor deze form-UI.
- `shipping_address_collection[allowed_countries][0]`: `NL` — conform de niet-ingestelde Studio-optie verwijderd. **Dit blokkeert een betrouwbare fysieke-boeklevering** totdat het afleveradres opnieuw wordt verzameld.

### Gewijzigde bestaande parameters

- `automatic_tax.enabled`: `true` → `false`. **Let op:** bestaande product-tax-codes zorgen met dit kenmerk NIET automatisch voor een correcte btw-afdracht. Zorg dat het fiscale beleid klopt vóór livegang.
- `billing_address_collection`: `required` → `auto`.
- `integration_identifier`: `bestemd_web_${randomTag()}` → `custom_embedded_web_0001`.

De bestaande `customer_email`, `client_reference_id`, order-metadata, line items (inclusief btw), verzendopties en `payment_intent_data` zijn behouden. Het pakket boek + e-book blijft € 37,98 met € 0 verzending; paperback € 23,99 + € 4,40 vaste verzending.

## Client-code en ontbrekende waarden

**Nieuwe bestanden:**
- [cloudflare/website-payments/client/checkout-embedded.html](cloudflare/website-payments/client/checkout-embedded.html)
- [cloudflare/website-payments/client/embedded-checkout.js](cloudflare/website-payments/client/embedded-checkout.js)

| Waarde/veld | Huidige waarde | Nog te doen |
| --- | --- | --- |
| Stripe publishable key | `REPLACE_WITH_STRIPE_PUBLISHABLE_KEY` | Vul de juiste **publieke** `pk_test_` voor een sandbox of `pk_live_` voor productie in. Nooit een geheime sleutel in HTML. |
| Cloudflare Turnstile sitekey | `REPLACE_WITH_CLOUDFLARE_TURNSTILE_SITE_KEY` | Gebruik de geldige openbare website-sitekey. |
| `STRIPE_API_KEY` | Secret, niet aanwezig in GitHub | Configureer in Cloudflare Worker-secrets; bij voorkeur restricted key (met minimale rechten). |
| `STRIPE_WEBHOOK_SECRET` | Secret, niet aanwezig in GitHub | Configureer als Cloudflare Secret en verifieer de webhook in Stripe. |
| `TURNSTILE_SECRET_KEY` | Secret, niet aanwezig in GitHub | Configureer in Cloudflare. |
| `STRIPE_TAX_CODE_MASTERCLASS`, `STRIPE_TAX_CODE_EBOOK`, `STRIPE_TAX_CODE_BOOK` | Niet bevestigd | Controleer en vul geverifieerde Stripe-productbelastingcodes in. |
| `STRIPE_TAX_BEHAVIOR` | `inclusive` vereist | Stel in; gebruiker bevestigde dat alle verkoopprijzen **inclusief btw** zijn. |
| `return_url` | Bestaande URL zoals hierboven | Controleer of `betaling-status.html` echt bestaat en uitsluitend de server/webhookstatus weergeeft. |
| `PAYMENTS_ENABLED` | Standaard niet `true` | **Pas na testen** op `true` zetten. |

## Belangrijke openstaande technische punten

1. **Bestaande website is ongewijzigd.** De embedded-pagina is een zelfstandige kandidaat in de bovenstaande map. Publiceer hem na review op een geschikte publieke route en link vanuit `boek.html` en `masterclass-geld.html`. De huidige aanvraagformulieren mogen niet stilzwijgend vervangen worden voordat het nieuwe betaalproces compleet is.
2. **Afleveradres paperback en bundel:** Stripe Studio heeft shipping address collection niet ingesteld. De nieuwe betaalformule verzamelt daarom nog geen geverifieerd afleveradres. Dit moet in de Checkout-config of op eigen beveiligde bestelwijze vóór livegang worden opgelost.
3. **BTW:** de UI-keuze `automatic_tax=false` schakelt Stripe Tax uit, ondanks de actieve Nederlandse registratie. Een accountant moet bevestigen hoe btw per artikel en verzending correct wordt vastgesteld en verantwoord, of de Studio-config moet aangepast worden naar automatische btw-berekening.
4. **Returnpagina ontbreekt mogelijk:** implementeer een veilige statuspagina die `/api/payments/status` gebruikt en pas na een door Stripe ondertekende webhook 'betaald' meldt. Een redirect bewijst geen betaling.
5. **Orderstatus en fulfilment:** webhookcode verifieert Stripe-handtekeningen. Voeg de definitieve verzending, levering van e-books, masterclassbevestiging en e-mails toe als idempotente backend-fulfilment nadat `paid` is geregistreerd.
6. **Stripe-key en account:** het laatst bevestigde live Stripe-account was Destination Known B.V. Controleer dat de rekeninghouder contractueel de juiste verkoper is.
7. **D1:** maak de database en draai [cloudflare/website-payments/migrations/0001_orders.sql](cloudflare/website-payments/migrations/0001_orders.sql); configureer `DB`.
8. **Webhooks:** registreer `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired` met webhook-signature secret.
9. **Testen:** gebruik eerst een afzonderlijke Stripe-sandbox met sandbox-only sleutels en test de echte betaalworkflow (ook asynchrone methoden), btw, verzendkosten, mislukte betalingen, dubbele events, replays en het bestelproces op mobiel.
10. **Routing:** publiceer de betaal-Worker uitsluitend op `/api/payments/*`; laat bestaande `/api/website/*`, Wize en Office-routes intact. Controleer zowel `mijnbestemd.nl` als `www.mijnbestemd.nl`.

### Overzicht van het betaalproces

Bezoeker vult product, naam en e-mail in → Turnstile → eigen Worker `POST /api/payments/checkout` → Stripe maakt Checkout Session `ui_mode=form` → server retourneert `client_secret` → Stripe.js (rechtstreeks van `https://js.stripe.com/dahlia/stripe.js`) rendert betaalformulier → betaalbevestiging via Stripe → beveiligde webhook verwerkt orderstatus → fulfilment na definitieve betaling.

**Nog niet live: geen productieve routes, schema-updates, Worker-secrets of publicatie uitgevoerd.**

Documentatie: [Stripe Form Quickstart](https://docs.stripe.com/checkout/form/quickstart) · [Stripe webhooks](https://docs.stripe.com/webhooks) · [Stripe API keys](https://docs.stripe.com/keys-best-practices) · [Stripe MCP](https://docs.stripe.com/mcp).
