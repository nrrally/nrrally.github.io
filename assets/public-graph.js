/* Shared interactive stage graphs for the existing site and the v2 rehearsal. */
(function (root) {
  'use strict';
  var palette = ['#ff5a1f', '#3e7ff0', '#2f9e66', '#e5484d', '#a855f7', '#e39b12', '#06b6d4', '#ec4899', '#84cc16', '#8b5e3c', '#64748b', '#14b8a6', '#c2410c', '#1d4ed8', '#15803d', '#be123c', '#7e22ce', '#a16207', '#0e7490', '#9d174d'];
  function create(options) {
    var app = options.app, setQuery = options.setQuery, PALETTE = options.palette;
    var components = options.components, fmtTime = options.engine.fmtTime;
    function esc(s) {
      return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
        return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
      });
    }
  function fmtShort(sec, precision) { // axis labels
    if (precision > 1) {
      if (sec < 60) return sec.toFixed(precision) + 's';
      var minutes = Math.floor(sec / 60), seconds = (sec - minutes * 60).toFixed(precision);
      if (Number(seconds) >= 60) { minutes++; seconds = (0).toFixed(precision); }
      if (minutes >= 60) {
        var hours = Math.floor(minutes / 60); minutes -= hours * 60;
        return hours + ':' + (minutes < 10 ? '0' : '') + minutes + ':' + (Number(seconds) < 10 ? '0' : '') + seconds;
      }
      return minutes + ':' + (Number(seconds) < 10 ? '0' : '') + seconds;
    }
    if (sec < 60) return Math.round(sec) + 's';
    var m = Math.floor(sec / 60), s = Math.round(sec - m * 60);
    if (m >= 60) { var h = Math.floor(m / 60); m = m - h * 60; return h + ':' + (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s; }
    return m + ':' + (s < 10 ? '0' : '') + s;
  }
  function fmtDiff(sec) { sec = Math.abs(sec); return sec < 60 ? sec.toFixed(1) + 's' : fmtTime(sec); }
  function fmtGraphTime(sec, precision) {
    if (precision == null) return fmtTime(sec);
    var neg = sec < 0, value = Math.abs(sec), hours = Math.floor(value / 3600);
    value -= hours * 3600;
    var minutes = Math.floor(value / 60);
    value -= minutes * 60;
    var seconds = value.toFixed(precision);
    if (Number(seconds) < 10) seconds = '0' + seconds;
    var text = hours ? hours + ':' + (minutes < 10 ? '0' : '') + minutes + ':' + seconds :
      minutes ? minutes + ':' + seconds : Number(value).toFixed(precision) + 's';
    return (neg ? '-' : '') + text;
  }
  function surname(n) { var p = String(n).split(' '); return p.length > 1 ? p.slice(1).join(' ') : n; }
  function entryByCar(r, car) { for (var i = 0; i < r.entries.length; i++) if (r.entries[i].car === car) return r.entries[i]; return null; }
  function classifiedSorted(r) { return r.entries.filter(function (e) { return e.status === 'classified'; }).sort(function (a, b) { return a.pos - b.pos; }); }
  function orderedEntries(r) {
    var c = classifiedSorted(r);
    var rest = r.entries.filter(function (e) { return e.status !== 'classified'; }).sort(function (a, b) {
      if (a.status !== b.status) return a.status === 'DNF' ? -1 : 1;
      return (b.stagesCompleted || 0) - (a.stagesCompleted || 0);
    });
    return c.concat(rest);
  }

  function seriesValues(r, car, metric) {
    var p = r.progression[car], e = entryByCar(r, car);
    if (!p || !e) return [];
    switch (metric.id) {
      case 'pos': return p.pos;
      case 'cpos': return p.cpos;
      case 'gap': return p.gap;
      case 'cgap': return p.cgap;
      case 'loss': return p.delta;
      case 'spos': return e.stagePos;
    }
    return [];
  }

  function selectedCars(r, q) {
    var cars;
    if (q.cars != null) cars = q.cars.split(',').filter(function (c) { return entryByCar(r, c); });
    else cars = classifiedSorted(r).slice(0, 5).map(function (e) { return e.car; });
    var seen = {}; return cars.filter(function (c) { if (seen[c]) return false; seen[c] = 1; return true; }).slice(0, PALETTE.length);
  }
  function colorFor(cars, car) { var i = cars.indexOf(car); return i >= 0 ? PALETTE[i % PALETTE.length] : null; }

  function roundGraph(r, q) {
    var metrics = r.metrics;
    var metric = metrics.filter(function (item) { return item.id === q.m; })[0] || metrics[0];
    var cars = selectedCars(r, q);
    var labels = metric.final ? r.labels : r.stages;
    var series = cars.map(function (car) {
      var e = entryByCar(r, car); var vals = seriesValues(r, car, metric).slice(0, labels.length);
      var end = e.status !== 'classified' ? e.status : null;
      var eligibilityNote = e.scoringNote;
      return { key: e.seriesKey,
        label: '#' + car + ' ' + surname(e.driver) + (eligibilityNote ? ' · ' + eligibilityNote : ''), color: colorFor(cars, car),
        values: vals, end: end, entry: e, entryEligibility: eligibilityNote,
        timePrecision: r.timePrecision };
    });
    var chartHtml = series.length ? lineChart({ labels: labels, series: series, kind: metric.kind, finalCol: metric.final, calculatedFromTiming: r.calculatedFromTiming, title: metric.label + ' — ' + r.name, metric: metric }) :
      '<div class="empty">Choose one or more cars to draw the graph.</div>';
    var html = components.graphPanel(r, cars, metric, PALETTE, series, chartHtml,
      cars.length === 2 ? headToHead(r, cars[0], cars[1]) : '', cars.length ? selectedStageTable(r, cars) : '');
    options.pushMount(function () { mountGraphControls(r, cars); });
    return html;
  }

  function mountGraphControls(r, cars) {
    Array.prototype.forEach.call(app.querySelectorAll('.car-btn'), function (b) {
      b.addEventListener('click', function () {
        var car = b.getAttribute('data-car'); var next = cars.slice(); var i = next.indexOf(car);
        if (i >= 0) next.splice(i, 1); else { if (next.length >= PALETTE.length) next.shift(); next.push(car); }
        setQuery({ cars: next.join(',') || ',' });
      });
    });
    Array.prototype.forEach.call(app.querySelectorAll('[data-quick]'), function (b) {
      b.addEventListener('click', function () {
        var k = b.getAttribute('data-quick'); var list;
        var withTimes = function (e) { return e.times.some(function (t) { return t != null; }); };
        if (k === 'top5') list = classifiedSorted(r).slice(0, 5);
        else if (k === 'all') list = orderedEntries(r).filter(withTimes).slice(0, PALETTE.length);
        else if (k === 'none') list = [];
        else list = orderedEntries(r).filter(function (e) { return e.cls === k && withTimes(e); }).slice(0, PALETTE.length);
        setQuery({ cars: list.map(function (e) { return e.car; }).join(',') || ',' });
      });
    });
    Array.prototype.forEach.call(app.querySelectorAll('[data-metric]'), function (b) {
      b.addEventListener('click', function () { setQuery({ m: b.getAttribute('data-metric') }); });
    });
    Array.prototype.forEach.call(app.querySelectorAll('[data-hl]'), function (b) {
      b.addEventListener('mouseenter', function () { highlight(b.getAttribute('data-hl')); });
      b.addEventListener('mouseleave', function () { highlight(null); });
      b.addEventListener('focus', function () { highlight(b.getAttribute('data-hl')); });
      b.addEventListener('blur', function () { highlight(null); });
    });
  }
  function highlight(key) {
    Array.prototype.forEach.call(app.querySelectorAll('.chart .series'), function (g) {
      g.classList.toggle('dim', !!key && g.getAttribute('data-key') !== key);
    });
  }

  /* ---------- charts */
  var charts = {};
  var chartSeq = 0;
  function responsive(drawFn, extraHtml, onMount) {
    var id = 'c' + (++chartSeq);
    charts[id] = { draw: drawFn, onMount: onMount };
    options.pushMount(function () { fitChart(id); });
    return '<div class="chart" id="chart-' + id + '"><div class="svgwrap">' + drawFn(960) + '</div>' + (extraHtml || '') + '</div>';
  }
  function fitChart(id) {
    var el = document.getElementById('chart-' + id); var ch = charts[id]; if (!el || !ch) return;
    var w = Math.round(el.clientWidth);
    if (w > 0 && w !== ch.w) { ch.w = w; el.querySelector('.svgwrap').innerHTML = ch.draw(Math.max(300, w)); }
    if (ch.onMount) ch.onMount(el, ch);
  }
  var resizeTimer = null;
  function resizeCharts() {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () { Object.keys(charts).forEach(fitChart); }, 120);
  }
  function niceStep(span, maxTicks, precision) {
    var steps = [1, 2, 5, 10, 15, 20, 30, 60, 120, 300, 600, 900, 1200, 1800, 3600, 7200];
    if (precision > 1) {
      var fractional = [];
      for (var exp = -precision; exp < 0; exp++) [1, 2, 5].forEach(function (base) {
        fractional.push(base * Math.pow(10, exp));
      });
      steps = fractional.concat(steps);
    }
    for (var i = 0; i < steps.length; i++) if (span / steps[i] <= maxTicks) return steps[i];
    return steps[steps.length - 1];
  }
  function lineChart(cfg) {
    var vals = []; cfg.series.forEach(function (s) { s.values.forEach(function (v) { if (v != null) vals.push(v); }); });
    if (!vals.length) return '<div class="empty">No times for the selected cars in this view.</div>';
    var geo = {};
    function draw(W) {
      var small = W < 620;
      var H = Math.round(Math.max(280, Math.min(440, W * (small ? 0.78 : 0.46))));
      var m = { l: small ? 44 : 58, r: small ? 24 : 30, t: 16, b: 40 };
      var iw = W - m.l - m.r, ih = H - m.t - m.b, n = cfg.labels.length;
      var x = function (i) { return m.l + (n === 1 ? iw / 2 : (i * iw) / (n - 1)); };
      var y, ticks = [], fmt;
      if (cfg.kind === 'rank') {
        var hi = Math.max(3, Math.max.apply(null, vals));
        y = function (v) { return m.t + ((v - 1) / (hi - 1)) * ih; };
        var st = hi <= (small ? 8 : 12) ? 1 : hi <= 24 ? 2 : 5;
        for (var t = 1; t <= hi; t += st) ticks.push(t);
        if (ticks[ticks.length - 1] !== hi) ticks.push(hi);
        fmt = function (v) { return 'P' + v; };
      } else {
        var mx = Math.max.apply(null, vals); if (mx <= 0) mx = 10;
        var timePrecision = cfg.metric && ['gap', 'cgap', 'loss'].indexOf(cfg.metric.id) >= 0 ?
          cfg.series.reduce(function (max, series) { return Math.max(max, series.timePrecision || 1); }, 1) : 1;
        var step = niceStep(mx, small ? 4 : 6, timePrecision); var top = Math.ceil(mx / step) * step;
        y = function (v) { return m.t + (v / top) * ih; };
        for (var tt = 0; tt <= top + 1e-6; tt += step) ticks.push(tt);
        fmt = function (v) { return v === 0 ? '0' : '+' + fmtShort(v, timePrecision); };
      }
      geo.x = x; geo.W = W;
      var rad = small ? 3.5 : 4.5;
      var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" role="img" aria-label="' + esc(cfg.title) + '">';
      if (cfg.finalCol && n > 1) { var fx = x(n - 1), half = (iw / (n - 1)) / 2; s += '<rect class="final-band" x="' + (fx - half * 0.9) + '" y="' + m.t + '" width="' + (half * 0.9 + m.r - 4) + '" height="' + ih + '" rx="6"/>'; }
      s += '<g class="grid">' + ticks.map(function (t) { return '<line x1="' + m.l + '" x2="' + (W - m.r) + '" y1="' + y(t) + '" y2="' + y(t) + '"' + (t === 0 && cfg.kind !== 'rank' ? ' class="zero"' : '') + '/>'; }).join('') + '</g>';
      s += '<g class="axis">' + ticks.map(function (t) { return '<text x="' + (m.l - 8) + '" y="' + (y(t) + 4) + '" text-anchor="end">' + fmt(t) + '</text>'; }).join('');
      var every = small && n > 8 ? 2 : 1;
      s += cfg.labels.map(function (l, i) { if (i % every && i !== n - 1) return ''; return '<text class="lbl" x="' + x(i) + '" y="' + (H - m.b + 22) + '" text-anchor="middle">' + esc(l) + '</text>'; }).join('') + '</g>';
      cfg.series.forEach(function (se) {
        var segs = [], cur = [];
        se.values.forEach(function (v, i) { if (v == null) { if (cur.length) segs.push(cur); cur = []; } else cur.push([x(i), y(v)]); });
        if (cur.length) segs.push(cur);
        s += '<g class="series" data-key="' + esc(se.key) + '">';
        segs.forEach(function (seg) { s += '<path d="' + seg.map(function (p, j) { return (j ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1); }).join('') + '" stroke="' + se.color + '"/>'; });
        se.values.forEach(function (v, i) { if (v != null) s += '<circle cx="' + x(i).toFixed(1) + '" cy="' + y(v).toFixed(1) + '" r="' + rad + '" fill="' + se.color + '"/>'; });
        var last = -1; se.values.forEach(function (v, i) { if (v != null) last = i; });
        if (last >= 0 && se.end && last < n - 1) {
          var lx = x(last), ly = y(se.values[last]);
          s += '<path d="M' + (lx - 6) + ' ' + (ly - 6) + 'L' + (lx + 6) + ' ' + (ly + 6) + 'M' + (lx + 6) + ' ' + (ly - 6) + 'L' + (lx - 6) + ' ' + (ly + 6) + '" stroke="' + se.color + '" stroke-width="3"/>';
          s += '<text x="' + (lx + 9) + '" y="' + (ly - 8) + '" fill="' + se.color + '">' + esc(se.end) + '</text>';
        }
        s += '</g>';
      });
      s += '<line class="cursor" x1="0" x2="0" y1="' + m.t + '" y2="' + (H - m.b) + '" visibility="hidden"/>';
      var colW = n > 1 ? iw / (n - 1) : iw;
      for (var i = 0; i < n; i++) s += '<rect class="hit" data-i="' + i + '" x="' + (x(i) - colW / 2) + '" y="' + m.t + '" width="' + colW + '" height="' + (ih + 30) + '"/>';
      return s + '</svg>';
    }
    return responsive(draw, '<div class="tip" hidden></div>', function (el) { bindLineHover(el, cfg, geo); });
  }
  function bindLineHover(el, cfg, geo) {
    var svg = el.querySelector('svg'), tip = el.querySelector('.tip'), cursor = el.querySelector('.cursor');
    if (!svg || !tip || !cursor) return;
    var metric = cfg.metric;
    function show(i) {
      var rows = cfg.series.map(function (se) { return { se: se, v: se.values[i] }; }).filter(function (o) { return o.v != null; });
      rows.sort(function (a, b) { return a.v - b.v; });
      var label = cfg.finalCol && i === cfg.labels.length - 1 ? (cfg.calculatedFromTiming ?
        'Final (calculated, incl. penalties)' : 'Final (official, incl. penalties)') : 'After ' + cfg.labels[i];
      if (metric.id === 'loss' || metric.id === 'spos') label = cfg.labels[i];
      tip.innerHTML = '<h4>' + esc(label) + '</h4>' + (rows.length ? rows.map(function (o) {
        var val = metric.kind === 'rank' ? 'P' + o.v : (Math.abs(o.v) < 1e-9 ? (metric.id === 'loss' ? 'fastest' : 'leader') :
          '+' + fmtGraphTime(o.v, o.se.timePrecision));
        return '<div class="row"><i style="background:' + o.se.color + '"></i><span>' + esc(o.se.label) + '</span><b>' + val + '</b></div>';
      }).join('') : '<div class="muted">No times</div>');
      var rect = svg.getBoundingClientRect(), scale = rect.width / geo.W, px = geo.x(i) * scale;
      cursor.setAttribute('x1', geo.x(i)); cursor.setAttribute('x2', geo.x(i)); cursor.setAttribute('visibility', 'visible');
      tip.hidden = false;
      var tw = tip.offsetWidth, left = px + 14; if (left + tw > rect.width) left = px - tw - 14; if (left < 0) left = Math.max(0, (rect.width - tw) / 2);
      tip.style.left = left + 'px'; tip.style.top = '8px';
    }
    function hide() { tip.hidden = true; cursor.setAttribute('visibility', 'hidden'); }
    Array.prototype.forEach.call(el.querySelectorAll('.hit'), function (h) {
      var i = +h.getAttribute('data-i');
      h.addEventListener('mouseenter', function () { show(i); });
      h.addEventListener('click', function () { show(i); });
    });
    el.onmouseleave = hide;
  }
  function barChart(cfg) {
    var html = responsive(function (W) { return barSvg(cfg, W).svg; });
    return html + barSvg(cfg, 960).note;
  }
  function barSvg(cfg, W) {
    var threshold = cfg.precision == null ? 0.05 : 0.5 / Math.pow(10, cfg.precision);
    var diffText = cfg.precision == null ? fmtDiff : function (value) { return fmtGraphTime(Math.abs(value), cfg.precision); };
    var small = W < 620;
    var H = small ? 240 : 280, m = { l: small ? 44 : 58, r: 14, t: 26, b: 40 };
    var iw = W - m.l - m.r, ih = H - m.t - m.b, n = cfg.labels.length;
    var vals = cfg.values.filter(function (v) { return v != null; });
    if (!vals.length) return { svg: '<div class="empty">No common stage times.</div>', note: '' };
    var abs = vals.map(Math.abs).filter(function (v) { return v > threshold; }).sort(function (a, b) { return a - b; });
    var mx = Math.max(1, abs.length ? abs[abs.length - 1] : 1);
    var med = abs.length ? abs[Math.floor(abs.length / 2)] : 1;
    var cap = Math.max(10, med * 4);
    var capped = mx > cap * 1.5;
    var lim = capped ? cap : mx;
    var step = niceStep(lim, 3, cfg.precision); var top = Math.ceil(lim / step) * step;
    var y = function (v) { var c = Math.max(-top, Math.min(top, v)); return m.t + ih / 2 - (c / top) * (ih / 2); };
    var bw = Math.min(46, iw / n * 0.6);
    var x = function (i) { return m.l + (i + 0.5) * (iw / n); };
    var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" role="img" aria-label="' + esc(cfg.title) + '" style="--c1:' + cfg.c1 + ';--c2:' + cfg.c2 + '">';
    var ticks = []; for (var t = -top; t <= top + 1e-6; t += step) ticks.push(t);
    s += '<g class="grid">' + ticks.map(function (t) { return '<line x1="' + m.l + '" x2="' + (W - m.r) + '" y1="' + y(t) + '" y2="' + y(t) + '"' + (t === 0 ? ' class="zero"' : '') + '/>'; }).join('') + '</g>';
    s += '<g class="axis">' + ticks.map(function (t) { return '<text x="' + (m.l - 10) + '" y="' + (y(t) + 4) + '" text-anchor="end">' + (t === 0 ? '0' : fmtShort(Math.abs(t))) + '</text>'; }).join('') +
      cfg.labels.map(function (l, i) { return '<text class="lbl" x="' + x(i) + '" y="' + (H - m.b + 22) + '" text-anchor="middle">' + esc(l) + '</text>'; }).join('') + '</g>';
    cfg.values.forEach(function (v, i) {
      if (v == null || Math.abs(v) < threshold) return;
      var y0 = y(0), y1 = y(v), over = Math.abs(v) > top;
      var top_ = Math.min(y0, y1), h = Math.abs(y1 - y0);
      s += '<rect class="' + (v > 0 ? 'bar-pos' : 'bar-neg') + '" x="' + (x(i) - bw / 2) + '" y="' + top_ + '" width="' + bw + '" height="' + h + '" rx="4"><title>' + esc(cfg.labels[i] + ': ' + (v > 0 ? cfg.aName : cfg.bName) + ' quicker by ' + diffText(v)) + '</title></rect>';
      if (over) { var zy = v > 0 ? top_ + 10 : top_ + h - 10; s += '<path d="M' + (x(i) - bw / 2) + ' ' + zy + 'l' + bw / 4 + ' -5l' + bw / 4 + ' 10l' + bw / 4 + ' -10l' + bw / 4 + ' 5" stroke="var(--surface)" stroke-width="3" fill="none"/>'; }
      var ly = v > 0 ? top_ - 6 : top_ + h + 14;
      s += '<text x="' + x(i) + '" y="' + ly + '" text-anchor="middle" style="font-size:' + (small ? 10 : 11.5) + 'px;font-weight:800;fill:' + (v > 0 ? cfg.c1 : cfg.c2) + '">' + diffText(v) + '</text>';
    });
    s += '</svg>';
    return { svg: s, note: capped ? '<p class="small muted" style="margin:2px 6px 0">Bars over ' + fmtShort(top) + ' are cut short (zig-zag); the label shows the full difference.</p>' : '' };
  }

  function headToHead(r, a, b) {
    var A = entryByCar(r, a), B = entryByCar(r, b);
    var round = function (value) { return Number(value.toFixed(r.timePrecision)); };
    var threshold = 0.5 / Math.pow(10, r.timePrecision);
    var diffText = function (value) { return fmtGraphTime(Math.abs(value), r.timePrecision); };
    var timeText = function (value) { return value == null ? '—' : fmtGraphTime(value, r.timePrecision); };
    var stageDiff = r.stages.map(function (s, k) { var ta = A.times[k], tb = B.times[k]; return ta == null || tb == null ? null : round(tb - ta); });
    var pa = r.progression[a], pb = r.progression[b];
    var cum = r.labels.map(function (l, k) { var x = pa.cum[k], z = pb.cum[k]; return x == null || z == null ? null : round(z - x); });
    var aWins = 0, bWins = 0; stageDiff.forEach(function (d) { if (d == null) return; if (d > threshold) aWins++; else if (d < -threshold) bWins++; });
    var finalTxt = 'Official classification — ' + esc(surname(A.driver)) + ': ' + (A.status === 'classified' && A.pos != null ? 'P' + A.pos : esc(A.status)) +
        ', ' + esc(surname(B.driver)) + ': ' + (B.status === 'classified' && B.pos != null ? 'P' + B.pos : esc(B.status)) + '. ' +
        (A.status === 'classified' && B.status === 'classified' && A.total != null && B.total != null ?
          'Official total difference: <b>' + diffText(round(B.total - A.total)) + '</b> (including penalties).' : 'Official total gap unavailable.');
    var cA = PALETTE[0], cB = PALETTE[1];
    return '<div class="card h2h"><div class="chart-title"><h3>Head-to-head</h3><p>Bars show who was quicker on each stage.</p></div>' +
      '<div class="h2h-head"><div class="h2h-side"><b style="color:' + cA + '">#' + esc(A.car) + ' ' + esc(A.driver) + '</b><span>' + esc(A.codriver) + ' · ' + esc(A.vehicle) + '</span></div><div class="h2h-vs">VS</div>' +
      '<div class="h2h-side b"><b style="color:' + cB + '">#' + esc(B.car) + ' ' + esc(B.driver) + '</b><span>' + esc(B.codriver) + ' · ' + esc(B.vehicle) + '</span></div></div>' +
      '<div class="h2h-sum"><b style="color:' + cA + '">' + esc(surname(A.driver)) + '</b> was quicker on ' + aWins + ' stage' + (aWins === 1 ? '' : 's') + ', <b style="color:' + cB + '">' + esc(surname(B.driver)) + '</b> on ' + bWins + '.<br>' + finalTxt + '</div>' +
      barChart({ labels: r.stages, values: stageDiff, c1: cA, c2: cB, aName: surname(A.driver), bName: surname(B.driver), title: 'Stage-by-stage difference', precision: r.timePrecision }) +
      '<div class="table-wrap" style="margin-top:10px;box-shadow:none"><table class="data"><thead><tr><th>Stage</th><th class="num">#' + esc(A.car) + '</th><th class="num">#' + esc(B.car) + '</th><th class="num">Quicker on stage</th><th class="num">Running gap</th></tr></thead><tbody>' +
      r.labels.map(function (l, k) {
        var isFinal = k === r.stages.length;
        var ta = isFinal ? A.total : A.times[k], tb = isFinal ? B.total : B.times[k];
        var d = isFinal ? null : stageDiff[k], c = cum[k];
        function who(v, lead) { if (v == null) return '—'; if (Math.abs(v) < threshold) return 'level'; var nm = v > 0 ? surname(A.driver) : surname(B.driver); return '<span style="color:' + (v > 0 ? cA : cB) + ';font-weight:700">' + esc(nm) + '</span> ' + (lead ? 'ahead by ' : 'by ') + diffText(v); }
        return '<tr><td><b>' + esc(isFinal ? 'Final (incl. pen.)' : l) + '</b></td><td class="num mono">' +
          (isFinal ? esc(A.totalText) : timeText(ta)) + '</td><td class="num mono">' +
          (isFinal ? esc(B.totalText) : timeText(tb)) + '</td><td class="num">' + (isFinal ? '' : who(d, false)) +
          '</td><td class="num">' + who(c, true) + '</td></tr>';
      }).join('') + '</tbody></table></div></div>';
  }

  function selectedStageTable(r, cars) {
    return components.stageTable(r, cars, PALETTE);
  }


    return {
      roundGraph: roundGraph,
      responsive: responsive,
      reset: function () { charts = {}; chartSeq = 0; },
      listen: function () { window.addEventListener('resize', resizeCharts); },
      destroy: function () { window.removeEventListener('resize', resizeCharts); clearTimeout(resizeTimer); }
    };
  }
  var api = { create: create, palette: palette };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.NRPublicGraph = api;
})(typeof window !== 'undefined' ? window : globalThis);
