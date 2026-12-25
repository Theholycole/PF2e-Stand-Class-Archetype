# PF2e Stand Class Archetype

A homebrew Summoner class archetype for Pathfinder Second Edition on Foundry VTT, inspired by the Stands of *JoJo's Bizarre Adventure*: your eidolon is a Stand, a visible spirit of your own will with one unique power. The rules come from TheHolyCole's design doc "JoJo Stands in PF2e".

## Install

In Foundry go to **Add-on Modules → Install Module**, paste this manifest URL and click **Install**:

```
https://github.com/Theholycole/PF2e-Stand-Class-Archetype/releases/latest/download/module.json
```

Foundry 13 or 14 and the PF2e system 7 or later.

## Elemental Stands

The green traits in *Manifest Will*, page 20, belong to the indicated Stand Abilities and their actions. Your Stand’s Strikes use the traits of its active abilities. Only the current Act contributes on an Evolving Stand. Some abilities have exceptions. Weather gives Strikes Air, but Hail uses Cold. Restore's healing actions gain Vitality while its repairs and Strikes stay unchanged.

With PF2e Automatic Element Resolution, try a Flame Strike on grass or aim Time Skip at temporary ground from its chat card. Only a Strike or ability carries the new tags. Simply walking across grass with Flame does not light it. A separate effect that sets the creature on fire still works normally. A trait never adds damage dice or changes a Strike's damage type.

The active GM synchronizes older copies at world load. The builder also updates linked attacks. Keep Stand users and their Stands linked in both directions. The module still works on its own. The build reads the trait list in `scripts/stand-elements.js`.

## What's in it

| Compendium | Contents |
| --- | --- |
| Stand User Class Features | **Stand Eidolon** (the Stand as an option on the Summoner's Eidolon choice), **Stand User** (the older standalone feature, kept for existing characters), Manifest Stand, the 7 stand types and the 2 variant types (Suicidal, Useless) with their features, Mark, Feed the Program, Worn Stand, Switch Acts, Ghostly Stand Body, Stand Transcendence, Stand Instinct |
| Stand Abilities | 113 Stand Abilities in 7 themes (Speed Eater and House Rules are the variant types' exclusives) (Time, Space, Matter and Life, Force and Energy, Affliction, Mind and Sense, Fate) |
| Stand Feats | Stand User Dedication, the class feats, Sub-Stand, and the Heaven Ascension mythic destiny |
| Stand Effects | 22 effects the abilities and feats link to |
| Stand Items | The Heaven catalysts: **Stand Arrow**, **DIO's Bone** and **Saint's Corpse Part** |

## Stand Reference journal (0.5.12)

The **Stand Reference** compendium (in the Stand User folder) has three journals for looking things up:
- **Stand User**: **Features by Level** (every class feature and each type's features at the level you gain them), the class archetype (rules, the progression next to the summoner's), **What the Grades Mean** (what A to E does for each of Power, Speed, Range, Durability, Precision and Potential, plus the limits by type), and one page per class feature (Stand Eidolon, Manifest Stand, Ghostly Stand Body, Stand Transcendence, Stand Instinct…) and per type feature and type action. Feats aren't in it: search the Stand Feats compendium.
- **Stand Abilities**: an index by theme and the book's *Choosing an Ability* page (design grades and ranges), then one page per ability, A to Z, with its full text (dice written out per level, actions with their icons, Outside combat uses). Each page links the ability's item, so you can drag it onto a character.
- **Stand Types**: an index table ("Pick this if…"), then one page per type: size, attributes, grades, what it gains at each level, its actions, and a link to its item.

Use the journal's page search to find an entry by name. Saves in the journal roll with no DC (there's no stand to read it from).

## Stand Ability Design Worksheet

For players and GMs designing their own Stand Ability, following *Making Your Own Stand* (Chapter 5). Open it with the **Stand Design** button at the top of the Journal tab, from **Configure Settings → PF2e Stand Class Archetype → Open the worksheet**, or with `game.modules.get("pf2e-stand-class-archetype").api.calculator()`.

- **Step 4:** grade what the stand can do alone at 1st, 5th, 9th, 13th and 17th (S, A, B or C). The worksheet starts from the middle grade; you can pick a more conservative grade, or an existing ability's grade, instead.
- **Step 5:** add the Price once: one obstacle rating (+0, +1 or +3) and danger to allies (+2), stopping at +5 and an upper end of 35. It shows the design range.
- **Step 7:** count the twenty d20 faces for a basic save or a Strike, and see the mean damage.
- **Post to chat** shares the range. The worksheet remembers your last design. It doesn't make items or change any stand.

## Making a Stand User

1. Give the character the normal **Summoner** class. When it asks for your **Eidolon**, pick **Stand Eidolon** (it sits in the list beside Angel, Beast and the rest). It turns off the summoner's spellcasting, Spell Repertoire, Signature Spells and Instant Manifestation.
2. Stand Eidolon then asks for your **stand type** and your **Stand Ability**, and grants Manifest Stand, Act Together and Share Senses.
3. At 2nd level, take **Stand User Dedication** as your class feat.
4. Use **Manifest Stand** and press **Create stand actor** on its chat card, or accept the builder when it opens. The builder makes an NPC actor for the stand with your level, your Hit Points, its grades and the Ghostly Stand Body.
5. After that, Manifest Stand's chat card has a button that places the stand's token next to yours or removes it. The stand and its user share Hit Points (a world setting turns this off).

### Stands without a GM (0.5.10)

Players can build and update their own stand with no GM logged in. When a GM is online, the module prepares an empty stand actor, owned by the player, for every character with Stand User or Stand Eidolon (world setting **Prepare a stand actor for every Stand User**, on by default); the builder then fills that actor in on its own. If no stand actor exists yet and no GM is online, the build is saved on the character and the stand is made the next time a GM logs in. Placing or removing the stand's token needs a GM online, unless the GM gives Players the **Create Tokens** and **Delete Tokens** permissions. Giving Players **Create New Actors** also lets them make a brand-new stand with no GM.

Since 0.5.11, with no GM online, the player's own client also does what the GM's client did: it copies the ability's actions onto the stand sheet, recalculates the stand when the character levels up, and keeps Hit Points shared. A stand a player made alone joins the character's party the next time a GM logs in (players can't edit the party).

*Existing characters* made with the standalone **Stand User** feature (or the old "Stand User" class) keep working: that feature still turns the eidolon off. Don't give one character both.

## How the rules are wired

- **Hit Points:** 9 + Constitution a level (the feature takes 1 a level off the summoner's 10).
- **Stand DC** is a statistic: 10 + your level + your spellcasting proficiency + Charisma, expert at 11th and master at 17th on its own. Every save in a Stand Ability rolls against it (`@Check[...|against:stand]`).
- **Stand Points** are your focus pool: 2, maximum 3. Surges get a **Spend 1 Stand Point** button on their chat card.
- **Stand numbers** (the builder): stand AC 1 lower than an eidolon's (a one-body stand lowers your AC by 1 instead, through Worn Stand); unarmed attacks expert at 7th and master at 15th; the grades set initiative (Speed), Speed, tether (Range), AC, ghostly resistance and the guard (Durability), Strike bonus (Precision) and feats (Potential); the type limits and the evolving stand's Acts are checked and applied by level.
- **Guard:** Durability A or B gives +2/+1 circumstance AC while the stand is adjacent; the Stand Guard toggle (or Worn Stand, for one body) turns it on. **Stand Armor** (integrated) raises Worn Stand by +2/+1 status AC.
- **D**, **S** and **C** damage are inline rolls that read your level.
- **Time Stop** charges are a special resource on the sheet (1, 3 from 5th).
- **Effects fixed to the book (0.5.2):** Ice Armor (+1 AC, resistance 1/2, cold Strikes), Slime Armor (half your level), Doom Mark (half level + 1, minimum 4), Replayed Action (+1, or +2 AC from the surge) and Cursed Wealth (1 minute, nothing on a success).

### Rewinds

During a combat, the GM's Foundry saves every creature token on the combat's scene (position, elevation, HP, temp HP, dying, unconscious, wounded) at the start of each round and at the start of each turn. Loop's and Rewind's chat cards then have buttons that put things back:
- **Loop (5th): Rewind the round.** Every creature returns to its space and HP from the start of the round. Once per combat, twice from 13th.
- **Rewind (5th): +2 AC.** Gives the targeted ally (or you or your stand) the Rewound Heartbeat effect, +2 circumstance AC against the Strike that just hit; re-check the attack, then remove it. Each is once per combat.
- **Rewind (9th): Undo targeted creature's last move.** The targeted creature goes back to where it was before its last move; the GM refunds the action.
- **Rewind (17th): Rewind 6 seconds.** You, your stand and each ally within 30 ft return to your spaces and HP from the start of your last turn. Spends 2 Stand Points; once per day.
- **Rerolls (1st):** right-click the check's chat message and choose Reroll, keeping the new result.

Conditions, spent actions and used resources stay as they are, except that a creature brought back above 0 HP loses the dying and unconscious it gained since the snapshot, and its wounded goes back to the snapshot's value. Creatures that appeared after the snapshot are left alone; creatures that are gone are listed, not brought back. Each rewind whispers the GM a summary with an **Undo this rewind** button. A player's click is sent to the GM, so a GM must be logged in. GMs can also call `game.modules.get("pf2e-stand-class-archetype").api.rewind({ kind: "round" })` from a macro (`force: true` skips the use limits and costs).

Still by hand: the 13th-level Loop rewind outside combat (up to 10 minutes), the 17th-level "takes that damage again when the same moment comes around", and the prone a creature got from falling unconscious (it stays, like other conditions).

### Ability automation (0.5.2)

Stand Ability chat cards get buttons for the abilities that need the most tracking. Target creatures first where a button says "target". Saves roll against your stand DC; damage is rolled once and applied to each creature by its degree of success through PF2e's own damage application, so resistances and weaknesses count. Each result is posted as a card. A player's click is sent to the GM, so a GM must be logged in. Zones, delayed hits and per-combat uses are tracked on the combat.

- **Start of turn:** Air Shots heals 4 HP (yours only) and gives resistance to physical damage. Still Rain, Devouring Flesh, Ice Armor, Iron Blood and Rage Field (5th) give their temporary Hit Points, which refill rather than stack. **Ice Armor** and **Devouring Flesh** retaliation: when a melee hit's damage is rolled against the wearer, the GM gets an "Apply N cold/acid to the attacker" button.
- **Delayed hits:** **Slow Shot** holds your last attack and lands it at the start of your next turn if the target is still in the line. Its volley (5th) hits the marked foes then, at half damage for any that moved more than 10 ft. **Meteor Call** marks the square or burst on the map and lands at the start of your next turn (indoors, the one after), with its splash; its surge (5th) lands at once. **Time Stop** spends charges, holds the Strikes you make in stopped time and lands them on "Time resumes", frightening hit targets from 5th. **Bomb Touch** arms squares (click) and creatures (surge), and detonates them, sparing allies. **Loop's bomb** in an ally goes off on the first enemy attack roll against them; from 9th you choose whether it goes off.
- **Damage mirroring:** when you lose Hit Points, **Pain Link** hosts take half on their own, with the 17th-level stun. **Shared Fate** and **Redirect Misfortune** post a reaction card: target a creature and press it. Redirect's four free uses a combat are counted, and the redirected damage comes back to you. Shared Fate's wound share works out your missing HP.
- **Counters and marks:** these are effects with a badge. **Iron Blood** tracks iron loss (sickened, slowed, the suffocation save at the end of each of the creature's turns, −1 a minute). **Lucky Break** tracks luck and bad luck as ± to attacks, AC and saves. **Puppet Marks** tracks marked limbs, with Wrench. **Duplicate** places stickers with their limb effects and runs the reunion at the end of your next turn. **Card Storage**'s deck, **Phase Store**'s blows and **Paper Seal**'s papers are kept on your character and fired from the card. The free uses of **Time Skip**, **Accelerate** and **Rage Field** (17th) are counted per combat, and a Stand Point is spent after that.
- **Zones:** **Aging**, **Mold**, **Rage Field**, **Liquid Ground**, the lingering **Virus**, **False Sun** and **Fog Puppets** are drawn on the map. The aura kinds follow your stand. Each creature that starts or ends its turn inside (or, for the virus, moves through) gets its save rolled: NPCs at once, while a player's character gets a button. Failed saves apply their conditions, and Aging's fatigued and enfeebled come off at the end of that creature's turn. Mold also catches creatures falling prone in it. Liquid Ground squeezes immobilized creatures from 9th. Fog Puppets gives wounded creatures in the fog its −1. Zones end after 1 minute or from the card.
- **Minions:** **Wish Golems**, **Invisible Dead**, **Storybook** and **Life-Giving** place a minion next to your stand. It's built at your level − 2 with GM Core's Low numbers (zombies get Moderate attack and damage), or with your stand's Strike where the ability says so. Each one keeps its own Hit Points, and it's removed after 1 minute. The limit per level is checked.
- **Forced movement:** **Erasure** pulls the target toward your stand on a failed Fortitude save (a willing ally from 9th, or yourself). **Gravity Flip** pushes everyone around you, allies included, on a failed save (prone on a critical failure from 9th).

GMs can run any of these from a macro: `game.modules.get("pf2e-stand-class-archetype").api.automation(op, { actorUuid, ... })`.

### More automation (0.5.3)

- **Condition timers:** conditions the module puts on that last "for 1 round", "until the start of your next turn", "until the end of its turn" or "until the end of your next turn" come off by themselves (Wrench, the slow volley, Phase Store, the meteor surge's dazzled, Iron Blood's clumsy, a held Slow Shot's off-guard).
- **Meteor aura:** allies within 30 ft of your stand resist 1½ × your level against each meteor (meteorite and splash together); a meteor taken to 0 brings no conditions.
- **Slow Shot's hanging guard (9th, 13th):** click up to two squares. The first creature that walks into one (ally or foe), or a foe that starts its turn in one, is hit; the shot is spent. They last 1 minute (10 minutes from 13th) and work out of combat.
- **Bomb Touch's seeking bomb (13th):** the GM targets the hottest creature and presses the button.
- **Passing conditions:** Redirect Misfortune (9th) and Pain Link's surge (5th) move a condition you pick; Shared Fate's surge (5th) shares the ones you tick, and its "take only half" (9th, 17th) gives you the half back and counts the uses until your next night's rest. From 13th the reaction can share with two targets.
- **Ice Armor:** freeze the air (5th surge) spares allies, and you and your stand, unless they critically fail; absolute cold (17th) rolls for each creature that starts its turn beside the wearer.
- **Stand Guard:** the guard turns on and off as your stand moves next to you or away.
- **Resolve on targets…:** every Stand Ability card with a save or damage in the levels you've reached gets this button. Pick the save, the damage and the conditions in the dialog; it rolls for every targeted creature and applies the result.

### Stand Power (0.5.6)

Each stand has **Effect: Stand Power**, whose toggles the module sets for you (flip one by hand to override it until the next move or attack):
- **Point-Blank Power (close-range):** within 10 ft of you the primary attack gains forceful (or +1 status to damage if it already has forceful); beyond 10 ft the stand's Power counts one grade lower, so the primary uses the smaller die.
- **Sub-Stand:** the feat grants **Detach Sub-Stand**, which applies **Effect: Sub-Stand Out**. While it's on you, your main stand's Power counts one grade lower. Remove it when you call the sub-stand off.
- **Forceful:** in an encounter, the module counts the attacks you and your stand make each turn together: +1 damage on the 2nd attack and +2 on the 3rd and later.
- Stands built before 0.5.6 get the effect when the world loads.

### Variant types (0.5.7)

**Suicidal Stand** and **Useless Stand** are picked like the seven types. Their features, type feats and exclusive abilities (Speed Eater, House Rules) are text the GM runs by hand. A Suicidal character **is** the stand: the builder puts the stand's Strikes, senses, ghostly resistance and guard on the character's own sheet, and makes no second actor. Use the character's own token for initiative, movement and Strikes. Open **Stand builder** at the top of the sheet to build or change it. Manifest Stand, Act Together and Share Senses are taken off the sheet (they come back if you change to another stand type). A character built before this, with a separate stand actor, is converted when a GM loads the world; the old actor is unlinked, not deleted. Healing from others restores half: a healing card gets a reminder and a **Half heal** button while a Suicidal character is on the scene. A Useless stand gets no Strikes.

### Stand Items (0.5.8)

- **Stand Arrow** and **DIO's Bone** are quest items. Each carries a roll option (`heaven-catalyst:stand-arrow`, `heaven-catalyst:dios-bone`) and says which destiny feat it sets for Heaven Ascension.
- **Saint's Corpse Part** gives a Stand Ability to a character who isn't a Stand User. Add it to the character, pick the ability in the dialog, and the part grants that ability and +1 maximum focus point. Delete the part and both go away. A Stand User gets the part (and its roll option `saints-corpse-part`) but no ability and no point. The 4-level delay on the ability's steps is run by hand.

### Actions on the Actions tab (0.5.9)

- Every action a Stand Ability gives (its reactions, free actions, surges and other named actions) is its own action item, granted by the ability when you reach that step's level and removed if you level down. They show on the character's Actions tab with their cost, trigger and text, and their damage rolls scale with your level.
- The type features' actions are granted the same way: Blinding Speed (close-range, 13th), Vessel Guard and Living Vessel (bound), Possession and Leave Host (suicidal, 7th), Read the Flow, Lucky Streak (7th) and Flow Reversal (13th) (useless).
- The action texts come from the book's player-facing ability texts (`content/publish/`, copied from the book build).
- The linked stand actor gets a copy of each of these actions (Manifest Stand stays on the user), kept in step as the user's actions come and go.
- A Saint's Corpse Part bearer gets the ability's actions 4 levels late (5th-level step at 9th, 9th at 13th, 13th at 17th) and never the 17th-level step's (roll option `corpse-bearer`). The ability's level-based passive rules (Time Stop's charges and initiative, Time Skip's initiative roll, temporary Hit Points and resistances that grow with level) are read 4 levels lower for a bearer too.

### Reaction and free action reminders (0.5.21)
When one of a character's Stand reactions or free actions could trigger, its owners get a private chat card: the action, its trigger, what just happened, and a **Use** button that posts the action. Nothing is spent or rolled for them; the player decides.
- **What it watches:** attack rolls (hits, crits and targets, melee or ranged), saves and checks (with how much they failed by, so Lucky Streak only reminds on a miss by 2 or less), Hit Point loss, dropping to 0, a creature dying near the stand, token moves (into the stand's reach, toward you, next to you), turn and round starts, and the stand manifesting. Stand Duo reminds the user when the stand hits, so they can call the ally's Strike.
- **Not shown:** an action whose daily uses are spent, or one that costs more Stand Points than are left. Triggers the table can't see (a fall, a creature looking at you, a broken House Rule, a creature starting an action, Vacuum Cut's areas) get no card. Free actions with no trigger (Stop Time, Numb Nerves and the like) get none either.
- **Settings:** *Reaction and free action reminders* (world: player characters, player characters and NPCs, or off; NPC cards go to the GM) and *Show me reaction reminders* (each player can hide the cards on their own computer).
- The active GM's client sends the cards, so a GM must be logged in.

### Two bodies, one effect (0.9.0)
- **One effect counts once:** when the same damage or healing roll reaches a stand and its user, their shared Hit Points change once, by the greater amount. Temporary Hit Points are shared too. It works from PF2e's own damage and healing buttons. Persistent damage from one effect stays on one of them. A separate roll is a separate effect.
- **For other modules:** a card that makes a new roll, or a plain number, for each creature passes `effectUse` to `applyDamage`: the same text for every creature that use of the effect hits, different for each use and for each separate part of it. A card that writes Hit Points itself asks the module's `api.shareHit(actor, damage, effectUse)` how much is left and passes its `options` to the update.
- **Shared attack penalty:** in an encounter, the module counts both bodies' attacks each turn, Grapples and Trips included. Roll with too low a penalty and it asks which to use.
- **Act Together:** its chat card asks who takes how many actions, then counts them. Strikes and action cards tick by themselves; tick or clear the rest by hand. It's once per round in an encounter, even if its card is deleted. Undo gives it back.
- The attack count and the Act Together card need a GM logged in.

### What the GM runs by hand

Foundry doesn't automate these; the ability text says what to do:
- Movement the ability leaves to you (Time Skip's Stride, the Strides in stopped time), taking over a creature's actions, and anything that edits the map.
- Who an area really hits: target only them before **Resolve on targets…** (foes only, spared allies, cover).
- Bomb Touch's 17th-level hidden bomb, Slow Shot's 17th-level split volley, and the damage of a held shot (roll it from the held Strike's card).
- Friendly fire: areas that hit allies are rolled for every creature in them; the text names who is spared.
- The Summoner's own **Manifest Eidolon** action is taken off a Stand Eidolon's sheet (0.5.3): use **Manifest Stand**.

## Development

`npm install` then `npm run build` turns `content/` into `packs/_source/*.json` and then into the LevelDB packs Foundry reads. `npm test` checks every link and inline roll. The Release workflow (run by hand on `main` with release notes) publishes `v<module.json version>`.

MIT licensed (see [LICENSE](LICENSE)). Pathfinder rules used under Paizo's ORC license. *JoJo's Bizarre Adventure* belongs to Hirohiko Araki; this is a fan homebrew.
