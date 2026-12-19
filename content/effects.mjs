// Effects that Stand Abilities and stand feats link to. Each one carries the rule elements for its bonus or penalty;
// conditions use PF2e's own condition items, linked from the ability text instead.
import { effect } from "../tools/lib/items.mjs";

const P = "stand-effects";
const ROUND = { value: 1, unit: "rounds", expiry: "turn-end", sustained: false };
const MINUTE = { value: 1, unit: "minutes", expiry: "turn-end", sustained: false };
const UNLIMITED = { value: -1, unit: "unlimited", expiry: null, sustained: false };
const pick = (flag, prompt, values) => ({
    key: "ChoiceSet",
    flag,
    prompt,
    choices: values.map((v) => ({ label: String(v), value: v })),
});

const DEFS = [
    {
        name: "Effect: Worn Stand",
        from: "Integrated stand (Worn Stand, Second Skin)",
        text: "Your stand is merged with you. Your unarmed Strikes use the stand's attack modifier and damage, and Act Together actions happen from your space. You can still Act Together while merged: the stand's action happens from your space, through your body (a Strike with its numbers, a Stand Ability, or another stand action), and if it Strides it carries you with it. You gain the stand's ghostly resistance (half your level, minimum 1; three quarters of your level from 17th), except against area damage. From 7th level (Second Skin) you gain +1 status bonus to Athletics.",
        duration: UNLIMITED,
        rules: [
            { key: "FlatModifier", selector: "athletics", type: "status", value: 1, predicate: [{ gte: ["self:level", 7] }], label: "Second Skin" },
            // (2026-12-07 book) one body: the guard counts as adjacent, your AC is 1 lower, and you share the stand's ghostly resistance
            { key: "RollOption", domain: "all", option: "worn-stand" },
            { key: "FlatModifier", selector: "ac", value: -1, label: "One body with your stand" },
            { key: "Resistance", type: "all-damage", value: "ternary(gte(@actor.level,17),floor(@actor.level*3/4),max(1,floor(@actor.level/2)))", exceptions: ["force", "ghost-touch", "spirit", "area-damage"] },  // (12-19, Astra round 11: the book's Integrated line excludes area damage)
        ],
    },
    {
        // (0.5.6) Sub-Stand's Price, automated: while this is on you, the module sets your stand's "Power one grade lower" toggle.
        name: "Effect: Sub-Stand Out",
        from: "Sub-Stand (Detach Sub-Stand)",
        text: "Your sub-stand is out. While it is, your main stand's Power grade counts one grade lower (its primary attack uses the smaller die). Remove this effect when you call the sub-stand off or it is destroyed.",
        duration: UNLIMITED,
        rules: [{ key: "RollOption", domain: "all", option: "sub-stand-out" }],
    },
    {
        // (2026-12-12 Cole 14:17Z "make boost eidolon apply the damage bonus") PF2e's own Boost Eidolon effect reads only an eidolon's unarmed
        // weapons, and a stand's Strikes are NPC attacks, so it never lands. Casting Boost Eidolon puts this on the stand instead: +2 status
        // damage, 2 per weapon damage die (the user's striking runes, Stand Runes), to +8 with four.
        name: "Effect: Boost Eidolon (Stand)",
        from: "Boost Eidolon (Link Spells)",
        text: "Your user cast Boost Eidolon. Until the start of your user's next turn, your Strikes gain a +2 status bonus to damage, 2 per weapon damage die (+4 with striking, +6 greater striking, +8 major striking). It replaces Reinforce Eidolon.",
        duration: { value: 1, unit: "rounds", expiry: "turn-start", sustained: false },
        rules: [
            { key: "FlatModifier", selector: "strike-damage", type: "status", label: "Boost Eidolon", slug: "boost-eidolon-1d", value: 2 },
            { key: "FlatModifier", selector: "strike-damage", type: "status", label: "Boost Eidolon", slug: "boost-eidolon-2d", value: 4, predicate: ["stand-dice:2"] },
            { key: "FlatModifier", selector: "strike-damage", type: "status", label: "Boost Eidolon", slug: "boost-eidolon-3d", value: 6, predicate: ["stand-dice:3"] },
            { key: "FlatModifier", selector: "strike-damage", type: "status", label: "Boost Eidolon", slug: "boost-eidolon-4d", value: 8, predicate: ["stand-dice:4"] },
        ],
    },
    {
        // (2026-12-12 Cole 13:28Z) A Bound user's vessel Strikes count as the stand's unarmed attacks for Boost Eidolon. PF2e's own Boost
        // Eidolon effect only reaches the eidolon's unarmed attacks, so a Bound user puts this on themself instead when they cast it.
        name: "Effect: Boost Eidolon (Vessel)",
        from: "Bound stand (Vessel) with Boost Eidolon",
        text: "You cast Boost Eidolon on your bound stand. Until the start of your next turn, your Strikes with the vessel gain a +2 status bonus to damage, 2 per weapon damage die (+4 with striking, +6 greater striking, +8 major striking). Choose the vessel when you apply this.",
        duration: { value: 1, unit: "rounds", expiry: "turn-start", sustained: false },
        rules: [
            { key: "ChoiceSet", flag: "vessel", prompt: "Which weapon is your vessel?", choices: { ownedItems: true, types: ["weapon"] } },
            { key: "FlatModifier", selector: "strike-damage", type: "status", label: "Boost Eidolon (Vessel)", predicate: ["item:id:{item|flags.pf2e.rulesSelections.vessel}"], value: "@weapon.system.damage.dice * 2" },  // (2 per weapon damage die, as PF2e's own Boost Eidolon effect)
        ],
    },
    {
        // (0.5.1) Rewind's 5th-level reaction: the rewind chat card's "+2 AC" buttons put this on the ally (or you, or your stand).
        name: "Effect: Rewound Heartbeat",
        from: "Rewind",
        text: "+2 circumstance bonus to AC against the Strike that just hit (Rewind turned the watch back a heartbeat). Re-check that attack against the new AC, then remove this effect (it lasts at most 1 round).",
        duration: ROUND,
        rules: [{ key: "FlatModifier", selector: "ac", type: "circumstance", value: 2, label: "Rewind (a heartbeat back)" }],
    },
    {
        name: "Effect: Stand Cry",
        from: "Stand Cry",
        text: "+1 status bonus to attack rolls.",
        duration: MINUTE,
        rules: [{ key: "FlatModifier", selector: "attack", type: "status", value: 1 }],
    },
    {
        name: "Effect: Stand Guard",
        from: "Stand Guard",
        text: "Resistance to all damage equal to your level against the triggering hit. Remove this effect after that hit.",
        duration: ROUND,
        rules: [{ key: "Resistance", type: "all-damage", value: "@actor.level" }],
    },
    {
        name: "Effect: Accelerated World",
        from: "Accelerate",
        text: "–10-foot penalty to Speed. Applied to creatures that fail the Will save.",
        rules: [{ key: "FlatModifier", selector: "all-speeds", type: "status", value: -10 }],
    },
    {
        name: "Effect: Disguise",
        from: "Disguise",
        text: "+4 status bonus to Deception checks to Impersonate the person whose face you wear.",
        duration: UNLIMITED,
        rules: [{ key: "FlatModifier", selector: "deception", type: "status", value: 4, predicate: ["action:impersonate"] }],
    },
    {
        name: "Effect: Object Form",
        from: "Shapeshift",
        // (2026-12-09 text check: the book's Object Form gives no resistance (the sim removed it); the Perception DC to spot you is your stand DC)
        text: "You're a Small object (Medium from 5th, Large from 17th). You can't move or attack, and the Perception DC to spot you equals your stand DC.",
        duration: UNLIMITED,
        rules: [],
    },
    {
        name: "Effect: Softened Armor",
        from: "Soften",
        // (2026-12-11 one version: Surge: Armor lasts 1 minute; the 13th-level weapon-and-armor surge is –2 for 3 rounds)
        text: "Your armor is rubbery for 1 minute: –2 status penalty to AC (you're also off-guard for 1 round). If the stand softened your weapon and armor together, it lasts 3 rounds instead (remove this effect then), and your weapon's damage is halved; apply that by hand.",
        duration: MINUTE,
        rules: [{ key: "FlatModifier", selector: "ac", type: "status", value: -2 }],
    },
    {
        // (12-17 book) cold Strikes 1, 1d6 at 13th, 2d6 at 17th; backlash on the first melee hit each round
        name: "Effect: Ice Armor",
        from: "Ice Armor",
        text: "+1 circumstance bonus to AC and physical resistance 1, increasing to 2 at 9th level. Only the first creature each round to hit the wearer with a melee Strike takes the cold backlash: 1 cold damage, 2 at 13th, 3 at 17th and 4 at 20th (the module offers it as a button). The wearer's Strikes deal 1 extra cold damage (1d6 at 13th and 2d6 at 17th). From 5th level the wearer skates: +10-foot status bonus to Speed. You can't swim while wearing it. Put it on whoever wears the ice: you with an integrated stand, otherwise the stand.",
        duration: UNLIMITED,
        rules: [
            { key: "FlatModifier", selector: "ac", type: "circumstance", value: 1, label: "Ice Armor" },
            { key: "Resistance", type: "physical", value: "ternary(gte(@actor.level,9),2,1)" },
            { key: "FlatModifier", selector: "strike-damage", value: 1, damageType: "cold", label: "Ice Armor", predicate: [{ lt: ["self:level", 13] }] },
            { key: "DamageDice", selector: "strike-damage", diceNumber: "ternary(gte(@actor.level,17),2,1)", dieSize: "d6", damageType: "cold", label: "Ice Armor", predicate: [{ gte: ["self:level", 13] }] },
            { key: "FlatModifier", selector: "land-speed", type: "status", value: 10, predicate: [{ gte: ["self:level", 5] }] },
        ],
    },
    {
        // (12-17 book) resistance half level, 3 at 5th, 11 at 13th; acid backlash half level, 2 at 5th, 8 at 13th
        name: "Effect: Slime Armor",
        from: "Devouring Flesh",
        text: "For the coated creature, physical resistance and acid damage on a melee hit each start at half your level rounded down. At 5th they become 3 and 2 respectively, then 11 and 8 at 13th. Resistance covers all damage at 17th. The module offers the acid as a button when the hit's damage is rolled. Put it on whoever the slime coats: you with an integrated stand, otherwise the stand.",
        duration: UNLIMITED,
        rules: [
            { key: "Resistance", type: "physical", value: "ternary(gte(@actor.level,13),11,ternary(gte(@actor.level,5),3,floor(@actor.level/2)))", predicate: [{ lt: ["self:level", 17] }] },
            { key: "Resistance", type: "all-damage", value: "ternary(gte(@actor.level,13),11,ternary(gte(@actor.level,5),3,floor(@actor.level/2)))", predicate: [{ gte: ["self:level", 17] }] },
        ],
    },
    {
        name: "Effect: Talking Parasite",
        from: "Parasite",
        // (12-17 book) lasts while the parasite lives; enfeebled 1 (2 from the planter's 17th level)
        text: "A parasite face grows on you while it lives: –2 status penalty to Deception and Stealth checks, and you're enfeebled 1 (from the planter's 17th level the parasite makes you enfeebled 2: raise it by hand).",
        duration: UNLIMITED,
        rules: [
            { key: "GrantItem", uuid: "Compendium.pf2e.conditionitems.Item.MIRkyAjyBeXivMa7", inMemoryOnly: true },
            { key: "FlatModifier", selector: "deception", type: "status", value: -2 },
            { key: "FlatModifier", selector: "stealth", type: "status", value: -2 },
        ],
    },
    {
        name: "Effect: Guilt Lock",
        from: "Guilt Lock",
        // (12-17 book)
        text: "On a failed save in combat, frightened cannot drop below 1 until the end of the target’s next turn. From 13th level, a locked creature loses reactions for 1 round. Outside combat, the lock lasts until the target makes amends.",
        rules: [],
    },
    {
        name: "Effect: Doom Mark",
        from: "Doom Mark",
        // (12-17 book) level + 3 through 6th, then half level + 6, half level + 8 from 17th
        text: "Weakness to all damage equals the marker’s level + 3 through 6th, then half the level rounded down + 6. At 17th, use half the level rounded down + 8. A success normally shortens the mark to the start of the marker’s next turn. Sure Mark lasts 1 minute even on a success. Critical success prevents the mark.",
        rules: [
            pick("weakness", "Doom Mark weakness (marker's level + 3 through 6th; half level + 6 from 7th; half level + 8 from 17th)", [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18]),
            { key: "Weakness", type: "all-damage", value: "@item.flags.system.rulesSelections.weakness" },
        ],
    },
    {
        name: "Effect: Lucky Direction",
        from: "Fortune Directions",
        // (2026-12-09 text check: the squares last the whole battle, not 1 turn)
        text: "You're in a lucky square: +1 status bonus to attack rolls and saves (+2 from the reader's 17th level). Remove it when you leave the square; the squares last the whole battle.",
        duration: UNLIMITED,
        rules: [
            pick("bonus", "Bonus (+2 from 17th level)", [1, 2]),
            { key: "FlatModifier", selector: "attack", type: "status", value: "@item.flags.system.rulesSelections.bonus" },
            { key: "FlatModifier", selector: "saving-throw", type: "status", value: "@item.flags.system.rulesSelections.bonus" },
        ],
    },
    {
        name: "Effect: Unlucky Square",
        from: "Fortune Directions",
        // (2026-12-09 text check: as the book has it, –1 to attack rolls and saves, –2 from the reader's 17th level; the squares last the whole battle)
        text: "You're in an unlucky square: –1 status penalty to attack rolls and saves (–2 from the reader's 17th level). Remove it when you leave the square; the squares last the whole battle.",
        duration: UNLIMITED,
        rules: [
            pick("penalty", "Penalty (–2 from the reader's 17th level)", [1, 2]),
            { key: "FlatModifier", selector: "attack", type: "status", value: "-@item.flags.system.rulesSelections.penalty" },
            { key: "FlatModifier", selector: "saving-throw", type: "status", value: "-@item.flags.system.rulesSelections.penalty" },
        ],
    },
    {
        name: "Effect: Cursed Wealth",
        from: "Cursed Wealth",
        // (0.5.2) as the book has it: no effect on a success; 1 minute on a failure
        // (12-17 book) Crushing Wealth's enfeebled/slowed are its own conditions for 1 minute
        text: "–1 status penalty to checks and DCs for 1 minute (–2 on a critical failure); a success has no effect. A creature that willingly accepts the coin (curser's 9th level) takes the failure effect without a save. Throwing the coin away (Interact) ends it.",
        duration: MINUTE,
        rules: [
            pick("penalty", "Penalty (2 on a critical failure)", [1, 2]),
            { key: "FlatModifier", selector: "check", type: "status", value: "-@item.flags.system.rulesSelections.penalty" },
            { key: "FlatModifier", selector: "dc", type: "status", value: "-@item.flags.system.rulesSelections.penalty" },
        ],
    },
    {
        name: "Effect: Back Rider",
        from: "Back Rider",
        text: "The host takes a –2 penalty to attack rolls against the rider. From 9th, the host checks DC 5 on its first Strike against the rider each turn. At 13th, its frightened value cannot drop below 1 while ridden. At 17th each enemy checks separately.",  // (12-17 book)
        duration: UNLIMITED,
        rules: [{ key: "FlatModifier", selector: "attack", type: "status", value: -2, predicate: ["target:trait:stand"] }],
    },
    {
        name: "Effect: Air Bubble Wall",
        from: "Air Shots",
        text: "Standard cover from the air bubble wall: +2 circumstance bonus to AC against ranged attacks from the other side (and to Reflex saves against areas from there; apply by hand).",
        duration: MINUTE,
        rules: [{ key: "FlatModifier", selector: "ac", type: "circumstance", value: 2, predicate: ["item:ranged"] }],
    },
    {
        name: "Effect: Replayed Action",
        from: "Replay",
        // (0.5.2) as the book has it: +1 AC and saves for 1 round; the 5th-level surge gives +2 AC and +1 saves (2 rounds from 9th)
        text: "Against the replayed creature, for 1 round: +1 status bonus to AC and saves, or +2 to AC and +1 to saves from the replayer's 5th-level surge (it lasts 2 rounds from the replayer's 9th level and covers every creature that acted alongside it). The bonus counts only against that creature.",
        // (2026-12-09 text check: 2 rounds from the replayer's 9th level; PF2e can't limit a bonus to one attacker, so the text says to drop it against others)
        duration: ROUND,
        rules: [
            pick("ac", "Replay (+1 AC) or its surge (+2 AC)", [1, 2]),
            { key: "FlatModifier", selector: "ac", type: "status", value: "@item.flags.system.rulesSelections.ac" },
            { key: "FlatModifier", selector: "saving-throw", type: "status", value: 1 },
        ],
    },
    {
        name: "Effect: Squall",
        from: "Weather",
        // (2026-12-09 text check: the cut rain surge's effect replaced by the 5th-level squall)
        text: "Battered by a squall: –2 circumstance penalty to attack rolls for 1 minute.",
        duration: MINUTE,
        rules: [{ key: "FlatModifier", selector: "attack", type: "circumstance", value: -2 }],
    },
    {
        name: "Effect: Drained Power",
        from: "Lightning",
        text: "Put this on your stand: +1 status bonus to its Strike damage for 1 minute.",  // (2026-12-09 text check: +1, was +2)
        duration: MINUTE,
        rules: [{ key: "FlatModifier", selector: "strike-damage", type: "status", value: 1 }],
    },
    {
        name: "Effect: Iron Camouflage",
        from: "Iron Blood",
        text: "You can Hide against metal or stone walls without cover, with +2 circumstance bonus to Stealth.",
        duration: UNLIMITED,
        rules: [{ key: "FlatModifier", selector: "stealth", type: "circumstance", value: 2, predicate: ["action:hide"] }],
    },
    {
        name: "Effect: Rage Field",
        from: "Rage Field",
        text: "You see every creature's strength: –1 status penalty to Will saves against fear and emotion effects.",
        rules: [{ key: "FlatModifier", selector: "will", type: "status", value: -1, predicate: [{ or: ["item:trait:fear", "item:trait:emotion"] }] }],
    },
    // (0.5.2) effects the ability automation puts on creatures (scripts/automation.js)
    {
        name: "Effect: Armed (Bomb Touch)",
        from: "Bomb Touch",
        // (12-17 book)
        text: "Keep the arming save. A critical success prevents arming. Detonate Creature deals 18d6 force damage, 24d6 at 9th and 27d6 at 19th. Halve it for a success and double it for a critical failure. No second save. The Bomb Touch card's Detonate armed creature button does it.",
        duration: UNLIMITED,
        rules: [],
    },
    {
        name: "Effect: Loop Bomb",
        from: "Loop",
        // (12-17 book)
        text: "The first enemy that Strikes or targets the host takes the force damage listed under Plant a Bomb without a save. From 9th the user may skip a trigger. Recover the bomb after 10 minutes of rest. The module sets it off on the first attack roll an enemy makes against the host.",
        duration: UNLIMITED,
        rules: [],
    },
    {
        name: "Effect: Pain Link",
        from: "Pain Link",
        text: "Linked by Pain Link for 1 minute: whenever the linker takes damage, this creature takes half that much (no save; the module applies it). It's off-guard to the linker and their stand until the end of their next turn after the link. From the linker's 13th level it's clumsy 1 while linked; from 17th the first time each round it takes damage through the link it's stunned 1.",
        duration: MINUTE,
        rules: [],
    },
    {
        name: "Effect: Iron Loss",
        from: "Iron Blood",
        text: "Iron loss (the badge). 1: sickened 1. 2: also slowed 1. 3: suffocating: it can't recover from sickened or slowed, and at the end of each of its turns it attempts a Fortitude save against the stand DC or falls unconscious until it regains Hit Points. Iron loss drops by 1 at the end of each minute and ends when the creature is healed with magic.",
        duration: UNLIMITED,
        badge: { type: "counter", value: 1, max: 3, labels: null },
        rules: [],
    },
    {
        name: "Effect: Luck",
        from: "Lucky Break",
        text: "Each point of luck (the badge) gives a +1 status bonus to attack rolls, AC and saves. Limit 2 points, rising to 4 at 17th. A new point refreshes the minute.",  // (12-17 book)
        duration: MINUTE,
        badge: { type: "counter", value: 1, max: 4, labels: null },
        rules: [
            { key: "FlatModifier", selector: ["attack", "ac", "saving-throw"], type: "status", value: "@item.badge.value", label: "Luck" },
        ],
    },
    {
        name: "Effect: Bad Luck",
        from: "Lucky Break",
        // (12-17 book) half the points: rounded up to attacks, down to AC; no save penalty
        text: "Halve the points (the badge). Round up for the status penalty to attacks and down for AC. Linked Misfortune uses the full total for both (apply by hand). Saving throws take no penalty. Limit 2 points, 3 at 9th and 4 at 17th. A new point refreshes the minute. At 9th check Bad Luck Trips on a critically failed save.",
        duration: MINUTE,
        badge: { type: "counter", value: 1, max: 4, labels: null },
        rules: [
            { key: "FlatModifier", selector: "attack", type: "status", value: "-ceil(@item.badge.value/2)", label: "Bad luck" },
            { key: "FlatModifier", selector: "ac", type: "status", value: "-floor(@item.badge.value/2)", label: "Bad luck" },
        ],
    },
    {
        name: "Effect: Puppet Marks",
        from: "Puppet Marks",
        text: "Marked limbs (the badge). A marked limb allows Wrench. Strike marks last until the encounter ends. From 9th, a qualifying hit marks two limbs. At 17th Puppet Pull targets a marked creature. A failed Will save stuns it 1 and a critical failure gives control for 1 round.",  // (12-17 book)
        duration: { value: -1, unit: "encounter", expiry: null, sustained: false },
        badge: { type: "counter", value: 1, max: 4, labels: null },
        rules: [],
    },
    {
        name: "Effect: Sticker",
        from: "Duplicate",
        text: "Until Peel or the end of your next turn, an enemy is off-guard and suffers the chosen part’s effect. A willing limb sticker grants quickened for Strike or Stride only. Reunion deals force damage without a save. You and willing creatures take only 1d6. Ordinary enemy stickers deal 1d6, 2d6 at 9th and 3d6 at 17th. A duplicate body on an enemy deals 4d6 at 5th plus 1d6 every two levels thereafter. From 9th an enemy also falls prone.",  // (12-17 book)
        duration: UNLIMITED,
        rules: [],
    },
    {
        name: "Effect: Accelerated",
        from: "Accelerate",
        text: "Quickened for 1 minute; the extra action only to Stride, Step or Strike (any action from the user's 13th level).",
        duration: MINUTE,
        rules: [{ key: "GrantItem", uuid: "Compendium.pf2e.conditionitems.Item.nlCjDvLMf2EkV2dl", inMemoryOnly: true }],
    },
    {
        name: "Effect: Puppet Fog",
        from: "Fog Puppets",
        text: "A wounded creature in the fog: –1 status penalty to attack rolls (and to AC from the fog's user's 17th level). The module adds and removes this as creatures come and go.",
        duration: UNLIMITED,
        rules: [{ key: "FlatModifier", selector: "attack", type: "status", value: -1, label: "Fog Puppets" }],
    },
];

export function standEffects() {
    return DEFS.map((d) =>
        effect(P, {
            name: d.name,
            duration: d.duration ?? ROUND,
            traits: ["stand"],
            description: `<p>${d.text}</p><p><em>From ${d.from}.</em></p>`,
            rules: d.rules,
            badge: d.badge ?? null,
        }),
    );
}

export { P as EFFECTS_PACK };
