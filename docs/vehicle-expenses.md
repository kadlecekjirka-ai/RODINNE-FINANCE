# Rozšíření Automobily

Hlavní kategorie Automobily, podkategorie a výchozí typy:

- Pohonné hmoty — Pravidelné variabilní
- Nabíjení elektromobilu — Pravidelné variabilní
- Povinné ručení — Pravidelné fixní
- Havarijní pojištění — Pravidelné fixní
- Servis a údržba — Nepravidelné plánované
- Pneumatiky — Nepravidelné plánované
- Dálniční známka — Pravidelné fixní
- STK a emise — Nepravidelné plánované
- Neočekávané opravy — Mimořádné
- Nákup automobilu — Majetkové investice

Volitelné vozidlo: Ford Transit Custom, Volkswagen ID.3, Ostatní, Bez přiřazení. Fabii nezahrnovat.

Implementace musí zachovat existující výdaje, zahrnout nová pole do synchronizace, záloh, importu a editace, umožnit agregaci podle hlavní kategorie, podkategorie a vozidla. Nepřiřazené historické výdaje ponechat bez přiřazení. Měsíční a roční porovnání, bez dvojího započítání.

## Použití

- Ve **Výdajích** vyberte kategorii **Automobily**. Zobrazí se podkategorie a volitelné vozidlo. Podkategorie nastaví výchozí typ, který lze ručně upravit.
- **Filtry výdajů** umožňují vybrat rok, měsíc, kategorii, podkategorii a vozidlo. Filtr „Bez přiřazení“ vybírá výdaje za automobily bez vozidla.
- **Přehled → Náklady na automobily** porovnává provoz, nákup vozidel a jejich součet pro vybraný měsíc a rok. Součty se počítají jen ze zaúčtovaných výdajů. Starší výdaje bez vozidla mají vlastní řádek.
- Bankovní import navrhne automobilovou podkategorii při rozpoznání popisu. Podkategorii i vozidlo lze zvolit v náhledu. Položkám účtenky lze přiřadit podkategorii a vozidlo samostatně. Při spárování se přiřazení z již existujícího automobilového výdaje použije u položek bez vlastního přiřazení.
- Šifrovaná záloha zachová obě pole. CSV export přidává sloupce podkategorie a vozidla, import nadále přijímá i původní čtyři sloupce.

## Nasazení

Změna je na vývojové větvi `vehicle-expenses`. Vzdálená databáze používá stávající pole JSON a nepotřebuje migraci. Při budoucím nasazení aktualizujte nejdřív API a potom web, aby API mohlo přijmout volitelná pole. Produkční nasazení je odložené.
