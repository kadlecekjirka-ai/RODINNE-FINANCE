# Rodinné finance 2.0 až 2.3

## Výchozí stav a technický návrh

Produkční web používá verzi 1.8.5. Plánování již obsahuje jednoduché plánované platby v `db.plans`, nákupy používají `db.shopping` a účtenky mají potvrzené položky. Stávající synchronizace seznamů používá verze a odmítá souběžné přepsání. Šifrovaná záloha obsahuje snímek místní databáze.

- **2.0.** Nová kolekce pravidelných plateb má stabilní ID, interval s jednotkou, první splatnost a chronologické změny účinné od konkrétního dne. Vazby evidují ID skutečných výdajů a splátku, kterou kryjí. Jedna transakce smí patřit jedné platbě. Stávající plány a výdaje se nemění. Převod starého plánu na pravidelnou platbu musí být výslovný, protože starý plán obsahuje nejbližší splatnost, ale ne úplnou historii.
- Výpočty pracují s haléři a kalendářními dny. U měsíčního modelu se celá měsíční sazba určí z intervalu a změny během měsíce ji rozdělí podle počtu dní. Roční sazba z týdenních plateb používá 52 týdnů. Splatnosti používají kalendářní interval s omezením na poslední den krátkého měsíce. Skutečné výdaje nahrazují pouze potvrzené vazby. Rozpočítané řádky se generují při zobrazení. Budoucí část se označí jako odhad.
- **Synchronizace 2.0 a dalších verzí.** Použít stávající autentizaci domácnosti a kontrolu verzí. Nová data držet v samostatných verzovaných záznamech, aby starý klient nemohl nové údaje přepsat změnou původního seznamu. Zápis vazby musí být atomický s kontrolou jedinečnosti ID výdaje. Před nasazením ověřit párování, odstranění a obnovu, souběžné úpravy ze dvou zařízení, opakování po přerušení a načtení zálohy s novým i starším obsahem.
- **2.1.** Nákupy odvozovat z potvrzených účtenek podle ID účtenky a stabilního ID položky. Ruční pravidla sjednocení produktů evidovat samostatně. Ceny porovnávat v kompatibilních jednotkách, například kg s kg. 
- **2.2.** Doporučení odvozovat lokálně z historie potvrzených nákupů. Odložení, odmítnutí a vložení do sdíleného seznamu musí být opakovatelné bez duplicit.
- **2.3.** Zásoby evidovat po dávkách s místem, jednotkou, datem a zdrojem expirace. Změny zásob vést přes explicitní přírůstky a úbytky. Přidání téže položky účtenky používat jako idempotentní operaci.

## Stav

- Produkce 1.8.5. Verze 2.0 až 2.3 nejsou nasazené.
- První rozpracovaná část 2.0 obsahuje výpočty a samostatnou místní evidenci pravidelných plateb v Plánování.
- Synchronizace pravidelných plateb je implementovaná a otestovaná na API. Záznam má vlastní klíč oddělený od původních plánů. Nezávislé změny se sloučí podle ID, souběžné rozdílné úpravy stejného záznamu se zastaví a obě verze zůstanou dostupné v původním úložišti.
- Před uvolněním 2.0 zbývá ověřit synchronizaci na obou fyzických telefonech.
- 2.1 až 2.3 následují po ověření 2.0.

### Ověření první části 2.0

- Automatické testy ověřují roční, čtvrtletní, víceleté a týdenní sazby, změnu ceny během měsíce, pozastavení a kalendářní splatnosti na konci měsíce.
- Test v Chromium ověřuje vytvoření roční platby 6 000 Kč, rezervu 500 Kč, zachování platby po opětovném odemknutí trezoru a absenci nových výdajů i starších plánů.
- Prošla obnova šifrované zálohy s výdajem a novou pravidelnou platbou v druhém profilu Chromium. Test API ověřil přenos mezi dvěma účty ve stejné domácnosti, oddělení jiné domácnosti, ochranu před zastaralým zápisem a zákaz duplicitních vazeb. Test slučování ověřil opakování přerušeného přenosu a souběžné offline změny. Před uvolněním zbývá ověřit synchronizaci nových dat na dvou zařízeních a ovládání na fyzickém Androidu a iPhonu.

- Náhled bankovního importu nabízí přiřazení k evidované pravidelné platbě. Test v Chromium potvrdil ruční schválení vazby a volitelnou změnu částky od následující splátky.

- Přehled přepíná mezi skutečnými výdaji a měsíčními náklady. Spárované úhrady nahrazuje výpočet v haléřích, s označením budoucích odhadů. Projekce se promítá do součtu, grafů, měsíčního vývoje a statistik vozidel. Historie výdajů zůstává zdrojem skutečných transakcí.

- Plánování navrhuje platby ze série nejméně tří podobných bankovních transakcí. Test v Chromium ověřil, že se žádná platba nevytvoří před schválením, návrh lze upravit a schválením se propojí původní úhrady. Odmítnuté a trvale ignorované návrhy se ukládají v trezoru a synchronizují mezi zařízeními. Trvalé ignorování má při souběhu přednost a dočasné odmítnutí platí do poslední posouzené úhrady.

### Kontrola před produkčním vydáním 2.0

- Test API ověřil načtení dříve uloženého formátu, přenos mezi dvěma účty a zachování trvalého ignorování při souběhu i při zápisu ze staršího klienta.
- Test Chromium ověřil trvalé ignorování ve dvou samostatných profilech proti simulovanému serveru.
- Na obou fyzických telefonech s testovacím sestavením ověřit založení a přenos jedné pravidelné platby, opětovné stažení bez duplicit, ignorování téhož návrhu a synchronizaci po návratu z offline režimu. Před nasazením zálohovat trezor a zaznamenat původní verzi Cloudflare Workera a sestavení aplikace pro návrat. Nasadit nejprve kompatibilní API a následně statickou aplikaci.

### Kandidát 2.0.0-rc.1

Sestavte statickou aplikaci a API ze stejného commitu. Pro zkoušku použijte samostatný HTTPS origin PWA a testovací API s oddělenými D1 a R2 podle [postupu přípravy prostředí](nasazeni-1.8.5.md#2-izolované-prostředí-cloudflare). Sestavení PWA použije origin testovacího API z `RF_API_ORIGIN`. Endpoint API `GET /` vrátí `version: "2.0.0-rc.1"` a `recurringPayments: true`. Synchronizace 2.0 používá existující tabulku plánů se samostatným klíčem `recurring-v2`. Kvůli nové funkci není potřeba měnit schéma D1.

1. Na obou telefonech otevřete testovací PWA, vytvořte místní trezory a přihlaste dva různé testovací účty do stejné domácnosti. Zapněte sdílení výdajů.
2. Na telefonu A v Plánování uložte roční platbu 6 000 Kč. Na telefonu B otevřete Plánování a ověřte přesně jeden záznam a doporučenou rezervu 500 Kč. Otevření zopakujte po zamknutí a odemknutí.
3. Upravením částky offline na telefonu B ověřte přenos po připojení. Na obou telefonech zkontrolujte historii částky.
4. V testovací domácnosti potvrďte párování jedné bankovní transakce. V Přehledu porovnejte skutečnou částku s rozpočítanou a ověřte, že se úhrada nepřičetla podruhé. Na druhém telefonu zkontrolujte stejný výsledek po synchronizaci.
5. Dokončete kontrolu šifrované zálohy. Zaznamenejte výsledek zkoušky na obou telefonech před nasazením. Pro produkci použijte postup nasazení a návratu popsaný výše. Změnu verze i sestavení ověřte zvlášť pro PWA a API.
