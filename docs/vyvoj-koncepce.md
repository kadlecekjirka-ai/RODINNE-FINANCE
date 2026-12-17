# Rodinné finance · schválená koncepce

Výchozí produkční větev je `vault-integration` (2.1.0). Cílem je rychle zjistit, co stojí provoz domácnosti, kde lze ušetřit a jak se mění ceny nakupovaných potravin. Nové ovládání patří do stávajících záložek.

| Etapa | Rozsah a stav |
| --- | --- |
| 1 · Charaktery a spoření | Šest charakterů včetně Spoření. Historický charakter Majetkové investice se převádí na Nepravidelné plánované; ostatní údaje výdaje se zachovají. Pravidelné spoření se určuje vazbou na plán pravidelných plateb či kategorií Spoření u plánu. Jednorázové investice jsou v historii a souhrnu spoření. Interní převody nemění žádný ze součtů. Potvrzený charakter a dosavadní pravidla kategorií a převodů se znovu použijí při importu. |
| 2 · Nezbytnost | Ve vývojové větvi přibyly volitelné Nezbytné, Volitelné a Nerozlišené, výchozí hodnoty podle kategorií a podkategorií automobilů a rozklikávací přehled bez spoření. Hodnota na transakci se synchronizuje, výchozí nastavení zůstává v místním trezoru. Zbývají integrační testy. |
| 3 · Nákladovost | Zachovat existující výpočet podle intervalů, změn a období platnosti. Měsíční potřeba peněz je součet měsíční nákladovosti domácnosti a rozpočítaného pravidelného spoření. Ověřit napříč grafy, souhrny a filtry. |
| 4 · Pravidelné platby | Zachovat existující návrhy z výpisů, potvrzení párování, změny částek, kalendář a evidenci rezerv v Plánování. Ověřit nové zacházení se spořením. |
| 5 · Potraviny | Zachovat inventář verzí 2.1, potvrzené účtenky jako zdroj, automatické a ruční sjednocení názvů, slevy a synchronizaci pravidel. Doplnit skupiny potravin. |
| 6 · Statistiky potravin | Navázat na historii cen z verze 2.1. Doplnit filtr období, skupiny, množství, četnost a největší výdaje. Porovnávat stejné jednotky a zachovat napojení na účtenky bez nových bankovních výdajů. |

Převody mezi vlastními účty zůstávají interní včetně přesunu přebytků na spořicí účet a jejich návratu. Nákup automobilu je nepravidelný plánovaný výdaj. Domácí zásoby, expirace, předpovědi nákupů a evidence zůstatků jsou odloženy. Zachovat existující záznamy, přílohy a šifrovaný trezor. Ověřovat migraci, offline režim, zálohování, kompatibilitu starších klientů a součty.
