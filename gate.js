// 기기에 맞는 화면을 고릅니다. 화면을 그리기 전에 정해야 해서 app.js보다 먼저 읽습니다.
// - 안드로이드 휴대폰·태블릿: 사이트 대신 앱 설치 화면 (예전에 홈 화면에 추가한 사이트와 1.0.0 앱에서도 같습니다)
// - iPhone·iPad: 안드로이드 앱과 같은 화면 (phone.css + phone.js). 주소에 ?view=full을 붙이면 PC용 화면
// - PC: 그대로 (app.js)
(() => {
  const VERSION = '20261214-2'; // phone.css·phone.js를 고치면 올립니다.
  const root = document.documentElement, ua = navigator.userAgent, touch = navigator.maxTouchPoints > 1;
  const $ = id => document.getElementById(id);

  if (/iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && touch)) {
    document.querySelector('meta[name="viewport"]').content = 'width=device-width, initial-scale=1, viewport-fit=cover';
    if (new URLSearchParams(location.search).get('view') === 'full' || !('HTMLDialogElement' in window)) {
      root.dataset.phone = 'full';
      addEventListener('DOMContentLoaded', () => { $('phoneView').hidden = !('HTMLDialogElement' in window); });
      return;
    }
    root.dataset.gate = 'ios'; // app.js는 시작하지 않습니다.
    document.querySelector('link[rel="stylesheet"]').disabled = true;
    // phone.css가 올 때까지는 바탕색만 보입니다.
    document.head.insertAdjacentHTML('beforeend', `<style>html{background:#fffef9}@media(prefers-color-scheme:dark){html{background:#1b211d}}body>*{display:none}</style><link id="phoneCss" rel="stylesheet" href="phone.css?v=${VERSION}">`);
    const script = document.createElement('script');
    script.src = `phone.js?v=${VERSION}`;
    script.async = false;
    document.head.append(script);
    return;
  }

  // 크롬의 '데스크톱 사이트'를 켜면 이름에서 Android가 빠지므로 손가락으로 쓰는 리눅스 기기도 안드로이드로 봅니다.
  if (!/Android/i.test(ua) && !(/^Linux/.test(navigator.platform || '') && touch && !/CrOS/.test(ua) && matchMedia('(pointer: coarse)').matches)) return;
  root.dataset.gate = 'android';
  addEventListener('beforeinstallprompt', ev => ev.preventDefault());
  document.querySelector('link[rel=manifest]').remove(); // 브라우저가 사이트 설치를 권하지 않게 합니다.
  addEventListener('DOMContentLoaded', () => {
    $('gateHead').dataset.month = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Seoul', month: 'numeric' }).format(new Date());
    document.querySelector('meta[name="theme-color"]').content = getComputedStyle($('gateHead')).backgroundColor;
    // 날짜가 붙은 링크(…/#2026-12-18)로 왔으면 앱에서도 그 날짜를 엽니다. 앱이 없으면 앱을 받습니다.
    const day = /^#\d{4}-\d{2}-\d{2}$/.test(location.hash) ? location.hash : '';
    $('gateOpen').href = `intent://${location.host}/changui-academic-calendar/${day}#Intent;scheme=https;package=io.github.eunyool10.changuicalendar;S.browser_fallback_url=${encodeURIComponent($('gateApk').href)};end`;
    const terms = $('termsDialog');
    $('gateTerms').addEventListener('click', () => terms.showModal());
    terms.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => terms.close()));
  });
})();
