// (0.5.8, Cole 12-08: "Add the catalyst items") The Heaven Ascension catalysts (Manifest Will, Chapter 4) and the Saint's Corpse Part
// (Chapter 5), as equipment the GM hands out. Texts follow the book.
import { MODULE_ID, idFor, slugify } from "../tools/lib/items.mjs";
import { enrichBlock } from "../tools/lib/enrich.mjs";

const P = "stand-items";
// a Stand User (class feature, Stand Eidolon or the dedication) gains nothing from a part
const NOT_USER = [{ nor: ["feature:stand-user", "feat:stand-user", "feature:stand-eidolon", "feat:stand-eidolon", "feat:stand-user-dedication"] }];
const PUBLICATION = { title: "PF2e Stand Class Archetype (homebrew)", authors: "TheHolyCole", license: "ORC", remaster: true };
const MIGRATION = { version: 0.961, previous: null };
const HEAVEN = `@UUID[Compendium.${MODULE_ID}.stand-feats.Item.${idFor("stand-feats", "heaven-ascension-dedication")}]{Heaven Ascension Dedication}`;

function equipment(r) {
    const slug = r.slug ?? slugify(r.name);
    const _id = idFor(P, slug);
    return {
        _id,
        _key: `!items!${_id}`,
        name: r.name,
        type: "equipment",
        img: r.img,
        system: {
            slug,
            level: { value: r.level },
            traits: { value: r.traits, rarity: "unique", otherTags: ["stand-item", ...(r.tags ?? [])] },
            description: { value: enrichBlock(r.text, { damage: false }) },
            publication: PUBLICATION,
            _migration: MIGRATION,
            price: { value: {} },
            bulk: { value: r.bulk ?? 0.1 },
            quantity: 1,
            usage: { value: r.usage ?? "held-in-one-hand" },
            equipped: { carryType: r.usage === "other" ? "worn" : "held", handsHeld: r.usage === "other" ? 0 : 1 },
            rules: r.rules ?? [],
        },
        flags: { [MODULE_ID]: {} },
        ownership: { default: 0 },
    };
}

const CATALYST = (feat) =>
    `**Heaven catalyst.** A Stand User who has this in play meets the catalyst prerequisite of ${HEAVEN} (Chapter 4). When they take the dedication, the free destiny feat this catalyst sets is ${feat}.`;

const ITEMS = [
    equipment({
        name: "Stand Arrow",
        level: 12,
        traits: ["artifact", "magical", "occult"],
        tags: ["heaven-catalyst"],
        img: "icons/weapons/ammunition/arrow-broadhead-glowing-orange.webp",
        text: [
            "An ancient arrowhead mounted on a short shaft, carved with a beetle. A quest item the GM places in the campaign.",
            "**Requiem.** The Arrow earns its power when it pierces a stand: a Stand User whose stand the Arrow pierces in play has gained the catalyst.",
            CATALYST("Return to Zero or Soul Shuffle"),
        ].join("\n\n"),
        rules: [{ key: "RollOption", domain: "all", option: "heaven-catalyst:stand-arrow" }],
    }),
    equipment({
        name: "DIO's Bone",
        level: 12,
        traits: ["artifact", "magical", "occult", "unholy"],
        tags: ["heaven-catalyst"],
        img: "icons/commodities/bones/bone-broken-grey-red.webp",
        text: [
            "A vampire's bone, left behind with a diary that tells how to reach Heaven. A quest item the GM places in the campaign.",
            "**Heaven.** The bone is the first of three pieces: the bone, the diary and the souls of 36 sinners. The Stand User who gathers all three in play has gained the catalyst.",
            CATALYST("Universal Acceleration"),
        ].join("\n\n"),
        rules: [{ key: "RollOption", domain: "all", option: "heaven-catalyst:dios-bone" }],
    }),
    equipment({
        name: "Saint's Corpse Part",
        level: 1,
        traits: ["artifact", "divine", "holy"],
        tags: ["heaven-catalyst"],
        usage: "other",
        img: "icons/commodities/bones/bone-fragments-white.webp",
        text: [
            "A withered piece of a holy body (an arm, an eye, the spine, the heart) that carries **one Stand Ability**, chosen by the GM when the part is made. It's a GM's reward, not something to buy, and a way to give a Stand Ability to a character who isn't a Stand User.",
            "**Taking a part in.** A part that a willing creature holds for 1 minute, or that touches an unconscious creature, sinks into its body. A creature can carry one part at a time. While it carries a part, it can see stands.",
            "**The ability.** When the part goes on a character, pick its Stand Ability; the bearer gains it, with these changes:\n- It has no stand body. Anything the ability does from \"your stand\" it does from the bearer: ranges, touches and Strikes are the bearer's own, and the bearer's unarmed attacks or weapons count as the stand's Strikes.\n- Its DCs use the bearer's class DC or spell DC, whichever is higher.\n- The bearer gains 1 Stand Point, a focus point. If it has a focus pool, its maximum goes up by 1 (to no more than 3); if not, it gains a focus pool of 1. Surges spend these points.\n- The steps come 4 levels late: the 1st-level step at 1st level, the 5th-level step at 9th, the 9th-level step at 13th and the 13th-level step at 17th. The bearer never gains the 17th-level step. Out-of-combat uses work at the same delayed levels.",
            "**Losing a part.** The bearer can give a part up as a 1-minute activity. Another creature can tear it out of a bearer that is unconscious or restrained with an Athletics check against the bearer's Fortitude DC (1 minute). The bearer loses the ability and its point at once: delete the part, or move it to its new bearer.",
            "**Stand Users.** A Stand User who takes in a part gains no second ability; one soul holds one Stand. Don't pick an ability for them. The part still sinks in and still calls to the others.",
            "**The call.** A bearer always knows the direction of the nearest other part within 1 mile, and other bearers know the direction of theirs.",
            "**The whole Corpse.** Gathering every part is a campaign's end. " + CATALYST("Infinite Rotation or Love Train"),
        ].join("\n\n"),
        rules: [
            { key: "RollOption", domain: "all", option: "saints-corpse-part" },
            // (0.5.9, Cole 12-08: a bearer's ability actions come 4 levels late — content/abilities.mjs reads this option)
            { key: "RollOption", domain: "all", option: "corpse-bearer", predicate: NOT_USER, priority: 1 },
            // A Stand User gains nothing from a part (one soul holds one Stand): the ability and the point skip them.
            {
                key: "ChoiceSet",
                flag: "corpseAbility",
                prompt: "Choose the Stand Ability this Corpse Part carries",
                choices: { itemType: "feat", filter: ["item:tag:stand-ability"] },
                predicate: NOT_USER,
            },
            { key: "GrantItem", uuid: "{item|flags.pf2e.rulesSelections.corpseAbility}", predicate: NOT_USER, allowDuplicate: false },
            { key: "ActiveEffectLike", mode: "add", path: "system.resources.focus.max", value: 1, predicate: NOT_USER },
        ],
    }),
];

export const standItems = () => ITEMS;
