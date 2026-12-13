// 안드로이드 휴대폰·태블릿에서는 사이트 대신 앱 설치 화면만 보여 줍니다. 화면을 그리기 전에 정해야 해서 app.js보다 먼저 읽습니다.
// 예전에 홈 화면에 추가한 사이트와 사이트를 열던 1.0.0 앱에서도 새 앱을 안내합니다. iPhone·iPad와 PC는 그대로 사이트를 씁니다.
(() => {
  const ua = navigator.userAgent, touch = navigator.maxTouchPoints > 1;
  const ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && touch);
  // 크롬의 '데스크톱 사이트'를 켜면 이름에서 Android가 빠지므로 손가락으로 쓰는 리눅스 기기도 안드로이드로 봅니다.
  const android = !ios && (/Android/i.test(ua) || (/^Linux/.test(navigator.platform || '') && touch && !/CrOS/.test(ua) && matchMedia('(pointer: coarse)').matches));
  if (!android) return;
  document.documentElement.dataset.gate = 'android';
  addEventListener('beforeinstallprompt', ev => ev.preventDefault());
  document.querySelector('link[rel=manifest]').remove(); // 브라우저가 사이트 설치를 권하지 않게 합니다.
  addEventListener('DOMContentLoaded', () => {
    const $ = id => document.getElementById(id);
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
