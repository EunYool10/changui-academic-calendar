// iPhone·iPad 화면: 안드로이드 앱과 같은 네 화면(달력·목록·급식·설정). gate.js가 iPhone·iPad에서만 app.js 대신 불러옵니다.
// 일정은 읽기만 합니다. 관리자 수정·인쇄는 주소 뒤에 ?view=full을 붙인 PC용 화면에서 합니다.
(() => {
  const cfg = window.SCHOOL_CALENDAR_CONFIG;
  const DOCS = `https://firestore.googleapis.com/v1/projects/${cfg.firebase.projectId}/databases/(default)/documents`;
  const NEIS = `https://open.neis.go.kr/hub/mealServiceDietInfo?Type=json&ATPT_OFCDC_SC_CODE=${cfg.neis.office}&SD_SCHUL_CODE=${cfg.neis.school}`;
  const SITE = 'https://eunyool10.github.io/changui-academic-calendar/';
  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const standalone = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)'), darkMode = matchMedia('(prefers-color-scheme: dark)');
  const save = (key, value) => { try { localStorage.setItem(key, value); } catch {} };
  const load = key => { try { return localStorage.getItem(key) || ''; } catch { return ''; } };
  const loadJSON = key => { try { return JSON.parse(load(key) || 'null'); } catch { return null; } };

  /* ---------- 날짜: 모두 한국 시간의 'YYYY-MM-DD' 글자로 다룹니다 ---------- */
  const DAY = 86400000, WEEK = '일월화수목금토';
  const at = day => new Date(`${day}T00:00:00Z`), iso = d => d.toISOString().slice(0, 10);
  const todayKST = () => iso(new Date(Date.now() + 9 * 3600000));
  const add = (day, n) => iso(new Date(at(day).getTime() + n * DAY));
  const dow = day => at(day).getUTCDay();
  const gap = (a, b) => Math.round((at(b) - at(a)) / DAY);
  const monthOf = day => Number(day.slice(5, 7)) - 1;
  const md = day => `${Number(day.slice(5, 7))}.${Number(day.slice(8))}`;
  const short = day => `${md(day)}(${WEEK[dow(day)]})`;
  const long = day => `${Number(day.slice(5, 7))}월 ${Number(day.slice(8))}일 ${WEEK[dow(day)]}요일`;
  const range = (a, b) => (a === b ? short(a) : `${short(a)} ~ ${short(b)}`);
  const monday = day => add(day, -((dow(day) + 6) % 7));
  const max = (a, b) => (a > b ? a : b);
  const clock = t => new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(t));

  let today = todayKST();
  const YEAR = Math.max(2026, Number(today.slice(0, 4))), FIRST = `${YEAR}-01-01`, LAST = `${YEAR}-12-31`;
  const firstOf = m => `${YEAR}-${String(m + 1).padStart(2, '0')}-01`;

  /* ---------- 일정 ---------- */
  const KIND = { exam: '시험', school: '학교 일정', holiday: '휴일·방학', public: '공휴일' };
  const SEASONS = ['겨울의 시작', '새 학기의 봄', '꽃 피는 봄', '초록의 봄', '초여름', '여름의 문턱', '한여름', '여름의 끝', '가을의 시작', '깊어지는 가을', '겨울의 문턱', '한 해의 끝'];
  const HERO = ['516e80', '687988', '647952', '8c5968', '55745c', '547587', '9b6334', '3f7d7c', '9a7032', '914f3e', '685d7d', '3d5872'];
  const GRADES = ['전체 학년', '1학년', '2학년', '3학년'];
  const recent = t => !!t && Date.now() - Date.parse(t) < 7 * DAY;
  const squash = s => s.replace(/\s/g, '');

  // 일정명 끝의 (1학년), (1,2학년), (1~3학년)에서 대상 학년을 읽습니다.
  function gradesOf(title) {
    const m = /\(\s*([1-3](?:\s*[,~·]\s*[1-3])*)\s*학년\s*\)/.exec(title), set = new Set();
    if (m) squash(m[1]).split(/[,·]/).forEach(part => {
      const [a, b = a] = part.split('~').map(Number);
      for (let i = Math.min(a, b); i <= Math.max(a, b); i++) set.add(i);
    });
    return [...set];
  }
  const meta = e => ({ ...e, category: KIND[e.category] && e.category !== 'public' ? e.category : 'school', grades: gradesOf(e.title) });
  const isPublic = e => e.category === 'public';
  const markOf = e => (isPublic(e) ? '' : e.prevStart && recent(e.changedAt) ? 'changed' : recent(e.createdAt) ? 'new' : '');
  const before = e => range(e.prevStart, e.prevEnd || e.prevStart);
  const dday = e => { const n = gap(today, e.start); return n > 0 ? `D-${n}` : n === 0 ? 'D-DAY' : '진행 중'; };
  // 달력 칸의 짧은 이름: 앞의 "2학기 "와 괄호 안 설명을 빼고, 긴 낱말은 끊어 읽는 자리에서만 줄을 바꿉니다.
  const cellTitle = t => (t.replace(/^[12]학기\s+(?=\S)/, '').replace(/(\S)\s*\([^()]*\)/g, '$1').trim() || t)
    .replace(/(\S)(능력시험|능력평가|진단평가|모의평가|체험학습|기념일|선거|대회|총회)/g, '$1​$2');

  const holidays = Object.values(window.KR_HOLIDAYS || {}).reduce((a, b) => a.concat(b), [])
    .map(([start, end, title]) => ({ id: '', start, end, title, category: 'public', grades: [] }));
  const holidayKey = s => squash(s.replace(/^대체공휴일\((.+)\)$/, '$1').replace(/\s*연휴$/, ''));

  let events = [], rest = holidays, notice = null, receivedAt = 0, updatedAt = '', sync = 'idle';
  let grade = /^[123]$/.test(load('changuiCalendarGrade')) ? Number(load('changuiCalendarGrade')) : 0;
  const touches = (e, a, b) => e.start <= b && e.end >= a;
  const mine = e => !grade || !e.grades.length || e.grades.length === 3 || e.grades.includes(grade);
  const order = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  const byDate = (a, b) => order(a.start, b.start) || order(a.title, b.title);
  const publicFirst = (a, b) => (isPublic(a) ? 0 : 1) - (isPublic(b) ? 0 : 1);
  const own = () => events.filter(mine);
  const shown = () => rest.concat(own());
  const on = day => shown().filter(e => touches(e, day, day));
  const dayOff = day => rest.find(e => touches(e, day, day));
  const noMeal = day => dow(day) % 6 === 0 || !!dayOff(day);
  function setEvents(list) {
    events = list.map(meta).sort(byDate);
    // 학교가 같은 날 같은 이름으로 넣은 일정이 있으면 공휴일은 한 번만 보입니다.
    rest = holidays.filter(h => !events.some(e => touches(e, h.start, h.end) && squash(e.title).includes(holidayKey(h.title))));
  }
  function nextEvent() {
    const pick = list => list.filter(e => e.end >= today && e.start <= LAST).sort(byDate)[0];
    return pick(own()) || pick(rest);
  }

  async function getJSON(url, opts) {
    const r = await fetch(url, opts);
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(String(r.status));
    return r.json();
  }
  async function fetchEvents() {
    const rows = await getJSON(`${DOCS}:runQuery`, { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'events' }], where: { fieldFilter: { field: { fieldPath: 'end' }, op: 'GREATER_THAN_OR_EQUAL', value: { stringValue: FIRST } } } } }) });
    return rows.filter(x => x.document).map(({ document: d }) => {
      const f = d.fields || {}, v = k => (f[k] && f[k].stringValue) || '', t = k => (f[k] && f[k].timestampValue) || '';
      return { id: d.name.split('/').pop(), start: v('start'), end: max(v('end'), v('start')), title: v('title'), category: v('category'), note: v('note'), link: v('link'),
        updatedAt: t('updatedAt'), createdAt: t('createdAt'), changedAt: t('changedAt'), prevStart: v('prevStart'), prevEnd: v('prevEnd') };
    }).filter(e => e.start && e.title);
  }
  // PC용 화면(app.js)과 같은 자리에 같은 모양으로 저장합니다.
  const CACHE = 'changuiCalendarCache2', FRESH = 5 * 60000;
  let running = null;
  function refresh(force) {
    if (!running) running = refreshNow(force).finally(() => { running = null; });
    return running;
  }
  async function refreshNow(force) {
    const age = Date.now() - receivedAt;
    if (!force && sync !== 'failed' && age >= 0 && age < FRESH) return true;
    sync = 'loading'; paintSync();
    try {
      const [m, n] = await Promise.all([getJSON(`${DOCS}/meta/site`), getJSON(`${DOCS}/meta/notice`)]);
      const now = (m && m.fields && m.fields.updatedAt && m.fields.updatedAt.timestampValue) || '';
      if (force || !receivedAt || !now || now !== updatedAt) setEvents(await fetchEvents()); // 바뀐 것이 없으면 일정을 다시 받지 않습니다.
      const f = (n && n.fields) || {};
      notice = f.text && f.until ? { text: f.text.stringValue, until: f.until.stringValue } : null;
      updatedAt = now; receivedAt = Date.now(); sync = 'idle';
      save(CACHE, JSON.stringify({ year: YEAR, at: receivedAt, events, updatedAt, notice }));
      paintAll();
      return true;
    } catch { sync = 'failed'; paintSync(); return false; }
  }

  /* ---------- 급식: 나이스는 인증키 없이 한 번에 5건까지만 주므로 월~금 한 주씩 받습니다 ---------- */
  const MEALS = 'changuiPhoneMeals1', SIX_HOURS = 6 * 3600000;
  const meals = loadJSON(MEALS) || {}, mealWait = {};
  const lunchOf = d => d && (d.meals.find(m => m.kind.includes('중식')) || d.meals[0]);
  const plain = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').trim();
  function dish(s) {
    const m = /^(.*?)\s*\(([\d.\s]+)\)\s*$/.exec(s);
    return m ? [m[1], squash(m[2]).replace(/^\.|\.$/g, '')] : [s, ''];
  }
  async function mealRows(params) {
    const j = await getJSON(NEIS + params);
    if (!j.mealServiceDietInfo) {
      if (j.RESULT && j.RESULT.CODE === 'INFO-200') return { total: 0, rows: [] }; // 해당하는 자료가 없음
      throw new Error('NEIS');
    }
    const [{ head }, { row }] = j.mealServiceDietInfo;
    return { total: head[0].list_total_count, rows: row.map(r => ({
      day: r.MLSV_YMD.replace(/(\d{4})(\d{2})(\d{2})/, '$1-$2-$3'), kind: r.MMEAL_SC_NM || '', kcal: (r.CAL_INFO || '').replace(/\s*kcal/i, ' kcal').trim(),
      dishes: (r.DDISH_NM || '').split(/<br\s*\/?>/i).map(plain).filter(Boolean).map(dish),
    })) };
  }
  function getMeals(day, force) {
    const mon = monday(day), week = [0, 1, 2, 3, 4].map(i => add(mon, i)), now = Date.now();
    const have = week.map(d => meals[d]), past = week[4] < today && have.some(lunchOf);
    // 지난 급식은 다시 받지 않고, 앞으로의 급식은 6시간마다 새로 받습니다.
    if (!force && have.every(Boolean) && (past || have.every(d => now - d.at >= 0 && now - d.at < SIX_HOURS))) return Promise.resolve(true);
    if (!mealWait[mon]) mealWait[mon] = (async () => {
      const ymd = d => d.replace(/-/g, '');
      try {
        let { total, rows } = await mealRows(`&MLSV_FROM_YMD=${ymd(week[0])}&MLSV_TO_YMD=${ymd(week[4])}`);
        if (total > rows.length) rows = (await Promise.all(week.map(d => mealRows(`&MLSV_YMD=${ymd(d)}`)))).reduce((a, r) => a.concat(r.rows), []);
        week.forEach(d => { meals[d] = { at: Date.now(), meals: rows.filter(r => r.day === d).map(({ kind, kcal, dishes }) => ({ kind, kcal, dishes })) }; });
        Object.keys(meals).forEach(d => { if (d < add(today, -60) && !week.includes(d)) delete meals[d]; });
        save(MEALS, JSON.stringify(meals));
        return true;
      } catch { return false; } finally { delete mealWait[mon]; }
    })();
    return mealWait[mon];
  }

  /* ---------- 화면 뼈대 ---------- */
  const ICON = {
    calendar: 'M4 6.5h16v13.5H4zM4 10.5h16M8 4v4M16 4v4', list: 'M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01',
    meal: 'M3.5 11h17a8.5 8.5 0 0 1-17 0zM8.5 20h7M9 4.5q-1.2 1.5 0 3M13 4.5q-1.2 1.5 0 3', settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.8v4.4M9 14.8v4.4',
    prev: 'M14.5 6l-6 6 6 6', next: 'M9.5 6l6 6-6 6', down: 'M7 10l5 5 5-5', share: 'M12 15V4.5M8 8l4-4 4 4M5 13v6.5h14V13',
    search: 'M10.5 4.5a6 6 0 1 0 .01 0zM15 15l4.5 4.5', close: 'M6 6l12 12M18 6L6 18', open: 'M10 5H5v14h14v-5M13 5h6v6M19 5l-8 8',
  };
  const icon = (name, cls = '') => `<svg viewBox="0 0 24 24" aria-hidden="true"${cls ? ` class="${cls}"` : ''}><path d="${ICON[name]}"/></svg>`;
  const iconButton = (name, label, act, more = '') => `<button class="icon" type="button" data-act="${act}" aria-label="${label}"${more}>${icon(name)}</button>`;
  const gradeMenu = () => `<label class="grade"><span></span>${icon('down', 's')}<select aria-label="학년 고르기">${GRADES.map((g, i) => `<option value="${i}">${g}</option>`).join('')}</select></label>`;
  const TABS = [['cal', '달력', 'calendar'], ['list', '목록', 'list'], ['meal', '급식', 'meal'], ['set', '설정', 'settings']];

  const app = document.createElement('div');
  app.id = 'app';
  app.innerHTML = `<main id="screens">
    <section id="sCal" aria-label="달력">
      <header class="head"><button id="toList" class="icon" type="button" data-act="back" aria-label="목록으로 돌아가기" hidden>${icon('prev')}</button>
        <button class="month" type="button" data-act="months" aria-label="달 고르기"><b id="mName"></b>${icon('down', 's')}<span><i>${YEAR}학년도</i><i id="mSeason"></i></span></button>
        <button id="toToday" class="act" type="button" data-act="today">오늘</button>${gradeMenu()}</header>
      <div id="cal" class="cal"><div class="top"><div id="banners"></div><div id="next"></div></div>
        <div class="weekdays" aria-hidden="true">${[...WEEK].map(w => `<span>${w}</span>`).join('')}</div>
        <div id="pager">${SEASONS.map((s, i) => `<div class="page" role="group" aria-label="${i + 1}월"></div>`).join('')}</div>
        <div id="panel" class="panel"><div class="panel-head">${iconButton('prev', '이전 날', 'prevDay', ' id="prevDay"')}<h2 id="dayTitle" aria-live="polite"></h2>${iconButton('next', '다음 날', 'nextDay', ' id="nextDay"')}${iconButton('share', '이날 일정 공유', 'share')}</div><div id="dayBody" class="panel-body"></div></div></div>
    </section>
    <section id="sList" aria-label="목록">
      <header class="head"><div class="head-title"><h1>${YEAR}학년도 일정</h1><p id="listCount"></p></div>${gradeMenu()}</header>
      <div class="search">${icon('search')}<input id="query" type="search" enterkeyhint="search" autocomplete="off" autocorrect="off" aria-label="일정 찾기" placeholder="일정 이름, 메모, 12월처럼 찾기"><button id="clear" class="icon" type="button" data-act="clear" aria-label="지우기" hidden>${icon('close')}</button></div>
      <div id="list" class="scroll list"></div>
    </section>
    <section id="sMeal" aria-label="급식"><header class="head"><div class="head-title"><h1 id="weekTitle"></h1><p id="weekRange"></p></div><button id="thisWeek" class="act" type="button" data-act="thisWeek">이번 급식</button>${iconButton('prev', '지난주', 'prevWeek')}${iconButton('next', '다음 주', 'nextWeek')}</header><div id="mealBody" class="scroll"></div></section>
    <section id="sSet" aria-label="설정"><header class="head"><div class="head-title"><h1>설정</h1><p>이 기기에만 저장됩니다</p></div></header><div class="scroll"><div id="settings" class="narrow"></div></div></section>
    <section id="sSub"><header class="head">${iconButton('prev', '뒤로', 'back')}<div class="head-title"><h1 id="subTitle"></h1><p id="subNote"></p></div></header><div id="subBody" class="scroll"></div></section>
  </main>
  <nav id="tabs" role="tablist" aria-label="화면 고르기">${TABS.map(([id, name, ic]) => `<button type="button" role="tab" data-tab="${id}">${icon(ic)}<span>${name}</span></button>`).join('')}</nav>`;
  const months = document.createElement('dialog');
  months.className = 'sheet';
  months.setAttribute('aria-label', '달 고르기');
  const leave = document.createElement('dialog');
  leave.className = 'sheet';
  leave.innerHTML = '<div class="leave"><h2>다른 사이트로 이동합니다</h2><p></p><div><button type="button">취소</button><button type="button" class="go">열기</button></div></div>';
  const toastBox = document.createElement('div');
  toastBox.id = 'toast';
  toastBox.setAttribute('role', 'status');
  let toastTimer = 0;
  function toast(text) {
    toastBox.textContent = text;
    toastBox.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastBox.classList.remove('on'), 2400);
  }

  /* ---------- 지금 보는 곳 ---------- */
  const S = { tab: 'cal', sub: '', from: '' }; // from: 목록에서 일정을 눌러 달력으로 왔으면 'list'
  const SECTION = { cal: 'sCal', list: 'sList', meal: 'sMeal', set: 'sSet' };
  let selected = max(today, FIRST), shownMonth = monthOf(selected);
  const homeWeek = () => monday(dow(today) === 6 ? add(today, 2) : dow(today) === 0 ? add(today, 1) : today); // 주말에는 다음 주 급식부터
  let week = homeWeek(), query = '', showPast = false, recentOnly = false, showLegend = false;

  function paintScreen() {
    const id = S.sub ? 'sSub' : SECTION[S.tab];
    document.querySelectorAll('#screens > section').forEach(s => s.classList.toggle('on', s.id === id));
    document.querySelectorAll('#tabs button').forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === S.tab)));
    $('toList').hidden = S.from !== 'list';
    if (S.sub) paintSub();
    if (S.tab === 'meal') paintMeals();
    tint();
  }
  function route(next, push) {
    Object.assign(S, next);
    history[push ? 'pushState' : 'replaceState']({ ...S }, '', location.pathname + location.search);
    paintScreen();
  }
  window.addEventListener('popstate', ev => { Object.assign(S, { tab: 'cal', sub: '', from: '' }, ev.state); paintScreen(); });

  // 머리글 색은 달마다 바뀌고, 어두운 화면에서는 같은 색을 낮춥니다.
  function tint() {
    const hex = HERO[S.tab === 'cal' && !S.sub ? shownMonth : monthOf(today)];
    const rgb = [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16)).map((c, i) => (darkMode.matches ? Math.round(c + ([19, 24, 21][i] - c) * .42) : c));
    const color = `rgb(${rgb.join(', ')})`;
    document.documentElement.style.setProperty('--hero', color);
    document.querySelector('meta[name="theme-color"]').content = color;
  }
  darkMode.addEventListener('change', tint);

  /* ---------- 달력 ---------- */
  const opening = m => (today.startsWith(firstOf(m).slice(0, 7)) ? today : firstOf(m));

  // 며칠짜리 일정은 한 줄로 이어 그리고, 자리가 남으면 글을 세 줄까지 씁니다. (앱의 WeekLayout.kt와 같은 규칙)
  function layoutWeek(list, sunday, first, last, lanes) {
    const COLS = [0, 1, 2, 3, 4, 5, 6], days = COLS.map(i => add(sunday, i)), inside = COLS.filter(i => days[i] >= first && days[i] <= last);
    const from = inside[0], to = inside[inside.length - 1], taken = COLS.map(() => new Set()), hidden = COLS.map(() => 0), bars = [];
    list.filter(e => touches(e, days[from], days[to]))
      .map(e => ({ e, a: e.start <= days[from] ? from : gap(sunday, e.start), b: e.end >= days[to] ? to : gap(sunday, e.end) }))
      .sort((x, y) => x.a - y.a || (y.b - y.a) - (x.b - x.a) || publicFirst(x.e, y.e) || order(x.e.title, y.e.title))
      .forEach(x => {
        const cols = COLS.filter(i => i >= x.a && i <= x.b);
        let lane = 0;
        while (cols.some(i => taken[i].has(lane))) lane++;
        cols.forEach(i => taken[i].add(lane));
        if (lane < lanes) bars.push({ ...x, lane, cols }); else cols.forEach(i => hidden[i]++);
      });
    bars.forEach(b => { b.lines = 1; while (b.lines < 3 && b.lane + b.lines < lanes && !b.cols.some(i => taken[i].has(b.lane + b.lines))) b.lines++; });
    return { days, bars, hidden };
  }
  function monthHTML(m, height) {
    const first = firstOf(m), count = new Date(Date.UTC(YEAR, m + 1, 0)).getUTCDate(), last = add(first, count - 1);
    const rows = Math.ceil((dow(first) + count) / 7), list = shown().filter(e => touches(e, first, last));
    const cell = height / rows, big = cell >= 74, lane = big ? 16.5 : 15, lanes = Math.max(0, Math.floor((cell - 23) / lane)); // 화면이 긴 기기에서는 칸 글자도 키웁니다.
    let html = '';
    for (let r = 0; r < rows; r++) {
      const { days, bars, hidden } = layoutWeek(list, add(first, r * 7 - dow(first)), first, last, lanes);
      html += `<div class="week${big ? ' big' : ''}" style="--lane:${lane}px">${days.map((d, i) => {
        if (d < first || d > last) return '<i></i>';
        const label = [long(d), ...(d === today ? ['오늘'] : []), ...list.filter(e => touches(e, d, d)).map(e => e.title)].join(', ');
        const cls = [i === 0 && 'sun', i === 6 && 'sat', dayOff(d) && 'off', d === today && 'today', d === selected && 'sel'].filter(Boolean).join(' ');
        return `<button class="day ${cls}" type="button" data-day="${d}" aria-pressed="${d === selected}" aria-label="${esc(label)}"><span>${Number(d.slice(8))}</span>${hidden[i] ? `<small>+${hidden[i]}</small>` : ''}</button>`;
      }).join('')}${bars.map(b => `<div class="bar ${b.e.category}${b.e.start >= days[b.a] ? ' start' : ''}${b.e.end < today ? ' past' : ''}" aria-hidden="true" style="--a:${b.a};--n:${b.b - b.a + 1};--i:${b.lane};--l:${b.lines}"><span>${esc(cellTitle(b.e.title))}</span></div>`).join('')}</div>`;
    }
    return html;
  }
  function paintGrid() {
    const pager = $('pager');
    if (!matchMedia('(min-width: 600px)').matches) { // 어느 달이든 같은 높이로 그려서, 달을 넘겨도 아래 일정 자리가 움직이지 않습니다.
      const h = $('cal').clientHeight;
      $('cal').style.setProperty('--grid', `${Math.round(Math.min(560, Math.max(Math.min(250, h * .6), h * .54)))}px`);
    }
    const height = pager.clientHeight;
    [...pager.children].forEach((page, m) => { page.innerHTML = monthHTML(m, height); });
  }
  function paintMonth() {
    $('mName').textContent = `${shownMonth + 1}월`;
    $('mSeason').textContent = SEASONS[shownMonth];
    $('toToday').hidden = !today.startsWith(String(YEAR)) || (selected === today && shownMonth === monthOf(today));
    tint();
  }
  let touching = false, settleTimer = 0;
  const settleSoon = () => { clearTimeout(settleTimer); settleTimer = setTimeout(settle, 110); };
  function toMonth(m, smooth) {
    const pager = $('pager'), left = m * pager.clientWidth;
    if (smooth && !reduced.matches) pager.scrollTo({ left, behavior: 'smooth' }); else pager.scrollLeft = left;
    settleSoon();
  }
  // 손을 떼고 달이 멈춘 뒤에만 그 달의 첫날(이번 달이면 오늘)을 고릅니다.
  function settle() {
    const pager = $('pager'), w = pager.clientWidth, m = Math.round(pager.scrollLeft / w);
    if (touching || !w || Math.abs(pager.scrollLeft - m * w) > 2) return;
    [...pager.children].forEach((p, i) => { p.inert = i !== m; });
    if (m !== shownMonth) { shownMonth = m; paintMonth(); }
    if (m !== monthOf(selected)) select(opening(m));
  }
  function select(day) {
    if (day < FIRST || day > LAST) return;
    const pager = $('pager'), dir = day > selected ? 'from-next' : day < selected ? 'from-prev' : '';
    selected = day;
    pager.querySelectorAll('.day.sel').forEach(b => { b.classList.remove('sel'); b.setAttribute('aria-pressed', 'false'); });
    const cell = pager.querySelector(`[data-day="${day}"]`);
    if (cell) { cell.classList.add('sel'); cell.setAttribute('aria-pressed', 'true'); }
    paintDay(dir);
    paintMonth();
    if (monthOf(day) !== Math.round(pager.scrollLeft / pager.clientWidth)) toMonth(monthOf(day), true);
  }

  const banner = (text, act, label, close) => `<div class="banner"><span>${esc(text)}</span>${act ? `<button class="act" type="button" data-act="${act}">${label}</button>` : ''}${close ? iconButton('close', '닫기', close) : ''}</div>`;
  // 홈 화면에 추가하라는 안내는 처음 세 번 열 때까지만, 닫으면 다시 나오지 않습니다.
  const HINT = 'changuiPhoneHomeHint', hintCount = Number(load(HINT) || 0);
  let hint = !standalone && hintCount < 3;
  if (hint) save(HINT, String(hintCount + 1));
  function paintTop() {
    const out = [];
    if (notice && notice.until >= today) out.push(banner(notice.text));
    if (sync === 'failed') out.push(banner(receivedAt ? `인터넷에 연결되지 않아 ${clock(receivedAt)}에 확인한 일정을 보여 줍니다.` : '일정을 받지 못했습니다. 인터넷 연결을 확인해 주세요.', 'retry', '다시 시도'));
    else if (!receivedAt) out.push(banner('일정을 받아 오는 중입니다.'));
    else if (hint && innerHeight >= 620) out.push(banner('홈 화면에 추가하면 앱처럼 열립니다.', 'sub:home', '방법', 'hideHint'));
    $('banners').innerHTML = out.join('');
    const e = nextEvent();
    $('next').innerHTML = !receivedAt ? '' : !e ? '<p class="empty" style="padding:11px 16px">남은 일정이 없습니다.</p>'
      : `<button class="next" type="button" data-go="${max(e.start, today)}"><b class="${e.category}">${dday(e)}</b><span>${esc(e.title)}</span>${markOf(e) === 'changed' ? '<em>변경</em>' : ''}<small>${range(e.start, e.end)}</small></button>`;
  }

  /* ---------- 고른 날짜 ---------- */
  const dishHTML = ([name, allergy]) => `<p class="dish">${esc(name)}${allergy ? ` <small>${esc(allergy)}</small>` : ''}</p>`;
  const kindHTML = m => `<p class="kind">${esc(m.kind)} ${esc(m.kcal)}</p>`;
  function eventHTML(e) {
    const m = markOf(e);
    return `<article class="ev ${e.category}"><div><h3>${esc(e.title)}</h3><p class="mut small">${KIND[e.category]} · ${range(e.start, e.end)}</p>${
      m === 'changed' ? `<p class="small changed">날짜가 바뀌었습니다 · 원래 ${before(e)}</p>` : m === 'new' ? '<p class="small new">새로 추가된 일정입니다</p>' : ''}${
      e.note ? `<p class="note">${esc(e.note)}</p>` : ''}</div>${/^https?:\/\//i.test(e.link || '') ? `<button class="act" type="button" data-link="${esc(e.link)}">관련 링크</button>` : ''}</article>`;
  }
  let mealFailed = false, mealTimer = 0;
  function mealHTML(day) {
    const d = meals[day], off = noMeal(day), one = !off && d && d.meals.length === 1 ? d.meals[0] : null;
    let body;
    if (off) body = '<p class="empty">급식이 없는 날입니다.</p>';
    else if (!d) body = mealFailed ? '<p class="empty">급식을 받아 오지 못했습니다. <button class="act" type="button" data-act="mealRetry">다시 시도</button></p>' : '<p class="empty">급식을 받아 오는 중입니다.</p>';
    else if (!d.meals.length) body = '<p class="empty">등록된 급식이 없습니다.</p>';
    else body = d.meals.map(m => {
      const half = Math.ceil(m.dishes.length / 2);
      return `${one ? '' : kindHTML(m)}<div class="dishes"><div>${m.dishes.slice(0, half).map(dishHTML).join('')}</div><div>${m.dishes.slice(half).map(dishHTML).join('')}</div></div>`;
    }).join('');
    return `<section class="meal"><div class="meal-title"><h3>${day === today ? '오늘 급식' : '급식'}</h3>${one ? `<span class="kcal">${esc(one.kcal)}</span>` : ''}</div>${body}</section>`;
  }
  function paintDay(dir = '') {
    const list = on(selected), box = $('dayBody'), day = selected;
    $('dayTitle').textContent = `${day === today ? '오늘 · ' : ''}${long(day)}`;
    $('prevDay').disabled = day === FIRST;
    $('nextDay').disabled = day === LAST;
    box.className = 'panel-body';
    box.innerHTML = (list.length ? list.map(eventHTML).join('') : '<p class="empty">등록된 일정이 없는 날입니다.</p>') + mealHTML(day);
    if (dir) { box.scrollTop = 0; void box.offsetWidth; box.classList.add(dir); }
    clearTimeout(mealTimer);
    if (noMeal(day)) return;
    mealTimer = setTimeout(async () => { // 날짜를 빠르게 넘길 때는 멈춘 날짜만 받습니다.
      const had = meals[day], ok = await getMeals(day);
      if (day !== selected || (ok && meals[day] === had)) return;
      mealFailed = !ok;
      box.querySelector('.meal').outerHTML = mealHTML(day);
    }, 200);
  }
  async function copy(text, done) {
    try { await navigator.clipboard.writeText(text); toast(done); } catch { toast('복사하지 못했습니다. Safari에서 다시 눌러 주세요.'); }
  }
  async function share() {
    const lunch = noMeal(selected) ? null : lunchOf(meals[selected]);
    const text = [`창의경영고 ${long(selected)}`, ...on(selected).map(e => `· ${e.title}${e.end > e.start ? ` (${range(e.start, e.end)})` : ''}`),
      ...(lunch && lunch.dishes.length ? [`급식: ${lunch.dishes.map(x => x[0].replace(/\*+$/, '')).join(', ')}`] : []), `${SITE}#${selected}`].join('\n');
    if (navigator.share) { try { await navigator.share({ text }); } catch {} } else copy(text, '이날 일정을 복사했습니다.');
  }

  /* ---------- 목록 ---------- */
  function paintList() {
    const all = shown().filter(e => touches(e, FIRST, LAST)).sort((a, b) => order(a.start, b.start) || publicFirst(a, b) || order(a.title, b.title));
    const school = list => list.filter(e => !isPublic(e)).length, fresh = all.filter(markOf).length, q = squash(query).toLowerCase();
    if (!fresh) recentOnly = false;
    const found = all.filter(e => (!q || squash(`${e.title}${e.note || ''}${KIND[e.category]}${monthOf(e.start) + 1}월`).toLowerCase().includes(q)) && (!recentOnly || markOf(e)));
    const past = found.filter(e => e.end < today);
    // 다가오는 일정부터 보여 주고 지난 일정은 접어 둡니다. 찾을 때는 모두 보입니다.
    const folds = !q && !recentOnly && past.length > 0 && past.length < found.length;
    const rows = folds && !showPast ? found.filter(e => e.end >= today) : found;
    $('listCount').textContent = `학교 일정 ${school(all)}건 · 공휴일 함께 표시`;
    $('clear').hidden = !query;
    let html = '', month = -1;
    if (folds) html += `<div class="wide"><button class="act" type="button" data-act="past">${showPast ? '지난 일정 접기' : `지난 일정 ${school(past)}건 보기`}</button></div>`;
    if (fresh) html += `<div class="wide"><button class="act recent" type="button" data-act="recent">${recentOnly ? '모든 일정 보기' : `최근 7일 동안 바뀐 일정 ${fresh}건만 보기`}</button></div>`;
    rows.forEach(e => {
      const day = max(e.start, FIRST), mark = markOf(e), over = e.end < today;
      if (monthOf(day) !== month) { month = monthOf(day); html += `<h2><span class="wide">${month + 1}월</span></h2>`; }
      html += `<div class="wide"><button class="row${over ? ' past' : ''}" type="button" data-open="${day}"><span><i class="name">${esc(e.title)}</i><i class="small mut"><i class="dot ${e.category}"></i>${KIND[e.category]} · ${range(e.start, e.end)}</i>${
        mark === 'changed' ? `<i class="small changed">날짜 변경 · 원래 ${before(e)}</i>` : mark === 'new' ? '<i class="small new">새 일정</i>' : ''}${e.note ? `<i class="small mut note">${esc(e.note)}</i>` : ''}</span>${over ? '' : `<b${e.start <= today ? ' class="now"' : ''}>${dday(e)}</b>`}</button></div>`;
    });
    if (!rows.length) html += `<p class="empty wide" style="padding:14px 16px">${query.trim() ? `‘${esc(query.trim())}’에 맞는 일정이 없습니다.` : '등록된 일정이 없습니다.'}</p>`;
    $('list').innerHTML = html;
  }

  /* ---------- 급식 ---------- */
  const ALLERGENS = ['난류', '우유', '메밀', '땅콩', '대두', '밀', '고등어', '게', '새우', '돼지고기', '복숭아', '토마토', '아황산류', '호두', '닭고기', '쇠고기', '오징어', '조개류', '잣'];
  function weekHTML(failed) {
    const rows = [0, 1, 2, 3, 4].map(i => add(week, i)).map(day => {
      const off = dayOff(day), d = meals[day];
      const cls = [day === today && 'today', day < today && 'past', off && 'off'].filter(Boolean).join(' ');
      const what = off ? `<p class="mut">${esc(off.title)} · 급식이 없는 날입니다.</p>` : !d ? `<p class="mut">${failed ? '받은 급식이 없습니다.' : '급식을 받아 오는 중입니다.'}</p>`
        : !d.meals.length ? '<p class="mut">등록된 급식이 없습니다.</p>'
          : d.meals.map(m => `${d.meals.length > 1 ? kindHTML(m) : ''}${m.dishes.map(dishHTML).join('')}${d.meals.length === 1 && m.kcal ? `<p class="kcal">${esc(m.kcal)}</p>` : ''}`).join('');
      return `<div class="meal-day ${cls}"><div class="wide"><div class="when"><b>${Number(day.slice(8))}</b>${WEEK[dow(day)]}${day === today ? ' · 오늘' : '요일'}</div><div class="what">${what}</div></div></div>`;
    }).join('');
    return `${failed ? '<div class="banner"><span>급식을 새로 받지 못했습니다.</span><button class="act" type="button" data-act="weekRetry">다시 시도</button></div>' : ''}${rows}
      <div class="legend wide"><button type="button" data-act="legend" aria-expanded="${showLegend}"><span>메뉴 옆 숫자는 알레르기 유발 식품 번호입니다.</span><b>${showLegend ? '접기' : '번호 보기'}</b></button>${
      showLegend ? `<div class="allergens">${ALLERGENS.map((n, i) => `<span>${i + 1} ${n}</span>`).join('')}</div><p class="mut small">조개류에는 굴·전복·홍합이 들어갑니다.</p>` : ''}<p class="mut small" style="margin-top:10px">자료: 나이스 교육정보 개방 포털</p></div>`;
  }
  let weekTimer = 0;
  function paintMeals(moved) {
    const now = monday(today), asked = week;
    $('weekTitle').textContent = week === now ? '이번 주 급식' : week === add(now, 7) ? '다음 주 급식' : '급식';
    $('weekRange').textContent = `${md(week)} ~ ${md(add(week, 4))}`;
    $('thisWeek').hidden = week === homeWeek();
    $('mealBody').innerHTML = weekHTML(false);
    if (moved) $('mealBody').scrollTop = 0;
    clearTimeout(weekTimer);
    weekTimer = setTimeout(async () => { const ok = await getMeals(asked); if (asked === week) $('mealBody').innerHTML = weekHTML(!ok); }, 150);
  }
  const toWeek = day => { week = day; paintMeals(true); };

  /* ---------- 설정 ---------- */
  const item = (name, sub, act) => `<button class="item" type="button" data-act="${act}"><span>${name}<i>${sub}</i></span>${icon('next', 's')}</button>`;
  function paintSettings() {
    const feed = `webcal://eunyool10.github.io/changui-academic-calendar/feed/${grade ? `grade${grade}` : 'all'}.ics`;
    $('settings').innerHTML = `<h2 class="sec">학년</h2>
      <div class="grades" role="radiogroup" aria-label="학년">${GRADES.map((g, i) => `<button type="button" role="radio" aria-checked="${i === grade}" data-grade="${i}">${g}</button>`).join('')}</div>
      <p class="mut small" style="margin-top:8px">달력과 목록에 고른 학년의 일정과 모든 학년이 함께하는 일정이 나옵니다.</p>
      <h2 class="sec">홈 화면</h2>
      ${standalone ? '' : item('홈 화면에 추가', '주소창 없이 앱처럼 열립니다', 'sub:home')}
      ${item('위젯 놓기', '오늘 급식, 다음 일정까지 남은 날', 'sub:widget')}
      <h2 class="sec">일정</h2>
      ${item(sync === 'loading' ? '받는 중입니다' : '지금 새로 받기', `${receivedAt ? `${clock(receivedAt)}에 확인` : '아직 받지 못했습니다'}${sync === 'failed' ? ' · 이번에는 받지 못했습니다' : ''}`, 'reload')}
      <a class="item" href="${feed}"><span>캘린더 앱에 구독<i>${GRADES[grade]} 일정을 기본 캘린더 앱에서 함께 봅니다</i></span>${icon('open', 's')}</a>
      ${item('PC용 화면 열기', '인쇄, 관리자 로그인과 일정 수정', 'full')}
      <h2 class="sec">안내</h2>
      ${item('이용 안내·개인정보', '받는 자료와 저장하는 것', 'sub:about')}
      <p class="maker">기획·제작 은율</p>`;
  }

  /* ---------- 안내 화면 ---------- */
  let widgetCode = '';
  const SUBS = {
    home: ['홈 화면에 추가', 'Safari에서 한 번만 하면 됩니다', () => `<ol>
      <li>Safari의 공유 버튼(네모에서 화살표가 올라가는 그림)을 누릅니다.<span class="mut">버튼이 보이지 않으면 ‘…’를 먼저 누릅니다. 카카오톡 안에서 열었다면 Safari로 다시 열어 주세요.</span></li>
      <li>목록을 올려 ‘홈 화면에 추가’를 누릅니다.</li>
      <li>오른쪽 위 ‘추가’를 누르면 홈 화면에 <b>학사 달력</b>이 생깁니다.</li></ol>`],
    widget: ['위젯 놓기', '무료 앱 Scriptable을 씁니다 · iOS 17 이상', () => `<p style="padding-top:14px">iPhone 위젯은 앱스토어 앱만 만들 수 있습니다. 그래서 위젯을 대신 그려 주는 무료 앱 Scriptable에 학사 달력 코드를 넣어 씁니다.</p>
      <h2 class="sec">처음 한 번</h2><ol>
      <li>앱스토어에서 Scriptable을 설치합니다.<a class="line" href="https://apps.apple.com/kr/app/scriptable/id1405459188" target="_blank" rel="noopener">앱스토어 열기</a></li>
      <li>코드를 복사합니다.<button class="solid" type="button" data-act="copyWidget">위젯 코드 복사 (${GRADES[grade]})</button><span class="mut">다른 학년은 설정에서 학년을 바꾼 뒤 복사합니다.</span></li>
      <li>Scriptable을 열어 오른쪽 위 +를 누르고, 빈 화면에 붙여넣습니다.</li>
      <li>위쪽 제목을 눌러 이름을 <b>학사 달력</b>으로 바꾸고 Done을 누릅니다.</li></ol>
      <h2 class="sec">홈 화면에 놓기</h2><ol>
      <li>홈 화면 빈 곳을 길게 누르고 ‘편집’ → ‘위젯 추가’에서 Scriptable을 고릅니다.</li>
      <li>크기를 골라 추가한 뒤, 위젯을 길게 눌러 ‘위젯 편집’을 엽니다.</li>
      <li>Script에서 <b>학사 달력</b>을 고릅니다. 일정 위젯으로 쓰려면 Parameter에 <b>일정</b>이라고 적습니다.</li></ol>
      <h2 class="sec">크기별로 나오는 것</h2>
      <table><tr><th>작은·중간 크기</th><td>오늘 급식. 오후 2시가 지나면 다음 급식</td></tr><tr><th>Parameter에 ‘일정’</th><td>다음 일정까지 남은 날(D-day)과 이어지는 일정</td></tr><tr><th>큰 크기</th><td>급식과 일정을 함께</td></tr><tr><th>잠금 화면</th><td>다음 일정까지 남은 날. Parameter에 ‘급식’이라고 적으면 급식</td></tr></table>
      <p class="mut small" style="margin-top:12px">위젯을 새로 고치는 때는 iPhone이 정해서, 바뀐 내용이 조금 늦게 보일 수 있습니다. Scriptable은 다른 회사가 만든 앱입니다.</p>`],
    about: ['이용 안내·개인정보', '2026년 12월 14일부터', () => [
      ['일정 안내', '창의경영고등학교 학사 일정을 보여 줍니다. 학사 일정은 학교 사정에 따라 바뀔 수 있으니 중요한 일정은 학교 공지와 가정통신문을 함께 확인해 주세요.'],
      ['저장하는 것', '고른 학년과 마지막으로 받은 일정·급식 사본을 이 기기의 브라우저에만 저장합니다. 다른 곳으로 보내지 않습니다.'],
      ['수집하지 않는 것', '보기만 할 때는 로그인이 없고 이름·연락처·위치를 묻거나 모으지 않습니다. 광고와 이용 분석 도구도 넣지 않았습니다.'],
      ['접속하는 곳', '화면과 공휴일은 GitHub Pages(eunyool10.github.io), 일정은 Google Firebase(firestore.googleapis.com), 급식은 교육부 나이스 교육정보 개방 포털(open.neis.go.kr)에서 받습니다. 그 과정에서 그곳에 접속 기록(IP 주소 등)이 남을 수 있습니다.'],
      ['위젯', '위젯은 다른 회사의 앱 Scriptable에서 움직입니다. 위젯 코드는 위와 같은 곳에서 일정과 급식만 받고, 받은 사본을 그 앱 안에만 저장합니다. Scriptable의 개인정보 처리는 그 앱의 안내를 따릅니다.'],
      ['관리자', '일정은 학교가 발급한 관리자 계정으로 PC용 화면에서만 고칠 수 있습니다. 계정과 일정 데이터에 대한 안내는 PC용 화면 아래 ‘이용 안내·개인정보’에 있습니다. 잘못된 일정은 학교 관리자에게 알려 주세요.'],
    ].map(([h, p]) => `<h2 class="sec">${h}</h2><p>${p}</p>`).join('')],
  };
  function paintSub() {
    const [h, p, body] = SUBS[S.sub], key = `${S.sub}${grade}`, box = $('subBody');
    if (box.dataset.key === key) return;
    box.dataset.key = key;
    $('subTitle').textContent = h;
    $('subNote').textContent = p;
    box.innerHTML = `<div class="narrow guide">${body()}</div>`;
    box.scrollTop = 0;
    // 복사는 누른 순간에 바로 해야 해서 코드를 미리 받아 둡니다.
    if (S.sub === 'widget' && !widgetCode) fetch('iphone-widget.js', { cache: 'no-cache' }).then(r => (r.ok ? r.text() : '')).then(t => { widgetCode = t; }).catch(() => {});
  }

  /* ---------- 한꺼번에 다시 그리기 ---------- */
  function paintSync() { paintTop(); paintSettings(); }
  function paintAll() {
    document.querySelectorAll('.grade').forEach(g => { g.querySelector('span').textContent = GRADES[grade]; g.querySelector('select').value = String(grade); });
    paintSync(); paintGrid(); paintMonth(); paintDay(); paintList();
  }
  function setGrade(g) { grade = g; save('changuiCalendarGrade', g ? String(g) : ''); paintAll(); }

  const ACTS = {
    share,
    back: () => history.back(),
    months: () => {
      months.innerHTML = `<div class="months">${SEASONS.map((s, i) => `<button type="button" data-m="${i}"${i === shownMonth ? ' class="on"' : ''}>${i + 1}월</button>`).join('')}</div>`;
      months.showModal();
    },
    today: () => select(today), prevDay: () => select(add(selected, -1)), nextDay: () => select(add(selected, 1)),
    retry: () => refresh(true), mealRetry: () => { mealFailed = false; paintDay(); }, weekRetry: () => paintMeals(),
    hideHint: () => { hint = false; save(HINT, '3'); paintTop(); },
    clear: () => { query = $('query').value = ''; paintList(); $('query').focus(); },
    past: () => { showPast = !showPast; paintList(); }, recent: () => { recentOnly = !recentOnly; paintList(); },
    thisWeek: () => toWeek(homeWeek()), prevWeek: () => toWeek(add(week, -7)), nextWeek: () => toWeek(add(week, 7)),
    legend: () => { showLegend = !showLegend; $('mealBody').innerHTML = weekHTML(false); },
    reload: async () => {
      const done = await Promise.all([refresh(true), getMeals(today, true), getMeals(add(today, 7), true)]);
      toast(done.every(Boolean) ? '일정과 급식을 새로 받았습니다.' : '받지 못했습니다. 인터넷 연결을 확인해 주세요.');
      paintDay();
    },
    full: () => { location.href = './?view=full'; },
    copyWidget: () => {
      if (widgetCode) copy(widgetCode.replace(/^const GRADE = \d/m, `const GRADE = ${grade}`), '위젯 코드를 복사했습니다.');
      else toast('코드를 받는 중입니다. 잠시 뒤 다시 눌러 주세요.');
    },
  };
  app.addEventListener('click', ev => {
    const b = ev.target.closest('button');
    if (!b || b.disabled) return;
    const d = b.dataset;
    if (d.tab) {
      const here = d.tab === S.tab && !S.sub && document.querySelector('#screens > .on .scroll'); // 보던 화면을 다시 누르면 맨 위로
      if (here) here.scrollTo({ top: 0, behavior: reduced.matches ? 'auto' : 'smooth' });
      route({ tab: d.tab, sub: '', from: '' });
    } else if (d.day || d.go) select(d.day || d.go);
    else if (d.open) { route({ tab: 'cal', from: 'list' }, true); select(d.open); }
    else if (d.grade) setGrade(Number(d.grade));
    else if (d.link) {
      leave.dataset.url = d.link;
      leave.querySelector('p').textContent = `${new URL(d.link).host.replace(/^www\./, '')} · 학교가 일정에 붙인 링크입니다.`;
      leave.showModal();
    } else if (d.act && d.act.startsWith('sub:')) route({ sub: d.act.slice(4) }, true);
    else if (d.act) ACTS[d.act]();
  });
  app.addEventListener('change', ev => { if (ev.target.matches('.grade select')) setGrade(Number(ev.target.value)); });
  months.addEventListener('click', ev => { const b = ev.target.closest('button'); months.close(); if (b) select(opening(Number(b.dataset.m))); });
  leave.addEventListener('click', ev => {
    if (ev.target === leave || ev.target.closest('button')) leave.close();
    if (ev.target.closest('.go')) window.open(leave.dataset.url, '_blank', 'noopener');
  });

  // 옆으로 밀어 앞뒤로 넘기기. 화면 왼쪽 끝은 Safari의 뒤로 가기가 쓰므로 비워 둡니다.
  function swipe(el, prev, next) {
    let x = 0, y = 0, ok = false;
    el.addEventListener('touchstart', ev => { const t = ev.touches[0]; ok = ev.touches.length === 1 && t.clientX > 24; x = t.clientX; y = t.clientY; }, { passive: true });
    el.addEventListener('touchend', ev => {
      const t = ev.changedTouches[0], dx = t.clientX - x, dy = t.clientY - y;
      if (ok && Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.5) (dx > 0 ? prev : next)();
    }, { passive: true });
  }

  // 켜 둔 채 날짜가 바뀌면 오늘 표시를 옮기고, 해가 바뀌면 새 해 달력으로 다시 엽니다.
  function checkDay() {
    const now = todayKST();
    if (now === today) return;
    if (now > LAST) { location.reload(); return; }
    const wasToday = selected === today, wasHome = week === homeWeek();
    today = now;
    if (wasToday) selected = now;
    if (wasHome) week = homeWeek();
    paintAll();
    toMonth(monthOf(selected), false);
    if (S.tab === 'meal') paintMeals();
  }
  // 날짜가 붙은 링크(…/#2026-12-18)
  function fromHash() {
    const h = location.hash.slice(1);
    return /^\d{4}-\d{2}-\d{2}$/.test(h) && h >= FIRST && h <= LAST && !isNaN(at(h)) ? h : '';
  }

  function start() {
    document.body.replaceChildren(app, months, leave, toastBox); // PC용 화면은 쓰지 않으므로 빼서 이름(id)이 겹치지 않게 합니다.
    document.title = `창의경영고등학교 · ${YEAR} 학사 달력`;
    const cached = loadJSON(CACHE);
    if (cached && cached.year === YEAR && Array.isArray(cached.events)) { setEvents(cached.events); notice = cached.notice || null; receivedAt = cached.at; updatedAt = cached.updatedAt || ''; }
    selected = fromHash() || selected;
    shownMonth = monthOf(selected);
    const pager = $('pager');
    pager.addEventListener('scroll', () => {
      const m = Math.min(11, Math.max(0, Math.round(pager.scrollLeft / pager.clientWidth)));
      if (m !== shownMonth) { shownMonth = m; paintMonth(); }
      settleSoon();
    }, { passive: true });
    pager.addEventListener('touchstart', () => { touching = true; }, { passive: true });
    ['touchend', 'touchcancel'].forEach(t => pager.addEventListener(t, () => { touching = false; settleSoon(); }, { passive: true }));
    swipe($('panel'), ACTS.prevDay, ACTS.nextDay);
    swipe($('sMeal'), ACTS.prevWeek, ACTS.nextWeek);
    $('query').addEventListener('input', ev => { query = ev.target.value; paintList(); $('list').scrollTop = 0; });
    $('query').addEventListener('keydown', ev => { if (ev.key === 'Enter') ev.target.blur(); });
    route({}, false);

    const begin = () => { // 칸 높이를 재야 해서 phone.css가 온 뒤에 그립니다.
      paintAll();
      toMonth(shownMonth, false);
      let size = '';
      new ResizeObserver(() => { // 돌리거나 Safari 막대가 바뀌면 칸을 다시 맞춥니다.
        const now = `${$('cal').clientWidth}x${$('cal').clientHeight}`;
        if (size && now !== size) { paintGrid(); toMonth(monthOf(selected), false); }
        size = now;
      }).observe($('cal'));
      refresh();
      getMeals(today).then(() => getMeals(add(today, 7)));
    };
    const css = $('phoneCss');
    if (css.sheet) begin(); else css.addEventListener('load', begin, { once: true });
  }
  document.addEventListener('touchstart', () => {}, { passive: true }); // iOS에서 누르는 동안의 표시(:active)가 보이게 합니다.
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { checkDay(); refresh(); } });
  window.addEventListener('hashchange', () => { const day = fromHash(); if (day) { route({ tab: 'cal', sub: '', from: '' }); select(day); } });
  setInterval(checkDay, 30000);
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) navigator.serviceWorker.register('sw.js').catch(() => {});
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
