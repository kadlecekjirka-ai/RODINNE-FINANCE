# Kontrola zabezpečení verze 1.8.5

| Oblast | Kontrola a změna |
|---|---|
| Místní trezor | Kontrolovány náhodné IV, autentizace AES-GCM a vazba šifrovaného obsahu na identifikátor záznamu. Integrační test ověřuje chybné heslo, poškozený záznam, odemknutí po restartu a obnovu. Metadata účtenky a originál se při uložení potvrzují v jedné transakci. |
| Ověření zařízení | Klíč PRF musí odpovídat registrovanému credential ID. Test pokrývá odmítnutí jiného prostředku, zrušení dialogu, návrat k heslu a deaktivaci. Praktický test vyžaduje telefon. |
| Sdílení souborů | Kontroluje se délka streamu, počet souborů a hlavička formátu. Dočasné úložiště obsahuje šifrovaný soubor. Jednorázový klíč se přenese ve fragmentu URL, stránka jej odstraní z adresy a použije po otevření trezoru. |
| API a synchronizace | Ověřeno oddělení domácností, zneplatnění relace, zamítnutí cizího originu, omezení velikosti požadavků, verzování a ověření SHA-256 originálu. Hodnoty částek se kontrolují před uložením a formátují jako čísla při zobrazení. |
| Závislosti | npm používá uzamčené verze a integritní součty. PDF a OCR se načítají ze stejného originu bez CDN. CI používá referenci na konkrétní commity akcí, zakazuje instalační skripty balíčků a kontroluje oba seznamy závislostí pomocí npm audit. |
| Obnova | Záloha místního trezoru má autentizovaný seznam záznamů, zahrnuje dostupné originály a vynechává relace a biometrická data. Postup obnovy používá prázdný profil. Vzdálená data mají samostatný postup zálohy D1 a R2. |

Místní šifrování chrání zavřený trezor. Odemčená stránka se spoléhá na integritu doručeného kódu a prohlížeče. Statická CSP omezuje síť a načítání skriptů na očekávané originy a ponechává inline JavaScript kvůli existujícím ovládacím prvkům. Cloudová synchronizace v současném protokolu používá TLS a oprávnění domácnosti. Koncové šifrování cloudových dat by vyžadovalo změnu protokolu a sdílení klíčů mezi zařízeními.

[Postup ověření a nasazení](nasazeni-1.8.5.md)
