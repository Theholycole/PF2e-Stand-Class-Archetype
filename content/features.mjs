// Stand User class archetype: the 1st-level key feature, Manifest Stand, the stand body, the 7 stand types and
// their 7th- and 13th-level features. Rules text follows the "Stand User class" tab of Cole's design doc.
import { action, feat, grantAtLevel, slugify, uuidFor } from "../tools/lib/items.mjs";
import { enrichBlock } from "../tools/lib/enrich.mjs";
const enrichBlockNoDice = (md) => enrichBlock(md, { damage: false });

const P = "stand-features";
const E = "stand-effects";
const PF2E = {
    eidolon: "Compendium.pf2e.classfeatures.Item.qOEpe596B0UjhcG0",
    summonerSpellcasting: "Compendium.pf2e.classfeatures.Item.gWcN75VNpSZ4FqNb",
    spellRepertoire: "Compendium.pf2e.classfeatures.Item.1RfnAiyQ5FR7vnuH",
    signatureSpells: "Compendium.pf2e.classfeatures.Item.VKRjmXxBFLrJK01c",
    instantManifestation: "Compendium.pf2e.classfeatures.Item.H0iWhiyP0QqgmAKs",
    // (2026-12-07) the eidolon's unarmed proficiency steps (5th, 13th): a stand's are 7th and 15th (the builder); no rules, grant nothing
    eidolonUnarmedExpertise: "Compendium.pf2e.classfeatures.Item.pda6iUaU9waXId5Q",
    eidolonUnarmedMastery: "Compendium.pf2e.classfeatures.Item.NIzHfVcVMhDmvA49",
    // (2026-12-11 Cole: the summoner's spell proficiency steps at 9th and 17th; the stand DC's own come at 11th and 17th, from Stand User)
    expertSpellcaster: "Compendium.pf2e.classfeatures.Item.cD3nSupdCvONuHiE",
    masterSpellcaster: "Compendium.pf2e.classfeatures.Item.l1InYvhnQSz6Ucxc",
    actTogether: "Compendium.pf2e.actionspf2e.Item.2KV87ponbWXgGIhZ",
    shareSenses: "Compendium.pf2e.actionspf2e.Item.3ZzoI9MTtJFd1Kjl",
};
const link = (pack, slug, label) => `@UUID[${uuidFor(pack, slug)}]{${label}}`;

const TYPES = [
    {
        name: "Close-Range Power Stand",
        userSkills: ["athletics", "intimidation"],
        size: "Medium or Small",
        attacks: "fist (bludgeoning), kick (bludgeoning)",
        attributes: "Con +2, Int –1, Wis +1, Cha +1",
        skills: "Athletics, Intimidation",
        senses: "low-light vision",
        grades: "Power or Speed must take the A. Range can't be A or B, so the stand stays close.",
        examples: "Star Platinum, Crazy Diamond, The World",
        gameplay:
            "You fight side by side with your stand and hit hardest within 10 feet (Point-Blank Power, Point-Blank Fury). The type feats make you a reactive brawler: Bullet Catch (4) can stop a shot on a successful check, Retaliation Rush (6) answers a Strike that hits you within 10 feet, Undying Barrage (12) improves rushes and pushes foes back, and Stolen Seconds (14) gives a once-a-day extra turn. Of the class feats, Barrage Rush, Stand Guard and Golden Spirit fit best. The price is that you and your stand stay close together, right where area attacks and flanking hurt. **Pick this if** you want to punch hard up close and live in the thick of the fight.",
        initial: ["Point-Blank Power", "From 5th through 10th level, your stand’s AC is 1 lower than the usual Stand AC. At 11th level, it uses the usual Stand AC again. While your stand is within 10 feet of you, its primary attack gains the forceful trait (or +1 status bonus to damage if it already has forceful). Beyond 10 feet it uses its Power grade as one step lower. Forceful counts the attacks you and your stand make this turn together, like the multiple attack penalty."],
        seventh: ["Point-Blank Fury", "Stand Strikes deal 1 extra damage die against creatures adjacent to you."],
        thirteenth: ["Blinding Speed", "Once per round, the stand can use a reaction to Strike a creature that enters its reach, while the stand is within 10 feet of you."],
        actions: [["blinding-speed", 13]],
    },
    {
        name: "Long-Range Stand",
        userSkills: ["stealth", "survival"],
        size: "Medium or Small",
        attacks: "tendril (bludgeoning), whip (slashing)",
        attributes: "Con +0, Int +1, Wis +2, Cha +0",
        skills: "Stealth, Survival",
        senses: "darkvision",
        grades: "Range and Precision are both A (1 mile tether; the long-range stand's spread is A, A, C, C, C, E, its Durability rising to B at 17th level). Power can't be above C.",
        examples: "Hierophant Green, Hermit Purple",
        gameplay:
            "You stay back while your stand scouts and fights far away. Remote Eyes lets you Seek and Point Out within the tether. Far Eyes shares senses at any distance from 7th. Remote Strike (free at 8th) reaches 120 feet, with a d4 beyond 60 feet. Power is capped at C. Distant Precision (1) adds a damage die against foes that aren't next to you (more from 5th, 15th and 17th), rewarding you for staying back. Your Stand Ability carries more of the load, so Second Wind of Will and Ability Mastery are strong class feats, and Precise Hands lets it pick locks or treat allies from afar. Remote Eyes leaves you off-guard until your next turn. The Stand Senses feat leaves you blinded and off-guard while using it. **Pick this if** you want to scout, strike from safety and win with information and your Stand Ability.",
        initial: ["Remote Eyes", "You can Seek and Point Out through the stand's senses anywhere in its range. While you do, you're off-guard in your own body until your next turn. Distant Precision: the stand's Strikes deal 1 extra damage die against creatures that aren't adjacent to you (2 extra dice from 5th level, 3 from 15th, 4 from 17th)."],
        seventh: ["Far Eyes", "Stand range doubles and you share its senses at any distance."],
        thirteenth: ["Long Arm", "You can Manifest the stand anywhere in its range, and your Stand Ability's range doubles."],
        // (12-19, Astra round 11) the Remote Strike feat says a long-range stand gains it for free at 8th level
        feats: [["remote-strike", 8]],
    },
    {
        name: "Automatic Stand",
        userSkills: ["athletics", "stealth"],
        size: "Small or Tiny",
        attacks: "ram (bludgeoning), bite (piercing)",
        attributes: "Con +3, Int –2, Wis +1, Cha +1",
        skills: "Athletics, Stealth",
        senses: "program sense (imprecise, 60 feet, for the one stimulus its program tracks)",
        grades: "Durability must be B. Precision must be E (D from 13th level).",
        examples: "Sheer Heart Attack, Black Sabbath, Notorious B.I.G",
        gameplay:
            "You set the stand loose on a program and let it hunt while you do other things. It acts even on turns you don't Act Together, Mark points it at the enemy that matters, Feed the Program trades one of your actions for a second stand action, Set Program (6) sends it beyond your range without sharing damage, Relentless Program and Undying Program make it hard to stop out of your sight, and from 7th a Set Program stand turns Autonomous: nearly impossible to beat head-on, so enemies have to starve its program or come for you. Its Precision is low and it attacks allies who match the program, so choosing the program and keeping allies clear is the skill. Stand Cry helps nearby allies. Stand Guard requires an adjacent stand. **Pick this if** you want a relentless hunter that keeps up pressure without your attention, and you're happy to manage the risk to your allies.",
        initial: [
            "Program",
            "When you Manifest the stand, give it one program: heat, movement, the creature that last damaged you, or a marked creature. You gain the Mark and Feed the Program actions. On a turn you don't Act Together, the stand still spends 1 action at the end of your turn to Stride toward or Strike the nearest creature that matches, allies included. To call it off: if no creature matching the program is within the stand's senses, spend 1 action (concentrate) on your turn to end or swap the program. Otherwise it takes 2 actions (concentrate) to force it to stop. The stand stays manifested either way. Once the end-of-turn action starts it can't be stopped, so plan before you end your turn. The Set Program feat is stricter: that stand can't be recalled until no matching target remains, except by spending 3 actions to force it to stop. Its program actions are your shared actions.",
        ],
        seventh: ["Relentless Program", "Out of your sight, the stand stops sharing damage with you: it has its own Hit Points equal to 5 × your level (damage to it doesn't reach you) and gains +2 to saves. **Autonomous:** while it runs a Set Program (the Set Program feat), it also gains resistance to all damage equal to twice your level (half that against force, spirit and ghost touch), immunity to mental, fear and death effects and to grabbed, restrained, paralyzed, slowed and stunned, +3 to hit, Strikes that roll damage dice equal to your level (minimum 8), and it never retreats. An Autonomous stand out of your sight tracks its own multiple attack penalty. When an Autonomous stand is destroyed, it reforms at the start of its own next turn with half its Hit Points. While you're out of its sight you can't Act Together with it, but Feed the Program still works from any distance (your action gives it a second action that turn). **Starving the program:** if no creature matching its program is within its 60-foot program sense at the start of its turn, it is dormant and does nothing that turn; after 2 dormant turns in a row it unmanifests. **The user:** if you are knocked out, killed or forced to call it off, it loses these benefits and unmanifests."],
        thirteenth: ["Undying Program", "When your stand is destroyed while out of your sight, it reforms at the start of your next turn with full Hit Points, even if you are out of its range. An Autonomous stand (Set Program) reforms at the start of its own next turn with full Hit Points, every time: only starving the program or dealing with you ends it."],
        actions: ["mark", "feed-the-program"],
    },
    {
        name: "Colony Stand",
        userSkills: ["acrobatics", "thievery"],
        size: "Medium (made of Tiny units)",
        attacks: "many hands (bludgeoning), tiny weapons (piercing)",
        attributes: "Con +1, Int +0, Wis +1, Cha +1",
        skills: "Acrobatics, Thievery",
        senses: "low-light vision",
        grades: "Speed must take the A. Power can't be above D before 11th level, or above C after.",
        examples: "Harvest, Bad Company, Sex Pistols",
        gameplay:
            "Your stand is a swarm of tiny units that gets everywhere. It shares spaces with enemies, flanks from inside them and does two small jobs with one action. Swarm Split (2) puts it in two places, Spread Thin shrugs off physical damage from 7th level, Overwhelm (7) hits everyone in a 10-foot burst within 30 feet (15 feet at 13), allies included, and Endless Colony (16) brings lost units back. Area damage is its weakness. Precise Hands and Barrage Rush are good class feats for it. **Pick this if** you want to control space, set up flanks and handle many small tasks at once, and can keep the swarm out of area attacks.",
        initial: ["Many Hands", "The stand can share spaces with other creatures, flank from inside an enemy's space, and Interact twice with a single action as long as both are within its reach. It has weakness to area damage equal to half your level (minimum 1). From 7th level, Spread Thin: the stand's ghostly resistance against bludgeoning, piercing and slashing damage (area damage included) increases by a quarter of your level (minimum 1)."],
        seventh: ["Overwhelm", "The stand fills a 10-foot burst within 30 feet of it and its Strike hits everyone there, allies included (basic Reflex instead of an attack roll). It counts as one attack for the multiple attack penalty you and your stand share, but the penalty doesn't apply to the save."],
        thirteenth: ["Swarm Tide", "Overwhelm's burst grows to 15 feet."],
        // (12-19, Cole: "Overwhelm ... no action costs apparent"; the working sim plays it as 2 actions, classes.js 866–872; Astra's ruling)
        actions: [["overwhelm-burst", 7]],
    },
    {
        name: "Bound Stand",
        userSkills: ["crafting", "thievery"],
        size: "the size of its vessel (minimum Tiny)",
        attacks: "the vessel's form (blade, wheel, hull)",
        attributes: "Con +2, Int +0, Wis +1, Cha +0",
        skills: "Crafting, Thievery",
        senses: "low-light vision",
        grades: "Durability must be A or B. Speed can't be A.",
        examples: "Anubis, Emperor, Strength, Wheel of Fortune",
        gameplay:
            "Your stand lives inside an object: a weapon, a tool, later a vehicle. You fight with the bound weapon using the stand's numbers, Hidden in Plain Sight (4) lets it ambush from inside objects, Vessel Bond lets you act through it anywhere in range, and Living Vessel lets it jump between objects. Vessel Guard lets the vessel take blows for you, and it can't be disarmed while the stand is out, but if the vessel is broken the stand shuts off. Stand Guard and Precise Hands fit well. **Pick this if** you want a haunted-weapon or living-object fantasy built on ambushes and object tricks.",
        initial: ["Vessel", "Each day, bind the stand to one object you hold or touch. When you Strike with a bound weapon, you can use the stand's attack modifier and damage, and from 17th level the weapon's damage die is two sizes larger (to a maximum of d12). This is an exception to the usual limit of one increase; other effects that increase the weapon's damage die size don't stack with it. At 20th level, your Strikes with the bound weapon deal one additional die of damage of the weapon's damage die size; this die doesn't count as a weapon damage die for other effects. Your Strikes with the vessel count as the stand's unarmed attacks for Boost Eidolon (Effect: Boost Eidolon (Vessel)). Act Together works as normal: the stand's single action is the vessel acting. While you hold the vessel, the stand acts from your space, for example a second Strike with the vessel at the stand's numbers (it swings itself, so this Strike takes a –2 penalty) or a Stand Ability action. When the vessel isn't in your hands (set down, a vehicle, or an object it hides in with Hidden in Plain Sight), the stand acts from the vessel's space, which must be within your reach until 7th level (Vessel Bond). If the vessel is destroyed or taken from you, the stand unmanifests until you Manifest it into a new vessel. While the stand is manifested, the vessel can't be disarmed or taken from you against your will. The vessel has Hardness equal to your level. An attack on the vessel itself (such as a Sunder) treats it as an object: its Hardness reduces the damage, and the stand's ghostly resistance doesn't apply. Vessel Guard: reaction, once per round, when a Strike hits you, the vessel takes the blow and you reduce the damage by the vessel's Hardness."],
        seventh: ["Vessel Bond", "You act through the vessel anywhere in range: when you Act Together, a vessel that isn't in your hands can take the stand's action from anywhere within your stand's Range."],
        thirteenth: ["Living Vessel", "Spend 1 action to move the stand into a new object, or bind it to a vehicle."],
        actions: ["vessel-guard", ["living-vessel", 13]],
    },
    {
        name: "Integrated Stand",
        userSkills: ["acrobatics", "athletics"],
        size: "your size",
        attacks: "fist (bludgeoning), body weapon (as the stand's form)",
        attributes: "Con +2, Int +0, Wis +0, Cha +1",
        skills: "Acrobatics, Athletics",
        senses: "your senses",
        grades: "Range must be E. Durability can't be E.",
        examples: "Oasis, Catch the Rainbow",
        gameplay:
            "You wear your stand and fight as one body. While merged, your own unarmed Strikes use its numbers, you share its ghostly resistance, Second Skin adds Athletics, Stand Armor (8) turns its Durability into defense, and Full Merge lets you split Act Together's actions freely. Separate to flank or scout within your 10-foot tether. Barrage Rush, Stand Guard and Golden Spirit are good class feats for it. **Pick this if** you want to do the fighting yourself, with one sturdy body to protect instead of two.",
        initial: ["Worn Stand", "Spend 1 action to merge the stand with you, or to separate it into an adjacent space. While merged, it shares your space, your unarmed Strikes use the stand's attack modifier and damage, and Act Together actions happen from your space. You can still Act Together while merged: the stand's action happens from your space, through your body (a Strike with its numbers, a Stand Ability, or another stand action), and if it Strides it carries you with it. While merged, you share the stand's ghostly body: you gain its ghostly resistance (half your level, minimum 1; three quarters of your level from 17th; to all damage except force, spirit, ghost touch and area damage)."],
        seventh: ["Second Skin", "While merged, you gain +1 status bonus to Athletics."],
        thirteenth: ["Full Merge", "Once per turn, when you Act Together, you and the stand can split the actions any way you like (for example 2 and 2, or 3 and 1), but the stand can't leave your space that round."],
        actions: ["worn-stand"],
    },
    {
        name: "Evolving Stand",
        userSkills: ["occultism", "choice"],
        size: "Medium or Small (each Act can change it)",
        attacks: "fist (bludgeoning), tail (bludgeoning)",
        attributes: "Con +1, Int +1, Wis +1, Cha +0",
        skills: "Occultism, plus one skill of your choice",
        senses: "low-light vision",
        grades: "the evolving stand's starting spread is fixed: Precision B, Power D, Durability D, Speed C, Range E, Potential A. Each Act can use its own spread with the same letters.",
        examples: "Echoes Acts 1 to 3, Tusk Acts 1 to 4",
        gameplay:
            "Your stand grows into new Acts, each a different Stand Ability from the same theme, and you switch between them for 1 action. It has no type-only feats. Act Two raises Power to A. Act Three improves Durability and adds +1 to Strike attack rolls. You get the most Stand Abilities (three by 15th level) and each Act makes the stand stronger, and it can retrain evolution feats or swap stat grades as you level. Class feats that power up Stand Abilities (Second Wind of Will, Ability Mastery, Stand Apex) give it the most value. **Pick this if** you want the biggest toolbox and like solving each problem with the right Act more than raw fighting power.",
        initial: ["Growing Spirit", "When you gain a level, you can retrain one evolution feat or swap two of your stand's stat grades."],
        seventh: ["Act Two", "A second Stand Ability from Act One's theme, with every step up to your level. Switching Acts takes 1 action. Each Act also strengthens the stand: Act Two raises its Power to A."],
        thirteenth: ["Act Three", "A third Stand Ability from the same theme. Act Three raises the stand's Durability one step, and the stand's Strikes gain a +1 bonus to attack rolls."],
        levels: { seventh: 7, thirteenth: 15 },
        actions: ["switch-acts"],
    },
    {
        // (2026-12-08 Cole: variant types adopted with their exclusives; as the sim played them: Suicidal uses your own AC plus the
        // Durability guard, Useless is trained in light and medium armor (expert at 13th).)
        name: "Suicidal Stand",
        userSkills: ["intimidation", "stealth"],
        variant: true,
        size: "Medium or Small",
        attacks: "claw (slashing), grasp (bludgeoning)",
        attributes: "Con +2, Int –1, Wis +1, Cha +1",
        skills: "Intimidation, Stealth",
        senses: "darkvision, lifesense (imprecise) 30 feet",
        grades: "Durability must be A or B. Potential must be E, because nobody is left to grow it. Range does nothing for you: there's no user to stretch away from.",
        examples: "Notorious B.I.G., Anubis, Cheap Trick, Les Feuilles",
        gameplay:
            "Your user is dead, killed by you, by the Arrow or by something you were made to do, and you carry on alone. You play the stand itself: one body, with no Act Together and no user to protect. Your Strikes and Stand Ability use the stand's numbers. Possession (7) lets you ride and fight through another creature, like Anubis in a wielder's hand or Cheap Trick on a host's back, and Undying Remnant (13) brings you back once a day the way Notorious B.I.G. came back. The type feats lean into it: Hitch a Ride (4), Feeding Remnant (6), Parasite Guard (12) and The Hand That Draws Me (14). Its exclusive Stand Ability is Speed Eater. The price: ordinary people see only a ghost, you're harder to heal, and hosts suffer for carrying you. **Pick this if** you want to play a haunting: a lone, hard-to-kill spirit that wears other people.",
        initial: ["Remnant", "You are the stand, with no user. You use your class Hit Points as your own and have the Ghostly Stand Body yourself (ghostly resistance, ghost touch fists). Your Strikes and Stand Ability use the stand's attack modifier, damage and stand DC. Your AC is your own, and you always have your stand's Durability guard bonus, as if your stand were adjacent to you. You don't have Act Together or the shared-actions rules. Each turn you get your 3 actions plus 1 free Step or Stride, since you never wait on a user.\n\nCreatures that aren't stand users see you as a ghost: a pale, blurred figure they can locate but can't make out, whose voice reaches them only as a whisper like wind. You aren't concealed or hidden from them. Stand users see and hear you normally. Healing from anyone else restores only half as many Hit Points; your own Stand Ability and Refocus heal you as normal.\n\n**One body.** Anything a Stand Ability says your stand does, you do. \"You or your stand\" and \"you and your stand\" mean you, counted once. Ranges and areas measured from your stand are measured from you, and \"within your stand's reach\" is your reach. An action an ability gives your stand comes out of your own 3 actions. If an ability says it can't target you or your stand, it can't target you. Five abilities change further: **Erasure**'s pull toward the stand becomes a 20-ft move in a straight line through the space you just erased (this doesn't trigger reactions); **Shed Armor**'s ally adjacent to your stand is an ally adjacent to you; **Flame**'s melee retaliation happens at most once per round; **Slow Shot** uses your own Strike with a bow, crossbow or sling you wield, at your stand's proficiency; and **Nutrient Drain**'s 17th-level step has you fade and reappear within 30 ft of the scented creature. While you Possess a host, abilities that need touch can touch the host or anything the host touches.\n\n**Price:** half healing from others, a ghost's voice to ordinary people, and one body."],
        seventh: ["Possession", "2 actions (manipulate): enter an adjacent creature or held object. A willing or unconscious creature takes no save; an unwilling one attempts a Will save against your stand DC (incapacitation), and on a success it's immune for 1 day. While inside a creature, you share its space and move with it, and you can Strike through its body with your numbers or its weapon's damage die. Area effects that hit the host also hit you. Damage the host takes is split: the host takes half and you take the other half. Leaving takes 1 action. An unwilling host attempts the save again at the end of each of its turns; the first success throws you out into an adjacent space, stunned 1. **Price:** each hour a living host carries you, it takes the drained 1 condition (it ends 1 day after you leave)."],
        thirteenth: ["Undying Remnant", "Once per day, when you would drop to 0 Hit Points, you scatter instead: you leave the map and reform at the start of your next turn in a space within 30 feet, with half your Hit Points. From 17th level, you reform with three quarters of your Hit Points."],
        actions: [["possession", 7], ["leave-host", 7]],
    },
    {
        name: "Useless Stand",
        userSkills: ["diplomacy", "choice"],
        variant: true,
        size: "Small or Tiny",
        attacks: "none (it can't Strike)",
        attributes: "Con +0, Int +1, Wis +1, Cha +2",
        skills: "Diplomacy, plus one skill of your choice",
        senses: "low-light vision",
        grades: "The useless stand's spread is A, B, C, C, E, E: Power and Durability are both E, and Precision must be A or B (it reads, points out and encourages).",
        examples: "Hey Ya!, Dragon's Dream, Manhattan Transfer, Mandom",
        gameplay:
            "Your stand is a cheerleader, a compass or a sniper's spotter, and you do the fighting yourself. You train weapons and armor like a martial character, and your stand spends its action on Read the Flow, a small edge for you or an ally. Lucky Streak (7) and Flow Reversal (13) cover the luck and rewind kinds of stand. The type feats are Spotter (4), It Wasn't Me (6), Six-Second Duelist (12) and Feng Shui Fighter (14), and its exclusive Stand Ability is House Rules. The price is that your stand never hits anything, so your damage depends on your weapon and your own build. **Pick this if** you want to be the hero yourself, with a stand that tags along and helps.",
        initial: ["Self-Made", "Your stand can't Strike, so it has no attacks, and foes usually ignore it. While it's within 10 feet of you, it calls out what's coming: you and allies within 10 feet of it gain a +1 circumstance bonus to saving throws against area effects. You become trained in all martial weapons and in light armor. Your weapon and unarmed proficiency becomes expert at 5th level and master at 13th (you never reach legendary), and your armor proficiency becomes expert at 15th. Your Stand Ability comes from you, not the stand: its ranges are measured from you. **Read the Flow** (1 action, your stand's action when you Act Together, or your own action): the stand points out a lucky line. Choose a creature within 30 feet of the stand; you or one ally gets a +1 circumstance bonus to the next attack roll or skill check against it before the start of your next turn.\n\n**You wield the power.** If your stand lacks the means to use a Stand Ability, feat or destiny benefit, you use it in the stand's place. Make its Strikes with your weapon or unarmed attack, using your reach or range, attack modifier and damage. Effects tied to its Strikes, hits or defeating a foe apply to yours. Pay the same costs and keep the same triggers, limits, Price and multiple attack penalty. Nothing happens twice. Your stand still does what it can, such as touching or carrying something. This rule never bypasses a temporary restriction, a prerequisite or an explicit exception. Minions or creations that use \"your stand's Strike\" use your best weapon Strike instead (its attack modifier and damage dice, without weapon specialization). **Lucky Break.** Your ordinary Strikes deal damage as usual and never apply bad luck. Instead, you gain **Tear Cutter** [two-actions] (2 actions). Make a weapon or unarmed Strike. It deals no damage. On a hit, apply Tear Cutter and its upgrades. This counts as one attack for your multiple attack penalty. You also use Give Luck yourself. Choose a willing ally other than yourself and measure from your space.\n\n**Price (Dragon's Dream):** the stand is neutral. If you use Read the Flow on the same creature two turns in a row, that creature gets a +1 circumstance bonus to its next attack roll against you."],
        seventh: ["Lucky Streak", "**Frequency** once per combat (twice from 15th level, but not twice in the same round).\n\nWhen you fail an attack roll or a saving throw by 2 or less, the stand cheers and you reroll it (fortune); you must use the second result."],
        thirteenth: ["Flow Reversal", "Reaction, once per day. **Trigger** You or an ally within 30 feet of the stand is hit by a Strike. The stand rewinds the moment: the Strike is made again from the start, and the target gets a +2 circumstance bonus to AC against it. Alternatively, if it was your Strike that missed, the stand nudges the shot: reroll it at a –2 penalty, keeping the new result."],
        actions: ["read-the-flow", ["lucky-streak", 7], ["flow-reversal", 13]],
    },
];

const ordinal = (n) => (n === 1 ? "1st" : n === 2 ? "2nd" : n === 3 ? "3rd" : `${n}th`);
function typeFeature(t, which, level) {
    // (2026-11-27: a type can move its 7th or 13th feature — t.levels, e.g. the evolving stand's Acts at 5th and 11th.)
    level = t.levels?.[which] ?? level;
    const [name, text] = t[which];
    const rules = [];
    let description = enrichBlockNoDice(text);
    if (t.name === "Evolving Stand" && level > 1) {
        const flag = which === "seventh" ? "actTwo" : "actThree";
        rules.push(
            { key: "ChoiceSet", flag, prompt: "Choose a Stand Ability from Act One's theme", choices: { itemType: "feat", filter: ["item:tag:stand-ability"] }, adjustName: false },
            { key: "GrantItem", uuid: `{item|flags.system.rulesSelections.${flag}}` },
        );
    }
    // (12-19, Astra round 11) Self-Made: martial weapons and light armor at 1st; weapons and unarmed expert at 5th, master at 13th;
    // armor (light and unarmored) expert at 15th
    if (name === "Self-Made") {
        const up = (path, value, lv) => ({ key: "ActiveEffectLike", mode: "upgrade", path, value, ...(lv > 1 ? { predicate: [{ gte: ["self:level", lv] }] } : {}) });
        rules.push(up("system.proficiencies.attacks.martial.rank", 1, 1), up("system.proficiencies.defenses.light.rank", 1, 1));
        for (const [lv, rank] of [[5, 2], [13, 3]]) for (const cat of ["simple", "martial", "unarmed"]) rules.push(up(`system.proficiencies.attacks.${cat}.rank`, rank, lv));
        for (const cat of ["light", "unarmored"]) rules.push(up(`system.proficiencies.defenses.${cat}.rank`, 2, 15));
    }
    if (name === "Second Skin") description += `<p>${link(E, "effect-worn-stand", "Effect: Worn Stand")} includes this bonus once you're 7th level.</p>`;
    return feat(P, {
        name,
        slug: slugify(name) in ACTIONS ? `${slugify(name)}-feature` : undefined,
        level,
        traits: ["summoner", "stand"],
        tags: ["stand-type-feature"],
        description: `<p><em>${t.name} feature, ${ordinal(level)} level.</em></p>${description}`,
        rules,
    });
}

const ACTIONS = {
    mark: action(P, {
        name: "Mark",
        actions: 1,
        traits: ["concentrate", "stand"],
        description: enrichBlockNoDice(
            "**Requirements** Your automatic stand (or sub-stand) is manifested.\n\nMark a creature you can see. If the stand's program is \"a marked creature\", it pursues that creature until it dies or you Mark another.",
        ),
    }),
    "feed-the-program": action(P, {
        name: "Feed the Program",
        actions: 1,
        traits: ["concentrate", "stand"],
        frequency: { max: 1, per: "turn" },
        description: enrichBlockNoDice(
            "**Frequency** once per turn\n\n**Requirements** Your automatic stand (or sub-stand) is manifested.\n\nThe stand's end-of-turn action becomes 2 actions this turn (for example Stride and Strike). Its program actions are your shared actions.",
        ),
    }),
    "worn-stand": action(P, {
        name: "Worn Stand",
        actions: 1,
        traits: ["concentrate", "stand"],
        selfEffect: { uuid: uuidFor(E, "effect-worn-stand"), name: "Effect: Worn Stand" },
        description: enrichBlockNoDice(
            "**Requirements** You have an integrated stand.\n\nMerge the stand with you, or separate it into an adjacent space. While merged, it shares your space, your unarmed Strikes use the stand's attack modifier and damage, and Act Together actions happen from your space. You can still Act Together while merged: the stand's action happens from your space, through your body (a Strike with its numbers, a Stand Ability, or another stand action), and if it Strides it carries you with it. While merged, you gain the stand's ghostly resistance (not against area damage).",
        ),
    }),
    "detach-sub-stand": action(P, {
        name: "Detach Sub-Stand",
        actions: 1,
        traits: ["concentrate", "stand"],
        selfEffect: { uuid: uuidFor(E, "effect-sub-stand-out"), name: "Effect: Sub-Stand Out" },
        description: enrichBlockNoDice(
            "**Cost** 1 Stand Point\n\n**Requirements** Your stand is manifested.\n\nYour stand releases a Tiny sub-stand in an adjacent space. It uses the Automatic stand's Program rules, including Mark, Feed the Program and calling it off. While the sub-stand is out, your main stand's Power grade counts one grade lower: apply the effect, and remove it when you call the sub-stand off.",
        ),
    }),
    // (0.5.9, Cole 12-08: type-feature actions on the Actions tab)
    "blinding-speed": action(P, {
        name: "Blinding Speed",
        actionType: "reaction",
        actions: null,
        traits: ["stand"],
        frequency: { max: 1, per: "round" },
        description: enrichBlockNoDice("**Frequency** once per round\n\n**Trigger** A creature enters your stand's reach while the stand is within 10 feet of you.\n\nYour stand Strikes the triggering creature."),
    }),
    "vessel-guard": action(P, {
        name: "Vessel Guard",
        actionType: "reaction",
        actions: null,
        category: "defensive",
        traits: ["stand"],
        frequency: { max: 1, per: "round" },
        description: enrichBlockNoDice("**Frequency** once per round\n\n**Trigger** A Strike hits you while you hold your stand's vessel.\n\nThe vessel takes the blow: reduce the damage by the vessel's Hardness (equal to your level)."),
    }),
    "living-vessel": action(P, {
        name: "Living Vessel",
        actions: 1,
        category: "interaction",
        traits: ["concentrate", "stand"],
        description: enrichBlockNoDice("**Requirements** You have a bound stand.\n\nMove the stand into a new object, or bind it to a vehicle."),
    }),
    "read-the-flow": action(P, {
        name: "Read the Flow",
        actions: 1,
        traits: ["concentrate", "stand"],
        description: enrichBlockNoDice("**Requirements** You have a useless stand.\n\nYour stand's action when you Act Together, or your own action: the stand points out a lucky line. Choose a creature within 30 feet of the stand. You or one ally gets a +1 circumstance bonus to the next attack roll or skill check against it before the start of your next turn (+2 with Feng Shui Fighter).\n\n**Price (Dragon's Dream)** If you use Read the Flow on the same creature two turns in a row, that creature gets a +1 circumstance bonus to its next attack roll against you."),
    }),
    "lucky-streak": action(P, {
        name: "Lucky Streak",
        actionType: "free",
        actions: null,
        category: "defensive",
        traits: ["fortune", "stand"],
        frequency: { max: 1, per: "round" },
        description: enrichBlockNoDice("**Frequency** once per round; once per combat (twice per combat from 15th level)\n\n**Trigger** You fail an attack roll or a saving throw by 2 or less.\n\nThe stand cheers and you reroll the triggering roll. You must use the second result."),
    }),
    "flow-reversal": action(P, {
        name: "Flow Reversal",
        actionType: "reaction",
        actions: null,
        category: "defensive",
        traits: ["stand"],
        frequency: { max: 1, per: "day" },
        description: enrichBlockNoDice("**Frequency** once per day\n\n**Trigger** You or an ally within 30 feet of the stand is hit by a Strike, or your own Strike misses.\n\nThe stand rewinds the moment: the Strike is made again from the start, and the target gets a +2 circumstance bonus to AC against it. If it was your Strike that missed, the stand nudges the shot instead: reroll it at a –2 penalty, keeping the new result."),
    }),
    "overwhelm-burst": action(P, {
        name: "Overwhelm",
        slug: "overwhelm-burst",  // (the 7th-level feature keeps the slug "overwhelm" and its id)
        actions: 2,
        category: "offensive",
        traits: ["stand"],
        description: enrichBlockNoDice("**Requirements** You have a colony stand.\n\nChoose a point within 30 feet of your stand. Your stand's Strike hits each creature in a 10-foot burst there, allies included: each takes your stand's Strike damage with a basic Reflex save against your stand DC instead of an attack roll. It counts as one attack for the multiple attack penalty you and your stand share, but the penalty doesn't apply to the save.\n\n**Swarm Tide (13th)** The burst grows to 15 feet."),
    }),
    possession: action(P, {
        name: "Possession",
        actions: 2,
        category: "interaction",
        traits: ["manipulate", "stand"],
        description: enrichBlockNoDice("**Requirements** You are a suicidal stand.\n\nEnter an adjacent creature or held object. A willing or unconscious creature takes no save; an unwilling one attempts a Will save against your stand DC (incapacitation), and on a success it's immune for 1 day. While inside a creature, you share its space and move with it, and you can Strike through its body with your numbers or its weapon's damage die. Area effects that hit the host also hit you. Damage the host takes is split: the host takes half and you take the other half. An unwilling host attempts the save again at the end of each of its turns; the first success throws you out into an adjacent space, stunned 1.\n\n**Price** Each hour a living host carries you, it takes the drained 1 condition (it ends 1 day after you leave)."),
    }),
    "leave-host": action(P, {
        name: "Leave Host",
        actions: 1,
        category: "interaction",
        traits: ["stand"],
        description: enrichBlockNoDice("**Requirements** You are inside a host with Possession.\n\nYou leave the host into an adjacent space."),
    }),
    "switch-acts": action(P, {
        name: "Switch Acts",
        actions: 1,
        traits: ["concentrate", "stand"],
        description: enrichBlockNoDice(
            "**Requirements** You have an evolving stand with at least two Acts.\n\nYour stand changes to another Act it has unlocked. Only the current Act's Stand Ability works until you switch again; the stand's stat grades can change with it.",
        ),
    }),
};

// (2026-12-09 Cole 00:25Z: stand users are trained in their type's two skills at 1st, like a summoner with its eidolon's — AoN Classes.aspx?ID=77
// "Trained in one or more skills determined by your eidolon"; Evolving and Useless pick their second.)
const cap = (w) => w[0].toUpperCase() + w.slice(1);
function userSkillsText(t) {
    const [a, b] = t.userSkills;
    const both = b === "choice" ? `${cap(a)} and one other skill of your choice` : `${cap(a)} and ${cap(b)}`;
    return `You're trained in ${both}, your stand type's skills. If you're already trained in one of them, you become trained in another skill of your choice instead.`;
}
function userSkillRules(t) {
    return t.userSkills.map((sk) => sk === "choice"
        ? [{ key: "ChoiceSet", choices: { config: "skills" }, flag: "standTypeSkill", prompt: "Choose a skill for your stand type" }, { key: "ActiveEffectLike", mode: "upgrade", path: "system.skills.{item|flags.pf2e.rulesSelections.standTypeSkill}.rank", value: 1 }]
        : [{ key: "ActiveEffectLike", mode: "upgrade", path: `system.skills.${sk}.rank`, value: 1 }]).flat();
}

export function standFeatures() {
    const items = [...Object.values(ACTIONS)];
    const typeItems = [];
    for (const t of TYPES) {
        const initial = typeFeature(t, "initial", 1);
        const seventh = typeFeature(t, "seventh", 7);
        const thirteenth = typeFeature(t, "thirteenth", 13);
        items.push(initial, seventh, thirteenth);
        const desc = [
            `<p><strong>Traits</strong> Eidolon, Stand · <strong>Size</strong> ${t.size} · <strong>Suggested Attacks</strong> ${t.attacks}</p>`,
            `<p><strong>Stand Attributes</strong> ${t.attributes} · <strong>Skills</strong> ${t.skills} · <strong>Senses</strong> ${t.senses} · <strong>Speed</strong> 25 feet</p>`,
            `<p><strong>Grades</strong> ${t.grades}</p>`,
            `<p><strong>Examples</strong> ${t.examples}</p>`,
            `<hr />${enrichBlockNoDice(t.gameplay)}<hr />`,
            `<p><strong>Skills (1st)</strong> ${userSkillsText(t)}</p>`,
            `<p><strong>Initial (1st)—${t.initial[0]}</strong> ${enrichBlockNoDice(t.initial[1]).replace(/^<p>|<\/p>$/g, "")}</p>`,
            `<p><strong>${ordinal(t.levels?.seventh ?? 7)}—${t.seventh[0]}</strong> ${enrichBlockNoDice(t.seventh[1]).replace(/^<p>|<\/p>$/g, "")}</p>`,
            `<p><strong>${ordinal(t.levels?.thirteenth ?? 13)}—${t.thirteenth[0]}</strong> ${enrichBlockNoDice(t.thirteenth[1]).replace(/^<p>|<\/p>$/g, "")}</p>`,
            t.actions ? `<p>Actions: ${t.actions.map((a) => [].concat(a)[0]).map((a) => `@UUID[${uuidFor(P, a)}]{${ACTIONS[a].name}}`).join(", ")}</p>` : "",
        ].join("\n");
        const typeItem = feat(P, {
            name: t.name,
            traits: ["summoner", "stand"],
            tags: ["stand-type"],
            description: desc,
            rules: [
                grantAtLevel(uuidFor(P, initial.system.slug), 1),
                grantAtLevel(uuidFor(P, seventh.system.slug), t.levels?.seventh ?? 7),
                grantAtLevel(uuidFor(P, thirteenth.system.slug), t.levels?.thirteenth ?? 13),
                ...(t.actions ?? []).map((a) => [].concat(a)).map(([a, lv = 1]) => grantAtLevel(uuidFor(P, a), lv)),
                ...(t.feats ?? []).map(([f, lv]) => grantAtLevel(uuidFor("stand-feats", f), lv)),
                { key: "RollOption", domain: "all", option: `stand-type:${slugify(t.name).replace(/-stand$/, "")}` },
                ...userSkillRules(t),
            ],
        });
        typeItems.push(typeItem);
        items.push(typeItem);
    }

    const manifest = action(P, {
        name: "Manifest Stand",
        actions: 1,
        traits: ["concentrate", "occult", "stand"],
        category: "interaction",
        description: enrichBlockNoDice(
            [
                "Your stand appears in an open space adjacent to you, and can then take a single action. If your stand was already manifested, you unmanifest it instead.",
                "The stand must stay within its Range grade of you (its tether: A 1 mile, B 500 feet, C 100 feet, D 30 feet, E 10 feet) and can't willingly go beyond it. If forced beyond that distance, or if you are reduced to 0 Hit Points or your stand is destroyed, the stand unmanifests, and you need to use Manifest Stand to manifest it again.",
            ].join("\n\n"),
        ),
    });
    items.push(manifest);

    const body = action(P, {
        name: "Ghostly Stand Body",
        actionType: "passive",
        actions: null,
        category: "defensive",
        traits: ["stand"],
        tags: ["stand-body"],
        description: enrichBlockNoDice(
            [
                "*Put this on your stand's actor, not on the Stand User. A suicidal stand has it on its own sheet.*",
                "A stand is ghostly. It has resistance to all damage equal to half its level (minimum 1), except force, spirit and ghost touch damage, and its unarmed Strikes have the ghost touch property, so stands hurt each other and ghosts at full strength.",
            ].join("\n\n"),
        ),
        rules: [
            { key: "Resistance", type: "all-damage", value: "max(1,floor(@actor.level/2))", exceptions: ["force", "ghost-touch", "spirit"] },
            { key: "AdjustStrike", mode: "add", property: "property-runes", value: "ghost-touch", definition: ["item:category:unarmed"] },
        ],
    });
    items.push(body);

    const transcendence = feat(P, {
        name: "Stand Transcendence",
        level: 17,
        traits: ["summoner", "stand"],
        description: enrichBlockNoDice("As Eidolon Transcendence, your stand raises one attribute modifier by 1. Your stand DC also becomes master (Master Stand)."),
    });
    const instinct = feat(P, {
        name: "Stand Instinct",
        level: 19,
        traits: ["summoner", "stand"],
        description: enrichBlockNoDice(
            "When you roll initiative, you can Manifest your stand as a free action. Once per round, when you Act Together, the stand can Stride 10 feet as part of the first action. This replaces Instant Manifestation.",
        ),
    });
    items.push(transcendence, instinct);

    const standRules = (eidolon = false) => [
            { key: "SpecialStatistic", slug: "stand", label: "Stand DC", type: "check", extends: "base-spellcasting", attribute: "cha" },
            { key: "ActiveEffectLike", mode: "upgrade", path: "system.proficiencies.spellcasting.rank", value: 2, predicate: [{ gte: ["self:level", 11] }] },
            { key: "ActiveEffectLike", mode: "upgrade", path: "system.proficiencies.spellcasting.rank", value: 3, predicate: [{ gte: ["self:level", 17] }] },
            { key: "ActiveEffectLike", mode: "add", path: "system.resources.focus.max", value: 2, priority: 10 },
            { key: "ActiveEffectLike", mode: "override", path: "flags.system.eidolon.tradition", value: "occult" },
            { key: "ChoiceSet", flag: "standType", prompt: "Choose your stand type", choices: { itemType: "feat", filter: ["item:tag:stand-type"] }, adjustName: false },
            { key: "GrantItem", uuid: "{item|flags.system.rulesSelections.standType}" },
            { key: "ChoiceSet", flag: "standAbility", prompt: "Choose your Stand Ability", choices: { itemType: "feat", filter: ["item:tag:stand-ability"] }, adjustName: false, allowNoSelection: true },
            { key: "GrantItem", uuid: "{item|flags.system.rulesSelections.standAbility}" },
            grantAtLevel(uuidFor(P, "manifest-stand"), 1),
            ...(eidolon ? [] : [grantAtLevel(PF2E.actTogether, 1, { allowDuplicate: false })]),  // (the Eidolon feature grants it on the eidolon path)
            ...(eidolon ? [] : [grantAtLevel(PF2E.shareSenses, 1, { allowDuplicate: false })]),  // (the Eidolon feature grants it on the eidolon path)
            grantAtLevel(uuidFor(P, "stand-transcendence"), 17),
            grantAtLevel(uuidFor(P, "stand-instinct"), 19),
            // (Shared HP 9 + Con a level: 1 less than the summoner's 10.)
            { key: "FlatModifier", selector: "hp", value: "-@actor.level", label: "Stand User (9 HP a level)" },
        ];
    const standUser = feat(P, {
        name: "Stand User",
        traits: ["summoner"],
        tags: ["stand-user"],
        img: "icons/magic/control/silhouette-aura-energy.webp",
        suppressedFeatures: [PF2E.eidolon, PF2E.summonerSpellcasting, PF2E.spellRepertoire, PF2E.signatureSpells, PF2E.instantManifestation, PF2E.eidolonUnarmedExpertise, PF2E.eidolonUnarmedMastery, PF2E.expertSpellcaster, PF2E.masterSpellcaster],
        description: [
            enrichBlockNoDice(
                [
                    "*Summoner class archetype.* Your eidolon is a Stand: a visible spirit of your own will with one unique power.",
                    "**You don't gain** an eidolon, the summoner's spellcasting (spell slots, spell repertoire and cantrips), Signature Spells, Instant Manifestation at 19th level, or Expert Spellcaster (9th) and Master Spellcaster (17th) (your stand DC becomes expert at 11th and master at 17th instead). This feature turns those off on your sheet. *Older characters:* new characters pick Stand Eidolon on the Summoner's Eidolon choice instead; this standalone feature is kept so existing Stand Users keep working.",
                    "**You keep** everything else in the summoner: shared Hit Points, Act Together, the tether rule (now set by your stand's Range grade), link spells, evolution feats, and every proficiency increase for you and your companion.",
                    "**Stand.** Choose a stand type below. Your stand keeps the eidolon's rules: shared HP (9 + your Constitution modifier per level, 1 less than a summoner's), eidolon proficiencies (its AC is 1 lower than an eidolon's at every level; a stand worn or held as one body with you lowers your AC by 1 instead; its unarmed attacks become expert at 7th level, or at 11th level for Close-Range Power, Automatic, and Colony Stands. It gains eidolon weapon specialization when those attacks become expert. All striking stands reach master at 15th level. Useless uses Self-Made instead), Str or Dex key attribute, two unarmed attacks (the Power grade shifts the primary attack's die one size up at A, one size down at D and E). Grade its six stats at creation (one A, one B, two C, one D, one E unless the type supplies a different spread). A stand with Durability A or B also guards you: while it's adjacent to you, you gain a +2 (A) or +1 (B) circumstance bonus to AC (a stand that shares your space as one body, merged or held, counts as adjacent for this). Give the stand's actor the Ghostly Stand Body feature.",
                    "**Stand Ability.** Pick one Stand Ability; its theme becomes your stand's theme. Observe its Price, triggers and limits. Surges normally cost 1 Stand Point. Saves use your **stand DC** of 10 + your level + rank bonus + Charisma modifier. The rank bonus is 2 when trained, 4 at expert (11th) and 6 at master (17th).",
                    "**Stand Points.** Your focus pool is called Stand Points. It starts at 2 (1 for link spells, 1 more replacing your spell slots), maximum 3. Stand User grants both starting points. Additional focus spells can increase this pool up to its maximum. Refocus regains 1. Link spells and Stand Ability surges share it.",
                    "**2nd level:** you must take Stand User Dedication as your 2nd-level class feat.",
                ].join("\n\n"),
            ),
            `<p>Granted: ${link(P, "manifest-stand", "Manifest Stand")}, @UUID[${PF2E.actTogether}]{Act Together}, @UUID[${PF2E.shareSenses}]{Share Senses}, ${link(P, "stand-transcendence", "Stand Transcendence")} (17th), ${link(P, "stand-instinct", "Stand Instinct")} (19th).</p>`,
        ].join("\n"),
        rules: standRules(),
    });
    // (2026-12-07) The Stand as an option on the Summoner's own Eidolon choice (PF2e's Eidolon feature offers every feat tagged
    // "summoner-eidolon", from any Item compendium). It must not suppress the Eidolon feature: PF2e's suppression also suppresses
    // everything that feature granted, this option included.
    const standEidolon = feat(P, {
        name: "Stand Eidolon",
        traits: ["summoner"],
        tags: ["summoner-eidolon", "stand-user"],
        img: "icons/magic/control/silhouette-aura-energy.webp",
        suppressedFeatures: [PF2E.summonerSpellcasting, PF2E.spellRepertoire, PF2E.signatureSpells, PF2E.instantManifestation, PF2E.eidolonUnarmedExpertise, PF2E.eidolonUnarmedMastery, PF2E.expertSpellcaster, PF2E.masterSpellcaster],
        description: [
            enrichBlockNoDice(
                [
                    "*Summoner class archetype.* Choose this as your eidolon on the Summoner's Eidolon choice. Your eidolon is a Stand: a visible spirit of your own will with one unique power.",
                    "**You don't gain** another eidolon, the summoner's spellcasting (spell slots, spell repertoire and cantrips), Signature Spells, Instant Manifestation at 19th level, the eidolon's unarmed expertise and mastery (your stand's come at 7th and 15th instead), or Expert Spellcaster (9th) and Master Spellcaster (17th) (your stand DC becomes expert at 11th and master at 17th instead). This option turns those off on your sheet. The module takes the Eidolon feature's Manifest Eidolon action off your sheet: use Manifest Stand instead.",
                    "**You keep** everything else in the summoner: shared Hit Points, Act Together, the tether rule (now set by your stand's Range grade), link spells, evolution feats, and every proficiency increase for you and your companion.",
                    "**Stand.** Choose a stand type below. Your stand keeps the eidolon's rules: shared HP (9 + your Constitution modifier per level, 1 less than a summoner's), eidolon proficiencies (its AC is 1 lower than an eidolon's at every level; a stand worn or held as one body with you lowers your AC by 1 instead; its unarmed attacks become expert at 7th level, or at 11th level for Close-Range Power, Automatic, and Colony Stands. It gains eidolon weapon specialization when those attacks become expert. All striking stands reach master at 15th level. Useless uses Self-Made instead), Str or Dex key attribute, two unarmed attacks (the Power grade shifts the primary attack's die one size up at A, one size down at D and E). Grade its six stats at creation (one A, one B, two C, one D, one E unless the type supplies a different spread). A stand with Durability A or B also guards you: while it's adjacent to you, you gain a +2 (A) or +1 (B) circumstance bonus to AC (a stand that shares your space as one body, merged or held, counts as adjacent for this). Give the stand's actor the Ghostly Stand Body feature.",
                    "**Stand Ability.** Pick one Stand Ability; its theme becomes your stand's theme. Observe its Price, triggers and limits. Surges normally cost 1 Stand Point. Saves use your **stand DC** of 10 + your level + rank bonus + Charisma modifier. The rank bonus is 2 when trained, 4 at expert (11th) and 6 at master (17th).",
                    "**Stand Points.** Your focus pool is called Stand Points. It starts at 2 (1 for link spells, 1 more replacing your spell slots), maximum 3. Stand User grants both starting points. Additional focus spells can increase this pool up to its maximum. Refocus regains 1. Link spells and Stand Ability surges share it.",
                    "**2nd level:** you must take Stand User Dedication as your 2nd-level class feat.",
                ].join("\n\n"),
            ),
            `<p>Granted: ${link(P, "manifest-stand", "Manifest Stand")}, @UUID[${PF2E.actTogether}]{Act Together}, @UUID[${PF2E.shareSenses}]{Share Senses}, ${link(P, "stand-transcendence", "Stand Transcendence")} (17th), ${link(P, "stand-instinct", "Stand Instinct")} (19th).</p>`,
        ].join("\n"),
        rules: standRules(true),
    });
    items.push(standUser, standEidolon);
    return items;
}

export { P as FEATURES_PACK };
