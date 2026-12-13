// The numbers of the videos: imports what the apps export, compares formats, hooks and variants. A number that is missing stays missing.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, json, log, save } from './common.mjs';
import { days } from './calendar.mjs';

const DB = join(ROOT, 'analytics/metrics.json');
export const COLUMNS = ['day', 'variant', 'platform', 'date', 'views', 'watch_time_s', 'avg_view_s', 'retention_3s_pct', 'completion_pct', 'likes', 'comments', 'shares', 'saves', 'followers', 'store_clicks'];
const NUMBERS = COLUMNS.slice(4);

/** CSV with a header; quotes, semicolons and decimal commas (Italian spreadsheets) are accepted. */
export function parse(text) {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim());
  const sep = (lines[0].match(/;/g) ?? []).length > (lines[0].match(/,/g) ?? []).length ? ';' : ',';
  const cells = (l) => [...l.matchAll(new RegExp(`(?:^|${sep})(?:"((?:[^"]|"")*)"|([^${sep}]*))`, 'g'))].map((m) => (m[1]?.replaceAll('""', '"') ?? m[2]).trim());
  const head = cells(lines[0]).map((h) => h.toLowerCase());
  for (const c of ['day', 'platform']) if (!head.includes(c)) throw new Error(`the file has no column "${c}". Expected: ${COLUMNS.join(', ')}`);
  return lines.slice(1).map((l, i) => {
    const v = cells(l), row = {};
    for (const c of COLUMNS) {
      const raw = v[head.indexOf(c)];
      if (head.indexOf(c) < 0 || raw === undefined || raw === '') { row[c] = c === 'variant' ? 'a' : null; continue; }
      row[c] = NUMBERS.includes(c) || c === 'day' ? Number(sep === ';' ? raw.replaceAll('.', '').replace(',', '.') : raw) : raw.toLowerCase();
      if (Number.isNaN(row[c])) throw new Error(`line ${i + 2}, ${c}: "${raw}" is not a number`);
    }
    return row;
  });
}

const mean = (list) => { const x = list.filter((n) => n !== null && n !== undefined); return x.length ? x.reduce((a, b) => a + b, 0) / x.length : null; };
const show = (x, unit = '') => (x === null ? 'no data' : `${Math.round(x * 10) / 10}${unit}`);
/** Reactions for every 100 views; null when the app did not give every number it needs. */
const engagement = (r) => (r.views && [r.likes, r.comments, r.shares].every((x) => x !== null) ? 100 * (r.likes + r.comments + r.shares + (r.saves ?? 0)) / r.views : null);

/** Is variant B really better? Two-proportion z test on people who were still watching after three seconds. */
export function compare(a, b) {
  if ([a, b].some((x) => x?.views == null || x.retention_3s_pct == null)) return { verdict: 'no data' };
  const p = a.retention_3s_pct / 100, q = b.retention_3s_pct / 100, pool = (p * a.views + q * b.views) / (a.views + b.views);
  const z = (q - p) / Math.sqrt(pool * (1 - pool) * (1 / a.views + 1 / b.views));
  return { z: Math.round(z * 100) / 100, verdict: Math.abs(z) < 1.96 || Math.min(a.views, b.views) < 300 ? 'not enough difference yet' : z > 0 ? 'B is better' : 'A is better' };
}

export async function main({ file }) {
  const rows = existsSync(DB) ? json(DB) : [];
  if (typeof file === 'string') {
    const key = (r) => [r.day, r.variant, r.platform, r.date].join('|'), fresh = parse(readFileSync(file, 'utf8'));
    const all = new Map(rows.map((r) => [key(r), r]));
    for (const r of fresh) all.set(key(r), r);
    rows.splice(0, rows.length, ...all.values());
    save(DB, rows);
    log(`analytics: ${fresh.length} lines imported, ${rows.length} in total`);
  }
  if (!existsSync(join(ROOT, 'analytics/template.csv'))) writeFileSync(join(ROOT, 'analytics/template.csv'), `${COLUMNS.join(',')}\n`);
  // For every video and app only the most recent line counts (the apps give running totals).
  const last = new Map();
  for (const r of [...rows].sort((x, y) => String(x.date).localeCompare(String(y.date)))) last.set(`${r.day}|${r.variant}|${r.platform}`, r);
  const now = [...last.values()], plan = new Map((await days()).map((d) => [d.day, d]));
  const group = (of) => {
    const g = new Map();
    for (const r of now) { const k = of(r); if (k) g.set(k, [...(g.get(k) ?? []), r]); }
    return [...g].map(([k, l]) => ({ k, n: l.length, views: mean(l.map((r) => r.views)), keep: mean(l.map((r) => r.retention_3s_pct)), end: mean(l.map((r) => r.completion_pct)), react: mean(l.map(engagement)) })).sort((a, b) => (b.views ?? -1) - (a.views ?? -1));
  };
  const table = (title, list) => `## ${title}\n\n| | Videos | Views | Still there after 3 s | Watched to the end | Reactions per 100 views |\n|---|---|---|---|---|---|\n${list.map((x) => `| ${x.k} | ${x.n} | ${show(x.views)} | ${show(x.keep, '%')} | ${show(x.end, '%')} | ${show(x.react)} |`).join('\n')}\n`;
  const tests = now.filter((r) => r.variant === 'b').map((b) => `- Day ${b.day}, ${b.platform}: ${compare(now.find((a) => a.day === b.day && a.platform === b.platform && a.variant === 'a'), b).verdict}`);
  const out = now.length
    ? [`# How the videos are doing\n\n${now.length} videos on the apps with numbers. "No data" = the app did not give it; nothing is estimated.\n`, table('By app', group((r) => r.platform)), table('By format', group((r) => plan.get(r.day)?.format)), table('By feature', group((r) => plan.get(r.day)?.feature)), table('By day', group((r) => `${r.day} – ${plan.get(r.day)?.title ?? '?'}`)), `## A/B tests\n\n${tests.join('\n') || 'No variant published yet.'}\n`].join('\n')
    : '# How the videos are doing\n\nNo numbers yet: nothing has been published. Fill in `analytics/template.csv` with the numbers of the apps, then: `npm run analytics -- --import analytics/template.csv`.\n';
  writeFileSync(join(ROOT, 'analytics/report.md'), out);
  log(`analytics: report with ${now.length} videos in analytics/report.md`);
}
