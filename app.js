/* Explorador de Videojuegos — visualizaciones enlazadas con D3 */
(() => {
  const ALL = window.GAMES.map((g, i) => ({
    ...g,
    id: i,
    year: g.d ? +g.d.slice(0, 4) : null,
    date: g.d ? new Date(g.d) : null,
  }));

  const METRIC = {
    p: 'Jugadas', w: 'Wishlist', b: 'Backlogs', pg: 'Jugando ahora',
    nr: 'Nº de reseñas', tl: 'Veces listado', r: 'Rating',
  };

  const fmt = d3.format(',');
  const fmtK = v => v == null ? '—' : v >= 1e6 ? d3.format('.1f')(v / 1e6) + 'M' : v >= 1e4 ? d3.format('.0f')(v / 1e3) + 'K' : v >= 1e3 ? d3.format('.1f')(v / 1e3) + 'K' : fmt(v);
  const fmtR = v => v == null ? '—' : d3.format('.2f')(v);
  const fmtDate = d => d ? d.toLocaleDateString('es-AR', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Por anunciar';
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  const years = d3.extent(ALL.filter(d => d.year), d => d.year);
  const genreCounts = d3.rollups(ALL.flatMap(d => d.g), v => v.length, d => d).sort((a, b) => b[1] - a[1]);

  /* ---------- Estado ---------- */
  const state = {
    q: '', genre: '', from: years[0], to: years[1], minR: 0,
    genreMetric: 'n', heatMetric: 'n', x: 'p', rank: 'p',
    sort: { key: 'p', dir: -1 }, rows: 50,
  };

  /* ---------- Controles ---------- */
  const $ = s => document.querySelector(s);
  d3.select('#kpi-total-raw').text(fmt(ALL.length));
  d3.select('#f-genre').selectAll('option.g').data(genreCounts).join('option')
    .attr('class', 'g').attr('value', d => d[0]).text(d => `${d[0]} (${d[1]})`);
  const yearOpts = d3.range(years[0], years[1] + 1);
  for (const sel of ['#f-from', '#f-to']) {
    d3.select(sel).selectAll('option').data(yearOpts).join('option').attr('value', d => d).text(d => d);
  }

  function syncControls() {
    $('#f-search').value = state.q;
    $('#f-genre').value = state.genre;
    $('#f-from').value = state.from;
    $('#f-to').value = state.to;
    $('#f-rating').value = state.minR;
    $('#f-rating-out').textContent = (+state.minR).toFixed(1);
  }

  $('#f-search').addEventListener('input', e => { state.q = e.target.value.trim().toLowerCase(); state.rows = 50; update(); });
  $('#f-genre').addEventListener('change', e => { state.genre = e.target.value; update(); });
  $('#f-from').addEventListener('change', e => { state.from = +e.target.value; if (state.from > state.to) state.to = state.from; update(); });
  $('#f-to').addEventListener('change', e => { state.to = +e.target.value; if (state.to < state.from) state.from = state.to; update(); });
  $('#f-rating').addEventListener('input', e => { state.minR = +e.target.value; update(); });
  $('#f-reset').addEventListener('click', () => {
    Object.assign(state, { q: '', genre: '', from: years[0], to: years[1], minR: 0, rows: 50 });
    update();
  });
  $('#s-x').addEventListener('change', e => { state.x = e.target.value; drawScatter(); });
  $('#s-rank').addEventListener('change', e => { state.rank = e.target.value; drawRank(); });
  for (const [id, key, fn] of [['#s-genre', 'genreMetric', () => drawGenres()], ['#s-heat', 'heatMetric', () => drawHeat()]]) {
    d3.selectAll(`${id} button`).on('click', function () {
      state[key] = this.dataset.v;
      d3.selectAll(`${id} button`).classed('on', false);
      d3.select(this).classed('on', true);
      fn();
    });
  }
  $('#t-more').addEventListener('click', () => { state.rows += 50; drawTable(); });


  /* ---------- Filtrado ---------- */
  let data = ALL;
  function filter() {
    const fullRange = state.from === years[0] && state.to === years[1];
    data = ALL.filter(d =>
      (!state.genre || d.g.includes(state.genre)) &&
      (fullRange || (d.year != null && d.year >= state.from && d.year <= state.to)) &&
      (state.minR === 0 || (d.r != null && d.r >= state.minR)) &&
      (!state.q || d.t.toLowerCase().includes(state.q) || d.tm.some(t => t.toLowerCase().includes(state.q)))
    );
  }

  /* ---------- Tooltip ---------- */
  const tip = d3.select('#tip');
  function showTip(ev, title, rows) {
    tip.html(`<b>${esc(title)}</b>` + rows.map(([k, v]) => `<div class="tr"><span>${esc(k)}</span><span>${esc(v)}</span></div>`).join(''))
      .style('opacity', 1);
    moveTip(ev);
  }
  function moveTip(ev) {
    const n = tip.node(), w = n.offsetWidth, h = n.offsetHeight;
    let x = ev.clientX + 14, y = ev.clientY + 14;
    if (x + w > innerWidth - 8) x = ev.clientX - w - 14;
    if (y + h > innerHeight - 8) y = ev.clientY - h - 14;
    tip.style('left', x + 'px').style('top', y + 'px');
  }
  const hideTip = () => tip.style('opacity', 0);

  /* ---------- Helpers ---------- */
  const css = v => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
  function frame(sel, height, m) {
    const el = d3.select(sel);
    const W = el.node().clientWidth;
    el.selectAll('*').remove();
    const svg = el.append('svg').attr('width', W).attr('height', height);
    const g = svg.append('g').attr('transform', `translate(${m.l},${m.t})`);
    return { el, svg, g, w: Math.max(10, W - m.l - m.r), h: height - m.t - m.b };
  }
  const empty = sel => { d3.select(sel).selectAll('*').remove(); d3.select(sel).append('div').attr('class', 'empty').text('Sin datos para los filtros actuales'); };
  // Barra con extremo de datos redondeado (4px) y base recta
  function hBarPath(x0, y, w, h, r = 4) {
    r = Math.min(r, w, h / 2);
    if (w <= 0) return '';
    return `M${x0},${y}H${x0 + w - r}Q${x0 + w},${y} ${x0 + w},${y + r}V${y + h - r}Q${x0 + w},${y + h} ${x0 + w - r},${y + h}H${x0}Z`;
  }
  function vBarPath(x, y0, w, h, r = 4) {
    r = Math.min(r, h, w / 2);
    if (h <= 0) return '';
    return `M${x},${y0}V${y0 - h + r}Q${x},${y0 - h} ${x + r},${y0 - h}H${x + w - r}Q${x + w},${y0 - h} ${x + w},${y0 - h + r}V${y0}Z`;
  }

  /* ---------- KPIs ---------- */
  function drawKpis() {
    const rated = data.filter(d => d.r != null);
    $('#k-n').textContent = fmt(data.length);
    $('#k-r').textContent = rated.length ? fmtR(d3.mean(rated, d => d.r)) : '—';
    $('#k-p').textContent = fmtK(d3.sum(data, d => d.p));
    const top = rated.filter(d => (d.nr ?? 0) >= 100).sort((a, b) => b.r - a.r || b.p - a.p)[0] || rated.sort((a, b) => b.r - a.r)[0];
    $('#k-top').textContent = top ? `${top.t} · ${fmtR(top.r)}` : '—';
    $('#k-top').title = top ? top.t : '';
  }

  /* ---------- 1. Lanzamientos por año ---------- */
  function drawYears() {
    const counts = new Map(d3.rollups(data.filter(d => d.year), v => v.length, d => d.year));
    const all = d3.range(years[0], years[1] + 1).map(y => [y, counts.get(y) || 0]);
    if (!data.length) return empty('#c-years');
    const { g, w, h } = frame('#c-years', 240, { t: 10, r: 8, b: 26, l: 36 });
    const x = d3.scaleBand().domain(all.map(d => d[0])).range([0, w]).paddingInner(0.15);
    const y = d3.scaleLinear().domain([0, d3.max(all, d => d[1]) || 1]).nice().range([h, 0]);
    g.append('g').attr('class', 'gridline').call(d3.axisLeft(y).ticks(4).tickSize(-w).tickFormat(''));
    g.append('g').attr('class', 'axis y').call(d3.axisLeft(y).ticks(4).tickSizeOuter(0));
    g.append('g').attr('class', 'axis x').attr('transform', `translate(0,${h})`)
      .call(d3.axisBottom(x).tickValues(x.domain().filter(v => v % 5 === 0)).tickSizeOuter(0));
    const inRange = y0 => y0 >= state.from && y0 <= state.to;
    const single = state.from === state.to;
    const bars = g.selectAll('g.b').data(all).join('g').attr('class', 'b');
    bars.append('path').attr('class', d => 'bar' + (inRange(d[0]) ? (single ? ' sel' : '') : ' dim'))
      .attr('d', d => vBarPath(x(d[0]), h, x.bandwidth(), h - y(d[1])));
    bars.append('rect').attr('class', 'hit').attr('x', d => x(d[0]) - 1).attr('width', x.bandwidth() + 2).attr('y', 0).attr('height', h)
      .on('mouseenter', function (ev, d) { d3.select(this.previousSibling).classed('hover', true); showTip(ev, d[0], [['Lanzamientos', fmt(d[1])]]); })
      .on('mousemove', moveTip)
      .on('mouseleave', function () { d3.select(this.previousSibling).classed('hover', false); hideTip(); })
      .on('click', (ev, d) => {
        if (state.from === d[0] && state.to === d[0]) { state.from = years[0]; state.to = years[1]; }
        else { state.from = state.to = d[0]; }
        update();
      });
  }

  /* ---------- 2. Histograma de rating ---------- */
  function drawHist() {
    const rated = data.filter(d => d.r != null);
    if (!rated.length) return empty('#c-hist');
    const { g, w, h } = frame('#c-hist', 270, { t: 22, r: 8, b: 32, l: 36 });
    const x = d3.scaleLinear().domain([0, 5]).range([0, w]);
    const bins = d3.bin().domain([0, 5]).thresholds(d3.range(0, 5, 0.25))(rated.map(d => d.r));
    const y = d3.scaleLinear().domain([0, d3.max(bins, b => b.length)]).nice().range([h, 0]);
    g.append('g').attr('class', 'gridline').call(d3.axisLeft(y).ticks(4).tickSize(-w).tickFormat(''));
    g.append('g').attr('class', 'axis y').call(d3.axisLeft(y).ticks(4).tickSizeOuter(0));
    g.append('g').attr('class', 'axis x').attr('transform', `translate(0,${h})`).call(d3.axisBottom(x).ticks(10).tickSizeOuter(0));
    g.append('text').attr('class', 'lbl').attr('x', w).attr('y', h + 28).attr('text-anchor', 'end').text('Rating');
    const mean = d3.mean(rated, d => d.r);
    const bg = g.selectAll('g.b').data(bins).join('g').attr('class', 'b');
    bg.append('path').attr('class', 'bar').attr('d', b => vBarPath(x(b.x0) + 1, h, Math.max(0, x(b.x1) - x(b.x0) - 2), h - y(b.length)));
    bg.append('rect').attr('class', 'hit').attr('x', b => x(b.x0)).attr('width', b => x(b.x1) - x(b.x0)).attr('height', h)
      .on('mouseenter', function (ev, b) { d3.select(this.previousSibling).classed('hover', true); showTip(ev, `Rating ${b.x0.toFixed(2)} – ${b.x1.toFixed(2)}`, [['Juegos', fmt(b.length)], ['% del total', d3.format('.1%')(b.length / rated.length)]]); })
      .on('mousemove', moveTip)
      .on('mouseleave', function () { d3.select(this.previousSibling).classed('hover', false); hideTip(); });
    g.append('line').attr('x1', x(mean)).attr('x2', x(mean)).attr('y1', -6).attr('y2', h)
      .attr('stroke', css('--ink')).attr('stroke-width', 1.5).attr('stroke-dasharray', '4 3').attr('pointer-events', 'none');
    g.append('text').attr('class', 'lbl-strong').attr('x', x(mean)).attr('y', -10).attr('text-anchor', 'middle').text(`Promedio ${fmtR(mean)}`);
  }

  /* ---------- 3. Géneros ---------- */
  function genreStats(rows) {
    const m = new Map();
    for (const d of rows) for (const gn of d.g) {
      const s = m.get(gn) || { k: gn, n: 0, rs: 0, rn: 0, p: 0 };
      s.n++; s.p += d.p || 0; if (d.r != null) { s.rs += d.r; s.rn++; }
      m.set(gn, s);
    }
    return [...m.values()].map(s => ({ ...s, r: s.rn ? s.rs / s.rn : null }));
  }
  function drawGenres() {
    // Sin filtro de género: así el gráfico siempre muestra el contexto y resalta el elegido.
    const base = ALL.filter(passesOther);
    const key = state.genreMetric;
    const stats = genreStats(base).filter(s => key !== 'r' || s.rn >= 5).sort((a, b) => (b[key] ?? 0) - (a[key] ?? 0)).slice(0, 15);
    if (!stats.length) return empty('#c-genres');
    const rowH = 22;
    const { g, w, h } = frame('#c-genres', stats.length * rowH + 30, { t: 4, r: 52, b: 22, l: 132 });
    const x = d3.scaleLinear().domain([0, key === 'r' ? 5 : d3.max(stats, s => s[key])]).nice().range([0, w]);
    const y = d3.scaleBand().domain(stats.map(s => s.k)).range([0, h]).paddingInner(0.2);
    g.append('g').attr('class', 'gridline').attr('transform', `translate(0,${h})`).call(d3.axisBottom(x).ticks(4).tickSize(-h).tickFormat(''));
    g.append('g').attr('class', 'axis x').attr('transform', `translate(0,${h})`).call(d3.axisBottom(x).ticks(4, key === 'p' ? '~s' : key === 'r' ? '.1f' : 'd').tickSizeOuter(0));
    g.append('g').attr('class', 'axis y').call(d3.axisLeft(y).tickSize(0).tickPadding(8));
    const val = s => key === 'r' ? fmtR(s.r) : key === 'p' ? fmtK(s.p) : fmt(s.n);
    const row = g.selectAll('g.b').data(stats).join('g').attr('class', 'b');
    row.append('path').attr('class', s => 'bar' + (state.genre ? (s.k === state.genre ? ' sel' : ' dim') : ''))
      .attr('d', s => hBarPath(0, y(s.k), x(s[key] ?? 0), y.bandwidth()));
    row.append('rect').attr('class', 'hit').attr('x', -130).attr('y', s => y(s.k) - 2).attr('width', w + 180).attr('height', y.bandwidth() + 4)
      .on('mouseenter', function (ev, s) { d3.select(this.previousSibling).classed('hover', true); showTip(ev, s.k, [['Juegos', fmt(s.n)], ['Rating promedio', fmtR(s.r)], ['Jugadas', fmtK(s.p)]]); })
      .on('mousemove', moveTip)
      .on('mouseleave', function () { d3.select(this.previousSibling).classed('hover', false); hideTip(); })
      .on('click', (ev, s) => { state.genre = state.genre === s.k ? '' : s.k; update(); });
    row.append('text').attr('class', 'lbl').attr('x', s => x(s[key] ?? 0) + 6).attr('y', s => y(s.k) + y.bandwidth() / 2).attr('dy', '0.35em')
      .attr('pointer-events', 'none').text(val);
  }
  // ¿Pasa todos los filtros excepto el de género?
  function passesOther(d) {
    const fullRange = state.from === years[0] && state.to === years[1];
    return (fullRange || (d.year != null && d.year >= state.from && d.year <= state.to)) &&
      (state.minR === 0 || (d.r != null && d.r >= state.minR)) &&
      (!state.q || d.t.toLowerCase().includes(state.q) || d.tm.some(t => t.toLowerCase().includes(state.q)));
  }

  /* ---------- 4. Dispersión ---------- */
  function drawScatter() {
    const k = state.x;
    const pts = data.filter(d => d.r != null && d[k] > 0);
    if (!pts.length) return empty('#c-scatter');
    const { g, w, h } = frame('#c-scatter', 390, { t: 24, r: 16, b: 40, l: 40 });
    const x = d3.scaleLog().domain(d3.extent(pts, d => d[k])).nice().range([0, w]);
    const y = d3.scaleLinear().domain([Math.min(2, d3.min(pts, d => d.r)), 5]).nice().range([h, 0]);
    g.append('g').attr('class', 'gridline').call(d3.axisLeft(y).ticks(5).tickSize(-w).tickFormat(''));
    g.append('g').attr('class', 'gridline').attr('transform', `translate(0,${h})`).call(d3.axisBottom(x).ticks(6).tickSize(-h).tickFormat(''));
    g.append('g').attr('class', 'axis y').call(d3.axisLeft(y).ticks(5).tickSizeOuter(0));
    g.append('g').attr('class', 'axis x').attr('transform', `translate(0,${h})`).call(d3.axisBottom(x).ticks(6, '~s').tickSizeOuter(0));
    g.append('text').attr('class', 'lbl').attr('x', w).attr('y', h + 34).attr('text-anchor', 'end').text(`${METRIC[k]} (escala log) →`);
    g.append('text').attr('class', 'lbl').attr('x', -34).attr('y', -12).text('Rating ↑');

    // Correlación de Spearman simple como lectura rápida
    const rk = arr => { const s = arr.map((v, i) => [v, i]).sort((a, b) => a[0] - b[0]); const r = new Array(arr.length); s.forEach(([, i], j) => r[i] = j); return r; };
    if (pts.length > 5) {
      const a = rk(pts.map(d => d[k])), b = rk(pts.map(d => d.r));
      const c = (pts.length - 1) / 2;
      const rho = d3.sum(a, (v, i) => (v - c) * (b[i] - c)) / (pts.length - 1) / (d3.deviation(a) * d3.deviation(b));
      g.append('text').attr('class', 'lbl-strong').attr('x', w).attr('y', -12).attr('text-anchor', 'end').text(`Correlación (Spearman): ${d3.format('.2f')(rho)}`);
    }

    const sorted = pts.slice().sort((a, b) => a[k] - b[k]);
    g.selectAll('circle').data(sorted).join('circle').attr('class', 'dot')
      .attr('cx', d => x(d[k])).attr('cy', d => y(d.r)).attr('r', 4.5)
      .on('mouseenter', (ev, d) => showTip(ev, d.t, [[METRIC[k], fmtK(d[k])], ['Rating', fmtR(d.r)], ['Año', d.year ?? '—'], ['Géneros', d.g.slice(0, 3).join(', ') || '—']]))
      .on('mousemove', moveTip).on('mouseleave', hideTip)
      .on('click', (ev, d) => openDetail(d));

  }

  /* ---------- 5. Heatmap género × quinquenio ---------- */
  function drawHeat() {
    const rows = data.filter(d => d.year);
    const legend = d3.select('#heat-legend').html('');
    if (!rows.length) return empty('#c-heat');
    const topGenres = genreStats(rows).sort((a, b) => b.n - a.n).slice(0, 12).map(s => s.k);
    const bin = y => Math.floor(y / 5) * 5;
    const periods = d3.range(bin(years[0]), bin(years[1]) + 5, 5);
    const cells = [];
    for (const gn of topGenres) for (const p of periods) {
      const v = rows.filter(d => d.g.includes(gn) && bin(d.year) === p);
      const rated = v.filter(d => d.r != null);
      cells.push({ gn, p, n: v.length, r: rated.length ? d3.mean(rated, d => d.r) : null, rn: rated.length });
    }
    const key = state.heatMetric;
    const W = d3.select('#c-heat').node().clientWidth;
    const cellH = 26;
    const { g, w, h } = frame('#c-heat', topGenres.length * cellH + 34, { t: 4, r: 4, b: 30, l: 132 });
    const x = d3.scaleBand().domain(periods).range([0, w]);
    const y = d3.scaleBand().domain(topGenres).range([0, h]);
    const vals = cells.map(c => key === 'r' ? (c.rn >= 3 ? c.r : null) : c.n).filter(v => v != null && v > 0);
    const dom = key === 'r' ? d3.extent(vals) : [0, d3.max(vals) || 1];
    const color = d3.scaleLinear().domain(dom).range([css('--seq-lo'), css('--seq-hi')]).interpolate(d3.interpolateLab);
    g.append('g').attr('class', 'axis x').attr('transform', `translate(0,${h})`)
      .call(d3.axisBottom(x).tickFormat(p => W < 640 ? `'${String(p).slice(2)}` : `${p}–${String(p + 4).slice(2)}`).tickSize(0).tickPadding(8));
    g.append('g').attr('class', 'axis y').call(d3.axisLeft(y).tickSize(0).tickPadding(8));
    g.selectAll('rect').data(cells).join('rect').attr('class', 'cell')
      .attr('x', c => x(c.p)).attr('y', c => y(c.gn)).attr('width', x.bandwidth()).attr('height', y.bandwidth()).attr('rx', 3)
      .attr('fill', c => {
        const v = key === 'r' ? (c.rn >= 3 ? c.r : null) : c.n;
        return v == null || v === 0 ? 'transparent' : color(v);
      })
      .attr('stroke-dasharray', c => (key === 'r' ? c.rn < 3 : c.n === 0) ? '2 2' : null)
      .style('stroke', c => (key === 'r' ? c.rn < 3 : c.n === 0) ? css('--grid') : null)
      .on('mouseenter', (ev, c) => showTip(ev, `${c.gn} · ${c.p}–${c.p + 4}`, [['Juegos', fmt(c.n)], ['Rating promedio', c.rn ? fmtR(c.r) : '—']].concat(key === 'r' && c.rn < 3 ? [['Nota', 'menos de 3 juegos con rating']] : [])))
      .on('mousemove', moveTip).on('mouseleave', hideTip);
    legend.append('span').text(key === 'r' ? fmtR(dom[0]) : '0');
    legend.append('span').attr('class', 'bar-g');
    legend.append('span').text(key === 'r' ? fmtR(dom[1]) : fmt(dom[1]));
    legend.append('span').text(key === 'r' ? '· rating promedio (celdas punteadas: < 3 juegos)' : '· cantidad de juegos');
  }

  /* ---------- 6. Ranking ---------- */
  function drawRank() {
    const k = state.rank;
    let pool = data.filter(d => d[k] != null);
    if (k === 'r') pool = pool.filter(d => (d.nr ?? 0) >= 100); // evita juegos con pocas reseñas
    const top = pool.sort((a, b) => b[k] - a[k] || (b.p ?? 0) - (a.p ?? 0)).slice(0, 15);
    if (!top.length) return empty('#c-rank');
    const rowH = 22;
    const { g, w, h } = frame('#c-rank', top.length * rowH + 30, { t: 4, r: 48, b: 22, l: 170 });
    const x = d3.scaleLinear().domain([0, k === 'r' ? 5 : d3.max(top, d => d[k])]).nice().range([0, w]);
    const y = d3.scaleBand().domain(top.map(d => d.id)).range([0, h]).paddingInner(0.2);
    const name = id => { const t = ALL[id].t; return t.length > 24 ? t.slice(0, 23) + '…' : t; };
    g.append('g').attr('class', 'gridline').attr('transform', `translate(0,${h})`).call(d3.axisBottom(x).ticks(4).tickSize(-h).tickFormat(''));
    g.append('g').attr('class', 'axis x').attr('transform', `translate(0,${h})`).call(d3.axisBottom(x).ticks(4, k === 'r' ? '.1f' : '~s').tickSizeOuter(0));
    g.append('g').attr('class', 'axis y').call(d3.axisLeft(y).tickSize(0).tickPadding(8).tickFormat(name));
    const row = g.selectAll('g.b').data(top).join('g').attr('class', 'b');
    row.append('path').attr('class', 'bar').attr('d', d => hBarPath(0, y(d.id), x(d[k]), y.bandwidth()));
    row.append('rect').attr('class', 'hit').attr('x', -168).attr('y', d => y(d.id) - 2).attr('width', w + 210).attr('height', y.bandwidth() + 4)
      .on('mouseenter', function (ev, d) { d3.select(this.previousSibling).classed('hover', true); showTip(ev, d.t, [[METRIC[k], k === 'r' ? fmtR(d[k]) : fmtK(d[k])], ['Año', d.year ?? '—'], ['Rating', fmtR(d.r)]]); })
      .on('mousemove', moveTip)
      .on('mouseleave', function () { d3.select(this.previousSibling).classed('hover', false); hideTip(); })
      .on('click', (ev, d) => openDetail(d));
    row.append('text').attr('class', 'lbl').attr('x', d => x(d[k]) + 6).attr('y', d => y(d.id) + y.bandwidth() / 2).attr('dy', '0.35em')
      .attr('pointer-events', 'none').text(d => k === 'r' ? fmtR(d[k]) : fmtK(d[k]));
    if (k === 'r') g.append('text').attr('class', 'lbl').attr('x', w + 44).attr('y', h + 20).attr('text-anchor', 'end').text('mín. 100 reseñas');
  }

  /* ---------- 7. Desarrolladores ---------- */
  function drawTeams() {
    const m = new Map();
    for (const d of data) for (const t of d.tm) {
      const s = m.get(t) || { k: t, n: 0, rs: 0, rn: 0 };
      s.n++; if (d.r != null) { s.rs += d.r; s.rn++; }
      m.set(t, s);
    }
    const top = [...m.values()].sort((a, b) => b.n - a.n || b.rs - a.rs).slice(0, 15);
    if (!top.length) return empty('#c-teams');
    const rowH = 22;
    const { g, w, h } = frame('#c-teams', top.length * rowH + 30, { t: 4, r: 70, b: 22, l: 170 });
    const x = d3.scaleLinear().domain([0, d3.max(top, s => s.n)]).nice().range([0, w]);
    const y = d3.scaleBand().domain(top.map(s => s.k)).range([0, h]).paddingInner(0.2);
    g.append('g').attr('class', 'gridline').attr('transform', `translate(0,${h})`).call(d3.axisBottom(x).ticks(4).tickSize(-h).tickFormat(''));
    g.append('g').attr('class', 'axis x').attr('transform', `translate(0,${h})`).call(d3.axisBottom(x).ticks(Math.min(4, x.domain()[1])).tickFormat(d3.format('d')).tickSizeOuter(0));
    g.append('g').attr('class', 'axis y').call(d3.axisLeft(y).tickSize(0).tickPadding(8).tickFormat(t => t.length > 24 ? t.slice(0, 23) + '…' : t));
    const row = g.selectAll('g.b').data(top).join('g').attr('class', 'b');
    row.append('path').attr('class', 'bar').attr('d', s => hBarPath(0, y(s.k), x(s.n), y.bandwidth()));
    row.append('rect').attr('class', 'hit').attr('x', -168).attr('y', s => y(s.k) - 2).attr('width', w + 230).attr('height', y.bandwidth() + 4)
      .on('mouseenter', function (ev, s) { d3.select(this.previousSibling).classed('hover', true); showTip(ev, s.k, [['Juegos', fmt(s.n)], ['Rating promedio', s.rn ? fmtR(s.rs / s.rn) : '—']]); })
      .on('mousemove', moveTip)
      .on('mouseleave', function () { d3.select(this.previousSibling).classed('hover', false); hideTip(); })
      .on('click', (ev, s) => { state.q = s.k.toLowerCase(); update(); });
    row.append('text').attr('class', 'lbl').attr('x', s => x(s.n) + 6).attr('y', s => y(s.k) + y.bandwidth() / 2).attr('dy', '0.35em')
      .attr('pointer-events', 'none').text(s => `${s.n} · ★ ${s.rn ? fmtR(s.rs / s.rn) : '—'}`);
  }

  /* ---------- 8. Tabla ---------- */
  const COLS = [
    { k: 't', label: 'Título', cls: 'title' },
    { k: 'date', label: 'Lanzamiento', f: fmtDate },
    { k: 'g', label: 'Géneros', cls: 'genres', f: v => v.join(', '), sortable: false },
    { k: 'r', label: 'Rating', num: true, f: fmtR },
    { k: 'p', label: 'Jugadas', num: true, f: fmtK },
    { k: 'pg', label: 'Jugando', num: true, f: fmtK },
    { k: 'b', label: 'Backlogs', num: true, f: fmtK },
    { k: 'w', label: 'Wishlist', num: true, f: fmtK },
    { k: 'nr', label: 'Reseñas', num: true, f: fmtK },
  ];
  function drawTable() {
    const { key, dir } = state.sort;
    d3.select('#tbl thead').selectAll('tr').data([0]).join('tr').selectAll('th').data(COLS).join('th')
      .attr('class', c => (c.num ? 'num ' : '') + (c.k === key ? 'sorted' : ''))
      .text(c => c.label + (c.k === key ? (dir < 0 ? ' ↓' : ' ↑') : ''))
      .on('click', (ev, c) => {
        if (c.sortable === false) return;
        state.sort = { key: c.k, dir: state.sort.key === c.k ? -state.sort.dir : (c.k === 't' ? 1 : -1) };
        drawTable();
      });
    const sorted = data.slice().sort((a, b) => {
      const va = a[key], vb = b[key];
      if (va == null && vb == null) return 0;
      if (va == null) return 1;
      if (vb == null) return -1;
      return (typeof va === 'string' ? va.localeCompare(vb) : va - vb) * dir;
    });
    const shown = sorted.slice(0, state.rows);
    d3.select('#tbl tbody').selectAll('tr').data(shown, d => d.id).join('tr')
      .on('click', (ev, d) => openDetail(d))
      .selectAll('td').data(d => COLS.map(c => ({ c, v: d[c.k], d }))).join('td')
      .attr('class', x => (x.c.num ? 'num ' : '') + (x.c.cls || ''))
      .attr('title', x => x.c.cls ? (x.c.f ? x.c.f(x.v) : x.v) : null)
      .text(x => x.c.f ? x.c.f(x.v) : x.v);
    $('#t-count').textContent = `Mostrando ${fmt(shown.length)} de ${fmt(data.length)}`;
    $('#t-more').style.display = shown.length < data.length ? '' : 'none';
  }

  /* ---------- Detalle ---------- */
  const dlg = $('#detail');
  dlg.querySelector('.close').addEventListener('click', () => dlg.close());
  dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
  function openDetail(d) {
    hideTip();
    const stat = (l, v) => `<div><span>${l}</span><strong>${v}</strong></div>`;
    $('#detail-body').innerHTML = `
      <h3>${esc(d.t)}</h3>
      <div class="meta">${esc(fmtDate(d.date))} · ${esc(d.tm.join(', ') || 'Desarrollador desconocido')}</div>
      <div class="tags">${d.g.map(x => `<span class="tag">${esc(x)}</span>`).join('')}</div>
      <div class="stats">
        ${stat('Rating', d.r != null ? '★ ' + fmtR(d.r) : '—')}${stat('Jugadas', fmtK(d.p))}${stat('Jugando ahora', fmtK(d.pg))}
        ${stat('Backlogs', fmtK(d.b))}${stat('Wishlist', fmtK(d.w))}${stat('Reseñas', fmtK(d.nr))}
      </div>
      <p class="summary">${esc(d.s || 'Sin resumen disponible.')}</p>`;
    dlg.showModal();
  }

  /* ---------- Orquestación ---------- */
  function drawAll() {
    drawKpis(); drawYears(); drawHist(); drawGenres(); drawScatter(); drawHeat(); drawRank(); drawTeams(); drawTable();
  }
  function update() { syncControls(); filter(); drawAll(); }

  // Redibuja sólo cuando cambia el ancho (evita bucles por cambios de alto)
  let rt, lastW = 0;
  new ResizeObserver(([e]) => {
    const w = Math.round(e.contentRect.width);
    if (w === lastW) return;
    lastW = w; clearTimeout(rt); rt = setTimeout(drawAll, 120);
  }).observe(document.querySelector('main'));
  update();
})();
