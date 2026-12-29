// eCPM: revenue per 1,000 impressions. Money in won on Korean pages, in dollars on English pages.
(function (root) {
  function calc(v) {
    var rows = v.formats.map(function (f) {
      var perUser = f.views * 30 / 1000;
      return { name: f.name, low: perUser * f.low, high: perUser * f.high };
    });
    var sum = function (k) { return rows.reduce(function (a, r) { return a + r[k]; }, 0); };
    var low = sum('low'), high = sum('high');
    var need = function (perUser) { return perUser > 0 ? Math.ceil(v.goal / perUser) : null; };
    var months = function (perUser) { return perUser * v.users > 0 ? Math.ceil(100 * v.rate / (perUser * v.users)) : null; };
    return {
      low: low * v.users, high: high * v.users,
      usersBest: need(high), usersWorst: need(low),
      payoutBest: months(high), payoutWorst: months(low),
      rows: rows.map(function (r) { return { name: r.name, low: r.low * v.users, high: r.high * v.users }; })
    };
  }
  if (typeof module === 'object' && module.exports) { module.exports = calc; return; }
  root.calc = calc;
  if (!root.document) return;

  var $ = function (id) { return document.getElementById(id); };
  var num = function (id) { var n = Number($(id).value); return isFinite(n) && n > 0 ? n : 0; };
  var ko = document.documentElement.lang !== 'en';
  var T = ko
    ? { few: '계산할 값이 부족합니다', long: '10년 넘게', upTo: '개월 ~ 10년 이상', months: '개월' }
    : { few: 'Not enough numbers to calculate', long: 'More than 10 years', upTo: ' months to 10+ years', months: ' months' };
  var money = function (n) {
    if (!ko) return '$' + n.toLocaleString('en-US', { maximumFractionDigits: n >= 100 ? 0 : 2 });
    if (n >= 1e8) return (n / 1e8).toLocaleString('ko-KR', { maximumFractionDigits: 1 }) + '억 원';
    if (n >= 1e4) return (n / 1e4).toLocaleString('ko-KR', { maximumFractionDigits: n >= 1e6 ? 0 : 1 }) + '만 원';
    return Math.round(n).toLocaleString('ko-KR') + '원';
  };
  var range = function (a, b, f) { return a === b ? f(a) : f(a) + ' ~ ' + f(b); };
  var people = function (n) { return ko ? n.toLocaleString('ko-KR') + '명' : n.toLocaleString('en-US'); };
  function draw() {
    var formats = ['banner', 'inter', 'reward'].map(function (id) {
      return { name: id, views: num(id + '-views'), low: num(id + '-low'), high: num(id + '-high') };
    });
    var bad = formats.some(function (f) { return f.low > f.high; });
    $('error').hidden = !bad;
    if (bad) return;
    var r = calc({ users: num('users'), goal: num('goal'), rate: $('rate') ? num('rate') : 1, formats: formats });
    $('result').textContent = range(r.low, r.high, money);
    $('need').textContent = r.usersBest && r.usersWorst ? range(r.usersBest, r.usersWorst, people) : T.few;
    $('payout').textContent = r.payoutBest && r.payoutWorst ? (r.payoutWorst > 120 ? (r.payoutBest > 120 ? T.long : r.payoutBest + T.upTo) : range(r.payoutBest, r.payoutWorst, function (n) { return !ko && n === 1 ? '1 month' : n + T.months; })) : T.few;
    var max = Math.max.apply(null, r.rows.map(function (x) { return x.high; })) || 1;
    r.rows.forEach(function (x) {
      $(x.name + '-bar').style.width = (x.high / max * 100) + '%';
      $(x.name + '-sum').textContent = range(x.low, x.high, money);
    });
  }
  $('calc').addEventListener('input', draw);
  $('calc').addEventListener('submit', function (e) { e.preventDefault(); });
  draw();
})(typeof window === 'object' ? window : globalThis);
