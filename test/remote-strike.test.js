import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { remoteStrike } from "../scripts/stand-math.js";

// (12-19, Astra round 11) Remote Strike: free for a long-range stand at 8th level
test("Long-Range Stand grants Remote Strike at 8th; the stand gets the ranged primary from 8th only", () => {
    const type = JSON.parse(readFileSync(new URL("../packs/_source/stand-features/long-range-stand.json", import.meta.url)));
    const feat = JSON.parse(readFileSync(new URL("../packs/_source/stand-feats/remote-strike.json", import.meta.url)));
    const grants = type.system.rules.filter((r) => r.key === "GrantItem");
    const remote = grants.find((r) => r.uuid.endsWith(`.Item.${feat._id}`));
    assert.ok(remote, "a grant of the Remote Strike feat");
    assert.deepEqual(remote.predicate, [{ gte: ["self:level", 8] }]);
    assert.equal(remoteStrike({ type: "long-range-stand" }, 7), false);
    assert.equal(remoteStrike({ type: "long-range-stand" }, 8), true);
    assert.equal(remoteStrike({ type: "close-range-power-stand" }, 8), false);
});

test("Bizarre Trick: twice per day from 12th (frequency alteration)", () => {
    const f = JSON.parse(readFileSync(new URL("../packs/_source/stand-feats/bizarre-trick.json", import.meta.url)));
    assert.deepEqual(f.system.frequency, { max: 1, per: "day" });
    const r = f.system.rules.find((x) => x.key === "ItemAlteration");
    assert.deepEqual([r.property, r.value, r.itemId, r.predicate], ["frequency-max", 2, "{item|id}", [{ gte: ["self:level", 12] }]]);
});

test("Stand Power effect: Distant Precision and Point-Blank Fury rules are built from type and level", async () => {
    const src = readFileSync(new URL("../scripts/builder.js", import.meta.url), "utf8");
    assert.match(src, /lv >= 17 \? 4 : lv >= 15 \? 3 : lv >= 5 \? 2 : 1/);
    assert.match(src, /close-range-power-stand" && lv >= 7/);
    assert.match(src, /predicate: \[\{ gt: \["target:distance", 60\] \}\]/);
});

test("Worn Stand: merged ghostly resistance excludes force, spirit, ghost touch and area damage (book Integrated line)", () => {
    const f = JSON.parse(readFileSync(new URL("../packs/_source/stand-effects/effect-worn-stand.json", import.meta.url)));
    const r = f.system.rules.find((x) => x.key === "Resistance");
    assert.deepEqual(r.exceptions, ["force", "ghost-touch", "spirit", "area-damage"]);
});

test("Brute Force: 'until the end of your turn' reads as this turn's timer; Bizarre Trick's off-guard gets it", async () => {
    const M = await import("../scripts/automation-math.js");
    const d = JSON.parse(readFileSync(new URL("../packs/_source/stand-feats/bizarre-trick.json", import.meta.url))).system.description.value;
    const og = M.conditionOutcomes(d, 12).find((o) => o.slug === "off-guard");
    assert.equal(og.timer, "end-turn");
    assert.deepEqual(og.degrees, [1, 0]);
});

test("Colony area weakness: half the level (min 1), halved by Endless Colony", async () => {
    const { colonyAreaWeakness } = await import("../scripts/stand-math.js");
    assert.equal(colonyAreaWeakness(7), 3);
    assert.equal(colonyAreaWeakness(16), 8);
    assert.equal(colonyAreaWeakness(16, true), 4);
    assert.equal(colonyAreaWeakness(1, true), 1);
});

test("isAreaText: bursts, cones, emanations and lines are area damage", async () => {
    const { isAreaText } = await import("../scripts/automation-math.js");
    assert.equal(isAreaText("<p>Each creature in a 10-foot burst takes 2d6 fire</p>"), true);
    assert.equal(isAreaText("<p>a 15-foot cone</p>"), true);
    assert.equal(isAreaText("<p>One creature in your stand's reach takes damage</p>"), false);
});

test("round 13: area flags on Freeze the Air, unfocused Paper Seal, zones, seeking bomb; one roll for overlapping bursts; GM reach recheck", () => {
    const src = readFileSync(new URL("../scripts/automation.js", import.meta.url), "utf8");
    assert.match(src, /title: "Freeze the air", area: true/);
    assert.match(src, /title: focus \? "Paper Seal \(focused\)" : "Paper Seal".*area: lv >= 5 && !focus/);
    assert.match(src, /spec\.saveMod \?\? 0, basic: true, area: true/);
    assert.match(src, /title: "Seeking bomb", area: true/);
    // overlapping bursts: extra dice join the token's one roll; no second applyParts per extra burst
    assert.match(src, /title: "Bomb Touch", area: true, split: false, damage: formula, save: "reflex", extra,/);
    assert.doesNotMatch(src, /extra burst\$\{more > 1/);
    // Paper Seal's persistent damage reads the real degree, not a line by name
    assert.match(src, /degrees\.get\(t\) === 0\) await hiddenScope\(\[t\], \(\) => applyParts/);
    // Brute Force: the GM measures again (3D) or asks
    assert.match(src, /if \(args\.reachCheck\)/);
    assert.match(src, /DialogV2\.confirm\(\{ window: \{ title \}, content: `<p>The stand's token isn't on the scene/);
});

test("round 14: Bomb Touch actions route to their own buttons; seeking bomb bound to its release, must cover the chased creature", () => {
    const src = readFileSync(new URL("../scripts/automation.js", import.meta.url), "utf8");
    for (const s of ["bomb-touch-detonate", "bomb-touch-killer-queens-touch", "bomb-touch-surge-creature-bomb", "bomb-touch-detonate-creature", "bomb-touch-surge-seeking-bomb"]) {
        assert.match(src, new RegExp(`case "${s}":`));
        assert.match(src, new RegExp(`const ownResolver = \\[[^\\]]*"${s}"`));
    }
    assert.match(src, /SEEKING_BUSY\.has\(releaseId\) \|\| seekingDone\(releaseId, actor\)/);
    assert.match(src, /if \(!M\.inBurst\(point\.x, point\.y, sq\(chased\), burst\)\)/);
    assert.match(src, /const spareSet = new Set\(spareIds \?\? /);
    assert.match(src, /Everyone in the blast was spared/);
});

test("round 15: bombs belong to the user, share one limit, pick one creature; Creature Bomb free from 13th; hidden creatures stay GM-only", async () => {
    const src = readFileSync(new URL("../scripts/automation.js", import.meta.url), "utf8");
    assert.match(src, /const bombOwner = \(actor\) => \(actor\?\.type === "character" \? actor : userActor\(actor\) \?\? actor\)/);
    assert.match(src, /while \(armed\.length >= max\)/);
    assert.match(src, /chosen\.length !== 1 \|\| \(creatureIds \?\? \[\]\)\.length !== 1/);
    assert.match(src, /moved into the blast after you looked\. \$\{STOP\}/);
    assert.match(src, /game\.user\.isGM \|\| !t\.hidden/);
    assert.match(src, /HIDDEN_SPEAKERS\.has\(id\)/);
    assert.match(src, /alias: "A hidden creature"/);
    assert.match(src, /gmOnly: true/);
    const main = readFileSync(new URL("../scripts/main.js", import.meta.url), "utf8");
    assert.match(main, /const waived = waivedCost\(item, actor\)/);
    assert.match(src, /if \(waivedCost\(message\.item, actorFrom\(actorUuid\)\)\)/);
});

test("round 16: checks before any roll in Detonate; hidden disarms and creature results GM-only; quiet hidden saves; strict creature choice", () => {
    const src = readFileSync(new URL("../scripts/automation.js", import.meta.url), "utf8");
    const det = src.slice(src.indexOf("OPS.bombDetonate"), src.indexOf("/* Bomb Touch's seeking bomb"));
    // the newcomer check and the GM's hidden choices come before the first creature resolve
    assert.ok(det.indexOf("moved into the blast after you looked") < det.indexOf('title: "Creature bomb"'));
    assert.ok(det.indexOf("gmSpareHidden(") < det.indexOf('title: "Creature bomb"'));
    assert.match(det, /moved while the blast was being set up/);
    assert.match(det, /"Creature bomb \(hidden, GM only\)", cgm, \{ gmOnly: true \}/);
    assert.match(src, /quiet: !!t\.hidden/);
    assert.match(src, /createMessage: false/);
    assert.match(src, /"Bomb Touch: disarmed \(GM only\)"/);
    assert.match(src, /if \(tgt\.length === 1 && hit\.length === 1\) return \[hit\[0\]\.t\.id\]/);
});

test("round 16: hidden newcomers during the GM's dialog get asked again; the free cost shows at the top", () => {
    const src = readFileSync(new URL("../scripts/automation.js", import.meta.url), "utf8");
    assert.match(src, /const more = await gmSpareHidden\(owner, ask, "Detonate"\)/);
    assert.match(src, /\(count\.get\(t\.id\) \?\? 1\) - 1/);
    const main = readFileSync(new URL("../scripts/main.js", import.meta.url), "utf8");
    assert.match(main, /Cost now: 1 action, no Stand Point \(free from 13th\)/);
});

test("round 16: a damage roll that lands only on GM-hidden creatures is a GM-only card, not a roll", () => {
    const src = readFileSync(new URL("../scripts/automation.js", import.meta.url), "utf8");
    assert.match(src, /const allHidden = tokens\.length && tokens\.every\(\(t\) => t\?\.hidden\)/);
    assert.match(src, /if \(roll && allHidden\) await card\(actor, `\$\{title\}: damage \(GM only\)`/);
});

test("round 17: coverage and overlap counts read again after every dialog; hidden arming fully private", () => {
    const src = readFileSync(new URL("../scripts/automation.js", import.meta.url), "utf8");
    const det = src.slice(src.indexOf("OPS.bombDetonate"), src.indexOf("/* Bomb Touch's seeking bomb"));
    assert.match(det, /if \(visKey\(now\) !== visKey\(count\)\)/);
    assert.match(det, /left the blast after you looked/);
    assert.match(det, /count = now; all = tokAt\(now\)/);
    assert.ok(det.indexOf("visKey(now)") < det.indexOf('title: "Creature bomb"'));
    assert.match(src, /rollSave\(t\.actor, "fortitude", standDC\(owner\), \{ quiet: !!t\.hidden, label: "Bomb Touch" \}\)/);
    assert.match(src, /shrugs off the creature bomb`, \["critical success: not armed"\], \{ gmOnly: !!t\.hidden \}/);
});

test("button pass: resolveChosen receives reachCheck (a free name there threw for every generic Resolve)", () => {
    const src = readFileSync(new URL("../scripts/automation.js", import.meta.url), "utf8");
    assert.match(src, /async function resolveChosen\([^)]*reachCheck = null, message = null\)/);
    assert.match(src, /resolveChosen\(item, actor, parsed, T, apply, cols, strikeLike, r, traits, firstUseMark, reachCheck, message\)/);
});

test("round 18: one user-owned store for both sheets, Bulk cap enforced, dedicated deck handlers on each card", async () => {
    const src = readFileSync(new URL("../scripts/automation.js", import.meta.url), "utf8");
    assert.match(src, /const storeOwner = \(actor\) => bombOwner\(actor\)/);
    assert.match(src, /list = list\.filter\(\(e\) => bulkFits\(e\.bulk, lv\)\)/);
    assert.match(src, /if \(!bulkFits\(card0\.bulk, lv\)\) return/);
    // refusals come before the Card Burst payment, and the object leaves the deck before the roll
    const flick = src.slice(src.indexOf("OPS.cardFlick"), src.indexOf("OPS.phaseRelease"));
    assert.ok(flick.indexOf("nothing stored") < flick.indexOf("payOrRefuse("));
    assert.ok(flick.indexOf('hasSave(t.actor, "reflex")') < flick.indexOf("payOrRefuse("));
    assert.ok(flick.indexOf("claimEntry(owner, \"deck\", index)") < flick.indexOf("await resolve("));
    assert.match(src, /case "card-storage-flick-a-card":\n\s+case "card-storage-card-burst": \{/);
    assert.match(src, /"card-storage", "card-storage-flick-a-card", "card-storage-card-burst",/);
    const { cardCap } = await import("../scripts/automation-math.js");
    const fits = (b, lv) => (b === "L" ? 0.1 : Number(b)) <= cardCap(lv);
    assert.deepEqual([1, 5, 9, 13, 17].map((lv) => ["L", "1", "2", "3", "4", "6", "12"].filter((b) => fits(b, lv)).at(-1)), ["1", "3", "4", "6", "12"]);
    assert.deepEqual([1, 5, 9, 13].map((lv) => ["1", "2", "3", "4", "6", "12"].find((b) => !fits(b, lv))), ["2", "4", "6", "12"]);
});

test("round 18: hidden results split by visibility for Pain Link, Redirect Misfortune, Erasure and Gravity Flip; previewed burst counts compared", () => {
    const src = readFileSync(new URL("../scripts/automation.js", import.meta.url), "utf8");
    assert.match(src, /return splitCard\(actor, "Erasure: pull", lines, "Nobody was pulled\."\)/);
    assert.match(src, /return splitCard\(actor, `Gravity Flip:/);
    assert.match(src, /"Redirect Misfortune \(hidden, GM only\)", gmLines, \{ gmOnly: true \}/);
    assert.match(src, /`\$\{title\} \(hidden, GM only\)`, \[`\$\{esc\(t\.name\)\}: \$\{DEGREE\[d\]\}`/);
    assert.match(src, /hiddenScope\(\[t\], \(\) => applyParts\(t, \[\{ total: amount, type: "untyped" \}\]\)\)/);
    assert.match(src, /seenCounts\[t\.id\] !== count\.get\(t\.id\)/);
    assert.match(src, /seen: cover\.map\(\(t\) => t\.id\), seenCounts \}/);
});

test("round 19: refusals go back to their own requester (no global relay); stores claim before rolling and restore on no result", () => {
    const src = readFileSync(new URL("../scripts/automation.js", import.meta.url), "utf8");
    assert.doesNotMatch(src, /REMOTE_RUNS|NOTICE_SENT|installRelay/);
    assert.match(src, /const r = await OPS\[op\]\(args\);\n\s+if \(r instanceof Refusal\) toSender\(r\.text\);/);
    assert.match(src, /if \(e instanceof SaveIncomplete\) \{ toSender\(e\.message\);/);
    // every op refusal is returned (and so routed to its sender), none raised as a bare notification
    const ops = src.split(/\n(?=OPS\.\w+ = async)/).slice(1).map((b) => b.slice(0, b.indexOf("\n};")));
    for (const b of ops) assert.doesNotMatch(b, /return ui\.notifications\.warn\(/, b.slice(0, 40));
    const body = src.slice(src.indexOf("export function scrubHidden"), src.indexOf("export async function autoFromSocket"));
    const scrubHidden = new Function(`const canvas = undefined; ${body.replace("export ", "")}; return scrubHidden;`)();
    assert.equal(scrubHidden("Secret H has no Will save; Foe V does.", [{ name: "Secret H", hidden: true }, { name: "Foe V", hidden: false }]), "a creature has no Will save; Foe V does.");
    for (const [op, key] of [["cardFlick", "deck"], ["phaseRelease", "phase"], ["unfold", "seals"]]) {
        assert.match(src, new RegExp(`OPS\\.${op} = async \\(args\\) => storeQueue\\(storeOwner\\(actorFrom\\(args\\.actorUuid\\)\\), "${key}"`));
        const f = src.slice(src.indexOf(`async function ${op}Now`), src.indexOf("\n}\n", src.indexOf(`async function ${op}Now`)));
        assert.ok(f.indexOf(`claimEntry(owner, "${key}", index)`) < f.indexOf("await resolve("), op);
        assert.match(f, /await putBack\(\)/);
    }
});

test("round 19: hidden rows leave resolve's public lines for a GM-only card; Pain Link's hidden host stays GM-only", () => {
    const src = readFileSync(new URL("../scripts/automation.js", import.meta.url), "utf8");
    assert.match(src, /if \(!\(split && t\.hidden\)\) lines\.push\(line\);/);
    assert.match(src, /`\$\{title\}: hidden creatures \(GM only\)`, gmRows, \{ gmOnly: true \}/);
    assert.match(src, /hiddenScope\(\[t\], \(\) => applyParts\(t, \[\{ total: half, type: "untyped" \}\]\)\)/);
    assert.match(src, /\{ gmOnly: !!t\.hidden \}\);/);
    assert.match(src, /`A stored blow lands on \$\{shownName\(t\)\}`/);
    assert.match(src, /if \(\(dg\.get\(t\) \?\? 3\) <= 1\)/);
});

test("round 20 button pass: Pain Link, Paper Seal and Phase Store action cards get their dedicated handlers, no generic Resolve", () => {
    const src = readFileSync(new URL("../scripts/automation.js", import.meta.url), "utf8");
    for (const slugs of [["pain-link", "pain-link-link", "pain-link-surge", "pain-link-surge-pain-flare"], ["paper-seal", "paper-seal-seal", "paper-seal-unfold"], ["phase-store", "phase-store-store-a-blow", "phase-store-surge-blow"]]) {
        assert.match(src, new RegExp(slugs.map((x) => `case "${x}":`).join("\\n\\s+")));
        for (const x of slugs) assert.match(src.slice(src.indexOf("const ownResolver")), new RegExp(`"${x}"`));
    }
    const op = src.slice(src.indexOf("OPS.phaseStoreSurge"), src.indexOf("OPS.unfold = async"));
    assert.ok(op.indexOf("refuse(`Phase Store holds") < op.indexOf("payOrRefuse("));
    assert.match(op, /surge: true/);
});

test("round 20: Pain Link records the user from either sheet; automatic damage and transfer read the same user; timers spare another source", () => {
    const src = readFileSync(new URL("../scripts/automation.js", import.meta.url), "utf8");
    assert.match(src, /putEffect\(t\.actor, "Effect: Pain Link", \{ flags: \{ origin: user\.uuid \}/);
    assert.match(src, /const e = linkOf\(t, actor\);/);
    assert.match(src, /removeCondition\(user, c\.slug\)/);
    assert.match(src, /pickConditions\(linkUser\(actor\)\)/);
    assert.match(src, /holds\(actor\) \|\| holds\(standActor\(actor\)\)/);
    assert.match(src, /\["immobilized", "start-user"\]/);
    assert.match(src, /o\.timers = \(o\.timers \?\? \[\]\)\.filter\(\(\[x\]\) => !x \|\| owned\.has\(x\) \|\| !\(pre\.has\(x\)/);   // (round 29) a timer the module already owns is extended
    assert.match(src, /const d = await rollSave\(t\.actor, save, dc/);
});
