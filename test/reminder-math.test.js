// Trigger reminders (0.5.21): every reaction and free action in the packs has a rule (or is marked manual / no trigger),
// and the rules fire on the right table events.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { RULES, firstMatch, rulesFor, standPointCost, triggerText } from "../scripts/reminder-math.js";

const items = [];
for (const pack of ["stand-abilities", "stand-feats", "stand-features"]) {
    const dir = new URL(`../packs/_source/${pack}/`, import.meta.url);
    for (const f of readdirSync(dir)) {
        const d = JSON.parse(readFileSync(new URL(f, dir)));
        const at = d.system?.actionType?.value;
        if (at === "reaction" || at === "free") items.push(d);
    }
}

test("every Stand reaction and free action is mapped", () => {
    assert.ok(items.length > 60);
    const missing = items.filter((d) => !(d.system.slug in RULES)).map((d) => d.system.slug);
    assert.deepEqual(missing, []);
});

test("every mapped item with rules has a readable trigger (except Requiem and the round-start ones)", () => {
    for (const d of items) {
        if (!rulesFor(d.system.slug).length) continue;
        const t = triggerText(d.system.description.value);
        if (["requiem"].includes(d.system.slug)) continue;
        assert.ok(t.length > 5, `${d.system.slug}: no trigger text`);
    }
});

const near = { self: 5, stand: 5 }, far = { self: 60, stand: 60 };
const attack = (o) => ({ kind: "attack", outcome: "success", ranged: false, targetRole: "self", targetDist: { self: 0, stand: 5 }, attackerRole: "enemy", attackerDist: near, ...o });
const check = (o) => ({ kind: "check", checkType: "saving-throw", outcome: "failure", margin: 2, rollerRole: "self", rollerDist: { self: 0, stand: 0 }, ...o });
const fires = (slug, ev, ctx = { standToSelf: 5 }) => !!firstMatch(rulesFor(slug), ev, ctx);

test("Lucky Streak: a failure by 2 or less, not by 3", () => {
    assert.ok(fires("lucky-streak", check({ margin: 2 })));
    assert.ok(fires("lucky-streak", check({ checkType: "attack-roll", margin: 1 })));
    assert.ok(!fires("lucky-streak", check({ margin: 3 })));
    assert.ok(!fires("lucky-streak", check({ checkType: "skill-check", margin: 1 })));
    assert.ok(!fires("lucky-streak", check({ rollerRole: "ally" })));
});

test("Stand Guard needs the stand adjacent; Retaliation Rush needs an enemy within 10 ft", () => {
    assert.ok(fires("stand-guard", attack()));
    assert.ok(!fires("stand-guard", attack(), { standToSelf: 15 }));
    assert.ok(!fires("stand-guard", attack({ outcome: "failure" })));
    assert.ok(fires("retaliation-rush", attack()));
    assert.ok(!fires("retaliation-rush", attack({ attackerDist: { self: 30, stand: 30 } })));
});

test("ranged-only and melee-only reactions", () => {
    assert.ok(fires("ice-armor-shatter-projectile", attack({ ranged: true })));
    assert.ok(!fires("ice-armor-shatter-projectile", attack({ ranged: false })));
    assert.ok(fires("ice-armor-shatter-projectile", attack({ ranged: null })), "unknown kind still reminds");
    assert.ok(fires("zippers-unzip-body", attack({ ranged: false })));
    assert.ok(!fires("zippers-unzip-body", attack({ ranged: true })));
    // Bullet Catch: an ally adjacent to the stand, ranged
    assert.ok(fires("bullet-catch", attack({ ranged: true, targetRole: "ally", targetDist: { self: 20, stand: 5 } })));
    assert.ok(!fires("bullet-catch", attack({ ranged: true, targetRole: "ally", targetDist: { self: 20, stand: 15 } })));
});

test("crits, stand targets and own attacks", () => {
    assert.ok(fires("lucky-break-glancing-blow", attack({ outcome: "criticalSuccess", targetRole: "stand" })));
    assert.ok(!fires("lucky-break-glancing-blow", attack({ outcome: "success" })));
    assert.ok(fires("mirror-world-glass-guard", attack({ outcome: "failure", targetRole: "stand" })));
    assert.ok(!fires("air-shots-bubble-shield", attack({ attackerRole: "stand", targetRole: "self" })), "your own stand hitting you doesn't count");
    assert.ok(fires("stand-duo", attack({ attackerRole: "stand", targetRole: "enemy" })));
    assert.ok(!fires("stand-duo", attack({ attackerRole: "self", targetRole: "enemy" })));
});

test("Rewind: an ally's failure or an enemy's success within 30 ft", () => {
    assert.ok(fires("rewind-rewind", check({ rollerRole: "ally", rollerDist: { self: 20, stand: 20 } })));
    assert.ok(fires("rewind-rewind", check({ rollerRole: "enemy", outcome: "success", rollerDist: { self: 20, stand: 20 } })));
    assert.ok(!fires("rewind-rewind", check({ rollerRole: "enemy", outcome: "failure", rollerDist: { self: 20, stand: 20 } })));
    assert.ok(!fires("rewind-rewind", check({ rollerRole: "ally", rollerDist: far })));
});

test("12-17 book triggers: Rewind 60 ft from 13th, Heartbeat on you or your stand, stand-hit reactions, crit-only miracle, any turn start", () => {
    const at45 = { self: 45, stand: 45 };
    assert.ok(!fires("rewind-rewind", check({ rollerRole: "ally", rollerDist: at45 }), { standToSelf: 5, level: 12 }));
    assert.ok(fires("rewind-rewind", check({ rollerRole: "ally", rollerDist: at45 }), { standToSelf: 5, level: 13 }));
    assert.ok(fires("rewind-undo-action", check({ rollerRole: "enemy", outcome: "success", rollerDist: at45 }), { standToSelf: 5, level: 13 }));
    assert.ok(fires("rewind-heartbeat", attack({ targetRole: "stand" })));
    assert.ok(fires("rewind-heartbeat", attack({ targetRole: "self" })));
    assert.ok(fires("calamity-major-accident", attack({ targetRole: "stand" })));
    assert.ok(fires("redirect-misfortune-redirect", { kind: "damage", role: "stand" }));
    assert.ok(fires("lucky-break-once-a-day-miracle", check({ outcome: "criticalFailure" })));
    assert.ok(!fires("lucky-break-once-a-day-miracle", check({ outcome: "failure" })));
    assert.ok(fires("rewind-six-second-rewind", { kind: "turnStart", role: "enemy" }));
    assert.ok(!fires("rewind-six-second-rewind", { kind: "roundStart" }));
});

test("Hit Points, death, turns, manifesting", () => {
    assert.ok(fires("still-heart", { kind: "zero", role: "self" }));
    assert.ok(!fires("still-heart", { kind: "zero", role: "ally" }));
    assert.ok(fires("loop-rewind-the-round", { kind: "zero", role: "ally" }));
    assert.ok(fires("shared-fate-share-pain", { kind: "damage", role: "self" }));
    assert.ok(fires("living-muscle-brace", { kind: "damage", role: "stand" }));
    assert.ok(fires("invisible-dead-rise", { kind: "death", dist: { self: 40, stand: 25 } }));
    assert.ok(!fires("invisible-dead-rise", { kind: "death", dist: { self: 10, stand: 35 } }));
    assert.ok(fires("stand-over-the-sleeper", { kind: "turnStart", role: "self", helpless: true }));
    assert.ok(!fires("stand-over-the-sleeper", { kind: "turnStart", role: "self", helpless: false }));
    assert.ok(fires("stand-cry", { kind: "manifest" }));
    assert.ok(fires("requiem", { kind: "roundStart" }));
});

test("movement", () => {
    const mv = (before, after, role = "enemy") => ({ kind: "move", role, before, after });
    assert.ok(fires("blinding-speed", mv({ self: 20, stand: 15 }, { self: 10, stand: 5 })));
    assert.ok(!fires("blinding-speed", mv({ self: 20, stand: 15 }, { self: 10, stand: 5 }), { standToSelf: 20 }), "stand more than 10 ft from you");
    assert.ok(!fires("blinding-speed", mv({ self: 20, stand: 5 }, { self: 10, stand: 5 })), "already in reach");
    assert.ok(fires("hitch-a-ride", mv({ self: 5, stand: 10 }, { self: 15, stand: 20 }, "ally")));
    assert.ok(fires("calamity-major-accident", mv({ self: 30, stand: 30 }, { self: 20, stand: 20 })));
    assert.ok(!fires("calamity-major-accident", mv({ self: 20, stand: 20 }, { self: 30, stand: 30 })));
    assert.ok(fires("speed-eater-the-hunt", mv({ self: 50, stand: 50 }, { self: 45, stand: 45 })));
    assert.ok(!fires("speed-eater-the-hunt", mv({ self: 90, stand: 90 }, { self: 80, stand: 80 })));
});

test("trigger text and Stand Point cost", () => {
    assert.equal(triggerText("<p><strong>Trigger</strong> An enemy within 10 feet hits you with a Strike.</p><hr /><p>Your stand…</p>"), "An enemy within 10 feet hits you with a Strike.");
    assert.equal(triggerText("<p><b>Clamp</b> R (reaction, once per round; trigger: a melee Strike hits you): your muscles</p>"), "a melee Strike hits you");
    assert.equal(standPointCost("Rewind R (reaction, 1 Stand Point; trigger: a creature moves): it"), 1);
    assert.equal(standPointCost("(reaction, 2 Stand Points, once per day; trigger: x)"), 2);
    assert.equal(standPointCost("(reaction, once per round, no Stand Point; trigger: you take damage)"), 0);
    assert.equal(standPointCost("(reaction, once per round; trigger: x)"), 0);
    assert.equal(standPointCost("(reaction, once per round; trigger: x): it rains. **Surge** (1 Stand Point)"), 0, "a later surge's cost isn't the reaction's");
});
