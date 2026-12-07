// หน้า "กราฟวิเคราะห์" รายเดือน / รายปี (#/stats/2026-12 หรือ #/stats/2026)
// กราฟเป็น SVG ล้วน แตะที่แท่ง/จุดเพื่อดูตัวเลข
const Stats = (() => {
  const SHORT_M = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  const VW = 340;                       // ความกว้าง viewBox ของกราฟ
  const PADL = 34, PADR = 6;            // เว้นซ้ายไว้ให้ตัวเลขแกน
  const sumType = (list, type) => list.filter((t) => t.type === type).reduce((s, t) => s + t.amount, 0);
  const short = (v) => {
    const a = Math.abs(v), s = v < 0 ? '−' : '';
    if (a >= 1e6) return `${s}${+(a / 1e6).toFixed(1)}M`;
    if (a >= 1e3) return `${s}${+(a / 1e3).toFixed(a >= 1e4 ? 0 : 1)}k`;
    return `${s}${Math.round(a)}`;
  };
  // สเกลแกน y ให้เป็นเลขกลมๆ
  const niceMax = (v) => {
    if (v <= 0) return 1;
    const p = 10 ** Math.floor(Math.log10(v));
    for (const m of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * p >= v) return m * p;
    return 10 * p;
  };
  const tip = (lines) => esc(lines.join('|'));
  const yearOf = (ym) => ym.slice(0, 4);
  const thYear = (y) => +y + 543;

  function grid(h, top, max, min = 0) {
    // เส้นตาราง 3 เส้น + ตัวเลขแกน (จางๆ)
    let s = '';
    const steps = min < 0 ? [max, 0, min] : [max, max / 2, 0];
    const y = (v) => top + ((max - v) / (max - min)) * h;
    for (const v of steps) {
      s += `<line x1="${PADL}" x2="${VW - PADR}" y1="${y(v)}" y2="${y(v)}" class="${v === 0 ? 'axis' : 'gridl'}"/>`;
      s += `<text x="${PADL - 5}" y="${y(v) + 3.5}" class="tick" text-anchor="end">${short(v)}</text>`;
    }
    return s;
  }

  /* ---------- รายเดือน ---------- */
  function monthData(ym) {
    const list = Money.txnsOf(ym);
    const days = Money.lastDay(ym);
    const daily = Array.from({ length: days }, () => 0);
    for (const t of list) if (t.type === 'expense') daily[+t.date.slice(8) - 1] += t.amount;
    const cur = Money.curMonth();
    const passed = ym < cur ? days : ym === cur ? +today().slice(8) : 0;
    const expense = sumType(list, 'expense'), income = sumType(list, 'income');
    const byCat = (l) => {
      const m = new Map();
      for (const t of l) if (t.type === 'expense') m.set(t.categoryId, (m.get(t.categoryId) || 0) + t.amount);
      return m;
    };
    const now = byCat(list), prev = byCat(Money.txnsOf(Money.shiftMonth(ym, -1)));
    const cats = [...new Set([...now.keys(), ...prev.keys()])]
      .map((id) => ({ cat: Money.catOf(id), now: now.get(id) || 0, prev: prev.get(id) || 0 }))
      .sort((a, b) => b.now - a.now || b.prev - a.prev);
    return { ym, days, daily, passed, income, expense, cats, prevExpense: [...prev.values()].reduce((s, v) => s + v, 0) };
  }

  function dailyChart(d) {
    const H = 150, top = 10, h = H - top - 22;
    const max = niceMax(Math.max(...d.daily, 1));
    const pw = VW - PADL - PADR, slot = pw / d.days, bw = Math.max(3, slot - 2);
    const avg = d.passed ? d.daily.slice(0, d.passed).reduce((s, v) => s + v, 0) / d.passed : 0;
    let s = grid(h, top, max);
    d.daily.forEach((v, i) => {
      const x = PADL + i * slot + (slot - bw) / 2;
      const bh = (v / max) * h;
      const label = `${i + 1} ${SHORT_M[+d.ym.slice(5) - 1]}`;
      if (v > 0) s += `<path d="${barPath(x, top + h - bh, bw, bh, 2)}" class="bar-out"/>`;
      // พื้นที่แตะกว้างกว่าแท่ง
      s += `<rect x="${PADL + i * slot}" y="${top}" width="${slot}" height="${h}" class="hit" data-tip="${tip([label, v ? `จ่าย ${fmt(v)}` : 'ไม่มีรายจ่าย'])}"/>`;
      if (i === 0 || (i + 1) % 5 === 0 || i === d.days - 1 && (i + 1) % 5 > 2)
        s += `<text x="${PADL + i * slot + slot / 2}" y="${H - 6}" class="tick" text-anchor="middle">${i + 1}</text>`;
    });
    if (avg > 0) {
      const ay = top + h - (avg / max) * h;
      s += `<line x1="${PADL}" x2="${VW - PADR}" y1="${ay}" y2="${ay}" class="avg-line"/>`;
      s += `<text x="${VW - PADR}" y="${ay - 4}" class="avg-label" text-anchor="end">เฉลี่ย ${short(avg)}</text>`;
    }
    return { svg: svgWrap(s, H, 'รายจ่ายรายวัน'), avg };
  }

  function renderMonth(ym) {
    const d = monthData(ym);
    const net = d.income - d.expense;
    const rate = d.income > 0 ? Math.round((net / d.income) * 100) : null;
    const ch = dailyChart(d);
    const maxDay = Math.max(...d.daily);
    const maxIdx = d.daily.indexOf(maxDay);
    const spentDays = d.daily.slice(0, d.passed || d.days).filter((v) => v > 0).length;
    const diff = d.expense - d.prevExpense;

    const catRows = d.cats.slice(0, 10).map((c) => {
      const dv = c.now - c.prev;
      const chg = !c.prev ? `<span class="chg new">ใหม่</span>`
        : !dv ? `<span class="chg">เท่าเดิม</span>`
        : `<span class="chg ${dv > 0 ? 'up' : 'down'}">${ico(dv > 0 ? 'arrow-up-right' : 'arrow-down-left')}${fmt(Math.abs(dv))}</span>`;
      return `<div class="cmp-row">
        <span class="cmp-dot" style="background:${c.cat.color}"></span>
        <span class="cmp-name">${esc(c.cat.name)}</span>
        <span class="cmp-amt">${fmt(c.now)}</span>${chg}
      </div>`;
    }).join('');

    return `
      ${tiles([
        ['รายรับ', `+${fmt(d.income)}`, 'in'],
        ['รายจ่าย', `−${fmt(d.expense)}`, 'out'],
        ['คงเหลือ', `${net < 0 ? '−' : ''}${fmt(Math.abs(net))}`, net < 0 ? 'out' : ''],
        ['ออมได้', rate === null ? '–' : `${rate}%`, '', rate === null ? 'ยังไม่มีรายรับ' : 'ของรายรับ'],
      ])}
      <section class="card chart-card">
        <div class="chart-head"><h3>รายจ่ายรายวัน</h3><span class="muted small">${ch.avg ? `เฉลี่ย ${fmt(Math.round(ch.avg))}/วัน` : ''}</span></div>
        ${d.expense ? ch.svg : '<p class="muted small chart-empty">ยังไม่มีรายจ่ายในเดือนนี้</p>'}
        ${d.expense ? `<div class="chart-notes">
          <span>วันที่จ่ายมากสุด <b>${maxIdx + 1} ${SHORT_M[+ym.slice(5) - 1]}</b> ${fmt(maxDay)}</span>
          <span>มีรายจ่าย <b>${spentDays}</b> จาก ${d.passed || d.days} วัน</span>
        </div>` : ''}
      </section>
      <section class="card chart-card">
        <div class="chart-head"><h3>เทียบกับเดือนก่อน</h3>
          <span class="muted small">${d.prevExpense ? `รวม ${diff > 0 ? 'มากกว่า' : diff < 0 ? 'น้อยกว่า' : 'เท่ากับ'}เดิม${diff ? ` ${fmt(Math.abs(diff))}` : ''}` : 'เดือนก่อนไม่มีข้อมูล'}</span></div>
        ${catRows || '<p class="muted small chart-empty">ยังไม่มีรายจ่าย</p>'}
      </section>`;
  }

  /* ---------- รายปี ---------- */
  function yearData(y) {
    const cur = Money.curMonth();
    const months = Array.from({ length: 12 }, (_, i) => {
      const ym = `${y}-${String(i + 1).padStart(2, '0')}`;
      const l = Money.txnsOf(ym);
      return { ym, i, income: sumType(l, 'income'), expense: sumType(l, 'expense'), future: ym > cur, count: l.length };
    });
    const list = state.txns.filter((t) => t.date.startsWith(y));
    const m = new Map();
    for (const t of list) if (t.type === 'expense') m.set(t.categoryId, (m.get(t.categoryId) || 0) + t.amount);
    const cats = [...m].map(([id, v]) => ({ cat: Money.catOf(id), v })).sort((a, b) => b.v - a.v);

    // เงินออมสะสม ณ สิ้นแต่ละเดือน (เป้าออม + ลงทุน ที่นับรวม คิดจากยอดฝาก-ถอน)
    const ids = new Set(state.goals.filter((g) => !g.excludeTotal && !isAccrue(g) && ['saving', 'invest'].includes(goalType(g))).map((g) => g.id));
    const ent = state.entries.filter((e) => ids.has(e.goalId));
    const savings = ids.size ? months.map((mo) => (mo.future ? null : ent.filter((e) => e.date <= `${mo.ym}-31`).reduce((s, e) => s + signed(e), 0))) : null;
    return { y, months, cats, savings };
  }

  function barPath(x, y, w, h, r) {
    // แท่งมุมโค้งเฉพาะด้านบน ฐานตรง
    r = Math.min(r, w / 2, h);
    if (h <= 0) return '';
    return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
  }
  function barPathDown(x, y, w, h, r) {
    r = Math.min(r, w / 2, h);
    if (h <= 0) return '';
    return `M${x},${y}V${y + h - r}Q${x},${y + h} ${x + r},${y + h}H${x + w - r}Q${x + w},${y + h} ${x + w},${y + h - r}V${y}Z`;
  }
  const svgWrap = (inner, H, label) =>
    `<div class="chart"><svg viewBox="0 0 ${VW} ${H}" role="img" aria-label="${label}">${inner}</svg><div class="chart-tip" hidden></div></div>`;

  function incomeExpenseChart(d) {
    const H = 170, top = 10, h = H - top - 22;
    const max = niceMax(Math.max(...d.months.map((m) => Math.max(m.income, m.expense)), 1));
    const pw = VW - PADL - PADR, slot = pw / 12, bw = Math.min(10, (slot - 6) / 2);
    let s = grid(h, top, max);
    for (const m of d.months) {
      const x0 = PADL + m.i * slot + (slot - bw * 2 - 2) / 2;
      const hi = (m.income / max) * h, he = (m.expense / max) * h;
      if (hi) s += `<path d="${barPath(x0, top + h - hi, bw, hi, 3)}" class="bar-in"/>`;
      if (he) s += `<path d="${barPath(x0 + bw + 2, top + h - he, bw, he, 3)}" class="bar-out"/>`;
      const net = m.income - m.expense;
      s += `<rect x="${PADL + m.i * slot}" y="${top}" width="${slot}" height="${h}" class="hit" data-tip="${tip([`${SHORT_M[m.i]} ${thYear(d.y)}`, `รายรับ +${fmt(m.income)}`, `รายจ่าย −${fmt(m.expense)}`, `คงเหลือ ${net < 0 ? '−' : ''}${fmt(Math.abs(net))}`])}"/>`;
      s += `<text x="${PADL + m.i * slot + slot / 2}" y="${H - 6}" class="tick" text-anchor="middle">${SHORT_M[m.i].replace('.', '').slice(0, 3)}</text>`;
    }
    return svgWrap(s, H, 'รายรับและรายจ่ายรายเดือน');
  }

  function netChart(d) {
    const H = 140, top = 10, h = H - top - 22;
    const nets = d.months.map((m) => m.income - m.expense);
    const hiV = niceMax(Math.max(...nets, 0)), loV = -niceMax(Math.max(...nets.map((v) => -v), 0));
    const max = Math.max(...nets) > 0 ? hiV : 0, min = Math.min(...nets) < 0 ? loV : 0;
    const top2 = max === 0 && min === 0 ? 1 : max;
    const span = top2 - min;
    const y0 = top + (top2 / span) * h;
    const pw = VW - PADL - PADR, slot = pw / 12, bw = Math.min(14, slot - 6);
    let s = grid(h, top, top2, min);
    d.months.forEach((m, i) => {
      const v = nets[i], x = PADL + i * slot + (slot - bw) / 2, bh = (Math.abs(v) / span) * h;
      if (v > 0) s += `<path d="${barPath(x, y0 - bh, bw, bh, 3)}" class="bar-pos"/>`;
      if (v < 0) s += `<path d="${barPathDown(x, y0, bw, bh, 3)}" class="bar-neg"/>`;
      s += `<rect x="${PADL + i * slot}" y="${top}" width="${slot}" height="${h}" class="hit" data-tip="${tip([`${SHORT_M[i]} ${thYear(d.y)}`, m.count ? `คงเหลือ ${v < 0 ? '−' : '+'}${fmt(Math.abs(v))}` : 'ไม่มีรายการ'])}"/>`;
      s += `<text x="${PADL + i * slot + slot / 2}" y="${H - 6}" class="tick" text-anchor="middle">${SHORT_M[i].replace('.', '').slice(0, 3)}</text>`;
    });
    return svgWrap(s, H, 'คงเหลือแต่ละเดือน');
  }

  function savingsChart(d) {
    const H = 150, top = 14, h = H - top - 22;
    const vals = d.savings;
    const known = vals.filter((v) => v !== null);
    if (!known.length) return '';
    const max = niceMax(Math.max(...known, 1)), min = Math.min(0, ...known);
    const pw = VW - PADL - PADR, slot = pw / 12;
    const X = (i) => PADL + i * slot + slot / 2, Y = (v) => top + ((max - v) / (max - min)) * h;
    let s = grid(h, top, max, min < 0 ? -niceMax(-min) : 0);
    const pts = vals.map((v, i) => (v === null ? null : [X(i), Y(v)])).filter(Boolean);
    if (pts.length > 1) {
      s += `<path d="M${pts[0][0]},${Y(Math.max(0, min))} ${pts.map((p) => `L${p[0]},${p[1]}`).join(' ')} L${pts[pts.length - 1][0]},${Y(Math.max(0, min))}Z" class="area"/>`;
      s += `<path d="M${pts.map((p) => `${p[0]},${p[1]}`).join(' L')}" class="line"/>`;
    }
    const last = pts.length - 1;
    vals.forEach((v, i) => {
      if (v !== null) {
        s += `<circle cx="${X(i)}" cy="${Y(v)}" r="4" class="dot"/>`;
        s += `<rect x="${PADL + i * slot}" y="${top}" width="${slot}" height="${h}" class="hit" data-tip="${tip([`สิ้น ${SHORT_M[i]} ${thYear(d.y)}`, `เงินออม ${fmt(v)}`])}"/>`;
      }
      s += `<text x="${X(i)}" y="${H - 6}" class="tick" text-anchor="middle">${SHORT_M[i].replace('.', '').slice(0, 3)}</text>`;
    });
    // ป้ายตัวเลขเฉพาะจุดล่าสุด
    if (last >= 0) s += `<text x="${Math.min(pts[last][0], VW - PADR - 2)}" y="${pts[last][1] - 9}" class="pt-label" text-anchor="${pts[last][0] > VW - 60 ? 'end' : 'middle'}">${short(known[known.length - 1])}</text>`;
    return svgWrap(s, H, 'เงินออมสะสม');
  }

  function renderYear(y) {
    const d = yearData(y);
    const inc = d.months.reduce((s, m) => s + m.income, 0), exp = d.months.reduce((s, m) => s + m.expense, 0);
    const active = d.months.filter((m) => m.count);
    const avgExp = active.length ? exp / active.length : 0;
    const top = active.length ? active.reduce((a, b) => (b.expense > a.expense ? b : a)) : null;
    const net = inc - exp;
    const maxCat = d.cats.length ? d.cats[0].v : 1;
    const shownCats = d.cats.length > 8 ? [...d.cats.slice(0, 7), { cat: { name: `อื่นๆ (${d.cats.length - 7} หมวด)`, color: '#94a3b8' }, v: d.cats.slice(7).reduce((s, c) => s + c.v, 0) }] : d.cats;

    const table = d.months.filter((m) => m.count).map((m) => {
      const n = m.income - m.expense;
      return `<tr><td>${SHORT_M[m.i]}</td><td class="in">+${fmt(m.income)}</td><td class="out">−${fmt(m.expense)}</td><td class="${n < 0 ? 'out' : ''}">${n < 0 ? '−' : ''}${fmt(Math.abs(n))}</td></tr>`;
    }).join('');

    return `
      ${tiles([
        ['รายรับทั้งปี', `+${fmt(inc)}`, 'in'],
        ['รายจ่ายทั้งปี', `−${fmt(exp)}`, 'out'],
        ['คงเหลือทั้งปี', `${net < 0 ? '−' : ''}${fmt(Math.abs(net))}`, net < 0 ? 'out' : ''],
        ['จ่ายเฉลี่ย/เดือน', fmt(Math.round(avgExp)), '', active.length ? `จาก ${active.length} เดือนที่มีข้อมูล` : ''],
      ])}
      ${!active.length ? '<section class="card chart-card"><p class="muted small chart-empty">ปีนี้ยังไม่มีรายการ</p></section>' : `
      <section class="card chart-card">
        <div class="chart-head"><h3>รายรับ-รายจ่ายรายเดือน</h3>
          <span class="legend"><i class="lg-in"></i>รายรับ <i class="lg-out"></i>รายจ่าย</span></div>
        ${incomeExpenseChart(d)}
        ${top ? `<div class="chart-notes"><span>เดือนที่จ่ายมากสุด <b>${SHORT_M[top.i]}</b> ${fmt(top.expense)}</span></div>` : ''}
      </section>
      <section class="card chart-card">
        <div class="chart-head"><h3>คงเหลือแต่ละเดือน</h3><span class="muted small">รายรับ − รายจ่าย</span></div>
        ${netChart(d)}
      </section>
      ${d.savings ? `<section class="card chart-card">
        <div class="chart-head"><h3>เงินออมสะสม</h3><span class="muted small">ยอด ณ สิ้นเดือน</span></div>
        ${savingsChart(d)}
      </section>` : ''}
      <section class="card chart-card">
        <div class="chart-head"><h3>รายจ่ายตามหมวดทั้งปี</h3></div>
        ${shownCats.map((c) => `
          <div class="ycat">
            <div class="ycat-top"><span class="cmp-dot" style="background:${c.cat.color}"></span><span class="cmp-name">${esc(c.cat.name)}</span>
              <span class="muted small">${exp ? Math.round((c.v / exp) * 100) : 0}%</span><span class="cmp-amt">${fmt(c.v)}</span></div>
            <div class="ycat-bar"><div style="width:${Math.max(1.5, (c.v / maxCat) * 100)}%"></div></div>
          </div>`).join('') || '<p class="muted small chart-empty">ยังไม่มีรายจ่าย</p>'}
      </section>
      <section class="card chart-card">
        <div class="chart-head"><h3>ตารางรายเดือน</h3></div>
        <table class="ytable"><thead><tr><th>เดือน</th><th>รายรับ</th><th>รายจ่าย</th><th>คงเหลือ</th></tr></thead><tbody>${table}</tbody></table>
      </section>`}`;
  }

  const tiles = (items) => `<div class="stat-grid">${items.map(([k, v, cls, sub]) =>
    `<div class="card stat-tile"><div class="k">${k}</div><div class="v amt ${cls}">${v}</div>${sub ? `<div class="s">${sub}</div>` : ''}</div>`).join('')}</div>`;

  function render(r) {
    const isYear = r.kind === 'year';
    const cur = Money.curMonth();
    const key = r.key;
    const prev = isYear ? String(+key - 1) : Money.shiftMonth(key, -1);
    const next = isYear ? String(+key + 1) : Money.shiftMonth(key, 1);
    const canNext = isYear ? next <= yearOf(cur) : next <= cur;
    return `
      <div class="segmented stats-mode">
        <label><input type="radio" name="statsMode" data-stats-go="#/stats/${isYear ? `${key}-${key === yearOf(cur) ? cur.slice(5) : '12'}` : key}" ${isYear ? '' : 'checked'}/><span>รายเดือน</span></label>
        <label><input type="radio" name="statsMode" data-stats-go="#/stats/${isYear ? key : yearOf(key)}" ${isYear ? 'checked' : ''}/><span>รายปี</span></label>
      </div>
      <div class="month-nav">
        <button class="icon-btn" data-stats-go="#/stats/${prev}" aria-label="ก่อนหน้า">${ico('chevron-left')}</button>
        <h2>${isYear ? `ปี ${thYear(key)}` : fmtMonth(key)}</h2>
        <button class="icon-btn" data-stats-go="#/stats/${next}" aria-label="ถัดไป" ${canNext ? '' : 'disabled'}>${ico('chevron-right')}</button>
      </div>
      ${isYear ? renderYear(key) : renderMonth(key)}`;
  }

  // แตะแท่ง/จุด → กล่องตัวเลข, แตะที่อื่น → ซ่อน
  function showTip(hit) {
    const chart = hit.closest('.chart');
    const box = chart.querySelector('.chart-tip');
    document.querySelectorAll('.chart-tip').forEach((t) => { if (t !== box) t.hidden = true; });
    document.querySelectorAll('.hit.on').forEach((h) => h.classList.remove('on'));
    hit.classList.add('on');
    const [title, ...rest] = hit.dataset.tip.split('|');
    box.innerHTML = `<b>${esc(title)}</b>${rest.map((l) => `<div>${esc(l)}</div>`).join('')}`;
    box.hidden = false;
    const cr = chart.getBoundingClientRect(), hr = hit.getBoundingClientRect();
    const bw = box.offsetWidth;
    let left = hr.left - cr.left + hr.width / 2 - bw / 2;
    left = Math.max(0, Math.min(cr.width - bw, left));
    box.style.left = `${left}px`;
  }
  document.getElementById('app').addEventListener('click', (ev) => {
    const go = ev.target.closest('[data-stats-go]');
    if (go) { if (!go.disabled) location.replace(go.dataset.statsGo); return; }
    const hit = ev.target.closest('.chart .hit');
    if (hit) return showTip(hit);
    if (!ev.target.closest('.chart-tip')) {
      document.querySelectorAll('.chart-tip').forEach((t) => (t.hidden = true));
      document.querySelectorAll('.hit.on').forEach((h) => h.classList.remove('on'));
    }
  });

  return { render, monthData, yearData };
})();
