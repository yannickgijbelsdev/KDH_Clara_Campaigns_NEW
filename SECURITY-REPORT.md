# Securityrapport – pentest 19-12-2026 03:38 (Europe/Brussels)
**Type run:** volledig (nachtelijke run)
**Repository:** `yannickgijbelsdev/KDH_Clara_Campaigns_NEW` (publiek) – gescand op commit `7ce4cce66612a3d2aea8f8c50ccc94ad6a16ec53`
**Branch met fixes:** `security/pentest-2026-12-19-0338`
**Bijgewerkt:** 21-12-2026 03:38 (volledige run) – `main` ongewijzigd sinds 17-12; één nieuwe bevinding (#12), opgelost. Deze run gebruikte geen gitleaks of semgrep: de download werd door de beveiliging van de sessie geblokkeerd. In de plaats kwam een eigen patroonzoektocht over de volledige git-historie. Die leverde geen nieuwe geheimen op ten opzichte van de vorige run.

**Bijgewerkt:** 22-12-2026 03:38 (volledige run) – `main` ongewijzigd sinds de vorige run (commit `7ce4cce66612a3d2aea8f8c50ccc94ad6a16ec53`). Opnieuw gescand met gitleaks (werkboom en volledige git-historie), semgrep (lokale regelset), pip-audit (de frontend heeft geen lockfile in de repo en de frontend-code is ongewijzigd, dus geen nieuwe npm-audit). Geen nieuwe geheimen en geen nieuwe codeproblemen. Eén nieuw dependency-advies (#13, Info, geen actie nodig). Geen nieuwe code-fixes.

**Bijgewerkt:** 23-12-2026 03:38 (volledige run) – `main` ongewijzigd sinds de vorige run (commit `7ce4cce`). Opnieuw gescand met gitleaks (werkboom en volledige historie; de nieuwe treffers in `tests/security/test_15_qr_tracking.py` en `test_18_roles.py` zijn testwaarden, geen echte geheimen) en pip-audit (deze keer ook zonder de privé-pakketten, zodat de rest volledig gecontroleerd is). Nieuw: bevinding 14 en 15 (Info). Geen nieuwe code-fixes. De samenvattingstabel hieronder telt de bevindingen van vóór deze update.

**Bijgewerkt:** 28-12-2026 18:38 (incrementele run) – nieuwe commit `885f40a8af22d0a4a760d6f0af754ffa6a455ebc` op `main` (platformbeheerders en Koodh Support melden zich enkel nog aan via Noxdock) nagekeken en in deze branch gemerged (gewone merge). Nagekeken met gitleaks (geen geheimen) en een handmatige review; semgrep kon niet draaien (register `semgrep.dev` geblokkeerd door de netwerkinstellingen van de sessie). Geen nieuwe Kritiek/Hoog/Middel. Nieuw: bevinding 16 (Laag). Geen nieuwe code-fixes.

**Bijgewerkt:** 29-12-2026 03:38 (volledige run) – `main` ongewijzigd sinds de vorige run (commit `885f40a`). Opnieuw gescand met gitleaks (werkboom en volledige historie van alle branches: geen nieuwe geheimen, alleen de bekende treffers) en pip-audit (geen nieuwe adviezen ten opzichte van de vorige run). Nieuw: **bevinding 17 (Info, aanbeveling)**. Geen nieuwe code-fixes, dus geen nieuwe build nodig. De samenvattingstabel hieronder telt de bevindingen van vóór deze update.

**Bijgewerkt:** 30-12-2026 03:38 (volledige run) – `main` ongewijzigd sinds de vorige run (commit `885f40a`), en geen nieuwe commits op welke branch ook. Gitleaks is daarom niet opnieuw gedraaid: de volledige historie is in de vorige run gescand en sindsdien niet veranderd. Opnieuw gescand met pip-audit (alleen het bekende Pillow-advies) en de frontend-audit: `npm audit` op een tijdelijk gegenereerde lockfile (de repo heeft er geen en zonder de privé-pakketten `@emergentbase/*`, die niet bereikbaar zijn) toont vijf nieuwe adviezen van vandaag voor `html-minifier-terser` 6.1.0. Nieuw: **bevinding 18 (Info, aanbeveling)**. Geen nieuwe code-fixes, dus geen nieuwe build nodig. De samenvattingstabel hieronder telt de bevindingen van vóór deze update.

**Bijgewerkt:** 31-12-2026 03:38 (volledige run) – `main` ongewijzigd sinds de vorige run (commit `885f40a`), en geen nieuwe commits op welke branch ook. Gitleaks is daarom niet opnieuw gedraaid: de volledige historie is eerder gescand en sindsdien niet veranderd. Semgrep kon zijn regelset niet downloaden (netwerk afgeschermd); de code is sinds de vorige review niet gewijzigd. pip-audit: alleen het bekende Pillow-advies. De frontend-audit (`npm audit` op een tijdelijk gegenereerde lockfile, de repo heeft er geen) toont drie extra adviezen voor `html-minifier-terser` 6.1.0 die in de vorige run nog niet vermeld waren. Nieuw: **bevinding 19 (Info, aanbeveling)**. De nieuwe `ws`-adviezen van 30 en 31-12-2026 raken deze repo niet: zonder lockfile haalt een verse install `ws` 7.5.16 en 8.23.4 binnen, waarin ze opgelost zijn. Geen nieuwe code-fixes, dus geen nieuwe build nodig. De samenvattingstabel hieronder telt de bevindingen van vóór deze update.

**Bijgewerkt:** 02-01-2027 03:38 (volledige run) – `main` ongewijzigd sinds de vorige run (commit `885f40a`). Opnieuw gescand met gitleaks (werkboom en volledige historie: geen nieuwe geheimen, alleen de bekende treffers), semgrep (community-regels uit GitHub, alleen ERROR-niveau: geen nieuwe beveiligingsproblemen), pip-audit (zelfde adviezen als eerder) en `npm audit` op een tijdelijk gegenereerde lockfile. Nieuw: **bevinding 20 (Laag), opgelost**: de `resolutions` pinden nog kwetsbare versies van `fast-uri` en `qs`. Na de fix: `yarn install` en `yarn build` OK (Compiled successfully). De samenvattingstabel hieronder telt de bevindingen van vóór deze update.

## Samenvatting
| Ernst | Aantal | Opgelost in deze branch |
|---|---|---|
| Kritiek | 1 | deels (uit de huidige code gehaald; rotatie nodig) |
| Hoog | 1 | deels (uit de huidige code gehaald; controle productie nodig) |
| Middel | 1 | 1 |
| Laag | 5 | 2 |
| Info | 5 | 0 |

De backend is al sterk beveiligd: sessie alleen via httpOnly-cookie met `token_version`-intrekking, TOTP met replay-bescherming, rate limits in Mongo, Origin-check op alle schrijfacties, strikte CORS-lijst, security-headers, SSRF-bescherming met IP-pinning voor SMTP, allowlist voor de QR-koppeling met Clara, en rolcontrole per route (`roles.py`). De grootste risico's zitten in **wachtwoorden en 2FA-sleutels die in de publieke git-geschiedenis staan**.

Getest met: gitleaks (volledige geschiedenis), eigen grep op de geschiedenis, semgrep (lokale regels JS/Python, 77 meldingen, allemaal ruis na controle), pip-audit (geen bekende kwetsbaarheden), npm audit (op een tijdelijke lockfile), handmatige code review van `auth.py`, `server.py`, `security.py`, `roles.py`, `qr_tracking.py`, `email_util.py`, `mcp_server.py`, `noxdock.py`, `support.py` en de frontend (XSS-plekken).

## Bevindingen

### 1. [Kritiek] Admin-wachtwoord en 2FA-sleutel van het echte admin-account in de publieke repo – ACTIE NODIG (rotatie)
- **Bestand:**
  - Wachtwoord `KYLo…monx` (account `yannick.gijbels@koodh.com`): geschiedenis, o.a. `backend/server.py` regel 1770 (standaardwaarde in `_seed_admin`, commit `25aeaad`), `backend/tests/test_iter14_smtp.py` regel 18, `test_iter17_features.py` regel 18, `test_iter20_unsubscribe.py` regel 12 en `test_iter11_yannick_seed.py` regel 17 (toegevoegd in commit `1e05398`, uit de code gehaald in `43c0f6c`). Dezelfde waarde staat ook in de tests van `KDH_Clara_Release` → vermoedelijk een gedeeld wachtwoord.
  - Tweede wachtwoord `Kood…026!` voor hetzelfde account: geschiedenis, `memory/PRD.md` regel 35, `backend/tests/test_batch_c.py` regel 19, `test_reports/iteration_4.json` regel 52 (commit `1e05398`).
  - TOTP-sleutel (2FA-seed) `VLGJ…VB5Q` van hetzelfde account: stond **nog in de huidige code** in `backend/tests/test_iter14_smtp.py` regel 20, `test_iter17_features.py` regel 19, `test_iter20_unsubscribe.py` regel 13, en in de geschiedenis in `test_reports/iteration_4.json` regel 52.
- **Wat is het risico?** Met een wachtwoord plus de TOTP-sleutel kan iemand gewoon inloggen, inclusief 2FA. Dat account is platform-admin: alle workspaces, alle contacten (persoonsgegevens), SMTP-instellingen en het versturen van mails namens klanten. Ook als het wachtwoord intussen gewijzigd is, blijft een oude TOTP-sleutel geldig tot 2FA opnieuw ingesteld wordt.
- **Hoe zou een aanvaller dit gebruiken (concept):** de publieke git-geschiedenis doorzoeken (geautomatiseerde secret-scanners doen dat continu), met het gevonden wachtwoord inloggen op de Campaigns-, Clara- of andere Koodh-platformen waar het hergebruikt is, en de 2FA-code genereren uit de gelekte sleutel.
- **Fix:** in deze branch zijn alle hardgecodeerde TOTP-sleutels en wachtwoorden in de tests vervangen door `os.environ.get("CAMPAIGNS_TEST_…", "")` (commit `4137e4c`). De geschiedenis blijft de waarden bevatten. **ROTEREN:** wachtwoord van dit account wijzigen op alle platformen waar `KYLo…monx` of `Kood…026!` gebruikt werd (Campaigns, Clara, Release, eventueel elders), en 2FA resetten (Account → 2FA opnieuw instellen) zodat de oude TOTP-sleutel ongeldig wordt. Daarna eventueel de geschiedenis herschrijven.

### 2. [Hoog] Testaccounts met wachtwoord en 2FA-sleutel in de repo (`admin@claracampaigns.com`, `onboard_test@clara.nl`) – OPGELOST (code) / ACTIE NODIG (controle)
- **Bestand:** voor de fix in de huidige code: `backend/tests/test_iter5_features.py` regels 18-23, `test_iter6_personalization.py` 21-22, `test_iter7_logo_footer.py` 29-30, `test_iter8_brand_header.py` 34-39, `test_iter9_cors_fix.py` 11-12, `test_iter10_boot_resilience.py` 16-17, `test_ms_config_admin.py` 20-25. Wachtwoorden `Admi…` en `Onbo…`, TOTP-sleutels `UPC5…STEQ` (admin) en `IYUN…TJ7Q` (gewone gebruiker). Eerst toegevoegd in commit `1e05398`.
- **Wat is het risico?** Dit zijn accounts uit de Emergent-preview-omgeving. Als de database van die omgeving ooit naar productie is meegenomen, of als deze accounts ook op productie bestaan, kan iedereen ermee inloggen – inclusief 2FA – en `admin@claracampaigns.com` heeft dan admin-rechten op het hele platform.
- **Hoe zou een aanvaller dit gebruiken (concept):** inloggen op `campaigns.koodh.com` met het testadres, wachtwoord en een TOTP-code uit de gelekte sleutel.
- **Fix:** waarden in de tests vervangen door omgevingsvariabelen (commit `4137e4c`). **Jij:** in de productie-database controleren of `admin@claracampaigns.com` en `onboard_test@clara.nl` bestaan, en zo ja verwijderen (of wachtwoord + 2FA resetten).

### 3. [Middel] AI-connectoren (MCP) van Koodh Support-accounts bleven werken na het einde van de Noxdock-rechten – OPGELOST
- **Bestand:** `backend/mcp_server.py` regels 601 (`create_token`) en 697 (`_token_and_user`)
- **Wat is het risico?** Een Koodh Support-medewerker krijgt via `/api/noxdock/sso` tijdelijk manager-rechten op één workspace, zolang het Noxdock-ticket (grant) actief is. Die controle gebeurde alleen in `get_current_user` (de cookie-sessie). Het account kon wel een MCP-connector aanmaken (geldig 30 tot 365 dagen), en `_token_and_user` controleert de grant niet. Bovendien wordt het lidmaatschap van de workspace pas opgeruimd bij de eerstvolgende cookie-request. Resultaat: na het sluiten van het ticket bleef de connector toegang geven tot contacten en campagnes van de klant.
- **Hoe zou een aanvaller dit gebruiken (concept):** een (ex-)supportmedewerker, of iemand die diens sessie even heeft, maakt tijdens een ticket een connector aan en gebruikt die later nog maanden om klantgegevens op te vragen of mails te versturen.
- **Fix:** Koodh Support-accounts (`is_noxdock_support`) kunnen geen connector meer aanmaken (403), en bestaande connectoren van zulke accounts worden geweigerd. Test toegevoegd: `backend/tests/security/test_31_support_no_connectors.py` (commit `4542b84`). Gewone gebruikers merken niets.

### 4. [Laag] Publieke API-sleutel van het inschrijfformulier in de repo – ACTIE NODIG (sleutel vernieuwen)
- **Bestand:** `backend/tests/test_batch_c.py` regel 21 (huidige code, nu vervangen door een omgevingsvariabele) en `test_reports/iteration_4.json` regel 52 (geschiedenis, commit `1e05398`). Waarde `clr_…1p2M`.
- **Wat is het risico?** Deze sleutel geeft alleen toegang tot het publieke inschrijfformulier van één workspace (`/api/public/form/…` en `/api/public/subscribe/…`), en staat sowieso al in de embed-link op de website van die klant. Met double opt-in en rate limits is het misbruik beperkt tot spam-inschrijvingen die bevestigd moeten worden.
- **Hoe zou een aanvaller dit gebruiken (concept):** massaal (binnen de rate limits) e-mailadressen inschrijven, waardoor die adressen bevestigingsmails krijgen.
- **Fix:** sleutel uit de huidige code gehaald (commit `4137e4c`). **ROTEREN (optioneel, goedkoop):** in die workspace via "API-sleutel vernieuwen" een nieuwe sleutel maken en de embed-code op de website aanpassen.

### 5. [Laag] Verouderde frontend-pakketten met bekende kwetsbaarheden (axios, react-router) – OPGELOST
- **Bestand:** `frontend/package.json` (axios 1.18.0, react-router-dom 7.15.0, resolution react-router 7.15.1)
- **Wat is het risico?** npm audit meldt o.a. prototype-pollution-gadgets en header-injectie in axios (< 1.20) en open-redirect/ReDoS-problemen in react-router (< 7.18). In deze SPA (geen SSR, axios in de browser) is de praktische impact klein, maar de patches zijn eenvoudige minor-updates.
- **Hoe zou een aanvaller dit gebruiken (concept):** een vervalste link met een backslash/tab die de router als interne navigatie behandelt maar die naar een ander domein leidt (phishing), of een gadget combineren met een andere prototype-pollution-bug.
- **Fix:** axios → 1.22.0, react-router-dom en react-router (resolution) → 7.18.8 (commit `33515f6`). Build gecontroleerd in een kopie (zie hieronder).

### 6. [Laag] SMTP-beveiliging "none" stuurt het SMTP-wachtwoord onversleuteld – AANBEVELING
- **Bestand:** `backend/server.py` regel 1133 (`set_company_smtp` laat `security: none` toe), `backend/email_util.py` regels 304-333
- **Wat is het risico?** Met "none" gaan gebruikersnaam en wachtwoord van de klant in platte tekst over het internet naar de SMTP-server. Iemand op het netwerkpad kan die onderscheppen.
- **Hoe zou een aanvaller dit gebruiken (concept):** meeluisteren op het netwerk tussen de server en de SMTP-server en de AUTH-gegevens uitlezen.
- **Fix (aanbeveling):** bij `security == "none"` geen login toestaan (of "none" alleen toestaan zonder gebruikersnaam), of een duidelijke waarschuwing in de UI. Niet aangepast omdat dit gedrag voor bestaande klanten kan veranderen.

### 7. [Laag] Noxdock SSO-link is niet eenmalig – AANBEVELING
- **Bestand:** `backend/noxdock.py` regel 124 (`read_sso`), `backend/support.py` regel 256 (`nx_sso`)
- **Wat is het risico?** De SSO-token (in de URL) vereist alleen `exp` en `grant_id`, geen `jti`. Wie de link onderschept (browsergeschiedenis, proxy-logs, gedeeld scherm) kan er tot de vervaltijd een sessie als supportmedewerker mee openen, zolang de grant actief is. De gewone Noxdock-login (`read_login`) is wel eenmalig.
- **Hoe zou een aanvaller dit gebruiken (concept):** de link uit een log of geschiedenis kopiëren en zelf openen.
- **Fix (aanbeveling):** in Noxdock een `jti` en korte levensduur (≤ 2 min) meegeven en die, net als bij `/api/noxdock/login`, één keer accepteren (unieke index op `jti`). Vereist een aanpassing aan Noxdock-kant, daarom niet in deze branch.

### 8. [Info] Ontwikkel-afhankelijkheden via react-scripts 5 (o.a. webpack-dev-server, svgo, serialize-javascript, websocket-driver) – AANBEVELING
- **Bestand:** `frontend/package.json`
- **Wat is het risico?** De meeste npm-audit-meldingen (1 kritiek, ±15 hoog) zitten in de build- en dev-server-keten van Create React App. Die code draait niet in productie; het risico zit vooral bij de dev-server op een ontwikkelaarsmachine.
- **Fix (aanbeveling):** op termijn migreren van CRA/craco naar Vite (major-wijziging, niet in deze branch). `zod` 3 → 4 is ook een major-update.

### 9. [Info] Account-enumeratie via registratie
- **Bestand:** `backend/server.py` regel 174 (`register` geeft "Email already registered") en `login` (bij een onbekend adres wordt geen bcrypt-controle gedaan, dus een iets sneller antwoord).
- **Wat is het risico?** Iemand kan nagaan of een e-mailadres een account heeft. Rate limits (5 registraties per uur per IP) beperken dit.
- **Fix (aanbeveling):** aanvaardbaar voor een SaaS-registratie; eventueel een neutrale melding gebruiken.

### 10. [Info] Oude gedeelde JWT_SECRET wordt nog aanvaard
- **Bestand:** `backend/auth.py` regels 19-31 en 124-139
- **Wat is het risico?** Zolang `CAMPAIGNS_JWT_SECRET` niet gezet is, tekent Campaigns met de gedeelde `JWT_SECRET` van Clara. Daarnaast worden unsubscribe-links met de oude sleutel voor altijd aanvaard. Geen direct lek, wel een bredere impact als die gedeelde sleutel ooit uitlekt.
- **Fix (aanbeveling):** controleren dat `CAMPAIGNS_JWT_SECRET` en `TOKEN_ENCRYPTION_KEY` in productie gezet zijn, en `JWT_SECRET` na een overgangsperiode uit de Campaigns-omgeving halen.

### 11. [Info] Publieke endpoints gecontroleerd – geen probleem gevonden
- **Klik-tracking** (`/api/track/click/{id}`): stuurt alleen door naar links die echt in de HTML van die campagne staan en http(s) zijn → geen open redirect.
- **Open-tracking** en **unsubscribe**: unsubscribe-token is een HMAC (64 bit) over workspace + contact, of een willekeurige 128-bit `track_id`; opt-in-tokens kunnen niet als unsubscribe-token gebruikt worden. Uitschrijven vraagt een POST (geen uitschrijving door link-scanners).
- **QR-koppeling met Clara**: alleen `https://` naar hosts uit `CLARA_QR_HOSTS`, geen redirects, groottelimiet → geen SSRF.
- **SMTP van klanten**: alleen poorten 25/465/587/2525, alleen publieke IP's, verbinding naar het vooraf gecontroleerde IP (geen DNS-rebinding), wachtwoord versleuteld opgeslagen en nooit teruggestuurd; alleen de eigenaar mag SMTP wijzigen.
- **Rollen**: elke workspace-route loopt via `scope()` met `roles.ROUTE_RIGHTS`; nieuwe routes zijn standaard dicht voor editors en viewers. IDOR-controles (company_id in elke query) zijn aanwezig.

### 12. [Laag] Vastgezette kwetsbare subpakketten in de frontend (follow-redirects, postcss e.a.) – OPGELOST (run 21-12-2026)
- **Bestand:** `frontend/package.json` (`postcss` in de devDependencies en het blok `resolutions`)
- **Wat is het risico?** De `resolutions` hielden oude versies vast, ook na de axios-update uit bevinding 5. follow-redirects 1.16.0 kan inloggegevens in headers meesturen bij een redirect naar een ander domein. postcss 8.5.10 kan bestanden van de buildmachine lezen via een gemanipuleerde source map. Ook shell-quote, fast-uri, qs, svgo en js-yaml stonden op oudere versies.
- **Hoe zou een aanvaller dit gebruiken (concept):** alleen via kwaadaardige invoer tijdens de build. In de browser gebruikt axios follow-redirects niet, dus bezoekers lopen geen risico.
- **Fix:** follow-redirects 1.16.3, postcss 8.5.28, shell-quote 1.11.0, fast-uri 3.1.8, qs 6.16.0, svgo 2.8.4 en js-yaml 4.3.2/3.15.2. Allemaal minor of patch.

### 13. [Info] Nieuw Pillow-advies zonder fix (CVE-2026-137940 / GHSA-rr9w-vmjp-9cg9) – GEEN ACTIE NU (run 22-12-2026)
- **Bestand:** `backend/requirements.txt` regel 74 (`pillow==13.0.0`).
- **Wat is het risico?** Sinds de vorige run meldt pip-audit een nieuw advies voor Pillow 13.0.0. In `ImageMath` kan een deling of modulo van de kleinste 32-bit-waarde door -1 het proces laten crashen. Een aanvaller zou een speciaal gemaakte TIFF moeten aanleveren aan code die `ImageMath` met zo'n deling uitvoert. Deze backend gebruikt `ImageMath` nergens (gecontroleerd met grep in de hele repo), dus de kwetsbare code wordt niet bereikt.
- **Fix:** er is nog geen Pillow-versie met een fix. Bij de eerstvolgende Pillow-release (13.0.1 of later) de pin ophogen. Tot dan niets te doen.

### 14. [Info] Nieuwe domutils-adviezen in de build-tooling (react-scripts) – AANBEVELING (run 23-12-2026)
- **Bestand:** `frontend/package.json` (`react-scripts 5.0.1`); er staat geen lockfile in de repo, dus afgeleid uit de afhankelijkheden van `react-scripts 5.0.1`. Dat is dezelfde keten als in GRK, Noxdock en KDH_Clara_NEW, waar `yarn audit` het bevestigt. De bestaande `resolutions` (o.a. `**/postcss-svgo/svgo: 2.8.4`) brengen `domutils` niet boven 2.x.
- **Wat is het risico?** Op 22-12-2026, na de vorige run, verschenen vijf nieuwe adviezen voor `domutils` tot en met 4.0.2: GHSA-42h4-gpjh-8xhf en GHSA-67qx-9g9r-35qr (hoog) en GHSA-pvqx-4ghw-x6gp, GHSA-5pwf-qwq7-cwxj en GHSA-f3vc-4w2g-4762 (middel). Het gaat telkens om veel CPU-gebruik of een stack overflow bij het verwerken van extreem diep geneste of brede HTML/XML. `domutils` komt hier alleen binnen via de build-keten van `react-scripts` (`svgo` → `css-select` en `html-webpack-plugin` → `pretty-error` → `renderkid` → `css-select`). Die code draait alleen tijdens `yarn build`/`yarn start` op de eigen SVG-, CSS- en HTML-bestanden van het project en zit niet in de bundle die bezoekers krijgen.
- **Hoe zou een aanvaller dit gebruiken (concept):** alleen door een kwaadaardig, extreem genest SVG- of HTML-bestand in het project of in een dependency te krijgen, zodat de build vastloopt of crasht. Geen risico voor bezoekers of voor de draaiende app.
- **Fix (aanbeveling):** de fix zit pas in `domutils` 4.1.0, een major-sprong ten opzichte van de 1.x/2.x die `css-select` hier verwacht. Een geforceerde `resolutions`-regel kan de build breken, dus niet toegepast. Neem dit mee in de geplande overstap van CRA/`react-scripts` naar Vite (zie bevinding 8).

### 15. [Info] `litellm 1.80.0` vastgepind maar niet gebruikt – AANBEVELING (run 23-12-2026)
- **Bestand:** `backend/requirements.txt` regel 57 (`litellm @ https://customer-assets.emergentagent.com/…/litellm-1.80.0-…whl`) en regel 22 (`emergentintegrations==0.2.1`).
- **Wat is het risico?** Deze wheel komt van een privé-bron en werd in eerdere runs door pip-audit overgeslagen. Versie 1.80.0 heeft 34 bekende adviezen, bijna allemaal over de LiteLLM-proxyserver. De backend van Campaigns importeert `litellm` en `emergentintegrations` nergens (gecontroleerd met grep), dus de pakketten worden alleen mee geïnstalleerd.
- **Hoe zou een aanvaller dit gebruiken (concept):** niet, zolang de code ze niet gebruikt. Wel vergroot elk ongebruikt pakket het aanvalsoppervlak van het image.
- **Fix (aanbeveling):** `litellm` en `emergentintegrations` uit `backend/requirements.txt` halen als ze echt niet nodig zijn (eerst testen op preview), of anders een recentere versie (≥ 1.96) gebruiken. Niet aangepast: dit verandert de installatie en vraagt een test van de volledige app.

### 16. [Laag] Aanmelden met wachtwoord verraadt bij beheerders of het wachtwoord juist is – AANBEVELING (run 28-12-2026)
- **Bestand:** `backend/server.py` regel 242–259 (`login`) en regel 300 (`mfa_verify`), met `backend/noxdock.py` (`refuse_password`).
- **Wat is het risico?** Sinds commit `885f40a` weigert Campaigns de wachtwoord-login van een platformbeheerder (`role == "admin"`) of een aan Noxdock gekoppeld account, zodra de eerste beheerder via Noxdock binnenkwam. Die weigering (403 "sign in through Noxdock") komt pas ná een juist wachtwoord en vóór 2FA. Een fout wachtwoord geeft 401. Het verschil bevestigt dus een juist wachtwoord zonder 2FA, en bij een niet-gekoppeld account ook dat het om een beheerder gaat. Een sessie krijgt de aanvaller niet (`session_allowed` weigert elke niet-Noxdock-sessie van staff). De rate limit (5 fouten per account, 20 per IP per 15 minuten) beperkt het verder; een juist wachtwoord reset de teller van het account wel (`clear_hits`).
- **Hoe zou een aanvaller dit gebruiken (concept):** Gelekte wachtwoorden uitproberen op het adres van een beheerder; een 403 bevestigt het juiste, dat daarna op andere diensten geprobeerd wordt.
- **Fix (aanbeveling, niet toegepast omdat het de melding voor je collega's verandert):** Voor staff-accounts hetzelfde antwoord geven als bij een fout wachtwoord, of de check vóór de wachtwoordcontrole doen met een algemene melding die ook bij een fout wachtwoord komt. De wachtwoorden van beheerders die enkel nog via Noxdock binnenkomen, kun je op een lange willekeurige waarde zetten.

### 17. [Info] Nieuw advies voor webpack-dev-middleware in de dev-server (react-scripts) – AANBEVELING (run 29-12-2026)
- **Bestand:** `frontend/package.json` (`react-scripts 5.0.1` → `webpack-dev-server 4` → `webpack-dev-middleware 5.3.4`); vastgesteld met de versie die `react-scripts 5.0.1` vastlegt (een volledige `npm audit` lukte niet: de privé-pakketbron van Emergent is vanuit de testomgeving niet bereikbaar).
- **Wat is het risico?** GHSA-g84c-rxfj-3j2c (hoog volgens de advisory): path traversal in webpack-dev-middleware vóór 7.4.6 als `publicPath` niet op een `/` eindigt. Dit pakket draait alleen tijdens `yarn start` (de lokale dev-server) en zit niet in de productiebuild die bezoekers krijgen. CRA zet `publicPath` standaard op `/`, dus de kwetsbare situatie doet zich hier normaal niet voor.
- **Hoe zou een aanvaller dit gebruiken (concept):** iemand die de dev-server van een ontwikkelaar kan bereiken (bv. op hetzelfde netwerk) vraagt met een gemanipuleerd pad bestanden buiten de buildmap op. Niet van toepassing op productie.
- **Fix (aanbeveling):** de fix zit pas in de 7.x-reeks, die niet samengaat met `webpack-dev-server 4` uit `react-scripts`. Een geforceerde `resolutions`-regel breekt de dev-server, dus niet toegepast. Meenemen in de overstap van CRA naar Vite; tot dan de dev-server niet op een publiek of gedeeld netwerk draaien.

### 18. [Info] Vijf nieuwe adviezen voor html-minifier-terser in de build-keten (react-scripts), nog zonder fix – AANBEVELING (run 30-12-2026)
- **Bestand:** `frontend/package.json` (`react-scripts 5.0.1` → `html-webpack-plugin 5` → `html-minifier-terser 6.1.0`); vastgesteld met `npm audit` op een tijdelijk gegenereerde lockfile (de repo heeft er geen). Wordt alleen tijdens `yarn build` toegepast op `frontend/public/index.html`.
- **Wat is het risico?** Op 30-12-2026 gepubliceerd voor alle versies t/m 8.0.0, nog zonder gepatchte versie: GHSA-8hjf-fpv2-qp3w / CVE-2026-162110 (hoog volgens de advisory: trage reguliere expressies, een klein gemaakt HTML-document blokkeert de minifier seconden tot minuten) en vier adviezen (middel) waarbij onschuldig ogende invoer na het minifyen HTML wordt die scripts uitvoert: GHSA-rhj3-8v7v-9x9v (`noscript`/`noframes`/`noembed`), GHSA-8qm5-hj8f-2jcg (misvormde markup), GHSA-64vc-xmc6-68xc (`minifyURLs` maakt van een same-origin-URL een `javascript:`-link) en GHSA-w94h-pxwq-2r67 (`processScripts`). CRA minifiet enkel het eigen `public/index.html` (met o.a. `minifyCSS`, `minifyJS` en `minifyURLs` aan). Dat is vaste, zelfgeschreven HTML uit de repo, zonder invoer van bezoekers of derden. De minifier draait niet in productie en zit niet in de bundel.
- **Hoe zou een aanvaller dit gebruiken (concept):** alleen wie `public/index.html` zelf kan aanpassen (en dus al schrijfrechten op de repo heeft) kan HTML aanleveren die na het minifyen anders uitvalt dan bedoeld, of de build laten vastlopen. Voor bezoekers van de site is er vandaag geen aanvalspad.
- **Fix (aanbeveling):** er bestaat nog geen versie met een fix, dus een `resolutions`-regel helpt niet; niets aangepast. Meenemen in de overstap van CRA naar Vite (Vite gebruikt html-minifier-terser standaard niet), of zodra er een gepatchte release is die versie via `resolutions` vastzetten. Tot dan in `public/index.html` geen ge-escapete `</script>`- of `</noscript>`-varianten en geen `javascript:`-achtige URL's toevoegen.

### 19. [Info] Drie extra adviezen voor html-minifier-terser, aanvulling op bevinding 18 – AANBEVELING (run 31-12-2026)
- **Bestand:** `frontend/package.json` (`react-scripts 5.0.1` → `html-webpack-plugin 5` → `html-minifier-terser 6.1.0`)
- **Wat is het risico?** Naast de vijf adviezen uit bevinding 18 staan er nu nog drie open voor alle versies t/m 8.0.0, alle drie zonder gepatchte versie: GHSA-fqqw-8w82-9whr (hoog volgens de advisory: template-injectie via ge-escapete template-delimiters), GHSA-xj2w-hgmw-33h3 (middel: XSS via CSS- en JavaScript-escapes in attributen) en GHSA-xwg2-h89f-j6f4 (middel: de standaard `ignoreCustomFragments` kunnen tekst binnen scripts verkeerd behandelen). Ze zijn kort na de vijf eerste gepubliceerd en stonden nog niet in het rapport van de vorige run. Net als bij bevinding 18 minifiet de build alleen het eigen `public/index.html`, zonder invoer van bezoekers of derden. De minifier draait niet in productie.
- **Hoe zou een aanvaller dit gebruiken (concept):** alleen wie `public/index.html` zelf kan aanpassen (en dus al schrijfrechten op de repo heeft). Voor bezoekers is er geen aanvalspad.
- **Fix (aanbeveling):** zelfde als bevinding 18: niets aan te passen zolang er geen gepatchte release is; meenemen in de overstap van CRA naar Vite.

### 20. [Laag] `resolutions` pinden kwetsbare versies van `fast-uri` en `qs` vast – OPGELOST (run 02-01-2027)
- **Bestand:** `frontend/package.json` regel 105 (`"fast-uri": "3.1.8"`) en regel 107 (`"qs": "6.16.0"`) in het `resolutions`-blok.
- **Wat is het risico?** Het `resolutions`-blok dwingt voor de hele dependency-boom precies deze versies af, ook als een subpakket een veiligere versie zou toelaten. Voor `fast-uri` 3.1.8 bestaan vier adviezen (GHSA-w74x-v6f9-j3xg en GHSA-wjr9-j795-jxcr middel, GHSA-xhq7-xmqj-769h en GHSA-333x-w4r6-6crp laag: URI-schema- en host-verwarring bij het parsen), opgelost in 3.1.9. Voor `qs` 6.16.0 is er GHSA-6pq8-jhm2-2vcw (middel: een onopgevangen fout in `qs.stringify` met `arrayFormat: 'comma'`), opgelost in 6.16.1. Beide pakketten komen alleen binnen via de build-tooling van `react-scripts` (`webpack` → `schema-utils` → `ajv` → `fast-uri`, en `webpack-dev-server` → `express` → `qs`) en zitten niet in de bundle die bezoekers krijgen. Dezelfde pins zijn op 27-12-2026 al opgelost in YNNCK_Release; deze repo had ze nog.
- **Hoe zou een aanvaller dit gebruiken (concept):** alleen tijdens het bouwen of in de lokale devserver, bv. via een gemanipuleerde URL in een schema of een verzoek aan de devserver. Geen risico voor bezoekers van de site.
- **Fix:** de pins opgehoogd naar `fast-uri` 3.1.9 en `qs` 6.16.1 (patch-updates). Getest in een tijdelijke kopie zonder de privé-pakketten van Emergent (die bron is vanuit de testomgeving niet bereikbaar): `yarn install` OK, geïnstalleerde versies 3.1.9 en 6.16.1, `yarn build` OK.

## Build- en testresultaten (na de fix)

**Run 28-12-2026 18:38:** geen code gewijzigd door deze run, dus geen nieuwe build. Er draait geen CI op deze repository.
- **Run 21-12-2026:** `yarn install` en `yarn build` geslaagd in een kopie zonder de Emergent-devpakketten. De backend is niet gewijzigd. `pip-audit`: geen bekende kwetsbaarheden. `yarn audit` (dependencies) geeft nog 49 meldingen, vooral uit `react-scripts` (bevinding 8) en `zod`.
- **Backend security-tests** (`backend/tests/security`, in-memory MongoDB, Python 3.13 venv): baseline op `main` 122 geslaagd, 1 overgeslagen; na de fixes **124 geslaagd, 1 overgeslagen** (2 nieuwe tests). De oude end-to-end tests in `backend/tests/test_*.py` vereisen een draaiende server (`CAMPAIGNS_LIVE_TESTS=1`) en zijn niet uitgevoerd; ze zijn wel gecompileerd (`py_compile` OK).
- **Frontend build**: in een kopie zonder de Emergent-devDependencies (niet bereikbaar vanuit de testomgeving), met de nieuwe versies: `yarn install` OK, `yarn build` **geslaagd**. Met `CI=true` faalt de build op een bestaande lint-waarschuwing (`react-hooks/exhaustive-deps` in `src/context/AuthContext.js` regel 57) die los staat van deze wijzigingen.
- **pip-audit** (`backend/requirements.txt`, zonder de twee Emergent-pakketten van een privé-URL): geen bekende kwetsbaarheden.
- **semgrep**: 77 meldingen (o.a. `html-in-template-string` in de e-mailbouwer, `javascript-confirm`), na controle geen echte problemen: de e-mail-HTML wordt in een `sandbox=""` iframe of via DOMPurify (`safeHtml`) getoond.

## Wat nog bij jou ligt
1. **ROTEREN (Kritiek):** wachtwoord van `yannick.gijbels@koodh.com` wijzigen op alle Koodh-platformen waar `KYLo…monx` of `Kood…026!` gebruikt werd (ook Clara/Release), en **2FA resetten** in Campaigns zodat TOTP-sleutel `VLGJ…VB5Q` ongeldig wordt.
2. **Controleren (Hoog):** bestaan `admin@claracampaigns.com` en `onboard_test@clara.nl` in de productie-database? Zo ja verwijderen of wachtwoord + 2FA resetten.
3. **Optioneel:** API-sleutel `clr_…1p2M` van het inschrijfformulier vernieuwen en de embed-code bijwerken.
4. **Geschiedenis herschrijven** (na rotatie), bv. met `git filter-repo`, voor: `backend/tests/*.py`, `backend/server.py` (seed-standaardwaarde), `memory/PRD.md`, `test_reports/iteration_*.json`. Dit is pas zinvol na de rotatie: forks en caches kunnen de oude waarden al hebben.
5. **Testomgeving:** om de oude live-tests te draaien voortaan `CAMPAIGNS_TEST_ADMIN_PASSWORD`, `CAMPAIGNS_TEST_ADMIN_TOTP`, `CAMPAIGNS_TEST_TOTP_SECRET`, enz. als omgevingsvariabelen zetten.
6. **Aanbevelingen:** SMTP-optie "none" met login blokkeren (6), eenmalige SSO-token in Noxdock (7), migratie weg van react-scripts (8), `CAMPAIGNS_JWT_SECRET`/`TOKEN_ENCRYPTION_KEY` controleren in productie (10).
7. Aanbeveling: nieuwe `domutils`-adviezen (bevinding 14) meenemen in de overstap naar Vite.
8. Aanbeveling: ongebruikte `litellm`/`emergentintegrations` uit de requirements halen of upgraden (bevinding 15).
- Aanbeveling (run 29-12-2026): het nieuwe webpack-dev-middleware-advies (GHSA-g84c-rxfj-3j2c) meenemen in de overstap van CRA/`react-scripts` naar Vite.
- Aanbeveling (run 30-12-2026): de nieuwe html-minifier-terser-adviezen (bevinding 18, nog zonder fix) meenemen in de overstap van CRA/`react-scripts` naar Vite.
- Aanbeveling (run 31-12-2026): de drie extra html-minifier-terser-adviezen (bevinding 19, nog zonder fix) meenemen in de overstap van CRA/`react-scripts` naar Vite.

---
⚠️ Niet mergen of deployen zonder akkoord van Yannick.
