// (round 35) Manifest Stand's space: an open adjacent space the user picks (diagonals count), Long Arm's square in range, and the same
// checks on every other placement: the whole footprint inside the map, unoccupied (hidden tokens too, never named), at the user's
// elevation, seen by the user (walls, not the GM's view) and with line of effect (a window blocks it). Checked again just before the
// token is made.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import * as P from "../scripts/placement-math.js";

const MOD = "pf2e-stand-class-archetype";
globalThis.Hooks ??= { on() {}, once() {}, off() {} };
const A = await import("../scripts/automation.js");

// segment intersection for the wall stub
const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
const meets = (p1, p2, q1, q2) => cross(p1, p2, q1) * cross(p1, p2, q2) < 0 && cross(q1, q2, p1) * cross(q1, q2, p2) < 0;

function actor({ uuid, name, type = "character", level = 7, feats = [], flags = {} }) {
    const conds = [];
    return { uuid, id: uuid.split(".").pop(), name, type, level, flags, conds, system: { attributes: { hp: { value: 40, max: 60 } }, details: { level: { value: level } } },
        getFlag: (m, k) => flags[k], async setFlag(m, k, v) { flags[k] = v; }, hasCondition: (s) => conds.includes(s),
        itemTypes: { feat: feats.map((slug) => ({ system: { slug } })), effect: [], condition: [], action: [] }, async update() {} };
}
/** A 10×10 playable map with 2 squares of padding (squares 2..11); the user at (5,5). walls: [{a,b,sight,move}] in pixels. */
function world({ size = 1, level = 7, feats = [], range = "C", userAt = [5, 5], elevation = 0, gm = true, walls = [], light = null, senses = [] } = {}) {
    const notices = [], messages = [], actors = new Map(), created = [];
    const gmUser = { id: "gm", isGM: true }, player = { id: "p1", isGM: false };
    globalThis.ui = { notifications: { warn: (t) => notices.push(t), info() {}, error() {} } };
    globalThis.game = { user: gm ? gmUser : player, users: { activeGM: gmUser, filter: () => [gmUser], find: () => null }, messages: { get: () => null }, time: { worldTime: 1000 }, combat: null, socket: { emit() {} } };
    globalThis.fromUuidSync = (u) => actors.get(u) ?? null;
    globalThis.ChatMessage = { create: async (d) => { messages.push(d); return d; }, getSpeaker: () => ({}), getWhisperRecipients: () => [gmUser] };
    globalThis.foundry = { utils: { randomID: () => "r" }, applications: { ux: { TextEditor: { implementation: { enrichHTML: async (x) => x } } } } };
    globalThis.CONFIG = { Canvas: { polygonBackends: Object.fromEntries(["sight", "move"].map((type) => [type, { testCollision: (o, d, c) => walls.some((w) => w[c.type] && meets(o, d, w.a, w.b)) }])) } };
    const tokens = Object.assign([], { get: (id) => tokens.find((t) => t.id === id) });
    const scene = { grid: { size: 100 }, dimensions: { sceneRect: { x: 200, y: 200, width: 1000, height: 1000 } }, tokens,
        async createEmbeddedDocuments(kind, docs) { for (const d of docs) { created.push(d); tokens.push({ ...d, id: `new${created.length}`, parent: scene, actor: actors.get(d.actorUuid) }); } return docs; },
        async updateEmbeddedDocuments(k, ups) { for (const x of ups) Object.assign(tokens.get(x._id) ?? {}, x); } };
    // (round 35) light: { darkness (scene level), lights: [[x0,y0,x1,y1] px boxes], darkness sources: [[...]] }
    const inBox = (pt, b) => pt.x >= b[0] && pt.x <= b[2] && pt.y >= b[1] && pt.y <= b[3];
    globalThis.canvas = { scene, ...(light ? { effects: { testInsideLight: (pt) => (light.lights ?? []).some((b) => inBox(pt, b)), testInsideDarkness: (pt) => (light.magic ?? []).some((b) => inBox(pt, b)), getDarknessLevel: () => light.darkness ?? 0 } } : {}) };
    const u = actor({ uuid: "Actor.u", name: "User", level, feats: ["long-range-stand", ...feats] });
    const st = actor({ uuid: "Actor.st", name: "User's Stand", type: "npc", level, flags: { user: "Actor.u", build: { grades: { range } } } });
    st.prototypeToken = { width: size, height: size };
    st.getTokenDocument = async (d) => ({ toObject: () => ({ ...d, actorId: st.id, actorUuid: st.uuid, width: size, height: size }) });
    u.flags.stand = st.uuid;
    u.system.perception = { senses: senses.map((type) => ({ type })) };
    for (const a of [u, st]) actors.set(a.uuid, a);
    const ut = { id: "ut", actor: u, actorId: u.id, parent: scene, name: "User", x: userAt[0] * 100, y: userAt[1] * 100, width: 1, height: 1, elevation, hidden: false };
    tokens.push(ut);
    let n = 0;
    const put = (x, y, { w = 1, z = 0, hidden = false, name = `Foe${++n}` } = {}) => {
        const f = actor({ uuid: `Actor.${name}`, name, type: "npc" }); actors.set(f.uuid, f);
        const t = { id: name, actor: f, actorId: f.id, parent: scene, name, x: x * 100, y: y * 100, width: w, height: w, elevation: z, hidden };
        tokens.push(t); return t;
    };
    return { notices, messages, actors, created, scene, u, st, ut, put, send: (op, args) => A.autoFromSocket({ op, args: { from: "p1", ...args } }) };
}
const vwall = (x, y0, y1, kind = { sight: true, move: true }) => ({ a: { x, y: y0 }, b: { x, y: y1 }, ...kind });

test("round 35 math: adjacent spots (sides and corners) for Medium and Large stands; a click centres the footprint; a flier 80 ft up isn't in the ground square", () => {
    const me = { x: 5, y: 5, w: 1, h: 1 };
    assert.deepEqual(P.adjacentSpots(me).map((p) => [p.x, p.y]).sort(), [[4, 4], [4, 5], [4, 6], [5, 4], [5, 6], [6, 4], [6, 5], [6, 6]]);
    assert.equal(P.adjacentSpots(me, 2, 2).length, 12);
    assert.ok(P.adjacentSpots(me, 2, 2).every((p) => P.adjacent(p, me) && !P.overlaps(p, me)));
    assert.deepEqual(P.spotAt(650, 550, 100, 1, 1), { x: 6, y: 5, w: 1, h: 1 });
    assert.deepEqual(P.spotAt(700, 600, 100, 2, 2), { x: 6, y: 5, w: 2, h: 2 });
    assert.equal(P.sameLevel({ w: 1, z: 0 }, { w: 1, z: 80 }), false);
    assert.equal(P.sameLevel({ w: 1, z: 30 }, { w: 1, z: 30 }), true);
    assert.equal(P.inside({ x: 1, y: 5, w: 1, h: 1 }, { x: 2, y: 2, w: 10, h: 10 }), false);
    assert.equal(P.inside({ x: 11, y: 11, w: 2, h: 2 }, { x: 2, y: 2, w: 10, h: 10 }), false);
});

test("round 35: Manifest Stand takes the chosen left or diagonal space (actual token coordinates); right is refused while occupied; a space not next to you is refused", async () => {
    for (const [x, y] of [[4, 5], [4, 4], [6, 6]]) {
        const w = world();
        assert.equal(await A.placeStand(w.u, { x, y }, "adjacent"), null);
        assert.deepEqual([w.created[0].x, w.created[0].y, w.created[0].elevation], [x * 100, y * 100, 0]);
    }
    const w = world(); w.put(6, 5, { name: "Ogre" });
    const no = await A.placeStand(w.u, { x: 6, y: 5 }, "adjacent");
    assert.equal(no, "That space isn't open.");
    assert.equal(w.created.length, 0);
    assert.match(await A.placeStand(w.u, { x: 7, y: 5 }, "adjacent"), /adjacent to you \(diagonals count\)/);
    assert.equal(w.created.length, 0);
});

test("round 35: a hidden occupant: the player's own pre-check can't know it (no leak), the final check refuses with the same words, never its name", async () => {
    const w = world({ gm: false }); w.put(6, 5, { hidden: true, name: "Lurker" });
    assert.equal(A.standSpotProblem(w.u, { x: 6, y: 5 }, "adjacent", { knownOnly: true }), null);
    assert.ok(A.openStandSpots(w.u).some((p) => p.x === 6 && p.y === 5), "the player's list includes it");
    const no = await A.placeStand(w.u, { x: 6, y: 5 }, "adjacent");
    assert.equal(no, "That space isn't open.");
    assert.doesNotMatch(no, /Lurker/);
    assert.equal(w.created.length, 0);
});

test("round 35: walls: an opaque wall blocks sight; a window (sight passes, movement doesn't) blocks line of effect; the GM's view doesn't count", async () => {
    let w = world({ walls: [vwall(600, 450, 650)] });
    assert.equal(await A.placeStand(w.u, { x: 6, y: 5 }, "adjacent"), "You can't see that space.");
    assert.equal(await A.placeStand(w.u, { x: 4, y: 5 }, "adjacent"), null, "the other side is fine");
    w = world({ walls: [vwall(600, 450, 650, { sight: false, move: true })] });
    assert.match(await A.placeStand(w.u, { x: 6, y: 5 }, "adjacent"), /no line of effect/);
    assert.equal(w.created.length, 0);
    // a blinded user sees no space at all
    w = world(); w.u.conds.push("blinded");
    assert.equal(await A.placeStand(w.u, { x: 4, y: 5 }, "adjacent"), "You can't see that space.");
});

test("round 35: map edge and padding: a space outside the playable area is refused; a Large stand must fit whole", async () => {
    let w = world({ userAt: [2, 5] });
    assert.equal(await A.placeStand(w.u, { x: 1, y: 5 }, "adjacent"), "That space is outside the map.");
    assert.equal(A.openStandSpots(w.u).some((p) => p.x < 2), false);
    w = world({ userAt: [11, 11], size: 2 });
    assert.equal(await A.placeStand(w.u, { x: 12, y: 10 }, "adjacent"), "That space is outside the map.");
    assert.equal(await A.placeStand(w.u, { x: 9, y: 9 }, "adjacent"), null);
    assert.deepEqual([w.created[0].x, w.created[0].y, w.created[0].width], [900, 900, 2]);
});

test("round 35: a Large stand's whole footprint: one square overlapping a token is refused; elevation: a flier 80 ft up doesn't block, one at your elevation does", async () => {
    let w = world({ size: 2 }); w.put(7, 5);
    assert.equal(await A.placeStand(w.u, { x: 6, y: 4 }, "adjacent"), "That space isn't open.");
    assert.equal(await A.placeStand(w.u, { x: 3, y: 5 }, "adjacent"), null);
    w = world(); w.put(6, 5, { z: 80 });
    assert.equal(await A.placeStand(w.u, { x: 6, y: 5 }, "adjacent"), null);
    w = world({ elevation: 30 }); w.put(6, 5, { z: 30 });
    assert.equal(await A.placeStand(w.u, { x: 6, y: 5 }, "adjacent"), "That space isn't open.");
    assert.equal(await A.placeStand(w.u, { x: 4, y: 5 }, "adjacent"), null);
    assert.equal(w.created[0].elevation, 30, "the stand comes out at the user's elevation");
});

test("round 35: every adjacent space blocked: no open spot is offered; a space taken after the pick is refused when the token is made", async () => {
    let w = world();
    for (const [x, y] of P.adjacentSpots({ x: 5, y: 5, w: 1, h: 1 }).map((p) => [p.x, p.y])) w.put(x, y);
    assert.deepEqual(A.openStandSpots(w.u), []);
    w = world();
    assert.equal(A.standSpotProblem(w.u, { x: 4, y: 5 }, "adjacent", { knownOnly: true }), null, "open when picked");
    w.put(4, 5, { name: "Latecomer" });
    assert.equal(await A.placeStand(w.u, { x: 4, y: 5 }, "adjacent"), "That space isn't open.");
    assert.equal(w.created.length, 0);
});

test("round 35: Long Arm keeps its range (not adjacency) with the same space checks on the whole footprint", async () => {
    const w = world({ level: 13, feats: ["long-arm"], range: "D", userAt: [2, 2] });   // 30-ft tether
    assert.equal(await A.placeStand(w.u, { x: 8, y: 2 }, "longArm"), null, "30 ft away");
    assert.deepEqual([w.created[0].x, w.created[0].y], [800, 200]);
    const w2 = world({ level: 13, feats: ["long-arm"], range: "D", userAt: [2, 2] });
    assert.match(await A.placeStand(w2.u, { x: 9, y: 2 }, "longArm"), /35 feet from you; your stand's range is 30 feet/);
    w2.put(8, 2);
    assert.equal(await A.placeStand(w2.u, { x: 8, y: 2 }, "longArm"), "That space isn't open.");
    const w3 = world({ level: 13, feats: ["long-arm"], range: "D", userAt: [2, 2], size: 2 });
    assert.match(await A.placeStand(w3.u, { x: 9, y: 2 }, "longArm"), /35 feet from you/, "a Large stand's nearest square counts");
    assert.match(await A.placeStand(w3.u, { x: 1, y: 8 }, "longArm"), /outside the map/);
    const w4 = world({ level: 12, feats: ["long-arm"] });
    assert.match(await A.placeStand(w4.u, { x: 8, y: 5 }, "longArm"), /13th-level feature/);
});

test("round 35: Undying Remnant reforms only into an open space (never named), on the map", async () => {
    const w = world();
    w.u.flags.undyingRemnant = { until: 0, scattered: { ready: true, at: { x: 5, y: 5 }, token: "Token.ut" } };
    const look = globalThis.fromUuidSync; globalThis.fromUuidSync = (u) => (u === "Token.ut" ? w.ut : look(u));
    w.ut.hidden = true;
    w.put(6, 5, { name: "Guard", hidden: true });
    assert.match((await w.send("reform", { actorUuid: w.u.uuid, point: { x: 6, y: 5 } })).text, /That space isn't open/);
    assert.doesNotMatch(JSON.stringify(w.messages), /Guard/);
    assert.equal(w.ut.x, 500);
});

test("round 35: no silent space to the right: Manifest without a pick places nothing; the request carries the mode; one-click unmanifest stays", () => {
    const main = fs.readFileSync(new URL("../scripts/main.js", import.meta.url), "utf8");
    assert.doesNotMatch(main, /userToken\.x \+ userToken\.width/);
    assert.match(main, /if \(!at\) return refuseToggle\("Manifest Stand: pick an open space/);
    assert.match(main, /at = await chooseStandSpot\(user, "adjacent"\)/);
    assert.match(main, /type: "toggle", userUuid: user\.uuid, at, mode,/);
    assert.match(main, /if \(existing\.length\) \{\s*if \(at\) return refuseToggle[^\n]*\n\s*await scene\.deleteEmbeddedDocuments/);
    const auto = fs.readFileSync(new URL("../scripts/automation.js", import.meta.url), "utf8");
    assert.doesNotMatch(auto, /\?\? \{ x: base\.x \+ base\.w, y: base\.y \}/, "minions: no fallback onto a taken space");
    assert.doesNotMatch(auto, /return \{ x: t\.x \+ \(t\.width \?\? 1\) \* g, y: t\.y \};/, "Worn Stand / Leave Host: no fallback to the right");
});

test("round 35 (found live): a token still animating on this client is checked where it's going (its stored position and elevation)", async () => {
    const w = world(); w.put(7, 5, { name: "Mover" });
    const user = w.ut; user._source = { x: 500, y: 500, width: 1, height: 1, elevation: 30 };   // raised to 30; this client still shows 0
    const mover = w.scene.tokens.get("Mover"); mover._source = { x: 600, y: 500, width: 1, height: 1, elevation: 0 }; // arrived at 6,5; still drawn at 7,5
    assert.equal(await A.placeStand(w.u, { x: 6, y: 5 }, "adjacent"), null, "the mover is on the ground, the user at 30 ft");
    assert.equal(w.created[0].elevation, 30);
    const w2 = world(); w2.put(7, 5, { name: "Mover" });
    w2.scene.tokens.get("Mover")._source = { x: 400, y: 500, width: 1, height: 1, elevation: 0 };
    assert.equal(await A.placeStand(w2.u, { x: 4, y: 5 }, "adjacent"), "That space isn't open.");
});

test("round 35: lighting and darkvision, from the user's own senses: an unlit square in a dark scene is refused without darkvision, seen with darkvision or a light there; magical darkness needs greater darkvision (Manifest and Long Arm, checked again at creation)", async () => {
    const dark = { darkness: 1, lights: [], magic: [] };
    let w = world({ light: dark });
    assert.equal(A.standSpotProblem(w.u, { x: 4, y: 5 }, "adjacent", { knownOnly: true }), "That space is too dark for you to see.");
    assert.equal(await A.placeStand(w.u, { x: 4, y: 5 }, "adjacent"), "That space is too dark for you to see.");
    assert.deepEqual(A.openStandSpots(w.u), []);
    w = world({ light: dark, senses: ["darkvision"] });
    assert.equal(await A.placeStand(w.u, { x: 4, y: 5 }, "adjacent"), null);
    w = world({ light: { ...dark, lights: [[400, 500, 500, 600]] } });   // a torch over (4,5) only
    assert.equal(await A.placeStand(w.u, { x: 6, y: 5 }, "adjacent"), "That space is too dark for you to see.");
    assert.equal(await A.placeStand(w.u, { x: 4, y: 5 }, "adjacent"), null);
    w = world({ light: { darkness: 0, magic: [[400, 500, 500, 600]] }, senses: ["darkvision"] });
    assert.equal(await A.placeStand(w.u, { x: 4, y: 5 }, "adjacent"), "That space is too dark for you to see.", "magical darkness");
    w = world({ light: { darkness: 0, magic: [[400, 500, 500, 600]] }, senses: ["greater-darkvision"] });
    assert.equal(await A.placeStand(w.u, { x: 4, y: 5 }, "adjacent"), null);
    w = world({ light: { darkness: 0.7 } });   // dim scene light (PF2e: dark only at a light level of 0.25 or less)
    assert.equal(await A.placeStand(w.u, { x: 4, y: 5 }, "adjacent"), null);
    w = world({ level: 13, feats: ["long-arm"], range: "D", userAt: [2, 2], light: dark });
    assert.equal(await A.placeStand(w.u, { x: 8, y: 2 }, "longArm"), "That space is too dark for you to see.");
});

test("round 35: merged (Worn Stand): ordinary placement is refused; boxed in, separating keeps the merge and makes no token; with room, the token comes first, then the merge ends", async () => {
    let w = world({ feats: ["integrated-stand"] });
    const worn = () => ({ name: "Effect: Worn Stand", async delete() { w.u.itemTypes.effect = w.u.itemTypes.effect.filter((e) => e.name !== "Effect: Worn Stand"); } });
    w.u.itemTypes.effect.push(worn());
    assert.match(await A.placeStand(w.u, { x: 6, y: 5 }, "adjacent"), /merged with you \(Worn Stand\)/);
    assert.equal(w.created.length, 0);
    assert.equal(A.wornMerged(w.u), true);
    for (const p of P.adjacentSpots({ x: 5, y: 5, w: 1, h: 1 })) w.put(p.x, p.y);
    const r = await w.send("wornToggle", { actorUuid: w.u.uuid });
    assert.match(r.text, /no open space next to you to separate into; the stand stays merged/);
    assert.deepEqual([w.created.length, A.wornMerged(w.u)], [0, true]);
    w = world({ feats: ["integrated-stand"] }); w.u.itemTypes.effect.push(worn());
    await w.send("wornToggle", { actorUuid: w.u.uuid });
    assert.deepEqual([w.created.length, A.wornMerged(w.u), w.created[0].x, w.created[0].y], [1, false, 400, 400]);
});

test("round 35: two picks in flight make one stand: the second is refused (never an unmanifest); the token made by another client at the same moment is removed", async () => {
    const w = world();
    const r = await Promise.all([A.placeStand(w.u, { x: 4, y: 5 }), A.placeStand(w.u, { x: 6, y: 5 })]);
    assert.equal(w.created.length, 1);
    assert.deepEqual(r, [null, "Your stand is already manifested."]);
    // another client's token appears between the check and the creation: the newer one is deleted
    const w2 = world(), deleted = [];
    w2.scene.deleteEmbeddedDocuments = async (k, ids) => { deleted.push(...ids); for (const id of ids) w2.scene.tokens.splice(w2.scene.tokens.findIndex((t) => t.id === id), 1); };
    const make = w2.scene.createEmbeddedDocuments.bind(w2.scene);
    w2.scene.createEmbeddedDocuments = async (k, docs) => {
        w2.scene.tokens.push({ id: "other", actorId: w2.st.id, actor: w2.st, parent: w2.scene, x: 400, y: 400, width: 1, height: 1, elevation: 0, _stats: { createdTime: 1 } });
        await make(k, docs); const t = w2.scene.tokens.at(-1); t._stats = { createdTime: 2 }; return [t];
    };
    assert.equal(await A.placeStand(w2.u, { x: 6, y: 5 }), "Your stand is already manifested.");
    assert.deepEqual(w2.scene.tokens.filter((t) => t.actorId === w2.st.id).map((t) => t.id), ["other"]);
});

test("round 35: a map whose width isn't a whole number of squares: the partial edge square is outside; an exact fit passes", async () => {
    let w = world(); w.scene.dimensions.sceneRect.width = 960; w.ut.x = 1000; w.ut._source = { x: 1000, y: 500, width: 1, height: 1, elevation: 0 };
    assert.equal(await A.placeStand(w.u, { x: 11, y: 5 }, "adjacent"), "That space is outside the map.");
    w = world(); w.ut.x = 1000; w.ut._source = { x: 1000, y: 500, width: 1, height: 1, elevation: 0 };
    assert.equal(await A.placeStand(w.u, { x: 11, y: 5 }, "adjacent"), null, "x 1100–1200 fits a map ending at 1200");
});

test("round 35: Leave Host says where the rider actually went: adjacent, the nearest open space with its distance, or by hand", async () => {
    for (const [block, want] of [[0, /<li>Into an adjacent space\.<\/li>/], [8, /nearest open space, 10 feet from the host/]]) {
        const w = world();
        const host = w.put(8, 8, { name: "Host" }); host.uuid = "Scene.s.Token.Host"; w.actors.set(host.uuid, host);
        for (const p of P.adjacentSpots({ x: 8, y: 8, w: 1, h: 1 }).slice(0, block)) w.put(p.x, p.y);
        w.u.itemTypes.effect.push({ name: "Effect: Possessing", getFlag: (m, k) => ({ host: host.uuid })[k], async delete() { w.u.itemTypes.effect = []; } });
        const r = await w.send("leaveHost", { actorUuid: w.u.uuid });
        const text = JSON.stringify(w.messages.at(-1));
        assert.match(text, want, text);
    }
});

test("round 36: Worn Stand keeps the merge without a placed token: no user token, or a creation that returns nothing", async () => {
    for (const mode of ["absent", "cancelled"]) {
        const w = world({ feats: ["integrated-stand"] });
        w.u.itemTypes.effect.push({ name: "Effect: Worn Stand", async delete() { w.u.itemTypes.effect = []; } });
        if (mode === "absent") w.scene.tokens.splice(w.scene.tokens.indexOf(w.ut), 1);
        else w.scene.createEmbeddedDocuments = async () => [];
        const r = await w.send("wornToggle", { actorUuid: w.u.uuid });
        assert.match(r.text, /stays merged/, mode);
        assert.deepEqual([w.created.length, A.wornMerged(w.u)], [0, true], mode);
    }
});
test("round 36: a folded or scattered user can't manifest (ordinary Manifest or Long Arm); an ordinary hidden token can", async () => {
    for (const [mode, flags] of [["folded", { folded: { tokenId: "x" } }], ["scattered", { undyingRemnant: { scattered: { ready: false } } }]]) {
        let w = world(); w.ut.hidden = true; Object.assign(w.u.flags, flags);
        assert.match(await A.placeStand(w.u, { x: 6, y: 5 }), /off the map right now/, mode);
        assert.deepEqual(A.openStandSpots(w.u), [], mode);
        w = world({ level: 13, feats: ["long-arm"], range: "D", userAt: [2, 2] }); Object.assign(w.u.flags, flags);
        assert.match(await A.placeStand(w.u, { x: 8, y: 2 }, "longArm"), /off the map right now/, `${mode} Long Arm`);
        assert.equal(w.created.length, 0);
    }
    const w = world(); w.ut.hidden = true;
    assert.equal(await A.placeStand(w.u, { x: 6, y: 5 }), null);
    // back on the map: the flag is gone and it manifests again
    const v = world(); v.u.flags.folded = { tokenId: "x" };
    assert.match(await A.placeStand(v.u, { x: 6, y: 5 }), /off the map/);
    delete v.u.flags.folded;
    assert.equal(await A.placeStand(v.u, { x: 6, y: 5 }), null);
});
