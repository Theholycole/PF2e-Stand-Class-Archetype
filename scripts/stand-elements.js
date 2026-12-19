// Environmental affinities belong to Stand items, never actor or effect traits.
// Also used by the compendium build and Manifest Will's trait index.
const MOD = "pf2e-stand-class-archetype";
export const families = {
    time: "Time Skip|Time Stop|Rewind|Accelerate|Loop|Slow Shot|Aging|Shadow Youth|Replay",
    space: "Zippers|Erasure|Void|Dimension Step|Phase Store|Reflection Travel|Photo Prison|Pocket Room|Ghost Objects|Folded Distance|Grid Teleport|Card Storage|Hand Transfer|Gap Crush|Mirror World",
    spirit: "Shadow Pull|Ghost Objects|Invisible Dead|Possessing Blade|Soul Wager",
    darkness: "Shadow Pull|Shadow Youth",
    vitality: "Life-Giving",
    body: "Unravel|Shapeshift|Flesh Spray|Hair Growth|Living Muscle|Shrink|Devouring Flesh|Parasite|Dinosaurify|Nutrient Drain",
    earth: "Sand Shaping|Liquid Ground|Gravel Body|Sand Skin|Meteor Call|Wish Golems|Ground Memory",
    force: "Fix in Place|Bomb Touch|Gravity Flip|Zero Gravity|Vector Arrows|Spin",
    fire: "Flame|False Sun|Stored Heat",
    electricity: "Lightning",
    air: "Air Shots|Pressure|Weather",
    metal: "Magnetism|Iron Blood",
    cold: "Ice|Ice Armor|Heat Theft",
    water: "Whirlpool|Still Rain|Body Rain|Internal Attack|Fog Puppets",
    light: "False Sun",
    poison: "Virus|Mold",
    acid: "Melting Dart|Devouring Flesh",
    wood: "Vine Divination",
    music: "Sound Marks",
    mind: "Memory Discs|Book Pages|Illusion Maze|Guilt Lock|Lie Curse|Storybook|Face Blindness|Puppet Marks|House Rules|Rage Field|Pain Link|Mimic Puppet"
};
const exceptions = {
    "living-vehicle-surge-sparks": ["fire"], "back-rider-scream": ["mind"],
    "debt-collector-take-a-soul": ["spirit"],
    "living-graffiti-surge-electric-goop": ["electricity"], "living-graffiti-surge-electric-stroke": ["electricity"],
    "weather-hail": ["cold"], "weather-fog": ["water", "air"],
    "weather-surge-lightning-strike": ["electricity"], "weather-lightning-strike-forks": ["electricity"],
    "meteor-call-meteor-heat": ["fire"], "restore-mend-wound": ["vitality"],
    "restore-bring-back": ["vitality"]
};
const bySlug = new Map();
for (const [trait, list] of Object.entries(families)) {
    for (const name of list.split("|")) {
        const slug = name.toLowerCase().replaceAll(" ", "-");
        bySlug.set(slug, [...(bySlug.get(slug) ?? []), trait]);
    }
}
export function affinity(slug, parent) {
    const family = parent?.toLowerCase().replaceAll(" ", "-") ?? slug;
    return exceptions[slug] ?? bySlug.get(family) ?? [];
}
export function abilityTraits(item) {
    const parent = item.flags?.[MOD]?.grantedBy ?? item.flags?.[MOD]?.reminder?.ability;
    return affinity(item.system.slug, parent);
}
export function strikeTraits(user) {
    const feats = user.itemTypes?.feat ?? [];
    const evolving = feats.some(f => f.system.slug === "evolving-stand");
    const current = Number(user.flags?.[MOD]?.act ?? 1);
    return [...new Set(feats.flatMap(f => {
        if (!f.system.traits?.otherTags?.includes("stand-ability")) return [];
        const act = { "act-two": 2, "act-three": 3 }[f.grantedBy?.system?.slug] ?? 1;
        return evolving && act !== current ? [] : affinity(f.system.slug);
    }))];
}
// Track only our additions, preserving custom traits and premade overrides on a change of Act.
export function traitPatch(item, wanted) {
    const old = item.flags?.[MOD]?.elementTraits ?? [];
    const traits = item._source?.system?.traits?.value ?? item.system.traits.value;
    const base = traits.filter(t => !old.includes(t));
    const added = wanted.filter(t => !base.includes(t)).sort();
    const next = [...base, ...added].sort();
    if (JSON.stringify([...traits].sort()) === JSON.stringify(next) && JSON.stringify(old) === JSON.stringify(added)) return null;
    return { _id: item.id, "system.traits.value": next, [`flags.${MOD}.elementTraits`]: added };
}
export async function syncElements(actor, user) {
    const updates = [];
    for (const item of actor.items) {
        const flags = item.flags?.[MOD];
        const tags = item.system?.traits?.otherTags ?? [];
        if (item.type === "melee" && user && (flags?.builder || actor.system?.traits?.value?.includes("stand"))) {
            updates.push(traitPatch(item, strikeTraits(user)));
        } else if ((item.type === "feat" && tags.includes("stand-ability")) ||
                   (item.type === "action" && tags.includes("stand-ability-action") && flags?.grantedBy)) {
            updates.push(traitPatch(item, abilityTraits(item)));
        }
    }
    if (updates.some(Boolean)) await actor.updateEmbeddedDocuments("Item", updates.filter(Boolean));
}
export function registerStandElements({ standOf, userOf, runsHere }) {
    Hooks.once("init", () => {
        for (const key of ["featTraits", "actionTraits", "npcAttackTraits", "weaponTraits"]) {
            const labels = CONFIG.PF2E[key];
            if (labels) for (const trait of Object.keys(families)) labels[trait] ??= trait[0].toUpperCase() + trait.slice(1);
        }
    });
    const pending = new Map();
    function schedule(actor, uid) {
        if (!actor?.items || !["character", "npc"].includes(actor.type)) return;
        const user = actor.type === "character" ? actor : userOf(actor);
        if (!user) return;
        const stand = standOf(user);
        if (!runsHere(uid, user, ...(stand ? [stand] : []))) return;
        clearTimeout(pending.get(user.uuid));
        pending.set(user.uuid, setTimeout(async () => {
            pending.delete(user.uuid);
            try {
                await syncElements(user);
                const partner = standOf(user);
                if (partner && userOf(partner)?.uuid === user.uuid) await syncElements(partner, user);
            } catch (e) { console.error(MOD, "Stand elemental traits", e); }
        }, 150));
    }
    Hooks.once("ready", () => {
        for (const a of game.actors) if (a.type === "character" && (a.flags?.[MOD]?.stand || a.items.some(i => i.system?.traits?.otherTags?.includes("stand-ability")))) schedule(a);
    });
    for (const hook of ["createItem", "deleteItem", "updateItem"]) {
        Hooks.on(hook, (item, ...args) => {
            if (item.type === "melee" || item.system?.traits?.otherTags?.some(t => t === "stand-ability" || t === "stand-ability-action")) schedule(item.actor, args.at(-1));
        });
    }
    Hooks.on("updateActor", (actor, change, options, uid) => {
        if (change.flags?.[MOD]) schedule(actor, uid);
    });
}
