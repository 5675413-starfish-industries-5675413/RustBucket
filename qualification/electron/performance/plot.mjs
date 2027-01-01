// Re-render after the two independent audits. Use only numeric fields from the report.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const report = JSON.parse(readFileSync(process.argv[2]));
assert.equal(report.pairs, 12);
const x = (ratio) => Math.round((ratio - 0.86) * 3000) + 208;
const pieces = [
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1100 415" role="img" aria-labelledby="title desc">
<title id="title">Change in scan time with Rust</title>
<desc id="desc">Each dot shows one paired change. Left is faster. Diamonds show medians. The dashed line marks the ten percent improvement target.</desc>
<style>text{font-family:system-ui,sans-serif;fill:#162c42;font-size:15px}.small{font-size:13px;fill:#456075}.label{font-weight:600;font-size:17px}</style>
<rect width="1100" height="415" fill="#f7fafc" rx="16"/>
<text x="34" y="42" style="font-weight:bold;font-size:25px">Change in scan time with Rust</text>
<text x="34" y="70" class="small">Each dot represents a matched pair. Diamonds mark paired medians. Lower is faster.</text>
<rect x="208" y="116" width="120" height="234" fill="#def3eb"/>
<text x="266" y="102" text-anchor="middle" style="fill:#07604c;font-size:13px">10% faster</text>
<text x="630" y="102" text-anchor="middle" class="small">Equal time</text>
<text x="970" y="102" text-anchor="end" class="small">Median</text>
<text x="1060" y="102" text-anchor="end" class="small">Rust wins</text>`,
];
for (const pct of [-10, -5, 0, 5]) {
  const at = x(1 + pct / 100);
  pieces.push(
    `<path d="M${at} 116v234" stroke="${pct === -10 ? "#127559" : pct === 0 ? "#415b78" : "#c1d0df"}" stroke-dasharray="${pct === 0 ? "none" : "5 4"}"/><text x="${at}" y="381" class="small" text-anchor="middle">${pct > 0 ? "+" : ""}${pct}%</text>`,
  );
}
for (const [i, [id, title]] of [
  ["meeting", "Meeting video"],
  ["speech", "Recorded speech"],
  ["dense", "Dense stress test"],
].entries()) {
  const y = 155 + 78 * i;
  const { paired, wins, ratios } = report.stats[id].ms;
  assert.equal(ratios.length, 12);
  assert.ok(
    ratios.every((n) => n >= 0.86 && n <= 1.08),
    "expand axis for new results",
  );
  const delta = (paired - 1) * 100;
  pieces.push(`<path d="M34 ${y + 39}H1060" stroke="#d8e1e9"/><text x="34" y="${y + 5}" class="label">${title}</text>
 <text x="970" y="${y + 5}" text-anchor="end" class="label">${delta > 0 ? "+" : ""}${delta.toFixed(2)}%</text>
 <text x="1060" y="${y + 5}" text-anchor="end">${wins}/12</text>`);
  const lanes = [[], [], [], [], []];
  for (const n of ratios.toSorted((a, b) => a - b)) {
    const lane = lanes.findIndex((xs) => xs.every((pt) => x(n) - pt >= 11));
    assert.ok(lane >= 0, "add lanes for new results");
    lanes[lane].push(x(n));
    pieces.push(
      `<circle cx="${x(n)}" cy="${y + [-10, 2, -22, 14, -33][lane]}" r="4.6" fill="#257792"/>`,
    );
  }
  pieces.push(
    `<path d="M${x(paired)} ${y + 21}l7 7-7 7-7-7Z" stroke="white" stroke-width="1.25" fill="#c14a20"/>`,
  );
}
console.log([...pieces, "</svg>"].join("\n"));
