# Review checklist (lessons from Astra's reviews)

Check each before sending a milestone. Each line has a test or a live check.

- Sheet additions go inside an existing column (sidebar or body), never as a new flex child of the sheet form. Live: stand sheet has 2 form children.
- Header buttons say what they do ("Open Lena"), not an icon alone.
- Linking: refuse a relink that would leave an unowned partner half-linked; shared HP needs a two-way link (test/stand-pairs-math).
- Stand owners match the user's owners; the GM is asked to fix gaps (stand-pairs.js).
- Rune slugs from PF2e are camelCase (greaterFlaming); spare armor is never the source; holy/unholy double against the opposed trait (test/stand-runes-math).
- Spend buttons read the cost stored at build (flags.pointCost); one spend per card (test/cost-math).
- Conditions on cards: applied only on the degrees the text gives; removed/prevented/required conditions are shown, never applied; durations from the text; immune creatures skipped (test/automation-math "conditions are sorted…").
- Dialog checkboxes are read as booleans (formValues). FormData gives unticked boxes as the string "false".
- Ally checks trust a set alliance or a player owner, else disposition (PF2e calls unowned actors "opposition").
- A new item never reuses an existing slug: every 0.6.0 id keeps pack, type and slug (test/packs, fixtures/ids-0.6.0.json).
- Type limits that change with level take the level (Colony Power C from 11th; test/stand-math).
- No card shows two buttons for the same roll.
