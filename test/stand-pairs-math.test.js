// (12-19, Astra review) user–stand pairs: owners of the character who can't control the stand, and one-way links.
import { test } from "node:test";
import assert from "node:assert/strict";
import { missingOwners, reciprocal, withOwners } from "../scripts/stand-pairs-math.js";

test("a player who owns the character but not the stand is found; default levels count", () => {
    assert.deepEqual(missingOwners({ default: 0, gm: 3, p1: 3 }, { default: 0, gm: 3, p1: 1 }), ["p1"]);
    assert.deepEqual(missingOwners({ p1: 3 }, { default: 3 }), []);
    assert.deepEqual(missingOwners({ p1: 2 }, {}), []); // Observer on the character isn't ownership
    assert.deepEqual(missingOwners({ default: 3 }, {}), []); // "default" isn't a player
});

test("giving Owner keeps everyone else's level", () => {
    assert.deepEqual(withOwners({ default: 1, p2: 2 }, ["p1"]), { default: 1, p2: 2, p1: 3 });
});

test("a link must point both ways", () => {
    assert.equal(reciprocal("Actor.u", "Actor.u", "Actor.s", "Actor.s"), true);
    assert.equal(reciprocal("Actor.u", "Actor.other", "Actor.s", "Actor.s"), false);
    assert.equal(reciprocal("Actor.u", "Actor.u", "Actor.old", "Actor.s"), false);
});
