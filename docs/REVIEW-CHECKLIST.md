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
- Round 2 (Astra M1):
  - One payment per card: the GM alone writes; the card's `spent`/`used` flags decide (payDecision); a double click pays once (live: 3 clicks, 1 point).
  - Every top-level registration comes after the object it touches: test/load.test.js imports every script with stub globals.
  - Relink is reciprocal both ways (pairsBothWays); an old partner is cleared only while it still points back.
  - An automatic stand out of sight keeps its own HP through rebuilds (outOfSightHp); the flag clears when the stand stops qualifying.
  - Recorded premade Strike adjustments come back after "Update stand" only for the same build and level; otherwise they are dropped and the GM is told. They are recorded without the runes the Stand Runes effect adds.
  - Strikes without a save: the GM picks Hit/Critical hit/Miss per target. A critical hit "instead" drops the hit entries. Body-part abilities ask for one part first.
  - Area abilities measure from the stand's own token; with none, the GM rules. Shared MAP counts every stand attack and the card shows the next tier.
  - The resolver lists the text's "On a …" lines so effects that aren't conditions are seen.
- Round 3 (Astra round 2):
  - Payments run one at a time on the GM; balance and card flags are read inside the queue (two cards can't share the last point). A failed receipt after the debit is a warning, never "nothing was taken" (test/pay.test.js).
  - Overwhelm needs a resolved stand (resolvedStand); a missing or unresolved link never measures or strikes from the character.
  - Strike-like resolver: a critical hit doubles that target's damage once; one roll for all targets (genericOutcome).
  - Body-part abilities list every part the level allows (Cube the Arms from 9th) and the Surge's eyes/ears/throat (two from 17th), with the Price shown first.
  - Reminders stay short; higher-level tiers go in "later" (an "At higher levels" disclosure). An ability with its own roll buttons has no second inline roll in its text.
  - The stand-ownership prompt waits after an ownership change and re-reads at the click.
- Round 4 (Astra round 3):
  - Two-part choices stay distinct: different defaults, a change moves the other picker, submit refuses duplicates (check all pairs; one picker below the level).
  - Incapacitation from the item's own cost line becomes an item trait and a traits:incapacitation on its saves; resolver saves pass the user as origin so PF2e adjusts a higher-level saver once. Check equal and higher level on both the resolver and the inline check.
  - A stand pair counts only when both UUIDs resolve and point at each other, from either sheet.
  - Picker text names each choice's own effect; speed text only beside Legs.
  - Inline handlers in dialog HTML are stripped: wire listeners in promptForm's render callback.
  - Repeat player-account checks for resolver abilities (Cube a Part).
