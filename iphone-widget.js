// 창의경영고 학사 달력 위젯 (iPhone의 무료 앱 Scriptable용)
// 놓는 방법: https://eunyool10.github.io/changui-academic-calendar/ → 설정 → 위젯 놓기
// 위젯 편집의 Parameter: 비워 두면 급식, "일정"이면 다음 일정까지 남은 날. "일정 2"처럼 학년을 붙일 수도 있습니다.
const GRADE = 0; // 0 전체 학년, 1~3 그 학년의 일정과 모든 학년 일정

const SITE = 'https://eunyool10.github.io/changui-academic-calendar/';
const DOCS = 'https://firestore.googleapis.com/v1/projects/changui-calendar/databases/(default)/documents';
const NEIS = 'https://open.neis.go.kr/hub/mealServiceDietInfo?Type=json&ATPT_OFCDC_SC_CODE=J10&SD_SCHUL_CODE=7531407';
const HOUR = 3600000, DAY = 24 * HOUR;

/* ---------- 날짜 (한국 시간) ---------- */
const kst = new Date(Date.now() + 9 * HOUR).toISOString();
const today = kst.slice(0, 10), hour = Number(kst.slice(11, 13));
const year = Math.max(2026, Number(today.slice(0, 4)));
const at = day => new Date(`${day}T00:00:00Z`);
const add = (day, n) => new Date(at(day).getTime() + n * DAY).toISOString().slice(0, 10);
const dow = day => at(day).getUTCDay();
const short = day => `${Number(day.slice(5, 7))}.${Number(day.slice(8))}(${'일월화수목금토'[dow(day)]})`;
const range = e => (e.start === e.end ? short(e.start) : `${short(e.start)} ~ ${short(e.end)}`);
const monday = day => add(day, -((dow(day) + 6) % 7));
const dday = e => { const n = Math.round((at(e.start) - at(today)) / DAY); return n > 0 ? `D-${n}` : n === 0 ? 'D-DAY' : '진행 중'; };

/* ---------- 받은 자료는 Scriptable 안에 저장해 두고, 인터넷이 끊기면 그것을 씁니다 ---------- */
const files = FileManager.local();
const path = files.joinPath(files.documentsDirectory(), 'changui-calendar.json');
let data = { year, at: 0, updatedAt: '', events: [], holidays: [], holidaysAt: 0, meals: {}, weeks: {} };
try {
  const had = files.fileExists(path) ? JSON.parse(files.readString(path)) : null;
  if (had && had.year === year) data = had;
} catch (e) {}

async function json(url, body) {
  const r = new Request(url);
  r.timeoutInterval = 12;
  if (body) { r.method = 'POST'; r.headers = { 'Content-Type': 'application/json' }; r.body = JSON.stringify(body); }
  const out = await r.loadJSON();
  if (r.response.statusCode >= 400) throw new Error(String(r.response.statusCode));
  return out;
}
async function loadEvents() {
  if (Date.now() - data.at < 2 * HOUR) return;
  const meta = await json(`${DOCS}/meta/site`), updatedAt = meta.fields.updatedAt.timestampValue;
  if (updatedAt !== data.updatedAt || !data.events.length) { // 바뀐 것이 없으면 다시 받지 않습니다.
    const rows = await json(`${DOCS}:runQuery`, { structuredQuery: { from: [{ collectionId: 'events' }],
      where: { fieldFilter: { field: { fieldPath: 'end' }, op: 'GREATER_THAN_OR_EQUAL', value: { stringValue: `${year}-01-01` } } } } });
    data.events = rows.filter(x => x.document).map(x => {
      const v = k => (x.document.fields[k] && x.document.fields[k].stringValue) || '';
      return { start: v('start'), end: v('end') || v('start'), title: v('title'), category: v('category') };
    }).filter(e => e.start && e.title);
    data.updatedAt = updatedAt;
  }
  data.at = Date.now();
}
async function loadHolidays() {
  if (Date.now() - data.holidaysAt < DAY) return;
  const js = await new Request(`${SITE}holidays.js`).loadString();
  const rows = js.match(/\[\s*'\d{4}-\d\d-\d\d'\s*,\s*'\d{4}-\d\d-\d\d'\s*,\s*'[^']+'\s*\]/g) || [];
  if (!rows.length) return;
  data.holidays = rows.map(s => { const [, start, end, title] = /'([^']+)'\s*,\s*'([^']+)'\s*,\s*'([^']+)'/.exec(s); return { start, end, title, category: 'public' }; });
  data.holidaysAt = Date.now();
}
async function loadMeals(mon) { // 나이스는 한 번에 5건까지만 주므로 월~금 한 주씩 받습니다.
  if (Date.now() - (data.weeks[mon] || 0) < 6 * HOUR) return;
  const ymd = day => day.replace(/-/g, '');
  const j = await json(`${NEIS}&MMEAL_SC_CODE=2&MLSV_FROM_YMD=${ymd(mon)}&MLSV_TO_YMD=${ymd(add(mon, 4))}`);
  if (!j.mealServiceDietInfo && !(j.RESULT && j.RESULT.CODE === 'INFO-200')) throw new Error('NEIS');
  [0, 1, 2, 3, 4].forEach(i => { delete data.meals[add(mon, i)]; });
  (j.mealServiceDietInfo ? j.mealServiceDietInfo[1].row : []).forEach(r => {
    data.meals[r.MLSV_YMD.replace(/(\d{4})(\d\d)(\d\d)/, '$1-$2-$3')] = {
      kcal: (r.CAL_INFO || '').replace(/\s*kcal/i, ' kcal').trim(),
      dishes: (r.DDISH_NM || '').split(/<br\s*\/?>/i).map(s => s.replace(/&amp;/g, '&').trim()).filter(Boolean).map(s => {
        const m = /^(.*?)\s*\(([\d.\s]+)\)\s*$/.exec(s);
        return [(m ? m[1] : s).replace(/\*+$/, ''), m ? m[2].replace(/\s/g, '').replace(/^\.|\.$/g, '') : ''];
      }),
    };
  });
  data.weeks[mon] = Date.now();
}
const week = monday(today);
await Promise.all([loadEvents(), loadHolidays(), loadMeals(week), loadMeals(add(week, 7))].map(p => p.catch(() => {})));
Object.keys(data.meals).forEach(d => { if (d < week) delete data.meals[d]; });
Object.keys(data.weeks).forEach(d => { if (d < week) delete data.weeks[d]; });
try { files.writeString(path, JSON.stringify(data)); } catch (e) {}

/* ---------- 보여 줄 것 고르기 ---------- */
const param = String(args.widgetParameter || '');
const grade = /[1-3]/.test(param) ? Number(/[1-3]/.exec(param)[0]) : GRADE;
function gradesOf(title) { // 일정명 끝의 (1학년), (1,2학년), (1~3학년)
  const m = /\(\s*([1-3](?:\s*[,~·]\s*[1-3])*)\s*학년\s*\)/.exec(title), out = [];
  if (m) m[1].replace(/\s/g, '').split(/[,·]/).forEach(part => { const [a, b = a] = part.split('~').map(Number); for (let i = Math.min(a, b); i <= Math.max(a, b); i++) out.push(i); });
  return out;
}
const mine = e => { const g = gradesOf(e.title); return !grade || !g.length || g.length === 3 || g.includes(grade); };
const coming = list => list.filter(e => e.end >= today && e.start <= `${year}-12-31`).sort((a, b) => (a.start + a.title < b.start + b.title ? -1 : 1));
const schoolDays = coming(data.events.filter(mine));
const next = schoolDays.length ? schoolDays : coming(data.holidays);
const shortTitle = t => t.replace(/^[12]학기\s+(?=\S)/, '').replace(/(\S)\s*\([^()]*\)/g, '$1').trim() || t;

// 오후 2시가 지났거나 급식이 없는 날이면 다음 급식을 보여 줍니다.
const noMeal = day => dow(day) % 6 === 0 || data.holidays.some(h => h.start <= day && h.end >= day);
const mealDay = [...Array(11).keys()].map(i => add(today, i + (hour < 14 ? 0 : 1))).find(d => !noMeal(d) && data.meals[d] && data.meals[d].dishes.length);
const mealName = mealDay === today ? '오늘 급식' : mealDay === add(today, 1) ? '내일 급식' : '다음 급식';

/* ---------- 그리기 (색은 학사 달력과 같고, 어두운 화면에서는 저절로 바뀝니다) ---------- */
const both = (light, dark) => Color.dynamic(new Color(light), new Color(dark));
const C = {
  paper: both('#fffef9', '#1b211d'), ink: both('#252d28', '#e6ebe6'), muted: both('#626d65', '#9aa69d'), line: both('#d9ded7', '#313a34'),
  forest: both('#254638', '#a3cbb3'), brick: both('#a94a33', '#e39c85'), blue: both('#466475', '#9dbccd'),
};
const colorOf = e => (e.category === 'exam' ? C.brick : e.category === 'holiday' || e.category === 'public' ? C.blue : C.forest);
const family = config.widgetFamily || 'large'; // Scriptable에서 바로 실행하면 큰 크기로 미리 봅니다.
const widget = new ListWidget();

function text(box, value, size, color, bold, lines = 1) {
  const t = box.addText(String(value));
  t.font = bold ? Font.boldSystemFont(size) : Font.systemFont(size);
  t.textColor = color;
  t.lineLimit = lines;
  t.minimumScaleFactor = .7;
  return t;
}
function row(box, left, right, size, gap) {
  const s = box.addStack();
  s.centerAlignContent();
  text(s, left, size, C.ink);
  if (right) s.addSpacer(gap);
  s.addSpacer();
  if (right) text(s, right, size - 2, C.muted);
}
function line(box) {
  const s = box.addStack();
  s.size = new Size(0, 1);
  s.backgroundColor = C.line;
  s.addSpacer();
}
// 줄 사이를 똑같이 벌려서 위젯 아래가 비지 않게 합니다.
function meal(box, room, small) {
  const m = mealDay && data.meals[mealDay], head = box.addStack();
  head.centerAlignContent();
  text(head, m ? mealName : '급식', 13, C.forest, true);
  head.addSpacer();
  if (m) text(head, small ? short(mealDay) : [short(mealDay), m.kcal].filter(Boolean).join(' · '), 11, C.muted);
  if (!m) { box.addSpacer(); text(box, data.weeks[week] ? '등록된 급식이 없습니다.' : '인터넷에 연결되면 급식을 받아 옵니다.', 13, C.muted, false, 3); box.addSpacer(); return; }
  const count = Math.min(m.dishes.length, room), left = m.dishes.length - count, size = count <= 4 ? 15 : count === 5 ? 14 : count === 6 ? 13 : 12;
  m.dishes.slice(0, count).forEach(([name, allergy], i) => {
    box.addSpacer();
    const last = i === count - 1 && left > 0;
    row(box, last ? `${name} 외 ${left}가지` : name, small || last ? '' : allergy, size, 8);
  });
}
function events(box, room, small) {
  const e = next[0];
  if (!e) { box.addSpacer(); text(box, data.at ? '남은 일정이 없습니다.' : '인터넷에 연결되면 일정을 받아 옵니다.', 13, C.muted, false, 3); box.addSpacer(); return; }
  if (small) {
    text(box, dday(e), 30, colorOf(e), true);
    text(box, e.title, 15, C.ink, true, 2);
    text(box, range(e), 12, C.muted);
  } else {
    const top = box.addStack();
    top.centerAlignContent();
    text(top, dday(e), 30, colorOf(e), true);
    top.addSpacer(14);
    const side = top.addStack();
    side.layoutVertically();
    text(side, e.title, 16, C.ink, true);
    text(side, range(e), 12, C.muted);
    top.addSpacer();
  }
  const rest = next.slice(1, 1 + room);
  if (!rest.length) { box.addSpacer(); return; }
  if (small) box.addSpacer(); else box.addSpacer(8);
  line(box);
  rest.forEach(x => { box.addSpacer(); row(box, small ? shortTitle(x.title) : `${short(x.start)}  ${shortTitle(x.title)}`, dday(x), small ? 12 : 14, small ? 4 : 8); });
}

const wantEvents = /일정/.test(param), wantMeal = /급식/.test(param);
let opens = (wantEvents ? next[0] && (next[0].start > today ? next[0].start : today) : mealDay) || today;
if (/^accessory/.test(family)) { // 잠금 화면
  const e = next[0], m = mealDay && data.meals[mealDay];
  if (!wantMeal) opens = e && e.start > today ? e.start : today;
  if (family === 'accessoryInline') text(widget, wantMeal ? (m ? `${mealName} ${m.dishes.map(d => d[0]).join(', ')}` : '급식 없음') : e ? `${dday(e)} ${shortTitle(e.title)}` : '남은 일정 없음', 13, C.ink);
  else if (family === 'accessoryCircular') {
    widget.addAccessoryWidgetBackground = true;
    const t = text(widget, e ? dday(e) : '-', 16, C.ink, true);
    t.centerAlignText();
  } else if (wantMeal) {
    text(widget, m ? `${mealName} ${short(mealDay)}` : '급식', 12, C.ink, true);
    text(widget, m ? m.dishes.map(d => d[0]).join(', ') : '등록된 급식이 없습니다.', 12, C.ink, false, 3);
  } else {
    text(widget, e ? `${dday(e)} ${shortTitle(e.title)}` : '남은 일정이 없습니다.', 15, C.ink, true);
    if (e) text(widget, range(e), 12, C.ink);
    if (next[1]) text(widget, `${dday(next[1])} ${shortTitle(next[1].title)}`, 12, C.ink);
  }
} else {
  widget.backgroundColor = C.paper;
  widget.setPadding(14, 15, 14, 15);
  if (family === 'small') { if (wantEvents) events(widget, next[0] && next[0].title.length > 9 ? 1 : 2, true); else meal(widget, 6, true); }
  else if (family === 'medium') { if (wantEvents) events(widget, 3, false); else meal(widget, 6, false); }
  else { // 큰 크기: 일정과 급식을 함께
    events(widget, 3, false);
    widget.addSpacer(12);
    line(widget);
    widget.addSpacer(12);
    meal(widget, 8, false);
    opens = today;
  }
}
widget.url = `${SITE}#${opens}`;

// 오후 2시(다음 급식)와 자정(날짜가 바뀜)에 맞춰, 그 밖에는 세 시간마다 새로 그려 달라고 부탁합니다.
const midnight = at(today).getTime() - 9 * HOUR;
const turns = [midnight + 14 * HOUR, midnight + DAY + 60000, Date.now() + 3 * HOUR].filter(t => t > Date.now());
widget.refreshAfterDate = new Date(Math.min(...turns));

if (config.runsInWidget || config.runsInAccessoryWidget) Script.setWidget(widget);
else await widget.presentLarge();
Script.complete();
