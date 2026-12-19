import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { affinity, families, strikeTraits, syncElements, traitPatch } from "../scripts/stand-elements.js";
const MOD = "pf2e-stand-class-archetype";
const feature = (slug, by) => ({system:{slug,traits:{otherTags:["stand-ability"]}},grantedBy:{system:{slug:by}}});
const owner = (...feats) => ({itemTypes:{feat:feats}});
test("Strike affinity follows only the current Act and can be absent", () => {
    const user = owner({system:{slug:"evolving-stand"}}, feature("flame"), feature("time-stop","act-two"));
    assert.deepEqual(strikeTraits(user),["fire"]);
    user.flags = {[MOD]:{act:2}};
    assert.deepEqual(strikeTraits(user),["time"]);
    assert.deepEqual(strikeTraits(owner(feature("lucky-break"))),[]);
    assert.deepEqual(affinity("weather-hail","Weather"),["cold"]);
    assert.deepEqual(affinity("weather-surge-lightning-strike","Weather"),["electricity"]);
    assert.deepEqual(affinity("void"),["space"]);
});
test("legacy upgrade keeps custom traits and actor unchanged, repeat sync does nothing",async()=>{
    const hit={type:"melee",id:"m",flags:{[MOD]:{builder:true}},system:{traits:{value:["agile","magical"]}}};
    const card={type:"action",id:"a",flags:{[MOD]:{grantedBy:"Flame",mirror:"user-card"}},system:{slug:"flame-fire-ankh",traits:{value:["stand"],otherTags:["stand-ability-action"]}}};
    const actor={system:{traits:{value:["stand"]}},items:[hit,card,{type:"weapon",id:"custom",flags:{}},{type:"effect",system:{traits:{value:[]}}}]};
    const updates=[];
    actor.updateEmbeddedDocuments=async(kind,rows)=>{
        assert.equal(kind,"Item");
        for(const row of rows){
            const i=actor.items.find(item=>item.id===row._id);
            i.system.traits.value=row["system.traits.value"];
            i.flags[MOD].elementTraits=row["flags."+MOD+".elementTraits"];
            updates.push(i.id);
        }
    };
    const user=owner(feature("flame"));
    await syncElements(actor,user);
    await syncElements(actor,user);
    assert.deepEqual(updates,["m","a"]);
    assert.deepEqual(actor.system.traits.value,["stand"]);
    assert.deepEqual(hit.system.traits.value,["agile","fire","magical"]);
    assert.deepEqual(card.system.traits.value,["fire","stand"]);
    assert.deepEqual(traitPatch(hit,["time"])["system.traits.value"],["agile","magical","time"]);
});
test("every mapped family exists and all child cards match the printed index",()=>{
    const root="packs/_source/stand-abilities/";
    const docs=fs.readdirSync(root).map(f=>JSON.parse(fs.readFileSync(root+f)));
    for(const [trait,names] of Object.entries(families)) for(const name of names.split("|")){
        const parent=docs.find(d=>d.type==="feat"&&d.name===name);
        assert.ok(parent?.system.traits.value.includes(trait),name);
    }
    for(const d of docs.filter(d=>d.type==="action")) {
        const expected=affinity(d.system.slug,d.flags[MOD].grantedBy);
        assert.deepEqual(d.system.traits.value.filter(t=>t in families).sort(),expected.slice().sort(),d.name);
    }
});
