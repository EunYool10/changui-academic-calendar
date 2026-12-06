// 학사일정을 나이스에서 자동으로 넣습니다(.github/workflows/neis-check.yml이 매일 아침 실행). 해마다 따로 고칠 것이 없습니다.
//
// 언제(각각 한 번만):
//   학년도 — 지금 학년도와 다음 학년도(3월 시작) 각각, 3·4월 학교 일정(토요휴업일·공휴일 제외)이 나이스에 3건 이상 보이는데
//            달력(Firestore)에는 그 학년도 3~12월 일정이 3건 미만이면 3월 1일부터 다음 해 2월 말까지를 넣습니다.
//   겨울   — 지금 학년도의 다음 해 1·2월(겨울방학·졸업식 등)이 나이스에는 있는데 달력에 한 건도 없으면 그 두 달을 넣습니다.
// 무엇을: 관리 창의 '나이스에서 불러오기'와 같은 규칙입니다. 토요휴업일·공휴일은 빼고, 날짜가 이어진 같은 일정은 기간 하나로 묶고,
//       이미 있거나 비슷한 일정은 건너뜁니다.
// 누가: Firebase 인증의 neis-bot 계정(staff 역할 'importer': 일정 추가와 '자동 추가' 기록만 가능).
//       비밀번호는 GitHub Secret NEIS_BOT_PASSWORD에만 있습니다.
// 알림: 결과(넣은 일정 목록, 또는 넣지 못한 이유)를 GitHub 이슈로 남기도록 GITHUB_OUTPUT과 RUNNER_TEMP/neis-issue.md에 씁니다.
// 시험: FIRESTORE_EMULATOR=http://127.0.0.1:8085 이면 에뮬레이터에 넣습니다. TODAY=2027-02-10처럼 날짜를 정할 수 있고,
//       DRY_RUN=1이면 넣을 목록만 보여 주고 저장하지 않습니다.
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const box = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'config.js'), 'utf8'), box);
const { neis, firebase, staffDomain } = box.window.SCHOOL_CALENDAR_CONFIG;
const EMU = process.env.FIRESTORE_EMULATOR || '';
const DB = `projects/${firebase.projectId}/databases/(default)/documents`;
const DOCS = `${EMU || 'https://firestore.googleapis.com'}/v1/${DB}`;
const SITE = 'https://eunyool10.github.io/changui-academic-calendar/';
const BOT = 'neis-bot';
const DAY = 86400000;
const WEEKDAYS = '일월화수목금토';
const CATEGORY_NAMES = { exam: '시험', school: '학교 일정', holiday: '휴일·방학' };

/* ---------- 나이스: 인증키 없이 한 번에 5건까지라 기간을 반으로 나눠 받습니다(app.js neisSchedule과 같음) ---------- */
async function neisGet(from, to) {
  const u = new URL('https://open.neis.go.kr/hub/SchoolSchedule');
  Object.entries({ Type: 'json', pSize: 1000, ATPT_OFCDC_SC_CODE: neis.office, SD_SCHUL_CODE: neis.school, AA_FROM_YMD: from, AA_TO_YMD: to })
    .forEach(([k, v]) => u.searchParams.set(k, v));
  const r = await fetch(u);
  if (!r.ok) throw new Error(`나이스 응답 ${r.status}`);
  const j = await r.json();
  if (j.SchoolSchedule) return { total: Number(j.SchoolSchedule[0].head[0].list_total_count) || 0, rows: (j.SchoolSchedule[1] && j.SchoolSchedule[1].row) || [] };
  if (j.RESULT && j.RESULT.CODE === 'INFO-200') return { total: 0, rows: [] };
  throw new Error(`나이스 ${(j.RESULT && j.RESULT.CODE) || '오류'}`);
}
const ymd = t => new Date(t).toISOString().slice(0, 10).replace(/-/g, '');
async function grab(a, b, out) {
  const r = await neisGet(ymd(a), ymd(b));
  if (r.rows.length >= r.total || a === b) { out.push(...r.rows); return; }
  const mid = a + Math.floor((b - a) / DAY / 2) * DAY;
  await grab(a, mid, out); await grab(mid + DAY, b, out);
}
async function neisMonths(year, from, to) { // from·to: 0 = 1월, 13 = 다음 해 2월
  const rows = [];
  for (let m = from; m <= to; m++) await grab(Date.UTC(year, m, 1), Date.UTC(year, m + 1, 0), rows);
  return rows;
}

/* ---------- 나이스 줄 → 일정 (app.js neisLines와 같은 규칙) ---------- */
const keep = r => r.EVENT_NM && r.SBTR_DD_SC_NM !== '공휴일' && !/토요휴업일/.test(r.EVENT_NM);
const GRADE_ALL = /\s*\(\s*([1-3](?:\s*[,~·]\s*[1-3])*)\s*학년\s*\)/g;
const withGrades = (title, list) => { const base = String(title).replace(GRADE_ALL, '').trim(); return list.length ? `${base}(${list.length === 3 ? '1~3' : list.join(',')}학년)` : base; };
const addDay = d => { const t = new Date(`${d}T00:00:00Z`); t.setUTCDate(t.getUTCDate() + 1); return t.toISOString().slice(0, 10); };
const byDate = (a, b) => a.start.localeCompare(b.start) || a.title.localeCompare(b.title);
function neisEvents(rows) {
  const items = rows.filter(keep).map(r => {
    const name = r.EVENT_NM.trim();
    const g = [r.ONE_GRADE_EVENT_YN, r.TW_GRADE_EVENT_YN, r.THREE_GRADE_EVENT_YN].map((v, i) => (v === 'Y' ? i + 1 : 0)).filter(Boolean);
    return { day: `${r.AA_YMD.slice(0, 4)}-${r.AA_YMD.slice(4, 6)}-${r.AA_YMD.slice(6, 8)}`, title: withGrades(name, g.length === 3 ? [] : g),
      category: r.SBTR_DD_SC_NM === '휴업일' ? 'holiday' : /시험|평가|고사/.test(name) ? 'exam' : 'school' };
  }).sort((a, b) => a.title.localeCompare(b.title) || a.category.localeCompare(b.category) || a.day.localeCompare(b.day));
  const merged = [];
  items.forEach(it => {
    const last = merged[merged.length - 1];
    if (last && last.title === it.title && last.category === it.category && (it.day === last.end || it.day === addDay(last.end))) last.end = it.day;
    else merged.push({ start: it.day, end: it.day, title: it.title, category: it.category });
  });
  return merged.filter(e => e.title && e.title.length <= 100).sort(byDate);
}
// 이미 있는 일정: 날짜·이름이 같거나, 날짜가 겹치고 한쪽 이름이 다른 쪽에 들어 있으면(예: "졸업"과 "졸업식, 종업식") 건너뜁니다.
const baseTitle = t => String(t).replace(GRADE_ALL, '').replace(/\s/g, '');
const sameKey = e => `${e.start}|${e.end}|${e.title.replace(/\s/g, '')}`;
function isDup(r, events) {
  if (events.some(e => sameKey(e) === sameKey(r))) return true;
  const a = baseTitle(r.title);
  return a.length >= 2 && events.some(e => { const b = baseTitle(e.title); return e.start <= r.end && e.end >= r.start && b.length >= 2 && (b.includes(a) || a.includes(b)); });
}

/* ---------- Firestore ---------- */
async function eventsFrom(day) {
  const r = await fetch(`${DOCS}:runQuery`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ structuredQuery: {
    from: [{ collectionId: 'events' }], where: { fieldFilter: { field: { fieldPath: 'end' }, op: 'GREATER_THAN_OR_EQUAL', value: { stringValue: day } } } } }) });
  if (!r.ok) throw new Error(`Firestore 응답 ${r.status}`);
  return (await r.json()).filter(x => x.document).map(({ document: d }) => {
    const f = d.fields || {}, v = k => (f[k] && f[k].stringValue) || '';
    return { start: v('start'), end: v('end'), title: v('title') };
  }).filter(e => e.start && e.end && e.title);
}
async function signIn() {
  if (EMU) { // 에뮬레이터는 서명 없는 토큰을 받습니다.
    const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url'), now = Math.floor(Date.now() / 1000);
    return `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ iss: `https://securetoken.google.com/${firebase.projectId}`, aud: firebase.projectId, sub: 'u-bot', user_id: 'u-bot', iat: now, exp: now + 3600, auth_time: now, email: `${BOT}@${staffDomain}`, firebase: { sign_in_provider: 'password', identities: {} } })}.`;
  }
  const password = process.env.NEIS_BOT_PASSWORD;
  if (!password) throw new Error('GitHub Secret NEIS_BOT_PASSWORD가 없습니다');
  // 웹 API 키는 사이트 주소에서 온 요청만 받도록 막혀 있어 사이트 주소를 Referer로 보냅니다.
  const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${firebase.apiKey}`, { method: 'POST',
    headers: { 'content-type': 'application/json', referer: SITE }, body: JSON.stringify({ email: `${BOT}@${staffDomain}`, password, returnSecureToken: true }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`neis-bot 로그인 실패 (${(j.error && j.error.message) || r.status})`);
  return j.idToken;
}
const newId = () => { const c = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'; return Array.from(require('crypto').randomBytes(20), x => c[x % 62]).join(''); };
async function save(list, token) {
  const S = v => ({ stringValue: v });
  for (let i = 0; i < list.length; i += 400) {
    const part = list.slice(i, i + 400), now = new Date().toISOString();
    const names = part.slice(0, 5).map(e => e.title).join(', ') + (part.length > 5 ? ` 외 ${part.length - 5}건` : '');
    const writes = [
      ...part.map(e => ({ update: { name: `${DB}/events/${newId()}`, fields: { start: S(e.start), end: S(e.end), title: S(e.title), category: S(e.category), updatedAt: { timestampValue: now } } }, currentDocument: { exists: false } })),
      { update: { name: `${DB}/log/${newId()}`, fields: { by: S(BOT), action: S('auto'), title: S(`나이스에서 ${part.length}건`), detail: S(names.slice(0, 500)) } }, updateTransforms: [{ fieldPath: 'at', setToServerValue: 'REQUEST_TIME' }], currentDocument: { exists: false } },
      { update: { name: `${DB}/meta/site`, fields: { updatedAt: { timestampValue: now } } }, updateMask: { fieldPaths: ['updatedAt'] } },
    ];
    const r = await fetch(`${DOCS}:commit`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ writes }) });
    if (!r.ok) throw new Error(`저장 실패 (${r.status}${r.status === 403 ? ': neis-bot 권한을 확인해 주세요' : ''})`);
  }
}

/* ---------- 알림 ---------- */
const dayText = d => `${Number(d.slice(5, 7))}.${Number(d.slice(8, 10))}(${WEEKDAYS[new Date(`${d}T00:00:00Z`).getUTCDay()]})`;
const rangeText = e => `${e.start.slice(0, 4)}.${dayText(e.start)}${e.end !== e.start ? ` ~ ${e.end.slice(0, 4) !== e.start.slice(0, 4) ? `${e.end.slice(0, 4)}.` : ''}${dayText(e.end)}` : ''}`;
function report(values, body) {
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `${Object.entries(values).map(([k, v]) => `${k}=${v}`).join('\n')}\n`);
  if (body) fs.writeFileSync(path.join(process.env.RUNNER_TEMP || __dirname, 'neis-issue.md'), body);
}

const febEnd = y => new Date(Date.UTC(y, 2, 0)).toISOString().slice(0, 10);

async function checkLogin() { // 워크플로를 직접 실행할 때 'neis-bot 로그인만 확인'을 고르면 비밀번호와 역할만 확인합니다.
  const token = await signIn(), uid = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()).user_id;
  const r = await fetch(`${DOCS}/staff/${uid}`, { headers: { authorization: `Bearer ${token}` } });
  const role = r.ok ? (((await r.json()).fields || {}).role || {}).stringValue : '';
  if (role !== 'importer') throw new Error(`neis-bot 역할이 importer가 아닙니다(${role || r.status})`);
  console.log('neis-bot 로그인 확인: 역할 importer');
}

(async () => {
  if (process.env.CHECK_LOGIN) { await checkLogin(); report({ issue: 'false' }); return; }
  const today = process.env.TODAY || new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date());
  const cur = Number(today.slice(0, 4)) - (Number(today.slice(5, 7)) >= 3 ? 0 : 1); // 지금 학년도(3월 시작)
  const existing = await eventsFrom(`${cur}-03-01`);
  const count = (from, to) => existing.filter(e => e.start >= from && e.start <= to).length;

  // 넣을 기간(날짜 순서): 지금 학년도, 지금 학년도의 겨울(다음 해 1·2월), 다음 학년도
  const parts = [];
  async function schoolYear(y) {
    const have = count(`${y}-03-01`, `${y}-12-31`);
    if (have >= 3) { console.log(`${y}학년도: 달력에 ${have}건이 있어 넘어갑니다.`); return; }
    const posted = (await neisMonths(y, 2, 3)).filter(keep).length;
    console.log(`${y}학년도: 나이스 3·4월 학교 일정 ${posted}건 · 달력 ${have}건`);
    if (posted >= 3) parts.push({ label: `${y}학년도`, rows: await neisMonths(y, 2, 13) });
  }
  await schoolYear(cur);
  const w = cur + 1, inWinter = count(`${w}-01-01`, febEnd(w));
  if (parts.length) console.log(`${w}년 1·2월: ${cur}학년도와 함께 넣습니다.`);
  else if (inWinter) console.log(`${w}년 1·2월: 달력에 ${inWinter}건이 있어 넘어갑니다.`);
  else {
    const rows = await neisMonths(w, 0, 1);
    console.log(`${w}년 1·2월: 나이스 학교 일정 ${rows.filter(keep).length}건 · 달력 0건`);
    if (rows.some(keep)) parts.push({ label: `${w}년 1·2월`, rows });
  }
  await schoolYear(cur + 1);

  const list = neisEvents(parts.flatMap(x => x.rows)), add = [];
  list.forEach(e => { if (!isDup(e, existing.concat(add))) add.push(e); });
  console.log(`나이스 일정 ${list.length}건 중 새로 넣을 일정 ${add.length}건`);
  if (!add.length) { report({ issue: 'false' }); return; }

  const what = parts.map(x => x.label).join('·');
  const owner = process.env.GITHUB_REPOSITORY_OWNER ? `@${process.env.GITHUB_REPOSITORY_OWNER} ` : '';
  const lines = add.map(e => `- ${rangeText(e)} ${e.title} · ${CATEGORY_NAMES[e.category]}`);
  if (process.env.DRY_RUN) { console.log(['(저장하지 않음: DRY_RUN)', ...lines].join('\n')); report({ issue: 'false' }); return; }
  try {
    await save(add, await signIn());
    const title = `${what} 학사일정 ${add.length}건을 나이스에서 자동으로 넣었습니다`;
    report({ issue: 'true', title, dedupe: 'false' }, [
      `${owner}나이스에 올라온 ${what} 학사일정을 학사 달력에 ${add.length}건 자동으로 넣었습니다.${list.length > add.length ? ` 이미 있거나 비슷한 일정 ${list.length - add.length}건은 건너뛰었습니다.` : ''}`,
      '',
      '**넣은 일정**',
      ...lines,
      '',
      `틀리거나 필요 없는 일정은 [학사 달력](${SITE})의 관리 창에서 고치거나 지우면 됩니다. 수정 기록에는 neis-bot의 '자동 추가'로 남아 있습니다.`,
      '확인했으면 이 이슈를 닫아 주세요.',
    ].join('\n'));
    console.log(title);
  } catch (err) {
    // 넣지 못했으면 직접 넣도록 알립니다(같은 기간에는 한 번만). 다음 날 아침에 다시 해 봅니다.
    const title = `${what} 학사일정이 나이스에 올라왔습니다`;
    const pick = [...new Set(add.map(e => e.start.slice(0, 4)))].join(', ');
    report({ issue: 'true', title, dedupe: 'true' }, [
      `${owner}나이스에 ${what} 학사일정이 올라왔지만 자동으로 넣지 못했습니다: ${err.message}`,
      '',
      `**넣을 일정 ${add.length}건**`,
      ...lines.slice(0, 30), ...(lines.length > 30 ? [`- … 외 ${lines.length - 30}건`] : []),
      '',
      '**직접 넣는 방법**',
      `1. [학사 달력](${SITE})에서 관리자 로그인 → 일정 관리`,
      `2. 여러 건 붙여넣기 탭에서 연도를 고릅니다(${pick}).`,
      '3. "나이스에서 불러오기"를 누르고 미리보기를 확인한 뒤 저장합니다. 이미 있는 일정은 저절로 빠집니다.',
    ].join('\n'));
    console.error(err.message);
  }
})().catch(err => { console.error(err.message || err); process.exit(1); });
