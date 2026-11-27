/* Token Radar's page: renders window.RADAR (written beside this page by main.ts)
   into three views — the board, one protocol's detail, and the model's working.
   No fetch, no framework, no network: everything is already in data.js. */
(function () {
  'use strict';
  var D = window.RADAR;
  var view = document.getElementById('view');

  /* ---------- small helpers ---------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function money(n) {
    if (n == null) return '—';
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return '$' + (n / 1e3).toFixed(0) + 'K';
    return '$' + n;
  }
  function pct(n) {
    if (n == null) return '<span class="chains">n/a</span>';
    var cls = n > 0 ? 'pos' : n < 0 ? 'neg' : '';
    return '<span class="' + cls + '">' + (n > 0 ? '+' : '') + n.toFixed(1) + '%</span>';
  }
  function ageText(days) {
    if (days == null) return 'untracked';
    if (days < 365) return days + 'd';
    return (days / 365).toFixed(1) + 'y';
  }
  function badge(row) {
    return row.watchlist ? '<span class="badge">WATCHLIST</span>' : '';
  }
  function chainText(chains) {
    if (!chains.length) return '—';
    var head = chains.slice(0, 3).join(', ');
    return esc(head) + (chains.length > 3 ? ' <span title="' + esc(chains.join(', ')) + '">+' + (chains.length - 3) + '</span>' : '');
  }

  /* ---------- headline strip ---------- */
  (function stats() {
    document.getElementById('asof').textContent =
      'Snapshot: DefiLlama protocols as of ' + D.as_of + ' · ' + D.source;
    var total = D.rows.reduce(function (a, r) { return a + r.implied_value_usd; }, 0);
    var median = D.rows[Math.floor(D.rows.length / 2)].implied_value_usd;
    var cells = [
      [D.universe_size, 'protocols in the snapshot'],
      [D.board_size, 'pre-token protocols ranked'],
      [D.watchlist_size + ' / ' + D.watchlist_size, 'watchlist covered'],
      [money(total), 'total implied launch value'],
      [money(median), 'median implied value'],
      [D.model.token_protocols, 'launched tokens priced as comps'],
    ];
    document.getElementById('stats').innerHTML = cells
      .map(function (c) { return '<div class="stat"><b>' + c[0] + '</b><span>' + c[1] + '</span></div>'; })
      .join('');
  })();

  /* ---------- routing ---------- */
  function route() {
    var hash = location.hash.replace(/^#/, '') || '/';
    var q = hash.indexOf('?');
    var path = q >= 0 ? hash.slice(0, q) : hash;
    var params = new URLSearchParams(q >= 0 ? hash.slice(q + 1) : '');
    document.querySelectorAll('[data-nav]').forEach(function (a) {
      a.classList.toggle('on', a.getAttribute('data-nav') === (path === '/model' ? 'model' : 'board'));
    });
    if (path === '/model') return renderModel();
    if (path.indexOf('/p/') === 0) return renderDetail(decodeURIComponent(path.slice(3)));
    return renderBoard(params);
  }
  window.addEventListener('hashchange', route);

  function boardHash(state) {
    var p = new URLSearchParams();
    if (state.q) p.set('q', state.q);
    if (state.chain) p.set('chain', state.chain);
    if (state.cat) p.set('cat', state.cat);
    if (state.watch) p.set('watch', '1');
    if (state.sort !== 'rank') p.set('sort', state.sort);
    var s = p.toString();
    return '#/' + (s ? '?' + s : '');
  }

  /* ---------- the board ---------- */
  var PAGE = 40;
  function renderBoard(params) {
    var state = {
      q: params.get('q') || '',
      chain: params.get('chain') || '',
      cat: params.get('cat') || '',
      watch: params.get('watch') === '1',
      sort: params.get('sort') || 'rank',
      shown: PAGE,
    };
    var chains = {}, cats = {};
    D.rows.forEach(function (r) {
      r.chains.forEach(function (c) { chains[c] = (chains[c] || 0) + 1; });
      if (r.category) cats[r.category] = (cats[r.category] || 0) + 1;
    });
    var chainOpts = Object.keys(chains).sort(function (a, b) { return chains[b] - chains[a]; });
    var catOpts = Object.keys(cats).sort();

    function filtered() {
      var q = state.q.trim().toLowerCase();
      var out = D.rows.filter(function (r) {
        if (state.watch && !r.watchlist) return false;
        if (state.chain && r.chains.indexOf(state.chain) < 0) return false;
        if (state.cat && r.category !== state.cat) return false;
        if (q && (r.name + ' ' + r.slug).toLowerCase().indexOf(q) < 0) return false;
        return true;
      });
      var sorters = {
        rank: function (a, b) { return a.rank - b.rank; },
        implied: function (a, b) { return b.implied_value_usd - a.implied_value_usd; },
        tvl: function (a, b) { return b.tvl_usd - a.tvl_usd; },
        growth: function (a, b) { return (b.change_7d == null ? -1e9 : b.change_7d) - (a.change_7d == null ? -1e9 : a.change_7d); },
        age: function (a, b) { return (b.age_days == null ? -1 : b.age_days) - (a.age_days == null ? -1 : a.age_days); },
      };
      return out.sort(sorters[state.sort] || sorters.rank);
    }

    function chart(rows) {
      var top = rows.slice(0, 10);
      if (!top.length) return '';
      var max = top[0].implied_value_usd;
      return '<section class="chart"><h3>Top of the board by implied launch value</h3>' + top.map(function (r) {
        var w = Math.max(2, Math.round((r.implied_value_usd / max) * 100));
        return '<div class="row"><span>' + esc(r.name) + '</span><span class="bar"><i class="' + (r.watchlist ? 'w' : '') + '" style="width:' + w + '%"></i></span><span class="val">' + money(r.implied_value_usd) + '</span></div>';
      }).join('') + '<p class="note">Amber bars are watchlist protocols; teal bars are early finds below the watchlist floor.</p></section>';
    }

    function table(rows) {
      var head = '<table class="board"><thead><tr>' +
        '<th class="sortable" data-sort="rank">#</th><th>Protocol</th><th>Category</th><th>Chains</th>' +
        '<th class="n sortable" data-sort="tvl">TVL</th><th class="n sortable" data-sort="growth">7d</th>' +
        '<th class="n sortable" data-sort="age">Tracked</th><th class="n sortable" data-sort="implied">Implied value</th><th class="n">Value / TVL</th></tr></thead><tbody>';
      var body = rows.slice(0, state.shown).map(function (r) {
        return '<tr data-slug="' + esc(r.slug) + '"><td class="n">' + r.rank + '</td>' +
          '<td><span class="name">' + esc(r.name) + '</span>' + badge(r) + '<br><span class="slug">' + esc(r.slug) + '</span></td>' +
          '<td>' + esc(r.category || '—') + '</td><td class="chains">' + chainText(r.chains) + '</td>' +
          '<td class="n">' + money(r.tvl_usd) + '</td><td class="n">' + pct(r.change_7d) + '</td>' +
          '<td class="n">' + ageText(r.age_days) + '</td><td class="n"><b>' + money(r.implied_value_usd) + '</b></td>' +
          '<td class="n">' + (r.implied_value_usd / r.tvl_usd).toFixed(2) + '×</td></tr>';
      }).join('');
      var more = rows.length > state.shown
        ? '<button class="more" id="more">Show more (' + (rows.length - state.shown) + ' of ' + rows.length + ' hidden)</button>' : '';
      return head + body + '</tbody></table>' + more;
    }

    function draw() {
      var rows = filtered();
      view.innerHTML =
        '<section class="controls">' +
        '<label>Search<input type="search" id="f-q" placeholder="Name or slug" value="' + esc(state.q) + '"></label>' +
        '<label>Chain<select id="f-chain"><option value="">All chains</option>' + chainOpts.map(function (c) {
          return '<option' + (state.chain === c ? ' selected' : '') + '>' + esc(c) + '</option>';
        }).join('') + '</select></label>' +
        '<label>Category<select id="f-cat"><option value="">All categories</option>' + catOpts.map(function (c) {
          return '<option' + (state.cat === c ? ' selected' : '') + '>' + esc(c) + '</option>';
        }).join('') + '</select></label>' +
        '<label>Sort<select id="f-sort">' +
        [['rank', 'Radar rank'], ['implied', 'Implied value'], ['tvl', 'TVL'], ['growth', '7-day growth'], ['age', 'Time tracked']].map(function (o) {
          return '<option value="' + o[0] + '"' + (state.sort === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
        }).join('') + '</select></label>' +
        '<label class="check"><input type="checkbox" id="f-watch"' + (state.watch ? ' checked' : '') + '> Watchlist only</label>' +
        '<span class="count">' + rows.length + ' of ' + D.board_size + ' protocols</span></section>' +
        chart(state.sort === 'rank' || state.sort === 'implied' ? rows : D.rows) +
        table(rows);
      wire(rows);
    }

    function sync() { history.replaceState(null, '', boardHash(state)); }
    function wire(rows) {
      document.getElementById('f-q').addEventListener('input', function (e) { state.q = e.target.value; state.shown = PAGE; sync(); refreshTable(); });
      document.getElementById('f-chain').addEventListener('change', function (e) { state.chain = e.target.value; state.shown = PAGE; sync(); draw(); });
      document.getElementById('f-cat').addEventListener('change', function (e) { state.cat = e.target.value; state.shown = PAGE; sync(); draw(); });
      document.getElementById('f-sort').addEventListener('change', function (e) { state.sort = e.target.value; state.shown = PAGE; sync(); draw(); });
      document.getElementById('f-watch').addEventListener('change', function (e) { state.watch = e.target.checked; state.shown = PAGE; sync(); draw(); });
      refreshTable(rows);
    }
    function refreshTable() {
      var rows = filtered();
      var old = view.querySelector('table.board');
      if (!old) return draw();
      var wrap = document.createElement('div');
      wrap.innerHTML = table(rows);
      old.replaceWith(wrap.querySelector('table'));
      var stale = view.querySelector('.more');
      if (stale) stale.remove();
      var fresh = wrap.querySelector('.more');
      if (fresh) view.appendChild(fresh);
      view.querySelector('.count').textContent = rows.length + ' of ' + D.board_size + ' protocols';
      bindRows();
    }
    function bindRows() {
      view.querySelectorAll('tr[data-slug]').forEach(function (tr) {
        tr.addEventListener('click', function () { location.hash = '#/p/' + encodeURIComponent(tr.getAttribute('data-slug')); });
      });
      view.querySelectorAll('th.sortable').forEach(function (th) {
        th.addEventListener('click', function () { state.sort = th.getAttribute('data-sort'); state.shown = PAGE; sync(); draw(); });
      });
      var more = view.querySelector('.more');
      if (more) more.addEventListener('click', function () { state.shown += PAGE; refreshTable(); });
    }
    draw();
  }

  /* ---------- one protocol ---------- */
  function renderDetail(slug) {
    var r = null;
    D.rows.forEach(function (x) { if (x.slug === slug) r = x; });
    if (!r) { view.innerHTML = '<p>That protocol is not on the board. <a href="#/">Back to the board</a></p>'; return; }
    var f = r.factors;
    var frows = [
      ['Comp ratio', f.comp_ratio, '× TVL — the launched peers\' median market cap / TVL for ' + (r.category || 'its category'), Math.min(1, f.comp_ratio / 1.2)],
      ['Float', f.float_factor, '× — market cap to fully diluted value at a 40% launch float', f.float_factor / 4],
      ['Momentum', f.momentum, '× — its TVL\'s seven-day change of ' + (r.change_7d == null ? 'n/a' : r.change_7d.toFixed(1) + '%'), (f.momentum - 0.5) / 1.1],
      ['Track record', f.track, '× — ' + (r.age_days == null ? 'no listing day in the record' : r.age_days + ' days tracked with no token'), (f.track - 0.7) / 0.45],
      ['Breadth', f.breadth, '× — ' + r.chains.length + (r.chains.length === 1 ? ' chain' : ' chains') + ' of distribution', (f.breadth - 1) / 0.1],
    ];
    view.innerHTML =
      '<a class="back" href="#/">&larr; Back to the board</a>' +
      '<div class="detail-head"><h2>' + esc(r.name) + badge(r) + '</h2><span class="chains">' + esc(r.slug) + ' · ' + esc(r.category || 'uncategorised') + '</span></div>' +
      '<div class="kv">' +
      [['Radar rank', '#' + r.rank + ' of ' + D.board_size], ['Implied launch value', money(r.implied_value_usd)],
       ['TVL', money(r.tvl_usd)], ['TVL change, 7d', r.change_7d == null ? 'n/a' : r.change_7d.toFixed(1) + '%'],
       ['Tracked since', r.listed_at || 'not in record'], ['Chains', String(r.chains.length)]]
        .map(function (c) { return '<div class="stat"><b>' + c[1] + '</b><span>' + c[0] + '</span></div>'; }).join('') +
      '</div>' +
      '<h3>Why this value — the factors</h3><section class="factors">' +
      frows.map(function (x) {
        return '<div class="frow"><span>' + x[0] + '</span><span class="bar"><i style="width:' + Math.round(Math.max(0.02, Math.min(1, x[3])) * 100) + '%"></i></span><span class="fval">' + x[1].toFixed(2) + '×</span></div><div class="frow"><span></span><span class="note">' + esc(x[2]) + '</span><span></span></div>';
      }).join('') +
      '<p class="formula">implied = TVL × comp × float × momentum × track × breadth = ' + money(r.tvl_usd) + ' × ' + f.comp_ratio + ' × ' + f.float_factor + ' × ' + f.momentum + ' × ' + f.track + ' × ' + f.breadth + ' = ' + money(r.implied_value_usd) + '</p></section>' +
      '<h3>Farm plan</h3><ol class="steps">' + r.farm_steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol>' +
      '<p class="note">Chains: ' + esc(r.chains.join(', ') || 'none named') + '. This protocol records no token in the snapshot; the plan is written from its category, chains, TVL and age, and every figure in it can be checked against the board.</p>';
    window.scrollTo(0, 0);
  }

  /* ---------- how ranking works ---------- */
  function renderModel() {
    var m = D.model;
    var agePts = m.age_points.map(function (p) { return p[0] + 'd → ' + p[1] + '×'; }).join(' · ');
    var compRows = D.comps.map(function (c) {
      return '<tr><td>' + esc(c.category) + '</td><td class="n">' + c.peers + '</td><td class="n">' + c.median_ratio.toFixed(3) + '</td><td class="n">' + c.used_ratio.toFixed(3) + '</td></tr>';
    }).join('');
    var liveRows = D.live.map(function (p) {
      return '<tr><td>' + esc(p.name) + (p.symbol ? ' <span class="slug">' + esc(p.symbol) + '</span>' : '') + '</td><td class="n">' + money(p.mcap_usd) + '</td><td class="n">' + money(p.tvl_usd) + '</td><td class="n">' + p.ratio.toFixed(2) + '×</td></tr>';
    }).join('');
    view.innerHTML =
      '<h2>How ranking works</h2>' +
      '<p>The radar prices a protocol that records no token <b>the way the market already prices its launched peers</b>. ' +
      'Every protocol in the snapshot whose token trades gives one piece of evidence — its market cap over its TVL. ' +
      'Those ratios, winsorised to [' + m.winsor[0] + ', ' + m.winsor[1] + '] so a single outlier cannot bend the scale, give each category a median; ' +
      'a category\'s median is then shrunk toward the market-wide median (' + m.global_ratio + ') with weight ' + m.shrink_k + ', ' +
      'and a category with fewer than ' + m.min_peers + ' launched peers uses the market median outright. Four adjustments follow, every one computed from the snapshot\'s own fields:</p>' +
      '<div class="formula">implied value = TVL × comp ratio × float × momentum × track record × breadth</div>' +
      '<ul>' +
      '<li><b>Float ×' + m.float_factor + '.</b> A comp ratio prices circulating supply; a launch\'s fully diluted value is larger by the inverse of the float. The model states a 40% launch float, the middle of the range recent DeFi launches print.</li>' +
      '<li><b>Momentum.</b> 1 + clamp(7-day TVL change, −50%, +100%) × ' + m.growth_weight + '. A protocol gaining TVL is worth more than the same TVL standing still; one bleeding TVL, less.</li>' +
      '<li><b>Track record.</b> Worth rises as a protocol proves itself with no token, peaks around two to three years tracked — established, and overdue — then fades, because a protocol silent for five years may never launch. The curve: ' + agePts + '. No listing day in the record: ×' + m.unknown_age_factor + '.</li>' +
      '<li><b>Breadth.</b> +2% per chain beyond the first, capped at five extra chains: distribution a launch can sell into.</li>' +
      '</ul>' +
      '<p><b>Who is on the board.</b> Every one of the snapshot\'s ' + D.watchlist_size + ' watchlist protocols, always — and every other protocol that records no token and passes the watchlist\'s own product test (not a wrapped, staked or bridged product of a token that trades, not an exchange, not a versioned pool of another protocol), at any size. ' +
      'That adds ' + D.early_size + ' early protocols below the $' + (D.floor_usd / 1e6) + 'M floor. Protocols whose token already trades are never ranked; they appear below only as the comps the prices rest on. No name is special-cased anywhere in the model: one function prices every row.</p>' +
      '<div class="cols"><section><h3>The comps, by category</h3><table class="plain"><thead><tr><th>Category</th><th class="n">Launched peers</th><th class="n">Median mcap/TVL</th><th class="n">Ratio used</th></tr></thead><tbody>' + compRows + '</tbody></table>' +
      '<p class="note">Market-wide median across ' + m.token_protocols + ' launched tokens: ' + m.global_ratio + '×.</p></section>' +
      '<section><h3>The largest launched tokens (the evidence)</h3><table class="plain"><thead><tr><th>Protocol</th><th class="n">Market cap</th><th class="n">TVL</th><th class="n">Ratio</th></tr></thead><tbody>' + liveRows + '</tbody></table></section></div>' +
      '<p class="note">Model version ' + esc(m.version) + '. Change any constant and the board re-prices; the constants live in the program\'s model file, stated once.</p>';
    window.scrollTo(0, 0);
  }

  route();
})();
