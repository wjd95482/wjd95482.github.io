// Site search. The index is loaded on first use and everything runs in the browser.
(function (root) {
  var SAME = [['애드몹', 'admob'], ['애드센스', 'adsense'], ['플러터', 'flutter'], ['엑스포', 'expo'], ['플레이스토어', '구글플레이', 'googleplay'], ['앱스토어', 'appstore'], ['에이아이', 'ai'], ['프롬프트', 'prompt'], ['클로드', 'claude']];
  var norm = function (s) { return s.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ''); };

  function variants(token) {
    var out = [token];
    SAME.forEach(function (group) {
      group.forEach(function (word) {
        if (token.indexOf(word) === 0) group.forEach(function (other) { if (other !== word) out.push(other + token.slice(word.length)); });
      });
    });
    return out;
  }

  /** The longest start of the word that the page contains, so "안나와요" still finds "안 나올 때". */
  function best(page, token) {
    var top = { score: 0, heading: null };
    variants(token).forEach(function (word) {
      var least = /^[\x00-\x7f]+$/.test(word) ? Math.max(3, Math.ceil(word.length * 0.7)) : Math.max(2, Math.ceil(word.length * 0.5));
      for (var n = word.length; n >= Math.min(least, word.length); n--) {
        var part = word.slice(0, n), share = Math.pow(n / word.length, 2), found = 0, heading = null;
        if (page.n.t.indexOf(part) >= 0) found = 12;
        else if (page.n.f.indexOf(part) >= 0) found = 9;
        else {
          page.n.h.some(function (h, i) { if (h.indexOf(part) < 0) return false; found = 5; heading = page.h[i]; return true; });
          if (!found) found = page.n.d.indexOf(part) >= 0 ? 4 : page.n.b.indexOf(part) >= 0 ? 1 : 0;
        }
        if (found * share > top.score) top = { score: found * share, heading: heading };
        if (found) break;
      }
    });
    return top;
  }

  function search(pages, query) {
    // A Korean letter still being typed ("광ㄱ") would match nothing.
    var tokens = query.split(/\s+/).map(function (t) { return norm(t.replace(/[ㄱ-ㅎㅏ-ㅣ]+$/, '')); }).filter(Boolean);
    if (tokens.length > 1) tokens = tokens.filter(function (t) { return t.length > 1; });
    if (!tokens.length) return [];
    var hits = pages.map(function (page) {
      page.n = page.n || { t: norm(page.t), f: page.f.split(',').map(norm).join(' '), d: norm(page.d), b: norm(page.b), h: page.h.map(function (h) { return norm(h[1]); }) };
      var parts = tokens.map(function (t) { return best(page, t); });
      var matched = parts.filter(function (p) { return p.score > 0; });
      var strongest = parts.slice().sort(function (a, b) { return b.score - a.score; })[0];
      return { page: page, heading: strongest.heading, score: matched.length * 2 >= tokens.length ? parts.reduce(function (a, p) { return a + p.score; }, 0) * matched.length / tokens.length : 0 };
    }).filter(function (h) { return h.score > 0; }).sort(function (a, b) { return b.score - a.score; });
    return hits.filter(function (h) { return h.score >= hits[0].score * 0.25; }).slice(0, 6);
  }

  if (typeof module === 'object' && module.exports) { module.exports = search; return; }
  var doc = root.document, form = doc.getElementById('search');
  if (!form) return;
  var ko = doc.documentElement.lang !== 'en';
  var input = form.querySelector('input'), box = form.querySelector('.results'), status = form.querySelector('[role=status]');
  var loading = false;

  function load() {
    if (loading) return;
    loading = true;
    var s = doc.createElement('script');
    s.src = 'search-index.js';
    s.onload = draw;
    s.onerror = function () { loading = false; };
    doc.head.appendChild(s);
  }
  function el(tag, text, className) { var e = doc.createElement(tag); e.textContent = text; if (className) e.className = className; return e; }
  function links() { return Array.prototype.slice.call(box.querySelectorAll('a')); }
  function close() { box.hidden = true; status.textContent = ''; }

  function draw() {
    var query = input.value.trim();
    if (!query || !root.SEARCH_INDEX) { close(); return; }
    var hits = search(root.SEARCH_INDEX, query);
    box.textContent = '';
    hits.forEach(function (h) {
      var a = el('a', '');
      a.href = h.page.u + (h.heading ? '#' + h.heading[0] : '');
      a.appendChild(el('b', h.page.t));
      a.appendChild(el('span', h.heading ? h.heading[1] : h.page.d));
      box.appendChild(a);
    });
    if (!hits.length) {
      box.appendChild(el('p', ko ? '찾는 내용이 없습니다. "승인", "꺼짐", "ID"처럼 짧은 낱말로 찾아보세요.' : 'Nothing found. Try one short word, such as "approval", "crash" or "ID".'));
    }
    status.textContent = ko ? '검색 결과 ' + hits.length + '개' : hits.length + (hits.length === 1 ? ' result' : ' results');
    box.hidden = false;
  }

  input.addEventListener('focus', function () { load(); draw(); });
  input.addEventListener('input', function () { load(); draw(); });
  form.addEventListener('submit', function (e) { e.preventDefault(); draw(); if (links()[0]) links()[0].click(); });
  form.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') { input.focus(); close(); return; }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    var all = [input].concat(box.hidden ? [] : links());
    var next = all[all.indexOf(doc.activeElement) + (e.key === 'ArrowDown' ? 1 : -1)];
    if (next) { e.preventDefault(); next.focus(); }
  });
  box.addEventListener('click', function (e) { if (e.target.closest('a')) close(); });
  form.addEventListener('focusout', function (e) { if (!form.contains(e.relatedTarget)) close(); });
  // Keeps the list open while the mouse is on it: Safari does not focus links.
  box.addEventListener('mousedown', function (e) { e.preventDefault(); });
  doc.addEventListener('keydown', function (e) {
    if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(doc.activeElement.tagName)) return;
    e.preventDefault();
    input.focus();
  });
})(typeof window === 'object' ? window : globalThis);
