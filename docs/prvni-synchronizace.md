# První synchronizace domácnosti

Spusťte ji nejprve na telefonu s existujícími výdaji. Po přihlášení otevřete **Nastavení → Účet, synchronizace a úložiště → První synchronizace domácnosti**. Před zápisem se zobrazí stav cloudu a očekávaný počet a částka po spojení. Až aplikace zobrazí ověřený výsledek, zopakujte stejný postup na druhém telefonu přihlášeném do stejné domácnosti. Pro místní kopie souborů v druhém telefonu použijte **Stáhnout účtenky do telefonu**. Jednotlivé doklady lze otevřít i přímo z historie účtenek.

Přenos používá stávající identifikátory. Už přenesené identické záznamy při opakování přeskočí. Pokud stejný doklad nebo bankovní transakce existuje pod dvěma identifikátory, případně místní a cloudová verze téhož záznamu nesouhlasí, přenos se zastaví a zobrazí důvod. Rozdílné hodnoty stejného rozpočtu nebo seznamové položky se nepřepisují. Kategorie se spojí. Čistý telefon s výchozí sadou kategorií převezme nastavení domácnosti. Synchronizují se kategorie, rozpočty, plánované platby, nákupní seznam a historie zpracovaných bankovních transakcí. Heslo trezoru, otisk a místní nastavení úložiště patří konkrétnímu zařízení.

Po přerušení ponechte aplikaci i její data na telefonu a spusťte **První synchronizace domácnosti** znovu. Místní stav a výchozí body všech tří synchronizací se uloží společně až po kontrole cloudu. Některé již přijaté změny mohou mezitím být v cloudu vidět. První hromadný přenos proto dokončete na zdrojovém telefonu před spuštěním na ostatních zařízeních.

## Příprava nasazení

Oprava je pouze na vývojové větvi `fix/initial-household-sync`. Používá rozhraní stávajícího API 1.8.5 a nevyžaduje změnu databáze. Pro vyzkoušení v izolaci použijte testovací API a syntetické výdaje. Ověřte zdrojový trezor, přerušení během uploadu, opakování a stažení do druhého trezoru. Při nasazení použijte stávající origin aplikace, aby nainstalovaný klient otevřel dosavadní trezor. Nasazení vyžaduje pouze sestavení webu s existujícím `RF_API_ORIGIN`; aktuální produkční API se kvůli této opravě nemění. U již nainstalované aplikace stačí po aktualizaci zavřít její otevřené karty a znovu ji otevřít.
