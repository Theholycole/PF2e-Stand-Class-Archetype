// (12-17 book) Stand Ability design worksheet, from "Making Your Own Stand" (Chapter 5): grade what the stand can do alone at
// 1st, 5th, 9th, 13th and 17th (step 4), add the Price once (step 5) for the design range, and count the twenty d20 faces for a
// basic save or a Strike (step 7). It helps a design; it doesn't build anything. The numbers are in scripts/price-math.js.
// Saved per Foundry user.
import { GRADE, GRADES, LEVELS, OBSTACLE, basicSaveMean, blankCalc, designRange, faces, strikeMean } from "./price-math.js";

const MODULE_ID = "pf2e-stand-class-archetype";
const FLAG = "designWorksheet";
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const num = (v) => (Math.round(v * 100) / 100).toString();
const sel = (list, value) => list.map(([v, l]) => `<option value="${esc(v)}"${String(v) === String(value) ? " selected" : ""}>${esc(l)}</option>`).join("");
const ord = (l) => (l === 1 ? "1st" : `${l}th`);

const CSS = `.stand-calc{display:flex;flex-direction:column;gap:6px;font-size:13px}.stand-calc fieldset{margin:0;padding:4px 8px}
.stand-calc label{display:inline-flex;gap:4px;align-items:center;margin:2px 10px 2px 0}.stand-calc table{width:100%;border-collapse:collapse}
.stand-calc th,.stand-calc td{padding:2px 4px;border-bottom:1px solid var(--color-border);text-align:left}.stand-calc input[type=number]{width:4.5em}
.stand-calc .big{font-size:15px;font-weight:bold}.stand-calc .note{font-size:12px;opacity:.8}.stand-calc .buttons{display:flex;gap:6px}.stand-calc .buttons button{flex:1}`;

function addStyle() {
    if (document.getElementById("stand-calc-css")) return;
    const el = document.createElement("style");
    el.id = "stand-calc-css";
    el.textContent = CSS;
    document.head.append(el);
}

function rollResult(r) {
    const n = faces(Number(r.mod), Number(r.dc));
    const args = { dice: Number(r.dice), size: Number(r.size), flat: Number(r.flat) };
    const mean = r.kind === "strike" ? strikeMean({ attack: Number(r.mod), ac: Number(r.dc), ...args }) : basicSaveMean({ save: Number(r.mod), dc: Number(r.dc), ...args });
    return { n, mean };
}

function html(c) {
    const dr = designRange(c);
    const r = c.roll ?? blankCalc().roll;
    const rr = rollResult(r);
    const labels = r.kind === "strike" ? ["Critical failure (miss)", "Failure (miss)", "Hit", "Critical hit"] : ["Critical failure (double)", "Failure (full)", "Success (half)", "Critical success (none)"];
    return `<form class="stand-calc">
    <fieldset><legend>Step 4: what the stand can do alone</legend>
        <table><thead><tr><th>Level</th><th>Grade</th></tr></thead><tbody>
        ${LEVELS.map((l, i) => `<tr><td>${ord(l)}</td><td><select name="grades.${i}">${sel([["", "–"], ...GRADES.map((g) => [g, `${g}: ${GRADE[g].label}`])], c.grades?.[i] ?? "")}</select></td></tr>`).join("")}
        </tbody></table>
        <label title="For an existing ability, or a more conservative pick when the middle grade hides a major bypass">Use grade instead <select name="grade">${sel([["", "the middle grade"], ...GRADES.map((g) => [g, g])], c.grade ?? "")}</select></label>
    </fieldset>
    <fieldset><legend>Step 5: add the Price once</legend>
        <label>Obstacle <select name="obstacle">${sel(OBSTACLE, c.obstacle ?? 0)}</select></label><br>
        <label><input type="checkbox" name="friendlyFire"${c.friendlyFire ? " checked" : ""}> Meaningful danger to allies you can't reliably exclude (+2)</label>
        <div class="note">The total increase stops at 5, and the upper end at 35.</div>
    </fieldset>
    <div class="big">${dr ? `Grade ${dr.grade} (${dr.base.join("–")}) + ${dr.add}: design range ${dr.range.join("–")}` : "Grade the five levels to see the design range."}</div>
    <fieldset><legend>Step 7: count the twenty faces</legend>
        <label><select name="roll.kind">${sel([["save", "Basic save"], ["strike", "Strike"]], r.kind)}</select></label>
        <label>${r.kind === "strike" ? "Attack modifier" : "Target's save modifier"} <input type="number" name="roll.mod" value="${esc(r.mod)}"></label>
        <label>${r.kind === "strike" ? "AC" : "DC"} <input type="number" name="roll.dc" value="${esc(r.dc)}"></label>
        <label>Damage <input type="number" name="roll.dice" value="${esc(r.dice)}" min="0">d<select name="roll.size">${sel([4, 6, 8, 10, 12].map((s) => [s, s]), r.size)}</select> + <input type="number" name="roll.flat" value="${esc(r.flat)}"></label>
        <table><tbody>${labels.map((l, i) => `<tr><td>${l}</td><td>${rr.n[i]} faces</td></tr>`).join("")}</tbody></table>
        <div class="big">Mean damage ${num(rr.mean)}</div>
    </fieldset>
    <div class="buttons"><button type="button" data-action="chat"><i class="fa-solid fa-comment"></i> Post to chat</button>
        <button type="button" data-action="clear"><i class="fa-solid fa-eraser"></i> Clear</button></div>
    <div class="note">From "Making Your Own Stand". The range is an index for comparing whole abilities: a difference of one doesn't buy a die, a condition or a number of Hit Points.</div>
    </form>`;
}

function read(form) {
    const fd = new FormData(form);
    const get = (k) => fd.get(k);
    return {
        grades: LEVELS.map((_, i) => get(`grades.${i}`) ?? ""),
        grade: get("grade") ?? "",
        obstacle: Number(get("obstacle") ?? 0),
        friendlyFire: fd.has("friendlyFire"),
        roll: { kind: get("roll.kind") ?? "save", mod: Number(get("roll.mod") ?? 0), dc: Number(get("roll.dc") ?? 10), dice: Number(get("roll.dice") ?? 0), size: Number(get("roll.size") ?? 6), flat: Number(get("roll.flat") ?? 0) },
    };
}

function summary(c) {
    const dr = designRange(c);
    const grades = LEVELS.map((l, i) => `${ord(l)} ${c.grades?.[i] || "–"}`).join(" · ");
    return `<h3>Stand Ability design range</h3><p>${esc(grades)}</p><p>${dr ? `Grade ${dr.grade} + ${dr.add}: <b>${dr.range.join("–")}</b>` : "Not graded yet."}</p>`;
}

let open = null;

/** Open the worksheet (one window; it remembers the last design for this Foundry user). */
export function openCalculator() {
    if (open?.rendered) return open.bringToFront?.();
    addStyle();
    const AppV2 = foundry.applications.api.ApplicationV2;
    class StandDesignWorksheet extends AppV2 {
        static DEFAULT_OPTIONS = { id: "stand-price-calculator", window: { title: "Stand Ability Design Worksheet", resizable: true, icon: "fa-solid fa-calculator" }, position: { width: 620, height: 640 } };
        calc = foundry.utils.mergeObject(blankCalc(), game.user.getFlag(MODULE_ID, FLAG) ?? {}, { inplace: false });
        async _renderHTML() { return html(this.calc); }
        _replaceHTML(result, content) {
            content.innerHTML = result;
            content.style.overflowY = "auto";
            const form = content.querySelector("form");
            form.addEventListener("change", () => this.update(read(form)));
            form.addEventListener("submit", (e) => e.preventDefault());
            content.querySelector('[data-action="clear"]').addEventListener("click", () => this.update(blankCalc()));
            content.querySelector('[data-action="chat"]').addEventListener("click", () => ChatMessage.create({ content: summary(read(form)), speaker: ChatMessage.getSpeaker() }));
        }
        update(c) {
            this.calc = c;
            game.user.setFlag(MODULE_ID, FLAG, c).catch(() => {});
            this.render();
        }
    }
    open = new StandDesignWorksheet();
    open.render(true);
    return open;
}

/** Settings-menu shim: Foundry needs an ApplicationV2 subclass and calls its render, which opens the worksheet instead. */
export function calculatorMenuClass() {
    return class CalculatorMenu extends foundry.applications.api.ApplicationV2 {
        async render() { openCalculator(); return this; }
    };
}
