// 캘린더 구독 파일(feed/all.ics, feed/grade1~3.ics)을 Firestore의 공개 일정으로 만듭니다.
// GitHub Actions(.github/workflows/feed.yml)가 한 시간마다 실행하고, 파일이 바뀌었을 때만 커밋합니다.
// 일정이 그대로면(meta/site.updatedAt이 feed/version.txt와 같으면) 문서 하나만 읽고 끝냅니다. --force는 항상 새로 만듭니다.
// 일정 형식은 app.js의 buildIcs(파일 받기)와 같습니다. 한쪽을 바꾸면 다른 쪽도 맞춰 주세요.
'use strict';
const fs = require('fs');
const path = require('path');

const DOCS = 'https://firestore.googleapis.com/v1/projects/changui-calendar/databases/(default)/documents';
const OUT = path.join(__dirname, '..', 'feed');
const CATEGORY_NAMES = { exam: '시험', school: '학교 일정', holiday: '휴일·방학' };
const force = process.argv.includes('--force');

async function getJson(url, body) {
  const r = await fetch(url, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {});
  if (!r.ok) throw new Error(`${r.status} ${await r.text()}`);
  return r.json();
}

// 대상 학년: 일정명 끝의 (1학년), (1,2학년), (1~3학년). 학년이 없거나 세 학년 모두면 모든 학년 파일에 들어갑니다.
const GRADE_ONE = /\(\s*([1-3](?:\s*[,~·]\s*[1-3])*)\s*학년\s*\)/;
function parseGrades(title) {
  const m = GRADE_ONE.exec(String(title));
  if (!m) return [];
  const set = new Set();
  m[1].replace(/\s/g, '').split(/[,·]/).forEach(part => {
    const [a, b = a] = part.split('~').map(Number);
    for (let i = Math.min(a, b); i <= Math.max(a, b); i++) set.add(i);
  });
  return [...set];
}
const forGrade = (e, g) => !g || e.grades.length === 0 || e.grades.length === 3 || e.grades.includes(g);

const enc = new TextEncoder();
function fold(line) { // 한 줄 75바이트 이하, 한글이 잘리지 않게 글자 단위로 접습니다.
  if (enc.encode(line).length <= 75) return line;
  const out = [];
  let cur = '', size = 0;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    if (size + n > (out.length ? 74 : 75)) { out.push(cur); cur = ''; size = 0; }
    cur += ch; size += n;
  }
  out.push(cur);
  return out.join('\r\n ');
}
const esc = s => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const compact = d => d.replace(/-/g, '');
const nextDay = d => { const t = new Date(`${d}T00:00:00Z`); t.setUTCDate(t.getUTCDate() + 1); return t.toISOString().slice(0, 10); };
const stamp = t => (t ? new Date(t) : new Date('2026-11-25T00:00:00Z')).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

function build(list, name) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Changui Academic Calendar//KO', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    `X-WR-CALNAME:${esc(name)}`, 'X-WR-TIMEZONE:Asia/Seoul', `X-WR-CALDESC:${esc('창의경영고등학교 학사 일정. 일정은 학교 사정에 따라 바뀔 수 있습니다.')}`,
    'REFRESH-INTERVAL;VALUE=DURATION:PT6H', 'X-PUBLISHED-TTL:PT6H'];
  list.forEach(e => {
    const desc = [e.note, e.link && `관련 링크: ${e.link}`].filter(Boolean).join('\n');
    lines.push('BEGIN:VEVENT', `UID:${e.id}@changui-calendar`, `DTSTAMP:${stamp(e.updatedAt)}`, `LAST-MODIFIED:${stamp(e.updatedAt)}`,
      `DTSTART;VALUE=DATE:${compact(e.start)}`, `DTEND;VALUE=DATE:${compact(nextDay(e.end))}`, `SUMMARY:${esc(e.title)}`,
      `CATEGORIES:${esc(CATEGORY_NAMES[e.category] || CATEGORY_NAMES.school)}`, ...(desc ? [`DESCRIPTION:${esc(desc)}`] : []),
      ...(e.link ? [`URL:${e.link}`] : []), 'TRANSP:TRANSPARENT', 'END:VEVENT');
  });
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}

(async () => {
  const meta = await getJson(`${DOCS}/meta/site`);
  const updatedAt = (meta.fields && meta.fields.updatedAt && meta.fields.updatedAt.timestampValue) || '';
  const versionFile = path.join(OUT, 'version.txt');
  const before = fs.existsSync(versionFile) ? fs.readFileSync(versionFile, 'utf8').trim() : '';
  if (!force && updatedAt && before === updatedAt) { console.log('일정 그대로: 건너뜀'); return; }

  // 지난해 1월 1일 이후에 끝나는 일정: 새해가 되어도 지난 학년도 일정이 캘린더에서 바로 사라지지 않습니다.
  const year = Number(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric' }).format(new Date()));
  const rows = await getJson(`${DOCS}:runQuery`, { structuredQuery: { from: [{ collectionId: 'events' }],
    where: { fieldFilter: { field: { fieldPath: 'end' }, op: 'GREATER_THAN_OR_EQUAL', value: { stringValue: `${year - 1}-01-01` } } } } });
  const events = rows.filter(x => x.document).map(({ document: d }) => {
    const f = d.fields || {}, v = k => (f[k] && f[k].stringValue) || '', t = k => (f[k] && f[k].timestampValue) || '';
    return { id: d.name.split('/').pop(), start: v('start'), end: v('end'), title: v('title'), category: v('category'), note: v('note'), link: v('link'),
      updatedAt: t('updatedAt') || t('createdAt'), grades: parseGrades(v('title')) };
  }).filter(e => e.start && e.end && e.title).sort((a, b) => a.start.localeCompare(b.start) || a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
  if (!events.length && !force) throw new Error('일정이 0건입니다. 잘못 읽었을 수 있어 파일을 바꾸지 않습니다(정말 비었으면 --force).');

  fs.mkdirSync(OUT, { recursive: true });
  for (const g of [0, 1, 2, 3]) {
    const file = path.join(OUT, g ? `grade${g}.ics` : 'all.ics');
    fs.writeFileSync(file, build(events.filter(e => forGrade(e, g)), `창의경영고 학사 일정${g ? ` (${g}학년)` : ''}`));
  }
  fs.writeFileSync(versionFile, `${updatedAt}\n`);
  console.log(`일정 ${events.length}건으로 구독 파일을 만들었습니다.`);
})().catch(err => { console.error(err.message || err); process.exit(1); });
