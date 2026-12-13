// Style and truth rules of agents/copywriter.md:   node automation/check-copy.mjs 11 30
import { clipIds, days, problems } from './calendar.mjs';
const [from, to] = process.argv.slice(2).map(Number), all = (await days()).filter((d) => d.day >= from && d.day <= to);
let bad = 0; const say = (d, t) => { bad++; console.log(`day ${d}: ${t}`); };
const RATED = ['calcio-gol', 'calcio-drone', 'basket-schiacciata-play', 'boxe-knockdown-play', 'tennis-play', 'pallavolo-play', 'calcio-phone', 'boxe-phone', 'basket-phone'];
const letters = (l) => l.replace(/[*[\]]/g, '').length;
for (let n = from; n <= to; n++) if (all.filter((d) => d.day === n).length !== 1) say(n, 'missing or written twice');
all.forEach((d, i) => {
  problems(d).forEach((p) => say(d.day, p));
  const words = d.scenes.map((s) => s.vo?.[0] ?? '').join(' ').split(/\s+/).filter(Boolean).length;
  if (words < 34 || words > 66) say(d.day, `voice-over has ${words} words (38 to 62)`);
  for (const s of d.scenes) {
    if (s.vo && s.vo[1].length > s.vo[0].length * 1.45 + 12) say(d.day, `Italian line too long: ${s.vo[1]}`);
    for (const l of [...(s.head ?? []), ...(s.end?.ask ?? [])]) { if (letters(l) > 17) say(d.day, `line over 17 letters: ${l}`); if ((l.match(/\*/g) ?? []).length % 2 || (l.match(/\[/g) ?? []).length !== (l.match(/\]/g) ?? []).length) say(d.day, `markers not balanced: ${l}`); }
    if ((s.stars || s.count) && !RATED.includes([s.clip].flat(2)[0])) say(d.day, `${[s.clip].flat(2)[0]} has no rating`);
    if (JSON.stringify(s).includes("'")) say(d.day, `straight apostrophe in scene ${s.name}`);
  }
  if ((d.scenes[0].vo?.[0] ?? '').split(/\s+/).length > 10) say(d.day, 'hook over 10 words');
  for (const l of d.cover.lines) if (letters(l) > 14) say(d.day, `cover line over 14 letters: ${l}`);
  if (d.title.length > 62) say(d.day, 'title over 62');
  if ((d.caption.tiktok[0].length > 140)) say(d.day, 'TikTok caption over 140');
  if (d.day < 90) { if (!d.next?.startsWith(`Day ${d.day + 1}: `) || d.next.length > 44) say(d.day, `next: "${d.next}"`); }
  if (!d.caption.instagram[0].includes(`Day ${d.day} of ONE DAY`)) say(d.day, 'instagram has no "Day N of"');
  if (!d.caption.youtube[0].endsWith(`Frame It Day ${d.day}`)) say(d.day, 'youtube title ending');
  if (!d.hashtags.includes('#frameit') || /#(fyp|viral|foryou)/i.test(d.hashtags.join(' '))) say(d.day, 'hashtags');
  if (i && all[i - 1].music.style === d.music.style) say(d.day, 'same music style as the day before');
  if (/\b(amazing|incredible|immersive|unleash|dive in|ultimate|epic|coming soon|iphone|app store|offline|multiplayer)\b/i.test(JSON.stringify([d.scenes, d.caption, d.title]))) say(d.day, 'forbidden word');
});
console.log(bad ? `${bad} mistakes` : `days ${from}-${to} are fine`);
process.exit(bad ? 1 : 0);
