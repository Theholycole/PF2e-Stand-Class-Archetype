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
