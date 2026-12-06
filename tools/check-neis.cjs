// 다음 학년도 학사일정이 나이스에 올라왔는지 하루에 한 번 확인합니다(.github/workflows/neis-check.yml).
// 3·4월에 학교 일정(토요휴업일·공휴일 제외)이 3건 이상 보이는데 달력(Firestore)에는 그 학년도 일정이 아직 없으면
// GITHUB_OUTPUT에 found=true와 이슈 제목을 남기고, 이슈 본문을 RUNNER_TEMP/neis-issue.md에 씁니다.
// 학교 코드와 Firebase 프로젝트는 config.js에서 읽습니다.
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const box = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'config.js'), 'utf8'), box);
const { neis, firebase } = box.window.SCHOOL_CALENDAR_CONFIG;
const DOCS = `https://firestore.googleapis.com/v1/projects/${firebase.projectId}/databases/(default)/documents`;
const SITE = 'https://eunyool10.github.io/changui-academic-calendar/';
const DAY = 86400000;
const WEEKDAYS = '일월화수목금토';

// 인증키 없이 부르므로 한 번에 5건까지만 옵니다. 더 많은 기간은 반으로 나눠 다시 받습니다(app.js의 neisSchedule과 같은 방식).
async function neisGet(from, to) {
  const u = new URL('https://open.neis.go.kr/hub/SchoolSchedule');
  Object.entries({ Type: 'json', pSize: 1000, ATPT_OFCDC_SC_CODE: neis.office, SD_SCHUL_CODE: neis.school, AA_FROM_YMD: from, AA_TO_YMD: to })
    .forEach(([k, v]) => u.searchParams.set(k, v));
  const r = await fetch(u);
  if (!r.ok) throw new Error(`NEIS ${r.status}`);
  const j = await r.json();
  if (j.SchoolSchedule) return { total: Number(j.SchoolSchedule[0].head[0].list_total_count) || 0, rows: (j.SchoolSchedule[1] && j.SchoolSchedule[1].row) || [] };
  if (j.RESULT && j.RESULT.CODE === 'INFO-200') return { total: 0, rows: [] };
  throw new Error((j.RESULT && j.RESULT.CODE) || 'NEIS');
}
const ymd = t => new Date(t).toISOString().slice(0, 10).replace(/-/g, '');
async function grab(a, b, out) {
  const r = await neisGet(ymd(a), ymd(b));
  if (r.rows.length >= r.total || a === b) { out.push(...r.rows); return; }
  const mid = a + Math.floor((b - a) / DAY / 2) * DAY;
  await grab(a, mid, out); await grab(mid + DAY, b, out);
}
const keep = r => r.EVENT_NM && r.SBTR_DD_SC_NM !== '공휴일' && !/토요휴업일/.test(r.EVENT_NM);
const dayText = s => { const d = new Date(Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8))); return `${d.getUTCMonth() + 1}.${d.getUTCDate()}(${WEEKDAYS[d.getUTCDay()]})`; };

function output(values) {
  const lines = Object.entries(values).map(([k, v]) => `${k}=${v}`).join('\n');
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `${lines}\n`);
}

(async () => {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit' }).formatToParts(new Date())
    .reduce((o, x) => ({ ...o, [x.type]: x.value }), {});
  const year = Number(p.month) >= 3 ? Number(p.year) + 1 : Number(p.year); // 3월에 시작하는 다음 학년도

  const rows = [];
  for (const m of [2, 3]) await grab(Date.UTC(year, m, 1), Date.UTC(year, m + 1, 0), rows);
  const school = rows.filter(keep).sort((a, b) => a.AA_YMD.localeCompare(b.AA_YMD));
  console.log(`나이스 ${year}년 3·4월 학교 일정 ${school.length}건`);

  const q = await fetch(`${DOCS}:runQuery`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ structuredQuery: {
    from: [{ collectionId: 'events' }], where: { fieldFilter: { field: { fieldPath: 'start' }, op: 'GREATER_THAN_OR_EQUAL', value: { stringValue: `${year}-03-01` } } }, limit: 10 } }) });
  if (!q.ok) throw new Error(`Firestore ${q.status}`);
  const have = (await q.json()).filter(x => x.document && x.document.fields.start.stringValue <= `${year}-12-31`).length;
  console.log(`달력에 있는 ${year}학년도 일정 ${have}건${have >= 10 ? ' 이상' : ''}`);

  const found = school.length >= 3 && have < 3;
  const title = `${year}학년도 학사일정이 나이스에 올라왔습니다`;
  output({ found: String(found), title });
  if (!found) return;

  const owner = process.env.GITHUB_REPOSITORY_OWNER ? `@${process.env.GITHUB_REPOSITORY_OWNER} ` : '';
  const body = [
    `${owner}나이스에 ${year}학년도 학사일정이 올라왔습니다. 학사 달력에는 아직 ${year}학년도 일정이 없습니다.`,
    '',
    `3·4월에 보이는 일정 ${school.length}건 가운데 앞의 몇 개:`,
    ...school.slice(0, 8).map(r => `- ${dayText(r.AA_YMD)} ${r.EVENT_NM.trim()}`),
    '',
    '**넣는 방법**',
    `1. [학사 달력](${SITE})에서 관리자 로그인 → 일정 관리`,
    `2. 관리 창 위의 "불러오러 가기"를 누르거나, 여러 건 붙여넣기 탭에서 연도를 ${year}로 고릅니다.`,
    '3. "나이스에서 불러오기"를 누르고 미리보기를 확인한 뒤 저장합니다.',
    '',
    '넣고 나면 이 이슈를 닫아 주세요. 같은 학년도 알림은 다시 열리지 않습니다.',
  ].join('\n');
  fs.writeFileSync(path.join(process.env.RUNNER_TEMP || __dirname, 'neis-issue.md'), body);
  console.log(body);
})().catch(err => { console.error(err.message || err); process.exit(1); });
