// Trigger reminders (0.5.21, Cole 12-08 "give players reminders for the triggers of their reaction and free action abilities").
// Pure part: which table event each reaction or free action listens for, and whether an event (seen from the holder's side)
// matches. scripts/reminders.js turns Foundry hooks into these events and whispers a card to the holder's owners.
//
// An event, from the holder's point of view (role: "self" the holder, "stand" its stand, "ally", "enemy"):
//   attack  { targetRole, targetDist: { self, stand }, attackerRole, attackerDist: { self, stand }, outcome, ranged: true|false|null }
//   check   { rollerRole, rollerDist, checkType, outcome, margin }   (margin: DC minus total, so a failure by 2 has margin 2)
//   damage  { role }            zero { role }            death { dist: { self, stand } }
//   move    { role, before: { self, stand }, after: { self, stand } }
//   turnStart { role, helpless }   roundStart {}   manifest {}   standStrikeDamage {}
// Distances are in feet; "stand" distances fall back to the holder's token when the stand isn't on the scene.

import { oneBodyReminder } from "./one-body-math.js";
const HIT = new Set(["success", "criticalSuccess"]);
const FAIL = new Set(["failure", "criticalFailure"]);

/** Rule helpers. `who` lists the creatures the trigger is about: "self", "stand", or { ally|any: feet, from: "self"|"stand" }. */
const hit = (who, o = {}) => ({ on: "attack", outcome: "hit", who, ...o });
const crit = (who, o = {}) => ({ on: "attack", outcome: "crit", who, ...o });
const targeted = (who, o = {}) => ({ on: "attack", outcome: "any", who, ...o });
const fails = (who, o = {}) => ({ on: "check", fail: true, who, ...o });
const ALLY_ADJ = { ally: 5, from: "self" };
const ALLY_ADJ_STAND = { ally: 5, from: "stand" };
// (12-17 book) Rewind's range: 30 ft, 60 ft from 13th
const REWIND_ALLY = { ally: 30, from: "stand", wide: { level: 13, feet: 60 } };
const REWIND_ENEMY = { enemy: 30, from: "stand", wide: { level: 13, feet: 60 } };

/** slug → rules (any one matching fires the reminder); null = no trigger (a free action you use when you like);
 *  "manual" = a trigger the table can't see (falls, looks, a broken rule, an action starting): no reminder. */
export const RULES = {
    // class feats
    "stand-guard": [hit(["self"], { standAdjacent: true })],
    "stand-catch": "manual",
    "slow-shot-slowed-shot": "manual",  // (2026-12-12: a free action once per turn you choose to take; no table trigger)
    "bullet-catch": [hit(["self", ALLY_ADJ_STAND], { attack: "ranged" })],
    "retaliation-rush": [hit(["self"], { attackerWithin: 10, attackerEnemy: true })],
    "still-heart": [{ on: "zero", who: ["self"] }],
    "stand-over-the-sleeper": [{ on: "turnStart", who: ["self"], helpless: true }],
    "stand-cry": [{ on: "manifest" }],
    "golden-spirit": [{ on: "zero", who: ["self"] }],
    "eternal-will": [{ on: "zero", who: ["self"] }],
    "hitch-a-ride": [{ on: "move", kind: "adjacentLeaves" }],
    "return-to-zero": [targeted(["self", "stand"], { attackerEnemy: true })],
    "requiem": [{ on: "roundStart" }],
    "read-the-shuffle": null,
    "stolen-seconds": null,
    // Stand Duo is passive, but it hands an ally a reaction: remind the stand user to call it
    "stand-duo": [{ on: "attack", outcome: "hit", by: "stand", attackerEnemy: false }],
    // type features
    "blinding-speed": [{ on: "move", kind: "entersStandReach", standNearSelf: 10 }],
    "flow-reversal": [hit(["self", { ally: 30, from: "stand" }]), { on: "check", fail: true, who: ["self"], checkTypes: ["attack-roll"] }],
    "lucky-streak": [fails(["self"], { checkTypes: ["attack-roll", "saving-throw"], margin: 2 })],
    "vessel-guard": [hit(["self"])],
    // Stand Ability actions
    "air-shots-bubble-shield": [hit(["self", "stand"])],
    "body-rain-rain-curtain": [hit(["self", { ally: 10, from: "self" }], { attack: "ranged" })],
    "calamity-major-accident": [{ on: "move", kind: "toward" }, targeted(["self", "stand"], { attackerEnemy: true })],  // (12-17 book: or your stand)
    "dimension-step-halfway-step": [hit(["self"], { attack: "melee" })],
    "dinosaurify-surge": [{ on: "standStrikeDamage" }],
    "disguise-shifting-face": "manual",
    "erasure-erase-projectile": [targeted([ALLY_ADJ_STAND], { attack: "ranged" })],
    // (12-10, Cole 00:14Z "add action costs to every ability": newly costed reactions and free actions)
    "fix-in-place-release-fix": null,
    "loop-undo-the-scene": [fails(["self", { ally: 30, from: "self" }])],
    "soften-safety-net": "manual",
    "possessing-blade-blade-snare": "manual",
    "lie-curse-let-one-truth-out": null,
    "lucky-break-lost-and-found": null,
    "lucky-break-once-a-day-miracle": [fails(["self"], { critFail: true })],  // (12-17 book: a check critically fails)
    "prophecy-foreseen-for-all": [fails([{ ally: 30, from: "stand" }])],
    "rewind-undo-action": [fails(["self", REWIND_ALLY]), { on: "check", succeed: true, who: [REWIND_ENEMY] }],
    "sand-skin-recall-eye": null,
    "shared-fate-twice-daily-half-damage": [{ on: "damage", who: ["self"] }],
    "time-stop-stolen-glance": null,
    "fix-in-place-catch": [hit(["self", { ally: 30, from: "stand" }], { attack: "ranged" })],
    "fortune-directions-glancing-luck": [crit(["self", "stand"])],
    "fortune-directions-lucky-reroll": [fails(["self", "stand"], { checkTypes: ["attack-roll", "saving-throw"] })],
    "grid-teleport-redirect-shot": [targeted(["self", "stand", { any: 30, from: "stand" }], { attack: "ranged" })],
    "house-rules-surge-double-penalty": "manual",
    "ice-armor-shatter-projectile": [hit(["self"], { attack: "ranged" })],
    "inflate-surge-balloon-shield": [targeted(["self", ALLY_ADJ], { attack: "ranged" })],
    "internal-attack-lash-out": [targeted(["self"], { attackerEnemy: true })],
    "invisible-dead-rise": [{ on: "death", within: 30 }],
    "lightning-into-the-current": [hit(["stand"])],
    "liquid-ground-hardened-lump": [targeted(["self"], { attack: "ranged" })],
    "living-muscle-brace": [{ on: "damage", who: ["stand"] }],
    "living-muscle-clamp": [hit(["self"], { attack: "melee" })],
    "loop-rewind-the-round": [{ on: "zero", who: ["ally"] }, crit(["self", "stand", { ally: 9999, from: "self" }], { attackerEnemy: true })],
    "lucky-break-glancing-blow": [crit(["self", "stand"])],
    "void-slip-between": [crit(["self", "stand"], { attackerEnemy: true })],  // (12-17 book; from 17th an ordinary hit also qualifies: not reminded)
    "lucky-break-it-just-works-out": [fails(["self"])],
    "mirror-world-glass-guard": [targeted(["stand"])],
    "phase-store-dive-in": [hit([ALLY_ADJ_STAND])],
    "prophecy-foreseen-reroll": [fails([{ ally: 30, from: "stand" }])],
    "redirect-misfortune-redirect": [{ on: "damage", who: ["self", "stand"] }],  // (12-17 book: you or your stand)
    "rewind-heartbeat": [hit(["self", "stand", REWIND_ALLY])],  // (12-17 book: also a separate use for you or your stand)
    // any creature within 30 ft succeeds or fails: remind on an ally's failure or an enemy's success (the two you'd rewind)
    "rewind-rewind": [fails(["self", REWIND_ALLY]), { on: "check", succeed: true, who: [REWIND_ENEMY] }],
    "rewind-six-second-rewind": [{ on: "turnStart", any: true }],  // (12-17 book: a creature's turn begins)
    "sand-shaping-surge-scatter": [hit(["stand"])],
    "sand-skin-crumble": [hit(["stand"])],
    "shared-fate-share-pain": [{ on: "damage", who: ["self"] }],
    "face-blindness-slap": [{ on: "attack", outcome: "hit", by: "stand", attackerEnemy: false }],  // (2026-12-09: its card now exists — your stand's Strike hits)
    "duplicate-peel": null,  // (2026-12-09: a free action you use when you like)
    "pain-link-surge-pain-flare": [{ on: "damage", who: ["self"] }],  // (2026-12-09: the host takes damage through the link when you do)
    "shed-armor-slice-apart": [hit(["self", "stand"]), hit([ALLY_ADJ_STAND], { attack: "ranged" })],
    "shed-armor-vacuum-cut": "manual",
    "soften-soft-defense": [crit(["self", ALLY_ADJ])],
    "speed-eater-the-hunt": [{ on: "move", kind: "within", feet: 60 }],
    "still-rain-catch-the-shot": [targeted(["self", ALLY_ADJ], { attack: "ranged" })],
    "still-rain-rain-passes-through": [hit(["self"], { attack: "melee" })],
    "time-skip-foreseen-failure": [{ on: "check", succeed: true, who: [{ enemy: 9999, from: "self" }], checkTypes: ["saving-throw"] }],
    "time-skip-skip": [targeted(["self", "stand"], { attackerEnemy: true })],
    "time-stop-stop-in-time": "manual",
    "vector-arrows-surge-opposing-arrow": [hit(["self", ALLY_ADJ], { attack: "ranged" })],
    "vine-divination-vine-wrap": [hit(["self"])],
    "weather-air-cushion": "manual",
    "weather-atmospheric-layers": [hit(["self", { ally: 30, from: "self" }], { attack: "ranged" })],
    "web-control-web-the-fallen": [{ on: "death", within: 30 }],
    "zippers-unzip-body": [hit(["self"], { attack: "melee" })],
    // free actions with no trigger
    "heat-theft-numb-nerves": null,
    "internal-attack-recall": null,
    "shapeshift-surge": null,
    "shrink-regrow": null,
    "spin-surge-regrow": null,
    "time-stop-stop-time": null,
    "time-stop-surge-stop": null,
    "zero-gravity-toggle-weight": null,
};

/** Rules for an item slug: an array, or [] when it has no reminder. */
export function rulesFor(slug) {
    const r = RULES[slug];
    return Array.isArray(r) ? r : [];
}

/** The trigger sentence from an item's description HTML ("**Trigger** …" or "(reaction, …; trigger: …)"). */
export function triggerText(html) {
    const plain = String(html ?? "")
        .replace(/@\w+\[[^\]]*\]\{([^}]*)\}/g, "$1")
        .replace(/@\w+\[[^\]]*\]/g, "")
        .replace(/<[^>]+>/g, " ")
        .replace(/&nbsp;/g, " ")
        .replace(/\s+/g, " ");
    const block = plain.match(/\bTrigger\b\s*:?\s*(.+?\.)(?:\s|$)/);
    const inline = plain.match(/;\s*trigger:\s*([^)]+)\)/i);
    // (12-17 book: some reactions state the trigger as a "When …," sentence instead of "trigger:")
    const when = plain.match(/\bWhen ([^,.]+)[,.]/);
    return (inline?.[1] ?? block?.[1] ?? when?.[1] ?? "").trim();
}

/** Stand Points an action costs, read from its own "(reaction, 1 Stand Point; …)" bracket; 0 if none. */
export function standPointCost(html) {
    const head = String(html ?? "").match(/\((?:reaction|free action)[^)]*\)/i)?.[0] ?? "";
    const m = head.match(/\b(\d) Stand Points?\b/i);
    return m ? Number(m[1]) : 0;
}

/** Trigger lines for the few that have none in their text. */
export const TRIGGER_FALLBACK = {
    requiem: "the start of a round, before anyone acts",
    "stand-duo": "your stand hits a creature: one ally adjacent to that creature can use its reaction to Strike it (once per round)",
};

function whoMatches(who, role, dist, ctx = {}) {
    for (const w of who ?? []) {
        if (w === role) return true;
        if (typeof w !== "object") continue;
        const d = dist?.[w.from ?? "self"];
        if (!Number.isFinite(d)) continue;
        const range = (base) => (w.wide && (ctx.level ?? 0) >= w.wide.level ? w.wide.feet : base);
        if ("ally" in w && role === "ally" && d <= range(w.ally)) return true;
        if ("enemy" in w && role === "enemy" && d <= range(w.enemy)) return true;
        if ("any" in w && role !== "self" && role !== "stand" && d <= range(w.any)) return true;
    }
    return false;
}

/** Does one rule fire for an event? `ctx` carries the holder's own state: { standToSelf } (feet, or null if no stand token). */
export function ruleMatches(rule, ev, ctx = {}) {
    if (!rule || rule.on !== ev.kind) return false;
    switch (rule.on) {
        case "attack": {
            if (rule.outcome === "hit" && !HIT.has(ev.outcome)) return false;
            if (rule.outcome === "crit" && ev.outcome !== "criticalSuccess") return false;
            // a ranged or melee rule still fires when the attack's kind is unknown (better a reminder than none)
            if (rule.attack === "ranged" && ev.ranged === false) return false;
            if (rule.attack === "melee" && ev.ranged === true) return false;
            if (rule.attackerEnemy === true && ev.attackerRole !== "enemy") return false;
            if (rule.attackerWithin && !(ev.attackerDist?.self <= rule.attackerWithin)) return false;
            if (rule.standAdjacent && !(ctx.standToSelf !== null && ctx.standToSelf !== undefined && ctx.standToSelf <= 5)) return false;
            if (rule.by) return ev.attackerRole === rule.by && ev.targetRole === "enemy";
            if (ev.attackerRole === "self" || ev.attackerRole === "stand") return false;
            return whoMatches(rule.who, ev.targetRole, ev.targetDist, ctx);
        }
        case "check": {
            if (rule.checkTypes && !rule.checkTypes.includes(ev.checkType)) return false;
            if (rule.fail && !FAIL.has(ev.outcome)) return false;
            if (rule.critFail && ev.outcome !== "criticalFailure") return false;
            if (rule.succeed && !HIT.has(ev.outcome)) return false;
            if (rule.margin !== undefined && !(Number.isFinite(ev.margin) && ev.margin > 0 && ev.margin <= rule.margin)) return false;
            return whoMatches(rule.who, ev.rollerRole, ev.rollerDist, ctx);
        }
        case "damage":
        case "zero":
            return (rule.who ?? []).includes(ev.role);
        case "death":
            return ev.dist?.stand <= rule.within;
        case "move": {
            if (ev.role === "self" || ev.role === "stand") return false;
            const b = ev.before ?? {}, a = ev.after ?? {};
            if (rule.kind === "adjacentLeaves") return b.self <= 5 && a.self !== b.self;
            if (rule.kind === "toward") return ev.role === "enemy" && a.self < b.self;
            if (rule.kind === "within") return ev.role === "enemy" && Math.min(a.self, b.self) <= rule.feet;
            if (rule.kind === "entersStandReach") {
                const reach = ctx.standReach ?? 5;
                if (rule.standNearSelf && !(ctx.standToSelf !== null && ctx.standToSelf !== undefined && ctx.standToSelf <= rule.standNearSelf)) return false;
                return ev.role === "enemy" && b.stand > reach && a.stand <= reach;
            }
            return false;
        }
        case "turnStart":
            if (rule.any) return true;
            return (rule.who ?? []).includes(ev.role) && (!rule.helpless || !!ev.helpless);
        case "roundStart":
        case "manifest":
        case "standStrikeDamage":
            return true;
        default:
            return false;
    }
}

/** The first matching rule of an item's rules, or null. */
export const firstMatch = (rules, ev, ctx) => rules.find((r) => ruleMatches(ctx?.oneBody ? oneBodyReminder(r) : r, ev, ctx)) ?? null;

/** A short "why" line for a card. `names` = { attacker, target, roller, mover }. */
export function whyLine(ev, names = {}) {
    const who = (role, name) => (role === "self" ? "you" : role === "stand" ? "your stand" : name ?? "a creature");
    switch (ev.kind) {
        case "attack": {
            const verb = ev.outcome === "criticalSuccess" ? "critically hit" : HIT.has(ev.outcome) ? "hit" : "targeted";
            return `${names.attacker ?? "A creature"}'s attack ${verb} ${who(ev.targetRole, names.target)}.`;
        }
        case "check": {
            const res = ev.outcome === "criticalSuccess" ? "critically succeeded at" : ev.outcome === "success" ? "succeeded at" : ev.outcome === "criticalFailure" ? "critically failed" : "failed";
            const what = { "attack-roll": "an attack roll", "saving-throw": "a saving throw", "skill-check": "a skill check", "perception-check": "a Perception check" }[ev.checkType] ?? "a check";
            const by = Number.isFinite(ev.margin) && FAIL.has(ev.outcome) ? ` by ${ev.margin}` : "";
            const subject = who(ev.rollerRole, names.roller);
            return `${subject[0].toUpperCase()}${subject.slice(1)} ${res} ${what}${by}.`;
        }
        case "damage": return `${ev.role === "stand" ? "Your stand" : "You"} took damage.`;
        case "zero": return ev.role === "ally" ? `${names.target ?? "An ally"} dropped to 0 Hit Points.` : "You dropped to 0 Hit Points (if you use it, put your Hit Points back as it says).";
        case "death": return `${names.target ?? "A creature"} died within 30 feet of your stand.`;
        case "move": return `${names.mover ?? "A creature"} moved.`;
        case "turnStart": return ev.role === "self" ? "Your turn is starting and you can't act." : "A creature's turn is starting.";
        case "roundStart": return "A new round is starting.";
        case "manifest": return "You manifested your stand.";
        case "standStrikeDamage": return "Your stand's Strike dealt damage.";
        default: return "";
    }
}
