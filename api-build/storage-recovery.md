# Obnova rezervace nahrávání

Rezervace se automaticky nemaže podle stáří. Při nejasném výsledku zápisu zůstává blokována.

1. Zastavte příjem uploadů na API a ověřte, že všechny probíhající požadavky skončily.
2. V D1 vyhledejte rezervace: `SELECT household_id,id,bytes,created_at FROM receipt_upload_reservations;`
3. Zkontrolujte skutečné objekty R2 dané domácnosti a jejich SHA-256 proti aktivním záznamům receipts. Chybějící nebo nesprávný storage_key opravte pouze po ověření obsahu. Neodstraňujte originály bez zálohy.
4. Po ověření ukončení všech zápisů odstraňte pouze konkrétní rezervaci parametrizovaným příkazem `DELETE FROM receipt_upload_reservations WHERE household_id=? AND id=?;`.
5. Obnovte API a ověřte synchronizaci a kapacitu.

Nejde o automatickou obnovu. Pokud nelze ověřit ukončení původního zápisu, rezervaci ponechte.
