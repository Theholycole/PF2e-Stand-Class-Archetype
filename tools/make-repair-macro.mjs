// Writes macros/repair-grant-links.js: the grant repair (scripts/grant-repair-math.js + grant-repair.js) as one Script macro a GM
// can paste and run in a live game, no module update or reload needed. Run: node tools/make-repair-macro.mjs
import fs from "node:fs";
const strip = (f) => fs.readFileSync(new URL(`../scripts/${f}`, import.meta.url), "utf8")
    .split("\n").filter((l) => !/^import /.test(l)).join("\n").replace(/^export /gm, "");
const body = `${strip("grant-repair-math.js")}\n${strip("grant-repair.js")}`;
const out = `// Stand module: repair lost grant links ("<actor> already has <item>" on every HP change). GM only. Paste into a Script macro and
// run it once; safe to run again (healthy actors are left alone). Generated from scripts/grant-repair*.js by tools/make-repair-macro.mjs.
if (!game.user.isGM) return ui.notifications.warn("Run this as the GM.");
${body}
const done = await repairAll();
ui.notifications.info(done.length ? \`Stand grant links repaired on \${done.length} actor(s): see the GM whisper.\` : "Stand grant links: nothing needed repair.");
`;
fs.writeFileSync(new URL("../macros/repair-grant-links.js", import.meta.url), out);
console.log("wrote macros/repair-grant-links.js", out.length);
