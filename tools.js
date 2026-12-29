// Tools other than the revenue calculator. Everything runs in the browser and nothing is sent.
(function (root) {
  var SAMPLE = '3940256099942544';

  /** Finds AdMob and AdSense IDs in any pasted text. */
  function findIds(text) {
    var seen = {};
    var ids = (text.match(/ca-(?:app-)?pub-[\w~\/-]*/g) || []).filter(function (id) { return seen[id] ? false : (seen[id] = true); }).map(function (id) {
      var m = /^ca-app-pub-(\d{16})([~\/])\d{6,}$/.exec(id);
      if (m) return { id: id, type: m[2] === '~' ? 'app' : 'unit', publisher: m[1], sample: m[1] === SAMPLE };
      m = /^ca-pub-(\d{16})$/.exec(id);
      if (m) return { id: id, type: 'client', publisher: m[1], sample: m[1] === SAMPLE };
      return { id: id, type: 'bad', publisher: null, sample: false };
    });
    var publishers = ids.filter(function (i) { return i.publisher && !i.sample; }).map(function (i) { return i.publisher; }).filter(function (p, n, all) { return all.indexOf(p) === n; });
    return { ids: ids, publishers: publishers, line: publishers.length === 1 ? 'google.com, pub-' + publishers[0] + ', DIRECT, f08c47fec0942fa0' : null };
  }

  /** Does ad revenue cover the AI bill? Prices are per million tokens, eCPM per 1,000 views, all in one currency. */
  function aiCost(v) {
    var use = (v.tokensIn * v.priceIn + v.tokensOut * v.priceOut) / 1e6;
    var bill = v.users * 30 * (v.free + v.ads * v.perAd) * use;
    var income = function (ecpm) { return v.users * 30 * v.ads * ecpm / 1000; };
    var covers = function (ecpm) { return use > 0 ? ecpm / 1000 / use : null; };
    return {
      use: use, bill: bill, incomeLow: income(v.low), incomeHigh: income(v.high),
      netLow: income(v.low) - bill, netHigh: income(v.high) - bill,
      coversLow: covers(v.low), coversHigh: covers(v.high)
    };
  }

  /** Limits from Play Console Help and App Store Connect Help. Apple counts keywords in bytes. */
  function storeText(v) {
    var length = function (s) { return Array.from(s.trim()).length; };
    var bytes = function (s) { return new TextEncoder().encode(s.trim()).length; };
    var name = v.name.trim();
    var counts = [
      { id: 'name', used: length(name), max: 30 }, { id: 'short', used: length(v.short), max: 80 }, { id: 'subtitle', used: length(v.subtitle), max: 30 },
      { id: 'keywords', used: bytes(v.keywords), max: 100, bytes: true }, { id: 'full', used: length(v.full), max: 4000 }
    ];
    var issues = [];
    var words = v.keywords.split(',').map(function (w) { return w.trim().toLowerCase(); }).filter(Boolean);
    if (/(?![©®™])\p{Extended_Pictographic}/u.test(name)) issues.push('emoji');
    if (/([^\p{L}\p{N}\s])\1|[★☆♥♡◆◇●■▶]/u.test(name)) issues.push('symbols');
    if (/\b[A-Z]{5,}\b/.test(name)) issues.push('caps');
    if (/\d\s?위(?![가-힣])|최고|인기|베스트|올해의|#\s?1\b|\b(best|top|popular|no\.\s?1)\b/i.test(name)) issues.push('rank');
    if (/무료|공짜|할인|세일|이벤트|\d\s?%|\b(free|sale|discount)\b/i.test(name)) issues.push('price');
    if (/,\s/.test(v.keywords.trim())) issues.push('keyword-spaces');
    if (words.some(function (w, i) { return words.indexOf(w) !== i; })) issues.push('keyword-twice');
    if (name && words.some(function (w) { return w.length > 1 && name.toLowerCase().indexOf(w) >= 0; })) issues.push('keyword-in-name');
    return { counts: counts, issues: issues };
  }

  if (typeof module === 'object' && module.exports) { module.exports = { findIds: findIds, aiCost: aiCost, storeText: storeText }; return; }
  var doc = root.document;
  var ko = doc.documentElement.lang !== 'en';
  var $ = function (id) { return doc.getElementById(id); };
  var num = function (id) { var n = Number($(id).value); return isFinite(n) && n > 0 ? n : 0; };

  doc.querySelectorAll('[data-copy]').forEach(function (button) {
    var label = button.textContent;
    button.addEventListener('click', function () {
      var from = $(button.getAttribute('data-copy'));
      var done = function (ok) {
        button.textContent = ok ? (ko ? '복사했습니다' : 'Copied') : (ko ? '직접 선택해 복사하세요' : 'Select the text and copy it');
        setTimeout(function () { button.textContent = label; }, 2000);
      };
      if (navigator.clipboard) navigator.clipboard.writeText(from.textContent).then(function () { done(true); }, function () { done(false); });
      else done(false);
    });
  });

  function idCheck() {
    var KIND = ko
      ? { app: 'AdMob 앱 ID', unit: 'AdMob 광고 단위 ID', client: 'AdSense 게시자 ID', bad: '형식이 틀림' }
      : { app: 'AdMob app ID', unit: 'AdMob ad unit ID', client: 'AdSense publisher ID', bad: 'Wrong format' };
    var NOTE = ko
      ? { app: '앱 설정(app.json, AndroidManifest.xml, Info.plist)에 넣습니다.', unit: '광고를 보여 주는 코드에 넣습니다.', client: '웹사이트의 <head>에 넣습니다.', bad: '숫자가 빠졌거나 더 들어갔습니다. 다시 복사하세요.', sample: '구글의 시험용 ID입니다. 수익이 생기지 않으니 출시 전에 바꾸세요.' }
      : { app: 'Goes in the app settings (app.json, AndroidManifest.xml or Info.plist).', unit: 'Goes in the code that shows the ad.', client: 'Goes in the <head> of your website.', bad: 'Digits are missing or extra. Copy it again.', sample: 'This is a Google test ID. It earns nothing, so replace it before release.' };
    var draw = function () {
      var r = findIds($('ids').value);
      var list = $('id-list');
      list.textContent = '';
      r.ids.forEach(function (i) {
        var li = doc.createElement('li');
        [['code', i.id], ['strong', KIND[i.type]], ['span', NOTE[i.sample ? 'sample' : i.type]]].forEach(function (p) { var e = doc.createElement(p[0]); e.textContent = p[1]; li.appendChild(e); });
        if (i.type === 'bad' || i.sample) li.className = 'bad';
        list.appendChild(li);
      });
      var empty = $('ids').value.trim() !== '';
      $('id-message').textContent = !r.ids.length ? (empty ? (ko ? 'ID를 찾지 못했습니다. ca- 로 시작하는 값을 붙여 넣으세요.' : 'No IDs found. Paste a value that starts with ca-.') : (ko ? '왼쪽에 붙여 넣으면 결과가 나옵니다.' : 'Paste something to see the result.'))
        : r.publishers.length > 1 ? (ko ? '서로 다른 계정의 ID가 섞여 있습니다. 모두 내 계정의 ID인지 확인하세요.' : 'These IDs come from different accounts. Make sure they are all yours.') : '';
      $('line-box').hidden = !r.line;
      $('line').textContent = r.line || '';
    };
    $('ids').addEventListener('input', draw);
    draw();
  }

  function costTool() {
    var money = function (n) {
      var a = Math.abs(n), digits = ko ? (a < 100 ? 2 : 0) : (a < 1 ? 4 : a < 100 ? 2 : 0);
      var s = a.toLocaleString(ko ? 'ko-KR' : 'en-US', { minimumFractionDigits: !ko && digits === 2 && a % 1 ? 2 : 0, maximumFractionDigits: digits });
      return (n < 0 ? '-' : '') + (ko ? s + '원' : '$' + s);
    };
    var range = function (a, b, f) { return f(a) === f(b) ? f(a) : f(a) + ' ~ ' + f(b); };
    var uses = function (n) { return n.toLocaleString(ko ? 'ko-KR' : 'en-US', { maximumFractionDigits: 1 }) + (ko ? '번' : ''); };
    var draw = function () {
      var rate = $('rate') ? num('rate') : 1;
      var v = { users: num('users'), free: num('free'), ads: num('watch') / 100, perAd: num('per-ad'), tokensIn: num('tokens-in'), tokensOut: num('tokens-out'), priceIn: num('price-in') * rate, priceOut: num('price-out') * rate, low: num('low'), high: num('high') };
      $('error').hidden = v.low <= v.high;
      if (v.low > v.high) { $('prices').open = true; return; }
      var r = aiCost(v);
      var short = r.netHigh < 0;
      $('net-label').textContent = ko ? (short ? '한 달에 모자라는 돈 (예상)' : '한 달에 남는 돈 (예상)') : (short ? 'Short each month (estimate)' : 'Left over each month (estimate)');
      $('net').textContent = short ? range(-r.netHigh, -r.netLow, money) : range(r.netLow, r.netHigh, money);
      $('use').textContent = money(r.use);
      $('bill').textContent = money(r.bill);
      $('income').textContent = range(r.incomeLow, r.incomeHigh, money);
      $('covers').textContent = r.coversLow === null ? '-' : range(r.coversLow, r.coversHigh, uses);
      $('verdict').textContent = r.bill === 0 ? (ko ? 'AI 요금이 0원으로 계산됩니다. "AI 요금 바꾸기"를 확인하세요.' : 'The AI cost comes out as zero. Enter tokens and prices.')
        : r.netLow >= 0 ? (ko ? '광고 금액이 최소일 때도 AI 요금보다 많이 법니다.' : 'Ads cover the AI bill even at the minimum.')
        : r.netHigh >= 0 ? (ko ? '광고 금액에 따라 남을 수도, 모자랄 수도 있습니다.' : 'It depends on what ads pay.') + (v.free ? (ko ? ' 무료 횟수를 줄이는 것부터 해 보세요.' : ' Try fewer free uses first.') : (ko ? ' 답변 길이나 모델을 바꿔 AI 비용을 줄여 보세요.' : ' Try shorter answers or a cheaper model.'))
        : r.coversHigh < v.perAd ? (ko ? '광고 한 번으로 주는 횟수가 너무 많습니다. 사용자가 늘수록 손해가 커집니다.' : 'Each ad gives away more than it earns. More users means a bigger loss.')
        : (ko ? '무료 사용이 광고 수익보다 많은 비용을 씁니다. 사용자가 늘수록 손해가 커집니다.' : 'Free uses cost more than the ads earn. More users means a bigger loss.');
    };
    $('cost').addEventListener('input', draw);
    $('cost').addEventListener('submit', function (e) { e.preventDefault(); });
    draw();
  }

  function promptTool() {
    var P = ko ? {
      platform: { unknown: '먼저 이 프로젝트가 Expo 앱인지, Flutter 앱인지, 웹사이트인지 확인하고 알려줘.', expo: '이 프로젝트는 Expo 앱이야.', flutter: '이 프로젝트는 Flutter 앱이야.', web: '이 프로젝트는 웹사이트야.' },
      kind: { game: '한 판이 끝나는 게임이야.', ai: '사용 횟수에 제한이 있는 AI 도구야.', note: '메모나 기록을 남기는 앱이야.', read: '글을 읽는 서비스야.' },
      place: { game: '판이 끝난 뒤의 전면 광고와, 실패했을 때 "광고 보고 이어하기" 버튼을 검토해줘.', ai: '무료 횟수를 다 썼을 때 "광고 보고 한 번 더 쓰기" 버튼을 검토해줘. 결과를 기다리는 중에는 광고를 갑자기 띄우지 마.', note: '목록 화면 아래의 배너를 검토해줘. 입력 화면에는 넣지 마.', read: '목록이나 본문 끝의 배너를 검토해줘.' },
      webPlace: '첫 번째 내용이 끝난 뒤와 긴 페이지의 아래쪽에 광고 자리를 검토해줘. 버튼과 메뉴 옆에는 넣지 마.',
      stage: {
        start: ['npx addmememark 를 사용해서 광고를 붙여줘. 내 ID는 아직 없으니 시험용 광고로 해줘.', '{place}', '광고는 한두 곳에서 시작하고, 어디에 왜 넣었는지 쉬운 말로 설명해줘.', '끝나면 npx addmememark doctor 로 점검하고 오류를 모두 고쳐줘.'],
        ids: ['시험용 광고는 이미 나와. 이제 내 진짜 ID로 바꿔줘. ID는 아래에 붙여 넣을게.', '바꾸기 전에 앱 ID(~)와 광고 단위 ID(/)를 바꿔 넣지 않았는지, 모두 같은 계정의 ID인지 확인해줘.', '개발 중에는 계속 시험용 광고가 나오게 유지해줘.', '끝나면 npx addmememark doctor 로 점검하고, 내가 직접 해야 할 일만 순서대로 알려줘.', '', '내 ID: (여기에 붙여 넣기)'],
        broken: ['광고가 안 나와. 코드를 바꾸기 전에 원인부터 찾아줘.', 'npx addmememark doctor 를 실행하고, 앱을 켰을 때의 광고 요청 기록(로그)을 확인해줘.', '계정 승인을 기다리면 되는 문제인지, 코드를 고쳐야 하는 문제인지 구분해서 쉬운 말로 설명해줘.', '확실한 원인을 찾았을 때만 고쳐줘.'],
        release: ['스토어에 올리기 전에 마지막 점검을 해줘.', 'npx addmememark doctor 를 실행해서 error는 모두 고치고, warn은 코드를 확인한 뒤 판단해줘.', 'npx addmememark status 로 내가 할 일도 알려줘.', '출시용으로 빌드해서 실제로 켜지는지 확인하는 방법을 알려줘.', '비밀 키나 비밀번호가 코드에 들어 있지 않은지도 확인해줘. 찾으면 값은 화면에 그대로 보여주지 말고 위치만 알려줘.']
      }
    } : {
      platform: { unknown: 'First find out whether this project is an Expo app, a Flutter app or a website, and tell me.', expo: 'This project is an Expo app.', flutter: 'This project is a Flutter app.', web: 'This project is a website.' },
      kind: { game: 'It is a game with levels or rounds.', ai: 'It is an AI tool with a usage limit.', note: 'It is an app for notes or tracking.', read: 'It is something people read.' },
      place: { game: 'Consider an interstitial after a round ends, and a "Watch an ad to continue" button when the player loses.', ai: 'Consider a "Watch an ad for one more use" button when free uses run out. Do not show a surprise ad while someone waits for a result.', note: 'Consider a banner below the list screen. Keep ads off input screens.', read: 'Consider a banner in the list or at the end of the text.' },
      webPlace: 'Consider ad positions after the first section and further down on long pages. Keep them away from buttons and menus.',
      stage: {
        start: ['Use npx addmememark to add ads. I do not have my own IDs yet, so use test ads.', '{place}', 'Start with one or two places, and explain in plain words where you put them and why.', 'When you are done, run npx addmememark doctor and fix every error.'],
        ids: ['Test ads already work. Now switch to my real IDs, which I paste below.', 'First check that app IDs (~) and ad unit IDs (/) are not swapped, and that they all belong to the same account.', 'Keep showing test ads during development.', 'When you are done, run npx addmememark doctor and list only the steps I have to do myself, in order.', '', 'My IDs: (paste here)'],
        broken: ['Ads are not showing. Find the cause before you change any code.', 'Run npx addmememark doctor and look at the ad request log from when the app starts.', 'Tell me in plain words whether I only need to wait for account approval or the code needs a fix.', 'Change the code only when you are sure of the cause.'],
        release: ['Do a final check before I publish.', 'Run npx addmememark doctor. Fix every error, and look at the code before you decide on each warn.', 'Run npx addmememark status and tell me what I have to do.', 'Show me how to make a release build and check that it really opens.', 'Also check that no secret keys or passwords are in the code. If you find any, tell me where they are without printing the values.']
      }
    };
    var draw = function () {
      var platform = $('platform').value, kind = $('kind').value, stage = $('stage').value;
      var place = platform === 'web' ? P.webPlace : P.place[kind];
      $('prompt').textContent = [P.platform[platform] + ' ' + P.kind[kind]].concat(P.stage[stage]).join('\n').replace('{place}', place);
    };
    $('maker').addEventListener('input', draw);
    $('maker').addEventListener('submit', function (e) { e.preventDefault(); });
    draw();
  }

  function checklist() {
    var KEY = 'launch-checklist';
    var saved = {};
    try { saved = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { /* storage is blocked or damaged */ }
    var boxes = Array.prototype.slice.call(doc.querySelectorAll('#list input'));
    var filters = Array.prototype.slice.call(doc.querySelectorAll('#about-app input'));
    boxes.concat(filters).forEach(function (b) { if (typeof saved[b.id] === 'boolean') b.checked = saved[b.id]; });
    var draw = function () {
      var on = {};
      filters.forEach(function (f) { on[f.id.slice(4)] = f.checked; });
      var shown = boxes.filter(function (b) {
        var need = b.closest('li').getAttribute('data-if');
        var show = !need || on[need];
        b.closest('li').hidden = !show;
        return show;
      });
      var done = shown.filter(function (b) { return b.checked; }).length;
      $('progress').textContent = ko ? shown.length + '개 중 ' + done + '개 완료' : done + ' of ' + shown.length + ' done';
      $('progress-bar').style.width = (shown.length ? done / shown.length * 100 : 0) + '%';
    };
    $('checklist').addEventListener('change', function () {
      var now = {};
      boxes.concat(filters).forEach(function (b) { now[b.id] = b.checked; });
      try { localStorage.setItem(KEY, JSON.stringify(now)); } catch (e) { /* works without saving */ }
      draw();
    });
    $('checklist').addEventListener('submit', function (e) { e.preventDefault(); });
    draw();
  }

  function storeTool() {
    var FIELD = ko ? { name: '앱 이름', short: '간단한 설명', subtitle: '부제', keywords: '키워드', full: '자세한 설명' } : { name: 'App name', short: 'Short description', subtitle: 'Subtitle', keywords: 'Keywords', full: 'Full description' };
    var ISSUE = ko ? {
      emoji: ['앱 이름에 이모티콘이 있습니다', 'Google Play에서 허용하지 않습니다.'], symbols: ['앱 이름에 꾸미는 특수문자가 있습니다', '반복하거나 의미 없는 기호는 빼세요.'],
      caps: ['앱 이름에 모두 대문자인 단어가 있습니다', '브랜드 이름이 아니라면 첫 글자만 대문자로 쓰세요.'], rank: ['순위나 인기를 나타내는 말일 수 있습니다', '앱 이름에서는 빼는 것이 안전합니다.'],
      price: ['가격이나 행사를 알리는 말일 수 있습니다', '앱 이름에서는 빼는 것이 안전합니다.'], 'keyword-spaces': ['키워드의 쉼표 뒤에 빈칸이 있습니다', '빈칸도 1바이트입니다. 지우면 키워드를 더 넣을 수 있습니다.'],
      'keyword-twice': ['같은 키워드가 두 번 있습니다', '하나만 남기세요.'], 'keyword-in-name': ['앱 이름에 있는 말이 키워드에도 있습니다', '앱 이름은 이미 검색됩니다. 다른 말을 넣으세요.']
    } : {
      emoji: ['The app name has an emoji', 'Google Play does not allow them.'], symbols: ['The app name has decorative symbols', 'Remove symbols that are repeated or have no meaning.'],
      caps: ['The app name has a word in all capitals', 'Unless it is your brand name, capitalize only the first letter.'], rank: ['This may claim a rank or popularity', 'It is safer to leave it out of the app name.'],
      price: ['This may mention a price or promotion', 'It is safer to leave it out of the app name.'], 'keyword-spaces': ['There are spaces after commas in the keywords', 'Each one takes a byte. Remove them to fit more keywords.'],
      'keyword-twice': ['A keyword appears twice', 'Keep only one.'], 'keyword-in-name': ['A keyword is already in the app name', 'The name is searched anyway. Use a different word.']
    };
    var draw = function () {
      var v = {};
      Object.keys(FIELD).forEach(function (k) { v[k] = $('s-' + k).value; });
      var r = storeText(v), over = false, any = false;
      $('s-counts').textContent = '';
      r.counts.forEach(function (c) {
        var row = doc.createElement('div'), a = doc.createElement('span'), b = doc.createElement('span'), bar = doc.createElement('div'), fill = doc.createElement('i');
        var bad = c.used > c.max;
        over = over || bad; any = any || c.used > 0;
        row.className = 'row' + (bad ? ' over' : ''); bar.className = 'bar';
        a.textContent = FIELD[c.id];
        b.textContent = c.used + ' / ' + c.max + (c.bytes ? (ko ? '바이트' : ' bytes') : (ko ? '자' : '')) + (bad ? (ko ? ', ' + (c.used - c.max) + ' 넘음' : ', ' + (c.used - c.max) + ' over') : '');
        fill.style.width = Math.min(100, c.used / c.max * 100) + '%';
        row.appendChild(a); row.appendChild(b); bar.appendChild(fill);
        $('s-counts').appendChild(row); $('s-counts').appendChild(bar);
      });
      $('s-issues').textContent = '';
      r.issues.forEach(function (id) {
        var li = doc.createElement('li');
        ['strong', 'span'].forEach(function (tag, i) { var e = doc.createElement(tag); e.textContent = ISSUE[id][i]; li.appendChild(e); });
        $('s-issues').appendChild(li);
      });
      $('s-ok').textContent = !any ? (ko ? '문구를 넣으면 바로 확인합니다.' : 'Enter some text to check it.') : over || r.issues.length ? '' : (ko ? '글자 수와 표현에서 걸리는 것을 찾지 못했습니다.' : 'No length or wording problems found.');
    };
    $('store').addEventListener('input', draw);
    $('store').addEventListener('submit', function (e) { e.preventDefault(); });
    draw();
  }

  if ($('store')) storeTool();
  if ($('ids')) idCheck();
  if ($('cost')) costTool();
  if ($('maker')) promptTool();
  if ($('checklist')) checklist();
})(typeof window === 'object' ? window : globalThis);
