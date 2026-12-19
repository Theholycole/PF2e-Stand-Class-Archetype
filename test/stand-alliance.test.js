// (round 35, found live) a stand with no alliance of its own is on its user's side (premades, GM-run stands)
import { test } from "node:test";
import assert from "node:assert/strict";
const MOD = "pf2e-stand-class-archetype";
const actors = new Map();
globalThis.fromUuidSync = (u) => actors.get(u) ?? null;
globalThis.Hooks = { once() {}, on() {} };
const S = await import("../scripts/stand-alliance.js");
class Base { get alliance() { return this.system.details.alliance; } isAllyOf(e) { return this.alliance !== null && this !== e && this.alliance === e.alliance; } }
class Char extends Base {}
assert.equal(S.install(Char), true);
assert.equal(S.install(Char), false, "installed once");
const mk = (uuid, { src, derived, user } = {}) => { const a = Object.assign(new Char(), { uuid, flags: user ? { [MOD]: { user } } : {}, _source: { system: { details: src === undefined ? {} : { alliance: src } } }, system: { details: { alliance: derived } } }); actors.set(uuid, a); return a; };
test("round 35: an unowned premade's stand (PF2e: opposition) is its user's ally; a set alliance and non-stands are untouched", () => {
    const user = mk("Actor.u", { src: "party", derived: "party" });
    const stand = mk("Actor.s", { derived: "opposition", user: "Actor.u" });
    assert.equal(stand.alliance, "party");
    assert.equal(stand.isAllyOf(user), true);
    const ally = mk("Actor.a", { src: "party", derived: "party" });
    assert.equal(stand.isAllyOf(ally), true);
    // a GM-run villain's stand: the villain is opposition, so is its stand
    const villain = mk("Actor.v", { derived: "opposition" }), vs = mk("Actor.vs", { derived: "opposition", user: "Actor.v" });
    assert.equal(vs.isAllyOf(villain), true);
    assert.equal(vs.isAllyOf(user), false);
    // a stand given an alliance on purpose keeps it; a neutral user's stand is neutral
    assert.equal(mk("Actor.s2", { src: "opposition", derived: "opposition", user: "Actor.u" }).alliance, "opposition");
    mk("Actor.n", { src: null, derived: null });
    assert.equal(mk("Actor.s3", { derived: "opposition", user: "Actor.n" }).alliance, null);
    // not a stand; a missing user
    assert.equal(mk("Actor.x", { derived: "opposition" }).alliance, "opposition");
    assert.equal(mk("Actor.s4", { derived: "opposition", user: "Actor.gone" }).alliance, "opposition");
});
