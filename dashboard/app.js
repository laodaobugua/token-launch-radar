// Token Launch Radar — the dashboard. Static and offline: it renders window.RADAR, the dataset
// main.ts writes beside it, and nothing else. Views: the ranked board (sortable, filterable),
// one detail page per protocol, and the live-token set the model reads its multiples from.
(function () {
  'use strict';
  var R = window.RADAR;
  var top = document.getElementById('top');
  var method = document.getElementById('method');
  var controls = document.getElementById('controls');
  var view = document.getElementById('view');
  var foot = document.getElementById('foot');
  if (!R || !R.rows) { view.innerHTML = '<div class="empty">No data: run the entry program first.</div>'; return; }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function money(n) {
    if (n == null) return '—';
    var a = Math.abs(n);
    if (a >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (a >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (a >= 1e3) return '$' + (n / 1e3).toFixed(0) + 'K';
    return '$' + Math.round(n);
  }
  function pct(n) {
    if (n == null) return '<span class="flat">n/a</span>';
    var cls = n > 0.05 ? 'up' : n < -0.05 ? 'down' : 'flat';
    return '<span class="' + cls + '">' + (n > 0 ? '+' : '') + n.toFixed(1) + '%</span>';
  }
  function age(days) {
    if (days == null) return 'unknown';
    if (days >= 365) return Math.floor(days / 365) + 'y ' + (days % 365) + 'd';
    return days + 'd';
  }
  function shortAge(days) {
    if (days == null) return '—';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return days + 'd';
  }
  function mult(n) { return n.toFixed(2) + '×'; }

  /* ---------- header and method: rendered once ---------- */
  top.innerHTML =
    '<div class="brand"><h1>Token Launch Radar<span class="dot">.</span></h1>' +
    '<div class="sub">Pre-token protocols ranked by implied launch value. Snapshot: DefiLlama, ' + esc(R.as_of) + ' (sealed; the same bytes the model read).</div></div>' +
    '<div class="stats">' +
    '<span class="chip"><b>' + R.board_size + '</b> ranked</span>' +
    '<span class="chip hot"><b>' + R.watchlist_size + '</b> watchlist</span>' +
    '<span class="chip"><b>' + R.early_size + '</b> early finds</span>' +
    '<span class="chip"><b>' + R.live_size + '</b> live, set aside</span>' +
    '<span class="chip">model <b>' + esc(R.model_version) + '</b></span></div>';

  var catRows = R.categories.slice(0, 8).map(function (c) {
    return '<tr><td>' + esc(c.category) + '</td><td>' + c.peers + '</td><td>' + c.q1.toFixed(2) + '×</td><td><b>' + c.median.toFixed(2) + '×</b></td><td>' + c.q3.toFixed(2) + '×</td></tr>';
  }).join('');
  method.innerHTML =
    '<div class="how"><h2>How a value is derived</h2>' +
    '<p>Every protocol here records <b>no token yet</b>. Its implied value is what comparable launches trade at: the <b>median market-cap / TVL multiple of the tokenised protocols in its own category</b>, read from this snapshot — ' + R.global_peers + ' priced peers in all, global median <b>' + R.global_median.toFixed(2) + '×</b>. The board range swaps the median for the peers\u2019 quartiles.</p>' +
    '<span class="formula">implied = TVL × peer multiple × (1 + 7d growth × 0.5) × maturity (0.60–1.00 by age)</span>' +
    '<p>Growth is clamped to −60%…+120%; a protocol earns the full maturity factor at three years tokenless. Categories with under ' + R.model.min_peers + ' priced peers fall back to the global median and are badged Thin. Protocols whose token already trades are never ranked: they sit in the Live view at market value, and serve as the peer evidence.</p></div>' +
    '<div><table><caption>Peer multiples by category</caption><thead><tr><th>Category</th><th>Peers</th><th>Q1</th><th>Median</th><th>Q3</th></tr></thead><tbody>' + catRows + '</tbody></table></div>';

  foot.innerHTML =
    '<span>Implied value is this radar\u2019s own claim, derived only from the sealed snapshot\u2019s figures — not a price prediction.</span>' +
    '<span>Farm plans are generated per protocol from its category, chains, size, age and 7-day trend.</span>' +
    '<span>Source: ' + esc(R.source) + '</span>';

  /* ---------- state: the hash carries the view, so every view can be linked and shot ---------- */
  function parseHash() {
    var h = location.hash.replace(/^#\/?/, '');
    var parts = h.split('?');
    var path = parts[0] || 'board';
    var params = {};
    (parts[1] || '').split('&').forEach(function (kv) {
      if (!kv) return;
      var i = kv.indexOf('=');
      params[decodeURIComponent(kv.slice(0, i))] = decodeURIComponent(kv.slice(i + 1));
    });
    return { path: path, params: params };
  }
  function boardHash(p) {
    var qs = Object.keys(p).filter(function (k) { return p[k] !== '' && p[k] != null; })
      .map(function (k) { return encodeURIComponent(k) + '=' + encodeURIComponent(p[k]); }).join('&');
    return '#/board' + (qs ? '?' + qs : '');
  }

  var categories = [];
  var chains = [];
  R.rows.forEach(function (r) {
    if (r.category && categories.indexOf(r.category) < 0) categories.push(r.category);
    r.chains.forEach(function (c) { if (chains.indexOf(c) < 0) chains.push(c); });
  });
  categories.sort();
  chains.sort();

  function renderControls(state) {
    if (state.path !== 'board') {
      controls.innerHTML = '<div class="seg">' +
        '<button data-nav="board">Ranked board</button>' +
        '<button data-nav="live" class="' + (state.path === 'live' ? 'on' : '') + '">Live tokens</button></div>';
      wireNav();
      return;
    }
    var p = state.params;
    var catOpts = '<option value="">All categories</option>' + categories.map(function (c) {
      return '<option' + (p.cat === c ? ' selected' : '') + '>' + esc(c) + '</option>';
    }).join('');
    var chainOpts = '<option value="">All chains</option>' + chains.map(function (c) {
      return '<option' + (p.chain === c ? ' selected' : '') + '>' + esc(c) + '</option>';
    }).join('');
    var sortOpts = [['implied', 'Implied value'], ['tvl', 'TVL'], ['growth', '7d growth'], ['age', 'Age'], ['multiple', 'Peer multiple']]
      .map(function (o) { return '<option value="' + o[0] + '"' + ((p.sort || 'implied') === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('');
    controls.innerHTML =
      '<div class="seg"><button data-nav="board" class="on">Ranked board</button><button data-nav="live">Live tokens</button></div>' +
      '<input type="search" id="f-q" placeholder="Search name or slug" value="' + esc(p.q || '') + '">' +
      '<label>Category <select id="f-cat">' + catOpts + '</select></label>' +
      '<label>Chain <select id="f-chain">' + chainOpts + '</select></label>' +
      '<label>Set <select id="f-set">' +
      '<option value=""' + (!p.set ? ' selected' : '') + '>Whole board</option>' +
      '<option value="watchlist"' + (p.set === 'watchlist' ? ' selected' : '') + '>Watchlist only</option>' +
      '<option value="early"' + (p.set === 'early' ? ' selected' : '') + '>Early finds only</option></select></label>' +
      '<label>Sort <select id="f-sort">' + sortOpts + '</select></label>' +
      '<span class="count" id="f-count"></span>';
    wireNav();
    function push() {
      var next = {
        q: document.getElementById('f-q').value.trim(),
        cat: document.getElementById('f-cat').value,
        chain: document.getElementById('f-chain').value,
        set: document.getElementById('f-set').value,
        sort: document.getElementById('f-sort').value === 'implied' ? '' : document.getElementById('f-sort').value
      };
      var target = boardHash(next);
      if (target === location.hash) render();
      else location.hash = target;
    }
    ['f-cat', 'f-chain', 'f-set', 'f-sort'].forEach(function (id) {
      document.getElementById(id).addEventListener('change', push);
    });
    var q = document.getElementById('f-q');
    q.addEventListener('input', function () { clearTimeout(q._t); q._t = setTimeout(push, 250); });
  }
  function wireNav() {
    controls.querySelectorAll('[data-nav]').forEach(function (b) {
      b.addEventListener('click', function () {
        location.hash = b.getAttribute('data-nav') === 'live' ? '#/live' : '#/board';
      });
    });
  }

  /* ---------- the board ---------- */
  function filteredRows(p) {
    var rows = R.rows.filter(function (r) {
      if (p.cat && r.category !== p.cat) return false;
      if (p.chain && r.chains.indexOf(p.chain) < 0) return false;
      if (p.set === 'watchlist' && !r.watchlist) return false;
      if (p.set === 'early' && r.watchlist) return false;
      if (p.q) {
        var q = p.q.toLowerCase();
        if (r.name.toLowerCase().indexOf(q) < 0 && r.slug.toLowerCase().indexOf(q) < 0) return false;
      }
      return true;
    });
    var sort = p.sort || 'implied';
    var by = {
      implied: function (a, b) { return b.implied_value_usd - a.implied_value_usd; },
      tvl: function (a, b) { return b.tvl_usd - a.tvl_usd; },
      growth: function (a, b) { return (b.change_7d == null ? -1e9 : b.change_7d) - (a.change_7d == null ? -1e9 : a.change_7d); },
      age: function (a, b) { return (b.age_days == null ? -1 : b.age_days) - (a.age_days == null ? -1 : a.age_days); },
      multiple: function (a, b) { return b.peer_multiple - a.peer_multiple; }
    };
    return rows.sort(by[sort] || by.implied);
  }

  function renderBoard(state) {
    var rows = filteredRows(state.params);
    var count = document.getElementById('f-count');
    if (count) count.textContent = rows.length + ' of ' + R.board_size + ' protocols';
    if (rows.length === 0) { view.innerHTML = '<div class="empty">No protocol matches those filters.</div>'; return; }
    var html = '<table class="board fixed"><colgroup>' +
      '<col style="width:3%"><col style="width:20%"><col style="width:11%"><col style="width:10%">' +
      '<col style="width:8%"><col style="width:6%"><col style="width:10%"><col style="width:11%">' +
      '<col style="width:6%"><col style="width:10%"><col style="width:5%"></colgroup><thead><tr>' +
      '<th>#</th><th>Protocol</th><th>Category</th><th>Chains</th>' +
      '<th class="num">TVL</th><th class="num">7d</th><th class="num">Implied value</th>' +
      '<th class="num">Range (Q1–Q3)</th><th class="num">Impl / TVL</th><th>Basis</th><th class="num">Age</th></tr></thead><tbody>';
    rows.forEach(function (r) {
      var chainTxt = r.chains.slice(0, 2).map(esc).join(', ') + (r.chains.length > 2 ? ' <span class="plus">+' + (r.chains.length - 2) + '</span>' : '');
      html += '<tr data-slug="' + esc(r.slug) + '">' +
        '<td class="rank">' + r.rank + '</td>' +
        '<td class="name"><span class="n">' + esc(r.name) + '</span><span class="s">' + esc(r.slug) + '</span>' +
        (r.watchlist ? '<span class="tag wl">WATCHLIST</span>' : '<span class="tag early">EARLY</span>') + '</td>' +
        '<td class="cat">' + esc(r.category || '—') + '</td>' +
        '<td class="chains">' + (chainTxt || '—') + '</td>' +
        '<td class="num">' + money(r.tvl_usd) + '</td>' +
        '<td class="num">' + pct(r.change_7d) + '</td>' +
        '<td class="num implied">' + money(r.implied_value_usd) + '</td>' +
        '<td class="num range">' + money(r.implied_low_usd) + ' – ' + money(r.implied_high_usd) + '</td>' +
        '<td class="num">' + (r.implied_value_usd / r.tvl_usd).toFixed(2) + '×</td>' +
        '<td><span class="badge ' + r.confidence.toLowerCase() + '">' + r.confidence + '</span><span class="peers">' + r.peer_count + ' peers</span></td>' +
        '<td class="num">' + shortAge(r.age_days) + '</td></tr>';
    });
    view.innerHTML = html + '</tbody></table>';
    view.querySelectorAll('tr[data-slug]').forEach(function (tr) {
      tr.addEventListener('click', function () { location.hash = '#/protocol/' + encodeURIComponent(tr.getAttribute('data-slug')); });
    });
  }

  /* ---------- one protocol ---------- */
  function renderDetail(slug) {
    var r = null;
    R.rows.forEach(function (x) { if (x.slug === slug) r = x; });
    if (!r) { view.innerHTML = '<div class="empty">That protocol is not on the board.</div>'; return; }
    var base = r.tvl_usd * r.peer_multiple;
    var afterGrowth = base * r.growth_multiplier;
    var steps = r.farm_steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('');
    var maxBar = Math.max(base, afterGrowth, r.implied_value_usd, 1);
    function bar(v) { return '<div class="bar"><i style="width:' + Math.max(2, Math.round(100 * v / maxBar)) + '%"></i></div>'; }
    view.innerHTML =
      '<a class="back" href="#/board">&larr; Back to the board</a>' +
      '<div class="detail-head"><h2>' + esc(r.name) + '</h2><span class="slug">' + esc(r.slug) + '</span>' +
      '<span class="tags"><span class="pill">' + esc(r.category || 'Uncategorised') + '</span>' +
      '<span class="pill">pre-token</span>' +
      (r.watchlist ? '<span class="pill">watchlist</span>' : '<span class="pill">early find</span>') +
      '<span class="pill">rank #' + r.rank + ' of ' + R.board_size + '</span></span></div>' +
      '<div class="cards">' +
      '<div class="card hero"><div class="k">Implied value</div><div class="v">' + money(r.implied_value_usd) + '</div></div>' +
      '<div class="card"><div class="k">Peer range (Q1–Q3)</div><div class="v"><small>' + money(r.implied_low_usd) + ' – ' + money(r.implied_high_usd) + '</small></div></div>' +
      '<div class="card"><div class="k">TVL</div><div class="v">' + money(r.tvl_usd) + '</div></div>' +
      '<div class="card"><div class="k">7d TVL change</div><div class="v">' + pct(r.change_7d) + '</div></div>' +
      '<div class="card"><div class="k">Tokenless age</div><div class="v">' + age(r.age_days) + ' <small>since ' + esc(r.listed_at || 'n/a') + '</small></div></div>' +
      '<div class="card"><div class="k">Chains</div><div class="v"><small>' + r.chains.map(esc).join(', ') + '</small></div></div></div>' +
      '<div class="cols">' +
      '<div class="panel"><h3>How this value is built</h3>' +
      '<div class="step-line"><span class="lbl">TVL × ' + (r.basis === 'global' ? 'global median multiple' : 'category median multiple') + ' (' + r.peer_count + ' priced peers, ' + r.confidence.toLowerCase() + ' basis)</span><span class="val">' + money(base) + '</span></div>' + bar(base) +
      '<div class="step-line"><span class="lbl">× growth ' + mult(r.growth_multiplier) + ' (7d ' + (r.change_7d == null ? 'n/a' : r.change_7d.toFixed(1) + '%') + ', half weight)</span><span class="val">' + money(afterGrowth) + '</span></div>' + bar(afterGrowth) +
      '<div class="step-line"><span class="lbl">× maturity ' + mult(r.maturity_multiplier) + ' (' + age(r.age_days) + ' tokenless)</span><span class="val">' + money(r.implied_value_usd) + '</span></div>' + bar(r.implied_value_usd) +
      '<div class="step-line total"><span class="lbl">Implied value, at ' + (r.implied_value_usd / r.tvl_usd).toFixed(2) + '× its TVL</span><span class="val">' + money(r.implied_value_usd) + '</span></div>' +
      '<p class="note">' + (r.basis === 'global'
        ? 'This category has fewer than ' + R.model.min_peers + ' priced peers in the snapshot, so the multiple is the global median market-cap / TVL across all ' + r.peer_count + ' tokenised protocols; the range uses their quartiles.'
        : 'The multiple is the median market-cap / TVL of the tokenised ' + esc(r.category || '') + ' protocols in the same snapshot; the range uses their lower and upper quartiles.') + ' No figure comes from outside the snapshot.</p></div>' +
      '<div class="panel"><h3>Farm plan</h3><ol class="farm">' + steps + '</ol>' +
      '<p class="note">Steps are generated from this protocol\u2019s category, chains, size, age and 7-day trend. Costs are the plan\u2019s own estimates, in dollars and minutes, as stated in each step.</p></div>' +
      '</div>';
  }

  /* ---------- the live set ---------- */
  function renderLive() {
    var html = '<table class="board"><thead><tr><th>Protocol</th><th>Category</th><th>Chains</th>' +
      '<th class="num">TVL</th><th class="num">Market cap (actual)</th><th class="num">Mcap / TVL</th><th class="num">7d</th></tr></thead><tbody>';
    R.live.forEach(function (r) {
      html += '<tr><td class="name"><span class="n">' + esc(r.name) + '</span><span class="s">' + esc(r.slug) + '</span></td>' +
        '<td class="cat">' + esc(r.category || '—') + '</td>' +
        '<td class="chains">' + r.chains.slice(0, 2).map(esc).join(', ') + (r.chains.length > 2 ? ' <span class="plus">+' + (r.chains.length - 2) + '</span>' : '') + '</td>' +
        '<td class="num">' + money(r.tvl_usd) + '</td>' +
        '<td class="num implied">' + money(r.mcap_usd) + '</td>' +
        '<td class="num">' + (r.mcap_usd && r.tvl_usd ? (r.mcap_usd / r.tvl_usd).toFixed(2) + '×' : '—') + '</td>' +
        '<td class="num">' + pct(r.change_7d) + '</td></tr>';
    });
    view.innerHTML = html + '</tbody></table>' +
      '<p class="note">These protocols already have a token, so they are never ranked and never given an implied value: the market prices them. Their market-cap / TVL ratios are the peer evidence the board\u2019s multiples are read from.</p>';
  }

  function render() {
    var state = parseHash();
    renderControls(state);
    if (state.path.indexOf('protocol/') === 0) renderDetail(decodeURIComponent(state.path.slice('protocol/'.length)));
    else if (state.path === 'live') renderLive();
    else renderBoard(state);
    window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange', render);
  render();
})();
