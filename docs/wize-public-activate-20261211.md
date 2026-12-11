# Wize publiek — activering 11 december 2026

**Status: database gereed; GitHub-frontend en Wrangler-config gereed; Cloudflare Worker en routes nog niet onafhankelijk bevestigd.** Er is niets vanuit ChatGPT in Cloudflare gedeployed.

## Vastgestelde feiten

- Website-front-end: `index.html` + `wize-public.js`, chat POST naar `/api/wize/chat`.
- Backend: `cloudflare/wize-public-worker.mjs`, afzonderlijk van alle Office/Portal Workers.
- Cloudflare-config: `cloudflare/wrangler.wize-public.jsonc`; Worker `bestemd-wize-public`; routes voor `mijnbestemd.nl/api/wize/*` en `www.mijnbestemd.nl/api/wize/*`.
- Supabase-project: `qxqmfuaobrsysmcuuxoz`.
- Migratie `website_wize_public_conversations_safe_isolation_20261211` uitgevoerd. Tabellen `public.website_wize_conversations` en `public.website_wize_messages` bestaan. RLS voor beide aan; `anon` en `authenticated` hebben geen SELECT; `service_role` kan lezen en schrijven.
- De huidige publieke Worker geeft **vast ingestelde antwoorden op onderwerp**, geen generatieve AI. **Geen Office-koppeling of toegang tot klantdossiers**.

## Activeren via Cloudflare, zonder secrets te lekken

1. Controleer in Cloudflare Workers & Pages of `bestemd-wize-public` bestaat. Maak hem alleen aan als hij nog niet bestaat; overschrijf geen andere Worker.
2. Voeg de volgende drie Worker **Secrets** toe onder Settings > Variables and Secrets (niet in GitHub, niet in de chat, niet als gewone plaintext vars):
   - `WIZE_SUPABASE_URL`: Supabase project-URL van het juiste BESTEMD-project.
   - `WIZE_SUPABASE_SERVICE_ROLE_KEY`: de service-role secret van hetzelfde Supabase-project.
   - `WIZE_TURNSTILE_SECRET`: de secret key die bij de sitekey in de website hoort.
3. De Cloudflare-zone `mijnbestemd.nl` moet met proxied DNS/routebeheer werken. Controleer routeconflicten met de bestaande website-intake Worker. `/api/wize/*` mag alleen naar `bestemd-wize-public`, terwijl bestaande websiteformulieren ongewijzigd blijven.
4. Maak vanuit een verse lokale checkout van `RandyB2024/Bestemd` eerst een upload/dry-run. Gebruik PowerShell vanaf de repo-root:

```powershell
npx.cmd wrangler deploy --dry-run --config cloudflare/wrangler.wize-public.jsonc
```

5. Als de Worker **al bestaat** en alle secrets correct zijn ingesteld, volg de BESTEMD-procedure **Bestand → Build → SQL → Worker Version ID → Publiceren**:

```powershell
npx.cmd wrangler versions upload --config cloudflare/wrangler.wize-public.jsonc
# noteer de Worker Version ID en controleer de versie en configuratie
npx.cmd wrangler versions deploy --config cloudflare/wrangler.wize-public.jsonc
# kies de bedoelde versie en bevestig 100% in de interactieve prompt
npx.cmd wrangler triggers deploy --config cloudflare/wrangler.wize-public.jsonc
```

**Eerste Worker-publicatie:** `wrangler versions upload` kan geen volledig nieuwe Worker aanmaken. Voor een nog niet bestaande Worker is een eerste `wrangler deploy` noodzakelijk. Dit is direct een productiepublicatie. Voer die alleen uit nadat de drie secrets en routes zijn gecontroleerd. Wrangler kan ook `--secrets-file` accepteren voor een lokale, niet-gecommitte secret-file.

## Controles na publicatie

- `GET https://mijnbestemd.nl/api/wize/chat` en `GET https://www.mijnbestemd.nl/api/wize/chat` horen **HTTP 405** met een JSON-body (`Methode niet toegestaan`) op te leveren. 404 of HTML betekent meestal een ontbrekende/verkeerd ingestelde route.
- Open `https://www.mijnbestemd.nl/`, accepteer de noodzakelijke Cookiebot-instellingen, open Wize, voltooi Turnstile en stel een algemene btw-vraag.
- Verwacht alleen als alles functioneert: een antwoord met een officiële bron en een veilige opgeslagen conversatie.
- Controleer de nieuwe databaseberichten met een serverbevoegde read-only query, zonder persoonsgegevens te tonen.
- Test ook een onbekende vraag: Wize moet terughoudend reageren, geen antwoord verzinnen.
- Test een vraag over klantgegevens: Wize moet toegang weigeren.
- Test `/api/website/intake`, het contactformulier en de nieuwsbrief: deze routes mogen niet worden geraakt door de Wize-Worker.
- Controleer dat de websitechat geen Office API of tenantdata kan lezen.

## Belangrijk

- Nooit een service-role key of Turnstile-secret in website-JavaScript, issue, console, logs of chat plakken.
- Geen koppeling met interne generatieve Wize maken voordat de aparte public-to-AI-beveiliging, retentie, toestemmingsgrondslag en isolatie zijn goedgekeurd.
- Bij `503 Wize is nog niet beschikbaar`: controleer de drie secret-namen.
- Bij `503 gesprek kon niet veilig worden opgeslagen`: controleer het Supabase-restendpoint, service-key, Data API, tabellen en Workers-logs.
- Bij `403 beveiligingscontrole mislukt`: controleer Turnstile domeintoestemming, juiste secret en Cookiebot-blokkering.
