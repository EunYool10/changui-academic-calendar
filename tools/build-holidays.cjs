// 공휴일 목록(holidays.js)을 해마다 자동으로 채웁니다(.github/workflows/neis-check.yml이 매일 아침 실행).
//
// 올해와 내년 목록이 holidays.js에 없으면 구글 '대한민국의 휴일' 공개 캘린더에서 공휴일만(기념일 제외) 받아 넣습니다.
// 자동으로 넣은 해(window.KR_HOLIDAYS_AUTO)는 매일 다시 받아서, 나중에 고시되는 대체공휴일·임시공휴일도 따라 들어갑니다.
// 월력요항을 보고 직접 넣은 해(KR_HOLIDAYS_AUTO에 없는 해)는 건드리지 않습니다.
// 설날·추석 연휴는 법에 정해진 대로 전날·당일·다음 날 사흘로 넣습니다.
// 바뀐 것이 있으면 holidays.js를 다시 쓰고 index.html의 holidays.js?v= 꼬리표를 바꿔 브라우저가 새 파일을 받게 합니다.
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const FILE = path.join(ROOT, 'holidays.js');
const ICS = 'https://calendar.google.com/calendar/ical/ko.south_korea%23holiday%40group.v.calendar.google.com/public/basic.ics';
const DAY = 86400000;

const box = { window: {} };
vm.runInNewContext(fs.readFileSync(FILE, 'utf8'), box);
const lists = { ...(box.window.KR_HOLIDAYS || {}) };
const auto = new Set((box.window.KR_HOLIDAYS_AUTO || []).map(Number));

const iso = t => new Date(t).toISOString().slice(0, 10);
const shift = (d, n) => iso(Date.parse(`${d}T00:00:00Z`) + n * DAY);
const dashed = s => `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;

// 구글 캘린더 이름 → 이 달력에서 쓰는 이름
const NAMES = { 새해첫날: '신정', 새해: '신정', 크리스마스: '성탄절', 기독탄신일: '성탄절' };
function rename(name) {
  const sub = name.match(/^쉬는 ?날\s*(.+)$/) || name.match(/^대체\s*공휴일\s*\(?(.+?)\)?$/);
  if (sub) { const base = sub[1].replace(/\s*연휴$/, '').trim(); return `대체공휴일(${NAMES[base] || base})`; }
  return NAMES[name] || name;
}

function parse(text) {
  const lines = text.replace(/\r\n[ \t]/g, '').split(/\r?\n/); // 접힌 줄을 이어 붙입니다.
  const out = [];
  let ev = null;
  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') ev = {};
    else if (line === 'END:VEVENT') { if (ev) out.push(ev); ev = null; }
    else if (ev) {
      const i = line.indexOf(':');
      if (i < 0) continue;
      const key = line.slice(0, i).split(';')[0], value = line.slice(i + 1);
      if (key === 'DTSTART' || key === 'DTEND' || key === 'SUMMARY' || key === 'DESCRIPTION') ev[key] = value.replace(/\\,/g, ',').replace(/\\n/g, '\n').trim();
    }
  }
  return out.filter(e => /^\d{8}$/.test(e.DTSTART || '') && e.SUMMARY && /^공휴일/.test(e.DESCRIPTION || ''));
}

function yearList(events, year) {
  const days = []; // [날짜, 이름] 하루씩
  events.forEach(e => {
    const start = dashed(e.DTSTART), end = /^\d{8}$/.test(e.DTEND || '') ? shift(dashed(e.DTEND), -1) : start; // DTEND는 다음 날
    for (let d = start; d <= end; d = shift(d, 1)) if (d.startsWith(`${year}-`)) days.push([d, e.SUMMARY.trim()]);
  });
  const list = [];
  ['설날', '추석'].forEach(name => {
    const main = days.filter(([, n]) => n === name).map(([d]) => d);
    const loose = days.filter(([, n]) => n === `${name} 연휴`).map(([d]) => d).sort();
    if (main.length) main.forEach(d => list.push([shift(d, -1), shift(d, 1), `${name} 연휴`]));
    else if (loose.length) list.push([loose[0], loose[loose.length - 1], `${name} 연휴`]);
  });
  days.filter(([, n]) => !/^(설날|추석)( 연휴)?$/.test(n)).forEach(([d, n]) => list.push([d, d, rename(n)]));
  const seen = new Set();
  return list.filter(h => { const k = h.join('|'); if (seen.has(k)) return false; seen.add(k); return true; })
    .sort((a, b) => a[0].localeCompare(b[0]) || a[2].localeCompare(b[2]));
}

function write() {
  const years = Object.keys(lists).map(Number).sort((a, b) => a - b);
  const body = years.map(y => `  ${y}: [\n${lists[y].map(h => `    [${h.map(v => `'${String(v).replace(/'/g, "\\'")}'`).join(', ')}]`).join(',\n')}\n  ]`).join(',\n');
  const autoYears = [...auto].filter(y => lists[y]).sort((a, b) => a - b);
  fs.writeFileSync(FILE, [
    '// 관공서 공휴일(대체공휴일 포함). [시작일, 종료일, 이름]',
    '// KR_HOLIDAYS_AUTO에 없는 해는 월력요항을 보고 직접 넣은 목록입니다.',
    '// 올해·내년 목록이 없으면 tools/build-holidays.cjs가 매일 아침 구글 공휴일 캘린더에서 받아 넣고(KR_HOLIDAYS_AUTO), 그해가 끝날 때까지 매일 새로 받습니다.',
    '// 학교가 같은 날에 같은 이름의 일정을 직접 넣어 두면(예: "노동절") 그 공휴일은 한 번만 보입니다.',
    'window.KR_HOLIDAYS = {',
    body,
    '};',
    `window.KR_HOLIDAYS_AUTO = [${autoYears.join(', ')}];`,
    '',
  ].join('\n'));
  const page = path.join(ROOT, 'index.html'), html = fs.readFileSync(page, 'utf8');
  const tag = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date()).replace(/-/g, '');
  fs.writeFileSync(page, html.replace(/holidays\.js\?v=[^"]*/, `holidays.js?v=${tag}-auto`));
}

(async () => {
  const year = Number(process.env.HOLIDAY_YEAR) || Number(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric' }).format(new Date()));
  const wanted = [year, year + 1].filter(y => !lists[y] || auto.has(y));
  if (!wanted.length) { console.log(`${year}·${year + 1}년 공휴일은 직접 넣은 목록이 있습니다.`); return; }

  const r = await fetch(ICS);
  if (!r.ok) throw new Error(`구글 공휴일 캘린더 응답 ${r.status}`);
  const events = parse(await r.text());
  let changed = false;
  for (const y of wanted) {
    const list = yearList(events, y);
    if (list.length < 10) { console.log(`${y}년 공휴일이 ${list.length}건만 보여 그대로 둡니다.`); continue; } // 받다 만 것으로 보고 넣지 않습니다.
    if (JSON.stringify(list) === JSON.stringify(lists[y])) { console.log(`${y}년 공휴일 ${list.length}건 그대로`); continue; }
    console.log(`${y}년 공휴일 ${list.length}건 ${lists[y] ? '새로 받음' : '추가'}`);
    lists[y] = list; auto.add(y); changed = true;
  }
  if (changed) write();
})().catch(err => { console.error(err.message || err); process.exit(1); });
