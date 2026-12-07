# Rodinné finance 1.8.5 · postup nasazení

Tento postup začíná izolovanou zkouškou. Produkční kroky proveďte v samostatném nasazovacím okně po ověření na telefonech. Větev `vault-integration` spouští pouze ověřovací CI.

## 1. Ověření a sestavení

Použijte Node.js 24 a konkrétní zkontrolovaný commit větve `vault-integration`.

```sh
npm ci --ignore-scripts
npm --prefix api-build ci --ignore-scripts
npm audit --audit-level=moderate
npm --prefix api-build audit --audit-level=moderate
npm run build
npm --prefix api-build run build
node api-build/vault-test.mjs
node api-build/vault-state-test.mjs
npm test
npx --no-install playwright install --with-deps chromium
npx --no-install playwright test
```

Statické sestavení bez `RF_API_ORIGIN` má místní režim. Sestavení se synchronizací vytvoříte příkazem `RF_API_ORIGIN=https://TESTOVACI-API.example npm run build`. Vždy použijte samotný HTTPS origin. Vygenerované `dist/` obsahuje vlastní PDF/OCR knihovny, bezpečnostní hlavičky a seznam souborů pro offline provoz.

## 2. Izolované prostředí Cloudflare

1. Připravte dva testovací Workery pro aplikaci a API, soukromý testovací R2 bucket a samostatnou D1 databázi. Zkontrolujte identifikátory databáze, bucketu i vlastních domén před každým vzdáleným příkazem.
2. Vycházejte z aktuálního základního schématu D1 aplikace. Repo obsahuje přírůstkové SQL pro passkeys a rezervace. Základní schéma získáte ze schváleného souboru správy databáze nebo exportem pouze schématu pomocí `wrangler d1 export NAZEV --remote --no-data --output=schema.sql`. Do testu vložte pouze syntetická data. Export si zkontrolujte před importem do prázdné testovací databáze.
3. Proveďte oba přírůstky. Skripty používají `IF NOT EXISTS`.

   ```sh
   wrangler d1 execute TESTOVACI_DB --remote --file=api-build/passkeys-schema.sql
   wrangler d1 execute TESTOVACI_DB --remote --file=api-build/storage-quota-schema.sql
   ```

4. Pro API použijte testovací konfigurační soubor Wrangleru uložený vedle `wrangler.jsonc`. Nastavte název testovacího Workeru, stejnou hodnotu `compatibility_date` jako u používané konfigurace, `main` na `./api-build/dist/worker.js`, D1 binding `DB`, R2 binding `RECEIPTS` a proměnnou `APP_ORIGIN` na přesný HTTPS origin testovací aplikace. Passkeys jsou vázané na hostitele tohoto originu. V testu nastavte vlastní tajný `AUTH_SECRET`. Pro prvotní vytvoření testovací domácnosti nastavte samostatný `SETUP_SECRET` a po zřízení jej odeberte. `RECOVERY_SECRET` ponechte vypnutý, pokud jej konkrétně nepotřebujete. Tajemství zadávejte přes `wrangler secret put` nebo v administraci Cloudflare.
5. API nasazujte explicitním příkazem s testovací konfigurací `wrangler deploy --config wrangler.api.test.jsonc`. Pro statický testovací Worker zkopírujte nastavení `assets.directory` z `wrangler.jsonc` do samostatné konfigurace s testovacím názvem. Po sestavení s testovacím `RF_API_ORIGIN` použijte `wrangler deploy --config wrangler.app.test.jsonc`.
6. Zkontrolujte `GET /` na testovacím API (verze 1.8.5), odpověď na CORS z adresy PWA, existenci tabulek a zápis/čtení testovacího originálu v R2. Na statické aplikaci ověřte hlavičky CSP a že se service worker aktivoval. Na případnou nejasnou rezervaci použijte [postup obnovy rezervace](../api-build/storage-recovery.md).

## 3. Praktická zkouška

- **Android + Lidl Plus.** Nainstalujte testovací PWA z Chromia. V Lidl Plus otevřete účtenku a sdílejte soubor PDF do Rodinných financí. Ověřte otevření zamčené PWA, kontrolu položek, uložení a následné zobrazení originálu. Při nabídce samotného odkazu uložte PDF do telefonu a vyberte jej ručně. Na iPhonu otestujte stejný ruční postup z aplikace Soubory.
- **Biometrie.** Na každém telefonu vyzkoušejte nastavení po zadání hesla trezoru, zamčení, odemčení ověřením zařízení, zrušení dialogu a návrat k heslu, deaktivaci a opětovné nastavení. Podpora závisí na WebAuthn PRF. Ověření zařízení může použít otisk, obličej nebo PIN podle platformy.
- **Dvě zařízení.** Použijte stejnou testovací domácnost a místní hesla podle zařízení. Zapněte jednotlivé synchronizace. Vytvořte výdaj, seznam a účtenku na A, ověřte je na B včetně originálu. Zopakujte v opačném směru. Na jednom zařízení vytvořte výdaj offline a po připojení ověřte přenos. Upravte stejný výdaj souběžně a ověřte zachování konfliktu a ruční volbu. Pro první aktivaci synchronizace výdajů musí být seznam místních výdajů prázdný, případně je již aktivovaná synchronizace přenesena migrací.
- **Legacy a obnova.** Na testovacím originu nasimulujte přechod z předchozího buildu s výdajem a místní účtenkou. Zavřete staré karty, po aktualizaci založte trezor a ověřte výdaj, přílohu a opětovné přihlášení. Exportujte `.rfbackup`, obnovte jej v novém profilu na obrazovce založení trezoru s původním heslem a ověřte počty i otevření účtenky. Při souběhu existujícího trezoru a starých dat bez značky migrace je třeba prověřit obě sady samostatně.
- **Offline.** Po dokončení instalace cache odpojte zařízení od sítě. Otevřete aplikaci, uložte výdaj, znovu ji otevřete, načtěte místní originál a vyzkoušejte rozpoznání obrázku. Bankovní výpis se sdílenou historií vyžaduje připojení kvůli kontrole duplicit.

Místní záloha obsahuje dostupné soubory v zařízení, místní finanční data a stav synchronizace. Export je omezený na 128 MiB a vyžaduje původní heslo k obnově. Po obnově se znovu přihlaste původní domácností a biometriku nastavte na daném zařízení. Soubory jen v cloudu pokrývá oddělená záloha R2.

## 4. Produkční okno

1. Zaznamenejte současné aktivní verze obou Workerů. Připravte a ověřte existující produkční konfigurace, jména, originy a bindingy. Zachovejte současné `AUTH_SECRET` a doménu PWA, aby existující cloudové účty a přístupové klíče používaly stejné nastavení. Při přechodu na trezor budou uživatelé znovu zadávat přihlašovací údaje k domácnosti.
2. Naplánujte krátké okno bez cloudových zápisů. Uložte D1 Time Travel bookmark příkazem `wrangler d1 time-travel info PRODUKCNI_DB` a vytvořte SQL export včetně dat příkazem `wrangler d1 export PRODUKCNI_DB --remote --output=finance-before-185.sql`. Ze soukromého R2 zkopírujte všechny objekty do nezávislého, šifrovaného a přístupově omezeného úložiště například přes nakonfigurované S3 připojení `rclone copy`. Uložte inventář klíčů, počty, velikosti a ověřte bajty proti kontrolním součtům pomocí `rclone check --download`. SQL a R2 kopii označte společným timestampem. Ověřte zkušební obnovu do oddělené DB a bucketu. Před aktualizací požádejte uživatele o ověřenou kopii místních dat nebo o dokončení jejich synchronizace.
3. Aplikujte ověřené přírůstkové SQL na správné produkční D1. Nahrajte a aktivujte nejprve sestavení API z kroku 1 s explicitní produkční API konfigurací. Ověřte API, stávající přihlášení a kompatibilitu současné aplikace.
4. Sestavte statickou aplikaci stejným commitem s původním produkčním API originem v `RF_API_ORIGIN`. Proveďte `wrangler deploy --config wrangler.jsonc` z kořene repozitáře až po kontrole, že konfigurace patří výhradně Rodinným financím. Při aktualizaci uživatel zavře všechny staré karty a znovu PWA otevře, aby se aktivovala soudržná nová cache.
5. Proveďte praktickou zkoušku s testovacími záznamy, zkontrolujte chybovost, konflikty, funkci R2 a aktuální D1 rezervace, potom ukončete okno údržby.

## 5. Návrat a obnova

- Poruchu pouze v API či statickém Workeru řešte přepnutím na ověřenou verzi v Cloudflare Deployments. Aditivní tabulky ponechte, pokud jsou kompatibilní. Když už proběhla migrace místního trezoru, verze před trezorem jeho data neotevře. Pro klienta použijte kompatibilní opravné sestavení trezoru. Uživatelé mají zachovat úložiště aplikace a případnou šifrovanou zálohu.
- Jestliže došlo k poškození uložených dat, přerušte zápisy, pořiďte kopii aktuálního poškozeného stavu pro analýzu a ověřte společný bod obnovy. Pro D1 použijte `wrangler d1 time-travel restore PRODUKCNI_DB --bookmark=BOOKMARK`. R2 obnovte ze související kopie nejdřív do nového bucketu, ověřte vazby na `receipts.storage_key` a kontrolní součty `file_hash`, pak přepněte binding. Po obnově ověřte přístup a synchronizaci před povolením zápisů. Rollback Workeru data v D1 nebo R2 nevrátí.
- Synchronizovaná data v této verzi chrání HTTPS, domácnost a cloudové úložiště. Šifrovaný místní trezor používá AES-GCM, jeho klíč je zabalený klíčem odvozeným pomocí PBKDF2-SHA-256 (600 000 iterací) a volitelně klíčem z WebAuthn PRF. Cloudová synchronizace v současném protokolu neposkytuje koncové šifrování.

[Hlavičky statických Workers](https://developers.cloudflare.com/workers/static-assets/headers/) · [D1 Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/) · [Verze a nasazení Workers](https://developers.cloudflare.com/workers/versions-and-deployments/) · [Web Share Target](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Manifest/Reference/share_target)

### Produkční sestavení z GitHubu

Cloudflare Builds používá větev `vault-integration` pro oba Workery. `rodinne-finance-api` sestavuje z adresáře `api-build` s konfigurací `api-build/wrangler.jsonc`. `rodinne-finance` sestavuje z kořene s proměnnou `RF_API_ORIGIN` nastavenou na produkční origin API. Vydání ověřte přes `GET /` na produkčním API a otevřením webové aplikace v novém profilu.
