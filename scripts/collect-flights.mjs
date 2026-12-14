// אוסף היסטוריית טיסות נתב"ג ממאגר רשות שדות התעופה ב-data.gov.il (רישיון פתוח, מתעדכן כל 15 דקות).
// שומר לכל טיסה את המצב האחרון שנראה, בקובץ לפי תאריך הטיסה המתוכנן. בלי תלויות חיצוניות.
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname } from 'node:path';

const RES = 'e83f763b-b7d7-479e-b172-ae981ddc6de5';
const URL_ = `https://data.gov.il/api/3/action/datastore_search?resource_id=${RES}&limit=10000`;

const res = await fetch(URL_, { headers: { accept: 'application/json', 'user-agent': 'muvan-data-collector (+https://muvan.co.il)' } });
if (!res.ok) { console.error('upstream', res.status); process.exit(1); }
const j = await res.json();
if (!j.success) { console.error('upstream_fail'); process.exit(1); }
const now = new Date().toISOString();

const byDay = new Map();
for (const r of j.result.records) {
  if (!r.CHOPER || !r.CHSTOL) continue;
  const f = {
    code: `${String(r.CHOPER).trim()} ${String(r.CHFLTN || '').trim()}`.trim(),
    airline: String(r.CHOPERD || '').trim(),
    dir: r.CHAORD === 'D' ? 'D' : 'A',
    sched: r.CHSTOL, est: r.CHPTOL || r.CHSTOL,
    iata: String(r.CHLOC1 || '').trim(), city: String(r.CHLOC1TH || r.CHLOC1T || '').trim(), country: String(r.CHLOC1CH || '').trim(),
    term: r.CHTERM ?? null,
    status: String(r.CHRMINE || '').trim().toUpperCase(), statusHe: String(r.CHRMINH || '').trim(),
  };
  const day = String(f.sched).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) continue;
  if (!byDay.has(day)) byDay.set(day, []);
  byDay.get(day).push(f);
}

let changed = 0;
for (const [day, list] of byDay) {
  const p = `data/flights/${day.slice(0, 4)}/${day.slice(5, 7)}/${day}.json`;
  const old = existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : { day, flights: {} };
  let dayChanged = 0;
  for (const f of list) {
    const key = `${f.dir}|${f.code}|${f.sched}`;
    const prev = old.flights[key];
    const same = prev && prev.est === f.est && prev.status === f.status && prev.term === f.term;
    if (same) continue;
    old.flights[key] = { ...f, firstSeen: prev?.firstSeen || now, lastChange: now, maxEst: prev && prev.maxEst > f.est ? prev.maxEst : f.est };
    changed++; dayChanged++;
  }
  if (!dayChanged) continue;
  old.updated = now;
  mkdirSync(dirname(p), { recursive: true });
  const sorted = Object.fromEntries(Object.entries(old.flights).sort(([a], [b]) => a.localeCompare(b)));
  // שורה לכל טיסה, כדי ששינוי קטן יישמר ב-git כהבדל קטן ולא כקובץ חדש
  const body = Object.entries(sorted).map(([k, v]) => `    ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n');
  writeFileSync(p, `{\n  "day": ${JSON.stringify(day)},\n  "source": "רשות שדות התעופה, data.gov.il/dataset/flydata",\n  "updated": ${JSON.stringify(old.updated)},\n  "flights": {\n${body}\n  }\n}\n`);
}
console.log(`records=${j.result.records.length} days=${byDay.size} changed=${changed}`);
