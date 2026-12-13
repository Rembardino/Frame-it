// Contact strips of many shots, several at a time: node automation/stills.mjs [prefix,...]  ->  <runtime>/tmp/strip-*.jpg
import { log } from './common.mjs';
import { record, shots, studio } from './record.mjs';
const all = await shots(), want = process.argv[2]?.split(',');
const queue = Object.entries(all).filter(([id]) => !want || want.some((p) => id.startsWith(p)));
const st = await studio();
await Promise.all(Array.from({ length: 5 }, async () => {
  for (let job; (job = queue.shift());) {
    const [id, shot] = job;
    try { const r = await record(st, { id, ...shot }, { still: true }); console.log(id, JSON.stringify(r.found), r.results.map((x) => `${x.label} ${x.stars}*`).join(', ')); } catch (e) { log(`FAILED ${id}: ${e.message.split('\n')[0]}`); }
  }
}));
await st.close();
