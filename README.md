# PF2e Stand Class Archetype

A homebrew Summoner class archetype for Pathfinder Second Edition on Foundry VTT, inspired by the Stands of *JoJo's Bizarre Adventure*: your eidolon is a Stand, a visible spirit of your own will with one unique power. The rules come from TheHolyCole's design doc "JoJo Stands in PF2e".

## Install

In Foundry go to **Add-on Modules → Install Module**, paste this manifest URL and click **Install**:

```
https://github.com/Theholycole/PF2e-Stand-Class-Archetype/releases/latest/download/module.json
```

Foundry 13 or 14 and the PF2e system 7 or later.

## What's in it

| Compendium | Contents |
| --- | --- |
| Stand User Class Features | **Stand Eidolon** (the Stand as an option on the Summoner's Eidolon choice), **Stand User** (the older standalone feature, kept for existing characters), Manifest Stand, the 7 stand types with their features, Mark, Feed the Program, Worn Stand, Switch Acts, Ghostly Stand Body, Stand Transcendence, Stand Instinct |
| Stand Abilities | 110 Stand Abilities in 7 themes (Time, Space, Matter and Life, Force and Energy, Affliction, Mind and Sense, Fate) |
| Stand Feats | Stand User Dedication, the class feats, Sub-Stand, and the Heaven Ascension mythic destiny |
| Stand Effects | 22 effects the abilities and feats link to |

## Making a Stand User

1. Give the character the normal **Summoner** class. When it asks for your **Eidolon**, pick **Stand Eidolon** (it sits in the list beside Angel, Beast and the rest). It turns off the summoner's spellcasting, Spell Repertoire, Signature Spells and Instant Manifestation.
2. Stand Eidolon then asks for your **stand type** and your **Stand Ability**, and grants Manifest Stand, Act Together and Share Senses.
3. At 2nd level, take **Stand User Dedication** as your class feat.
4. Use **Manifest Stand** and press **Create stand actor** on its chat card, or accept the builder when it opens. The builder makes an NPC actor for the stand with your level, your Hit Points, its grades and the Ghostly Stand Body.
5. After that, Manifest Stand's chat card has a button that places the stand's token next to yours or removes it. The stand and its user share Hit Points (a world setting turns this off).

*Existing characters* made with the standalone **Stand User** feature (or the old "Stand User" class) keep working: that feature still turns the eidolon off. Don't give one character both.

## How the rules are wired

- **Hit Points:** 9 + Constitution a level (the feature takes 1 a level off the summoner's 10).
- **Stand DC** is a statistic: 10 + your level + your spellcasting proficiency + Charisma, expert at 9th and master at 17th on its own. Every save in a Stand Ability rolls against it (`@Check[...|against:stand]`).
- **Stand Points** are your focus pool: 2, maximum 3. Surges get a **Spend 1 Stand Point** button on their chat card.
- **Stand numbers** (the builder): stand AC 1 lower than an eidolon's (a one-body stand lowers your AC by 1 instead, through Worn Stand); unarmed attacks expert at 7th and master at 15th; the grades set initiative (Speed), Speed, tether (Range), AC, ghostly resistance and the guard (Durability), Strike bonus (Precision) and feats (Potential); the type limits and the evolving stand's Acts are checked and applied by level.
- **Guard:** Durability A or B gives +2/+1 circumstance AC while the stand is adjacent; the Stand Guard toggle (or Worn Stand, for one body) turns it on. **Stand Armor** (integrated) raises Worn Stand by +2/+1 status AC.
- **D**, **S** and **C** damage are inline rolls that read your level.
- **Time Stop** charges are a special resource on the sheet (1, 3 from 5th).

### What the GM runs by hand

Foundry doesn't automate these; the ability text says what to do:
- Movement, rewinds, redirects, taking over a creature's actions, and anything that edits the map.
- Conditions an ability inflicts (frightened from Time Stop's stopped-time hits, Accelerate's Strike riders, Meteor Call's frightened): apply them from the chat card.
- Meteor Call's size choice (pick the row of the table) and its meteor aura (allies' resistance against your own meteors).
- Ice Armor's freeze the air: allies (and you, if inside) are affected only on a critical failure; absolute cold spares you and your stand.
- Air Shots' air cushion heals only you, 4 HP; roll it by hand.
- Friendly fire: areas that hit allies are rolled for every creature in them; the text names who is spared.
- Adjacency for the guard: toggle Stand Guard when the stand moves away.
- The Summoner's own **Manifest Eidolon** action stays on the sheet from the Eidolon feature: use **Manifest Stand**.

## Development

`npm install` then `npm run build` turns `content/` into `packs/_source/*.json` and then into the LevelDB packs Foundry reads. `npm test` checks every link and inline roll. The Release workflow (run by hand on `main` with release notes) publishes `v<module.json version>`.

MIT licensed (see [LICENSE](LICENSE)). Pathfinder rules used under Paizo's ORC license. *JoJo's Bizarre Adventure* belongs to Hirohiko Araki; this is a fan homebrew.
