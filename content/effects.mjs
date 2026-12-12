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
        text: "Your stand is merged with you. Your unarmed Strikes use the stand's attack modifier and damage, and Act Together actions happen from your space. You can still Act Together while merged: the stand's action happens from your space, through your body (a Strike with its numbers, a Stand Ability, or another stand action), and if it Strides it carries you with it. You and the stand share one multiple attack penalty. You gain the stand's ghostly resistance (half your level, minimum 1; three quarters of your level from 17th), except against area damage. From 7th level (Second Skin) you gain +1 status bonus to Athletics.",
        duration: UNLIMITED,
        rules: [
            { key: "FlatModifier", selector: "athletics", type: "status", value: 1, predicate: [{ gte: ["self:level", 7] }], label: "Second Skin" },
            // (2026-12-07 book) one body: the guard counts as adjacent, your AC is 1 lower, and you share the stand's ghostly resistance
            { key: "RollOption", domain: "all", option: "worn-stand" },
            { key: "FlatModifier", selector: "ac", value: -1, label: "One body with your stand" },
            { key: "Resistance", type: "all-damage", value: "ternary(gte(@actor.level,17),floor(@actor.level*3/4),max(1,floor(@actor.level/2)))", exceptions: ["force", "ghost-touch", "spirit"] },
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
        text: "You cast Boost Eidolon on your bound stand. Until the start of your next turn, your Strikes with the vessel gain a +2 status bonus to damage, 2 per weapon damage die as the striking runes of your level give it: +2, +4 from 4th level, +6 from 12th and +8 from 19th. Choose the vessel when you apply this.",
        duration: { value: 1, unit: "rounds", expiry: "turn-start", sustained: false },
        rules: [
            { key: "ChoiceSet", flag: "vessel", prompt: "Which weapon is your vessel?", choices: { ownedItems: true, types: ["weapon"] } },
            { key: "FlatModifier", selector: "strike-damage", type: "status", label: "Boost Eidolon (Vessel)", predicate: ["item:id:{item|flags.pf2e.rulesSelections.vessel}"], value: "ternary(gte(@actor.level,19),8,ternary(gte(@actor.level,12),6,ternary(gte(@actor.level,4),4,2)))" },  // (by the usual striking runes for your level)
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
        // (0.5.2) as the book has it: +1 AC, resistance 1 physical (2 from 9th), cold Strikes, skating from 5th
        name: "Effect: Ice Armor",
        from: "Ice Armor",
        text: "+1 circumstance bonus to AC and resistance 1 to physical damage (2 from 9th level). Creatures that hit you with a melee Strike take cold damage equal to a quarter of your level (minimum 1); the module offers it as a button when the hit's damage is rolled. Your Strikes deal 1d6 extra cold damage (2d6 from 13th). From 5th level you skate: +10-foot status bonus to Speed. You can't swim while wearing it. Put it on whoever wears the ice: you with an integrated stand, otherwise the stand.",
        duration: UNLIMITED,
        rules: [
            { key: "FlatModifier", selector: "ac", type: "circumstance", value: 1, label: "Ice Armor" },
            { key: "Resistance", type: "physical", value: "ternary(gte(@actor.level,9),2,1)" },
            { key: "DamageDice", selector: "strike-damage", diceNumber: "ternary(gte(@actor.level,13),2,1)", dieSize: "d6", damageType: "cold", label: "Ice Armor" },
            { key: "FlatModifier", selector: "land-speed", type: "status", value: 10, predicate: [{ gte: ["self:level", 5] }] },
        ],
    },
    {
        // (0.5.2) as the book has it: half your level
        name: "Effect: Slime Armor",
        from: "Devouring Flesh",
        text: "Resistance to physical damage equal to half your level (to all damage from 17th). Creatures that hit you in melee take acid damage equal to half your level; the module offers it as a button when the hit's damage is rolled. Put it on whoever the slime coats: you with an integrated stand, otherwise the stand.",
        duration: UNLIMITED,
        rules: [
            { key: "Resistance", type: "physical", value: "floor(@actor.level/2)", predicate: [{ lt: ["self:level", 17] }] },
            { key: "Resistance", type: "all-damage", value: "floor(@actor.level/2)", predicate: [{ gte: ["self:level", 17] }] },
        ],
    },
    {
        name: "Effect: Talking Parasite",
        from: "Parasite",
        text: "A parasite face grows on you: –2 status penalty to Deception and Stealth checks.",
        duration: MINUTE,
        rules: [
            { key: "FlatModifier", selector: "deception", type: "status", value: -2 },
            { key: "FlatModifier", selector: "stealth", type: "status", value: -2 },
        ],
    },
    {
        name: "Effect: Guilt Lock",
        from: "Guilt Lock",
        text: "You're locked by guilt: apply the frightened value from the save. From the locker's 13th level, you can't take reactions while locked. Helping the creature you hurt ends the lock.",
        rules: [],
    },
    {
        name: "Effect: Doom Mark",
        from: "Doom Mark",
        // (0.5.2) as the book has it: half the marker's level + 1 (minimum 4), + 2 from 17th; frightened 2 on a failure
        text: "Weakness to all damage equal to half the marker's level + 1 (minimum 4), or half its level + 2 from its 17th level. Until the start of the marker's next turn on a success, 1 minute on a failure or when surged; a critical success negates. On a failure or critical failure you're also frightened 2. From the marker's 13th level, a creature that critically failed is also off-guard to its stand.",
        rules: [
            pick("weakness", "Doom Mark weakness (half the marker's level + 1, minimum 4; + 2 from its 17th level)", [4, 5, 6, 7, 8, 9, 10, 11, 12]),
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
        text: "–1 status penalty to checks and DCs for 1 minute (–2 on a critical failure); a success has no effect. From the curser's 5th-level surge you're also enfeebled 1 while the curse lasts (and slowed 1 on a critical failure; enfeebled 2 from its 17th level). Throwing the coin away (Interact) ends it.",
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
        text: "A stand rides your back unseen: you take –2 to attack rolls against that stand while it rides. From the rider's 13th level, you can't reduce your frightened value below 1 while it rides.",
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
        text: "This creature carries a creature bomb. When it's detonated it takes three times the bomb's damage with no save (six times if it critically failed the Fortitude save, one and a half times if it succeeded). The Bomb Touch card's Detonate armed creature button does it.",
        duration: UNLIMITED,
        rules: [],
    },
    {
        name: "Effect: Loop Bomb",
        from: "Loop",
        text: "A bomb hides in this ally. The first enemy that Strikes or targets them takes half S damage with no save (S from 9th); the module sets it off on the first attack roll an enemy makes against them.",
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
        text: "Each point of luck (the badge) is a +1 status bonus to attack rolls, AC and saving throws. Lasts 1 minute; a new point restarts the minute and keeps the points.",
        duration: MINUTE,
        badge: { type: "counter", value: 1, max: 4, labels: null },
        rules: [
            { key: "FlatModifier", selector: ["attack", "ac", "saving-throw"], type: "status", value: "@item.badge.value", label: "Luck" },
        ],
    },
    {
        name: "Effect: Bad Luck",
        from: "Lucky Break",
        text: "Each point of bad luck (the badge) is a –1 status penalty to attack rolls, AC and saving throws. Lasts 1 minute; a new point restarts the minute and keeps the points. From the giver's 9th level, a creature with 3 or more bad luck that critically fails a saving throw falls prone (dazzled for 1 round if it's already prone).",
        duration: MINUTE,
        badge: { type: "counter", value: 1, max: 4, labels: null },
        rules: [
            { key: "FlatModifier", selector: ["attack", "ac", "saving-throw"], type: "status", value: "-1 * @item.badge.value", label: "Bad luck" },
        ],
    },
    {
        name: "Effect: Puppet Marks",
        from: "Puppet Marks",
        text: "Marked limbs (the badge), until the end of the encounter. Wrench needs a mark; four marked limbs lets the 17th-level surge control the creature for 1 round.",
        duration: { value: -1, unit: "encounter", expiry: null, sustained: false },
        badge: { type: "counter", value: 1, max: 4, labels: null },
        rules: [],
    },
    {
        name: "Effect: Sticker",
        from: "Duplicate",
        text: "A Duplicate sticker. On an enemy: off-guard until it comes off, plus the limb's effect. On you or a willing creature with a limb sticker: quickened (the extra action only to Strike or Stride). It comes off at the end of the sticker's owner's next turn: the copy flies back for the reunion damage (1d6 force, 2d6 from 9th, 3d6 from 17th; S for the duplicate-body sticker), no save, and from 9th an enemy falls prone.",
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
