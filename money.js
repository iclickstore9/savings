'use strict';
/* ================= รายรับ-รายจ่าย =================
 * ข้อมูล (ซิงก์ผ่าน cloud.js เหมือน goals/entries):
 *   txns       { id, type:'income'|'expense', amount, categoryId, date, note,
 *                recurringId?, period?, goalEntryId?, createdAt, updatedAt }
 *   categories { id, type, name, icon, color, createdAt }
 *   recurring  { id, type, name, amount, categoryId, day, startMonth, skips[], createdAt }
 *   daily      { id, name, categoryId, mode:'avg'|'fixed', amount, skips[YYYY-MM-DD], createdAt }
 *              รายจ่ายรายวัน — ขึ้นเฉพาะเมื่อเปิดในตั้งค่า (plans doc id 'settings', dailyOn)
 * โหลดก่อน app.js — ใช้ state/ico/fmt/save/render ของ app.js ตอนถูกเรียกเท่านั้น
 */
window.Money = (() => {
  const SAVING_CAT = 'c-saving';
  const DEBT_CAT = 'c-debt';
  const DEFAULT_CATEGORIES = [
    ['c-food', 'expense', 'อาหาร', 'utensils', '#ea580c'],
    ['c-travel', 'expense', 'เดินทาง', 'bus', '#2563eb'],
    ['c-home', 'expense', 'บ้าน/ค่าเช่า', 'house', '#0f766e'],
    ['c-bills', 'expense', 'น้ำ ไฟ เน็ต', 'zap', '#ca8a04'],
    ['c-debt', 'expense', 'ผ่อน/หนี้', 'credit-card', '#dc2626'],
    ['c-insure', 'expense', 'ประกัน', 'shield-check', '#7c3aed'],
    ['c-shop', 'expense', 'ช้อปปิ้ง', 'shopping-bag', '#db2777'],
    ['c-health', 'expense', 'สุขภาพ', 'heart-pulse', '#16a34a'],
    ['c-fun', 'expense', 'บันเทิง', 'gamepad-2', '#7c3aed'],
    [SAVING_CAT, 'expense', 'เงินออม', 'piggy-bank', '#0f766e'],
    ['c-other', 'expense', 'อื่นๆ', 'circle-ellipsis', '#64748b'],
    ['c-salary', 'income', 'เงินเดือน', 'briefcase', '#16a34a'],
    ['c-side', 'income', 'รายได้เสริม', 'coins', '#0f766e'],
    ['c-bonus', 'income', 'โบนัส', 'gift', '#ca8a04'],
    ['c-inc-other', 'income', 'รายรับอื่นๆ', 'wallet', '#64748b'],
  ];
  const CAT_ICONS = [
    'utensils', 'coffee', 'bus', 'fuel', 'car', 'house', 'zap', 'wifi', 'credit-card', 'landmark',
    'shield-check', 'shopping-bag', 'shirt', 'heart-pulse', 'dumbbell', 'gamepad-2', 'book-open', 'graduation-cap', 'baby', 'paw-print',
    'users', 'gift', 'plane', 'smartphone', 'receipt', 'piggy-bank', 'briefcase', 'coins', 'banknote', 'hand-coins',
    'wallet', 'sparkles', 'circle-ellipsis',
  ];
  const CAT_COLORS = ['#0f766e', '#2563eb', '#7c3aed', '#db2777', '#dc2626', '#ea580c', '#ca8a04', '#16a34a', '#64748b'];

  const q = (s) => document.querySelector(s);
  const curMonth = () => today().slice(0, 7);
  const pad = (n) => String(n).padStart(2, '0');
  const shiftMonth = (ym, d) => {
    const [y, m] = ym.split('-').map(Number);
    const dt = new Date(y, m - 1 + d, 1);
    return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}`;
  };
  const lastDay = (ym) => {
    const [y, m] = ym.split('-').map(Number);
    return new Date(y, m, 0).getDate();
  };
  const dateInMonth = (ym, day) => `${ym}-${pad(Math.min(Math.max(1, day), lastDay(ym)))}`;
  const fmtDay = (iso) => new Date(iso + 'T00:00:00').toLocaleDateString('th-TH', { weekday: 'short', day: 'numeric', month: 'short' });
  const round2 = (v) => Math.round(parseFloat(v) * 100) / 100;

  const catById = (id) => state.categories.find((c) => c.id === id);
  const catOf = (id) => catById(id) || { id, name: 'ไม่มีหมวด', icon: 'circle-ellipsis', color: '#64748b' };
  const catsOfType = (type) => state.categories.filter((c) => c.type === type);
  const catBadge = (c, cls = 'sm') =>
    `<div class="goal-emoji ${cls}" style="background:${c.color}1f;color:${c.color}">${ico(c.icon)}</div>`;
  // หมวด "เงินออม" → เป้าออม/ลงทุน · หมวด "ผ่อน/หนี้" → เป้าหนี้ · รายจ่ายหมวดอื่น → เชื่อมได้ทุกเป้า (ค่าเริ่มต้นไม่เชื่อม)
  const goalsForCat = (catId) =>
    catId === SAVING_CAT ? state.goals.filter((g) => goalType(g) !== 'debt')
      : catId === DEBT_CAT ? state.goals.filter((g) => goalType(g) === 'debt')
        : state.goals;
  const autoPickCat = (catId) => catId === SAVING_CAT || catId === DEBT_CAT;
  const canLink = (t, g) => t.type === 'expense' && !!g && goalsForCat(t.categoryId).includes(g);
  const linkedEntry = (t) => (t.goalEntryId ? state.entries.find((e) => e.id === t.goalEntryId) : null);
  const goalName = (id) => goalById(id)?.name;
  const goalOptions = (selected, list) =>
    '<option value="">ไม่เชื่อมเป้า</option>' +
    list.map((g) => `<option value="${g.id}" ${g.id === selected ? 'selected' : ''}>${esc(g.name)}</option>`).join('');
  const entryNoteOf = (t) => {
    const base = t.categoryId === DEBT_CAT ? 'จ่ายงวด' : '';
    return t.note ? `${t.note} (จากรายรับรายจ่าย)` : `${base ? base + ' ' : ''}(จากรายรับรายจ่าย)`;
  };

  // ผูก/ย้าย/ยกเลิก ยอดฝากในเป้าออมให้ตรงกับรายจ่ายหมวดเงินออม
  function linkTxnToGoal(t, goalId) {
    const existing = linkedEntry(t);
    if (!goalId || !canLink(t, goalById(goalId))) {
      if (existing) state.entries = state.entries.filter((e) => e.id !== existing.id);
      delete t.goalEntryId;
      return;
    }
    if (existing) {
      Object.assign(existing, { goalId, amount: t.amount, date: t.date });
    } else {
      const e = { id: uid(), createdAt: Date.now(), goalId, type: 'in', amount: t.amount, date: t.date, note: entryNoteOf(t), txnId: t.id };
      state.entries.push(e);
      t.goalEntryId = e.id;
    }
  }

  const txnsOf = (ym) => state.txns.filter((t) => t.date.startsWith(ym));
  const sumType = (list, type) => list.filter((t) => t.type === type).reduce((s, t) => s + t.amount, 0);

  /* ---------- หมวดตั้งต้น ---------- */
  function ensureCategories() {
    if (state.catSeeded) return;
    const have = new Set(state.categories.map((c) => c.id));
    DEFAULT_CATEGORIES.forEach(([id, type, name, icon, color], i) => {
      if (!have.has(id)) state.categories.push({ id, type, name, icon, color, createdAt: i + 1 });
    });
    state.catSeeded = true;
    save();
  }
  function ensureSavingCat() {
    if (catById(SAVING_CAT)) return;
    const d = DEFAULT_CATEGORIES.find((c) => c[0] === SAVING_CAT);
    state.categories.push({ id: d[0], type: d[1], name: d[2], icon: d[3], color: d[4], createdAt: Date.now() });
  }

  /* ---------- รายการประจำที่รอยืนยัน ---------- */
  function pendingOf(ym) {
    if (ym > curMonth()) return [];
    return state.recurring
      .filter((r) => ym >= (r.startMonth || '0000-00'))
      .filter((r) => !(r.skips || []).includes(ym))
      .filter((r) => !state.txns.some((t) => t.recurringId === r.id && t.period === ym))
      .sort((a, b) => a.day - b.day);
  }

  /* ================= หน้าจอเดือน ================= */
  let filterCat = null;
  let lastMonth = null;

  function renderMoney(ym) {
    if (ym !== lastMonth) filterCat = null;
    lastMonth = ym;
    const list = txnsOf(ym);
    const income = sumType(list, 'income');
    const expense = sumType(list, 'expense');
    const balance = income - expense;
    const prevList = txnsOf(shiftMonth(ym, -1));
    const prevExpense = sumType(prevList, 'expense');
    const pending = pendingOf(ym);

    let compare = '';
    if (prevList.length && expense > 0) {
      const d = expense - prevExpense;
      const pct = prevExpense ? Math.round((Math.abs(d) / prevExpense) * 100) : null;
      compare = d === 0
        ? 'รายจ่ายเท่ากับเดือนก่อน'
        : `รายจ่าย${d > 0 ? 'มากกว่า' : 'น้อยกว่า'}เดือนก่อน ${fmt(Math.abs(d))}${pct !== null ? ` (${d > 0 ? '+' : '−'}${pct}%)` : ''}`;
      compare = `<div class="ms-compare ${d > 0 ? 'up' : 'down'}">${ico(d > 0 ? 'trending-up' : 'arrow-down-left')} ${compare}</div>`;
    }

    // เดือนปัจจุบัน: คงเหลือ ÷ จำนวนวันที่เหลือ (รวมวันนี้)
    let perDay = '';
    if (ym === curMonth()) {
      const daysLeft = lastDay(ym) - parseInt(today().slice(8), 10) + 1;
      const pendNet = pending.reduce((s, r) => s + (r.type === 'income' ? r.amount : -r.amount), 0);
      const after = balance + pendNet;
      const main = balance > 0
        ? `เฉลี่ยใช้ได้วันละ <b>${fmt(Math.floor(balance / daysLeft))}</b> · เหลือ ${daysLeft} วัน`
        : `คงเหลือหมดแล้ว · เหลืออีก ${daysLeft} วัน`;
      const sub = pending.length && pendNet !== 0
        ? `<div class="ms-avg-sub">ถ้ารวมรายการประจำที่ยังไม่ยืนยัน: ${after > 0 ? `วันละ ${fmt(Math.floor(after / daysLeft))}` : 'ไม่พอใช้'}</div>`
        : '';
      perDay = `<div class="ms-avg">${ico('calendar-clock')}<div><div>${main}</div>${sub}</div></div>`;
    }

    // รายจ่ายตามหมวด — แท่งแนวนอนเรียงมาก→น้อย สีเดียว
    const byCat = {};
    for (const t of list) if (t.type === 'expense') byCat[t.categoryId] = (byCat[t.categoryId] || 0) + t.amount;
    const rows = Object.entries(byCat).sort((a, b) => b[1] - a[1]);
    const max = rows.length ? rows[0][1] : 0;
    const bars = rows
      .map(([id, amt]) => {
        const c = catOf(id);
        const pct = expense ? (amt / expense) * 100 : 0;
        return `
        <button class="cat-bar-row ${filterCat === id ? 'sel' : ''}" data-mact="filter" data-id="${esc(id)}" aria-label="${esc(c.name)} ${fmt(amt)} ${pct.toFixed(0)}%">
          ${catBadge(c)}
          <div class="cbr-main">
            <div class="cbr-top"><span class="cbr-name">${esc(c.name)}</span><span class="cbr-amt">${fmt(amt)}</span></div>
            <div class="cbr-track"><div class="cbr-bar" style="width:${Math.max(2, (amt / max) * 100)}%"></div><span class="cbr-pct">${pct < 1 ? '<1' : Math.round(pct)}%</span></div>
          </div>
        </button>`;
      })
      .join('');

    const shown = filterCat ? list.filter((t) => t.categoryId === filterCat) : list;
    const byDate = {};
    for (const t of [...shown].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt)) (byDate[t.date] ||= []).push(t);
    // รายรับที่ปักเป็น "รายการแรกของเดือน" → หัวข้อ "ต้นเดือน" บนสุด
    const pinned = shown.filter((t) => t.first).sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt);
    for (const t of pinned) {
      const items = byDate[t.date];
      items.splice(items.indexOf(t), 1);
      if (!items.length) delete byDate[t.date];
    }
    const pinnedNet = pinned.reduce((s, t) => s + (t.type === 'income' ? t.amount : -t.amount), 0);
    const pinnedHtml = pinned.length ? `
        <div class="month-head"><span>${ico('pin')} ต้นเดือน</span><span>${pinnedNet >= 0 ? '+' : '−'}${fmt(Math.abs(pinnedNet))}</span></div>
        <div class="card entry-list">${pinned.map((t) => txnRow(t, true)).join('')}</div>` : '';
    const history = pinnedHtml + Object.entries(byDate)
      .map(([d, items]) => {
        const net = items.reduce((s, t) => s + (t.type === 'income' ? t.amount : -t.amount), 0);
        return `
        <div class="month-head"><span>${fmtDay(d)}</span><span>${net >= 0 ? '+' : '−'}${fmt(Math.abs(net))}</span></div>
        <div class="card entry-list">${items.map(txnRow).join('')}</div>`;
      })
      .join('');

    const dailyList = ym === curMonth() ? pendingDaily() : [];
    const dailyHtml = dailyList.length ? `
      <div class="section-title">
        <h2>รายจ่ายวันนี้ <span class="count">${dailyList.length}</span></h2>
        <button class="link-btn" data-mact="recurring">ตั้งค่า</button>
      </div>
      <p class="swipe-hint">ยืนยัน หรือแก้ยอดก่อนลง · ปัดซ้ายถ้าวันนี้ไม่มี</p>
      <div class="card entry-list">${dailyList.map(dailyRow).join('')}</div>` : '';
    const pendingHtml = pending.length ? `
      <div class="section-title">
        <h2>รายการประจำรอยืนยัน <span class="count">${pending.length}</span></h2>
        <button class="link-btn" data-mact="recurring">จัดการ</button>
      </div>
      <p class="swipe-hint">ปัดซ้ายที่รายการเพื่อข้ามเดือนนี้</p>
      <div class="card entry-list">${pending.map((r) => pendingRow(r, ym)).join('')}</div>` : '';

    return `
      <div class="month-nav">
        <button class="icon-btn" data-mact="month" data-to="${shiftMonth(ym, -1)}" aria-label="เดือนก่อน">${ico('chevron-left')}</button>
        <h2>${fmtMonth(ym)}</h2>
        <button class="icon-btn" data-mact="month" data-to="${shiftMonth(ym, 1)}" aria-label="เดือนถัดไป">${ico('chevron-right')}</button>
      </div>

      <section class="card money-summary">
        <div class="ms-grid">
          <div><div class="k">รายรับ</div><div class="v amt in">+${fmt(income)}</div></div>
          <div><div class="k">รายจ่าย</div><div class="v amt out">−${fmt(expense)}</div></div>
        </div>
        <div class="ms-balance">
          <div class="k">คงเหลือ</div>
          <div class="big ${balance < 0 ? 'neg' : ''}">${balance < 0 ? '−' : ''}${fmt(Math.abs(balance))}</div>
        </div>
        ${perDay}
        ${compare}
        ${balance > 0 ? `<button class="btn save-left" data-mact="save-left">${ico('piggy-bank')} ออมเงินที่เหลือ</button>` : ''}
      </section>

      <button class="card plan-card" data-mact="budget">
        <div class="plan-ico">${ico('calculator')}</div>
        <div class="plan-text">
          <div class="plan-title">วางแผนรายเดือน</div>
          <div class="plan-sub">${esc(Budget.summary())}</div>
        </div>
        ${ico('chevron-right', 'muted-ico')}
      </button>

      <button class="card plan-card" data-mact="stats">
        <div class="plan-ico">${ico('trending-up')}</div>
        <div class="plan-text">
          <div class="plan-title">กราฟวิเคราะห์</div>
          <div class="plan-sub">รายจ่ายรายวัน เทียบเดือนก่อน และภาพรวมทั้งปี</div>
        </div>
        ${ico('chevron-right', 'muted-ico')}
      </button>

      <div class="quick-links">
        <button class="ql" data-mact="recurring">${ico('repeat')}<span>รายการประจำ</span><b>${state.recurring.length}</b></button>
        <button class="ql" data-mact="categories">${ico('tags')}<span>หมวดหมู่</span><b>${state.categories.length}</b></button>
      </div>

      ${dailyHtml}
      ${pendingHtml}

      ${rows.length ? `
      <div class="section-title"><h2>รายจ่ายตามหมวด</h2>${filterCat ? `<button class="link-btn" data-mact="filter" data-id="">ดูทั้งหมด</button>` : ''}</div>
      <div class="card cat-bars">${bars}</div>` : ''}

      <div class="section-title"><h2>${filterCat ? `รายการ: ${esc(catOf(filterCat).name)}` : 'รายการ'}</h2></div>
      ${history || `<div class="empty"><div class="empty-ico">${ico('receipt')}</div><p>ยังไม่มีรายการเดือนนี้<br/>กดปุ่ม + เพื่อบันทึกรายรับ/รายจ่าย</p></div>`}
    `;
  }

  function txnRow(t, showDate = false) {
    const c = catOf(t.categoryId);
    const label = t.note || c.name;
    const tags = [c.name];
    if (showDate) tags.unshift(fmtDay(t.date));
    if (t.recurringId) tags.push('ประจำ');
    if (t.dailyId) tags.push('รายวัน');
    const le = linkedEntry(t);
    if (le && goalName(le.goalId)) tags.push('→ ' + goalName(le.goalId));
    return `
      <div class="entry" data-mact="txn" data-id="${t.id}">
        ${catBadge(c)}
        <div class="meta">
          <div class="note">${esc(label)}</div>
          <div class="date">${tags.map(esc).join(' · ')}</div>
        </div>
        <div class="amt ${t.type === 'income' ? 'in' : 'out'}">${t.type === 'income' ? '+' : '−'}${fmt(t.amount)}</div>
      </div>`;
  }

  function pendingRow(r, ym) {
    const c = catOf(r.categoryId);
    return `
      <div class="swipe-wrap">
      <div class="swipe-bg" aria-hidden="true">${ico('skip-forward')} ข้ามเดือนนี้</div>
      <div class="entry pending" data-swipe-id="${r.id}" data-ym="${ym}">
        ${catBadge(c)}
        <div class="meta">
          <div class="note">${esc(r.name)}</div>
          <div class="date">ทุกวันที่ ${r.day}${r.goalId && goalName(r.goalId) ? ' → ' + esc(goalName(r.goalId)) : ''} · <span class="amt ${r.type === 'income' ? 'in' : 'out'}">${r.type === 'income' ? '+' : '−'}${fmt(r.amount)}</span></div>
        </div>
        <button class="icon-btn small" data-mact="pending-edit" data-id="${r.id}" data-ym="${ym}" aria-label="แก้ยอดก่อนยืนยัน">${ico('pencil')}</button>
        <button class="confirm-btn" data-mact="pending-ok" data-id="${r.id}" data-ym="${ym}" aria-label="ยืนยัน">${ico('check')}<span>ยืนยัน</span></button>
      </div>
      </div>`;
  }

  // ข้ามรายการประจำเดือนนั้น (ใช้ทั้งปุ่ม "ข้าม" ในฟอร์ม และการปัดซ้าย) พร้อมปุ่มเลิกทำ
  function skipRecurring(id, ym) {
    const r = state.recurring.find((x) => x.id === id);
    if (!r) return;
    (r.skips ||= []).includes(ym) || r.skips.push(ym);
    save();
    render({ keepScroll: true });
    toast(`ข้าม "${r.name}" เดือนนี้แล้ว`, {
      label: 'เลิกทำ',
      fn: () => {
        r.skips = (r.skips || []).filter((m) => m !== ym);
        save();
        render({ keepScroll: true });
      },
    });
  }

  /* ---------- ปัดซ้ายที่รายการรอยืนยัน → ข้ามเดือนนี้ ---------- */
  (() => {
    let row = null, x0 = 0, y0 = 0, dx = 0, swiping = false, pid = null;
    const reset = () => { row = null; swiping = false; dx = 0; pid = null; };
    q('#app').addEventListener('pointerdown', (ev) => {
      const r = ev.target.closest('.entry.pending[data-swipe-id]');
      if (!r || (ev.pointerType === 'mouse' && ev.button !== 0)) return;
      row = r; x0 = ev.clientX; y0 = ev.clientY; dx = 0; swiping = false; pid = ev.pointerId;
      row.classList.remove('snap');
    });
    q('#app').addEventListener('pointermove', (ev) => {
      if (!row || ev.pointerId !== pid) return;
      const mx = ev.clientX - x0, my = ev.clientY - y0;
      if (!swiping) {
        if (Math.abs(my) > 10 && Math.abs(my) > Math.abs(mx)) return reset(); // เลื่อนจอขึ้นลง
        if (mx < -10 && Math.abs(mx) > Math.abs(my)) { swiping = true; row.setPointerCapture?.(pid); }
        else return;
      }
      dx = Math.min(0, mx);
      row.style.transform = `translateX(${dx}px)`;
    });
    const end = (ev) => {
      if (!row || ev.pointerId !== pid) return;
      const r = row, wasSwipe = swiping, w = r.offsetWidth, d = dx;
      reset();
      if (!wasSwipe) return;
      // กันคลิกปุ่มที่อยู่ใต้นิ้วหลังปัด
      const block = (e) => { e.stopPropagation(); e.preventDefault(); };
      window.addEventListener('click', block, { capture: true, once: true });
      setTimeout(() => window.removeEventListener('click', block, { capture: true }), 400);
      r.classList.add('snap');
      if (ev.type === 'pointerup' && d < -Math.min(120, w * 0.35)) {
        r.style.transform = `translateX(${-w}px)`;
        setTimeout(() => (r.dataset.kind === 'daily' ? skipDaily(r.dataset.swipeId) : skipRecurring(r.dataset.swipeId, r.dataset.ym)), 180);
      } else {
        r.style.transform = '';
      }
    };
    q('#app').addEventListener('pointerup', end);
    q('#app').addEventListener('pointercancel', end);
  })();

  /* ================= รายจ่ายรายวัน ================= */
  const SETTINGS_ID = 'settings';
  const settingsDoc = () => state.plans.find((p) => p.id === SETTINGS_ID);
  const dailyOn = () => !!settingsDoc()?.dailyOn;
  function setDailyOn(on) {
    let s = settingsDoc();
    if (!s) { s = { id: SETTINGS_ID, createdAt: Date.now() }; state.plans.push(s); }
    s.dailyOn = on;
  }

  // ยอดคงเหลือเดือนนี้ ณ ต้นวัน (ไม่นับรายการที่ลงวันนี้ ยกเว้นรายการประจำ) หักรายการประจำที่ยังไม่ยืนยัน → หารวันที่เหลือ (รวมวันนี้)
  function dailyBase() {
    const day = today(), ym = day.slice(0, 7);
    const list = txnsOf(ym).filter((t) => t.date !== day || t.recurringId);
    let avail = sumType(list, 'income') - sumType(list, 'expense');
    for (const r of pendingOf(ym)) avail += r.type === 'income' ? r.amount : -r.amount;
    const daysLeft = lastDay(ym) - parseInt(day.slice(8), 10) + 1;
    return { avail, daysLeft };
  }
  // ยอดเฉลี่ยต่อวัน = คงเหลือ ÷ วันที่เหลือ − รายจ่ายรายวันแบบยอดคงที่ แล้วแบ่งให้รายการแบบเฉลี่ยเท่าๆ กัน
  // items = รายการรายวันที่ใช้คิด (ฟอร์มส่งรายการที่กำลังแก้มาแทนของเดิมได้)
  function avgPerDay(items = state.daily) {
    const { avail, daysLeft } = dailyBase();
    const fixedSum = items.filter((x) => x.mode === 'fixed').reduce((s, x) => s + (round2(x.amount) || 0), 0);
    const n = items.filter((x) => x.mode !== 'fixed').length || 1;
    return { avail, daysLeft, fixedSum, n, per: Math.max(0, Math.floor((avail / daysLeft - fixedSum) / n)) };
  }
  function dailyAmount(d) {
    if (d.mode === 'fixed') return round2(d.amount) || 0;
    return avgPerDay().per;
  }
  function avgText(a) {
    return `คงเหลือ ${fmt(Math.round(a.avail))} ÷ ${a.daysLeft} วัน${a.fixedSum ? ` − รายวันคงที่ ${fmt(a.fixedSum)}` : ''}${a.n > 1 ? ` ÷ ${a.n} รายการ` : ''}`;
  }
  function dailyNote(d) {
    if (d.mode === 'fixed') return 'ยอดคงที่ทุกวัน';
    const a = avgPerDay();
    if (a.avail <= 0) return 'ยอดคงเหลือเดือนนี้หมดแล้ว';
    return `เฉลี่ยจาก${avgText(a)}`;
  }
  function pendingDaily() {
    if (!dailyOn()) return [];
    const day = today();
    return state.daily
      .filter((d) => !(d.skips || []).includes(day))
      .filter((d) => !state.txns.some((t) => t.dailyId === d.id && t.date === day))
      .sort((a, b) => a.createdAt - b.createdAt);
  }
  function dailyRow(d) {
    const c = catOf(d.categoryId);
    const amt = dailyAmount(d);
    return `
      <div class="swipe-wrap">
      <div class="swipe-bg" aria-hidden="true">${ico('skip-forward')} วันนี้ไม่มี</div>
      <div class="entry pending" data-swipe-id="${d.id}" data-kind="daily">
        ${catBadge(c)}
        <div class="meta">
          <div class="note">${esc(d.name)}</div>
          <div class="date">${esc(dailyNote(d))} · <span class="amt out">−${fmt(amt)}</span></div>
        </div>
        <button class="icon-btn small" data-mact="daily-edit" data-id="${d.id}" aria-label="แก้ยอดก่อนยืนยัน">${ico('pencil')}</button>
        <button class="confirm-btn" data-mact="${amt > 0 ? 'daily-ok' : 'daily-edit'}" data-id="${d.id}" aria-label="ยืนยัน">${ico('check')}<span>ยืนยัน</span></button>
      </div>
      </div>`;
  }
  function confirmDaily(id) {
    const d = state.daily.find((x) => x.id === id);
    const amount = dailyAmount(d);
    if (!(amount > 0)) return openTxnForm({ dailyId: id });
    const t = { id: uid(), createdAt: Date.now(), type: 'expense', amount, categoryId: d.categoryId, date: today(), note: d.name, dailyId: d.id };
    state.txns.push(t);
    save();
    render({ keepScroll: true });
    toast(`บันทึก "${d.name}" ${fmt(amount)} แล้ว`, {
      label: 'เลิกทำ',
      fn: () => { deleteTxn(t.id); save(); render({ keepScroll: true }); },
    });
  }
  function skipDaily(id) {
    const d = state.daily.find((x) => x.id === id);
    if (!d) return;
    const day = today();
    // เก็บวันที่ข้ามไว้แค่ 45 วันล่าสุด กันข้อมูลโตเรื่อยๆ
    const cutoff = new Date(Date.now() - 45 * 864e5).toISOString().slice(0, 10);
    d.skips = (d.skips || []).filter((x) => x >= cutoff);
    if (!d.skips.includes(day)) d.skips.push(day);
    save();
    render({ keepScroll: true });
    toast(`"${d.name}" วันนี้ไม่มี`, {
      label: 'เลิกทำ',
      fn: () => { d.skips = d.skips.filter((x) => x !== day); save(); render({ keepScroll: true }); },
    });
  }

  // ส่วนตั้งค่าในหน้าต่าง "รายการประจำ"
  function dailySettingsHtml() {
    const on = dailyOn();
    const rows = state.daily
      .map((d) => {
        const c = catOf(d.categoryId);
        return `
        <div class="entry" data-daily="${d.id}">
          ${catBadge(c)}
          <div class="meta"><div class="note">${esc(d.name)}</div><div class="date">${d.mode === 'fixed' ? 'ยอดคงที่' : 'เฉลี่ยจากยอดคงเหลือ'} · ${esc(c.name)}</div></div>
          <div class="amt out">${d.mode === 'fixed' ? fmt(d.amount) : '≈' + fmt(dailyAmount(d))}</div>
        </div>`;
      })
      .join('') || `<div class="muted small pad">ยังไม่มี</div>`;
    return `
      <div class="sub-head"><span>รายจ่ายรายวัน</span></div>
      <label class="check-line"><input type="checkbox" data-daily-toggle ${on ? 'checked' : ''} />
        <span><b>เปิดเตือนรายจ่ายรายวัน</b><small>ขึ้นในหน้ารายรับรายจ่ายทุกวัน ให้กดยืนยัน แก้ยอดก่อนลง หรือปัดซ้ายถ้าวันนี้ไม่มี</small></span>
      </label>
      ${on ? `
      <div class="card entry-list">${rows}</div>
      <button type="button" class="btn block" data-daily-add>${ico('plus')} เพิ่มรายจ่ายรายวัน</button>` : ''}`;
  }
  q('#recBody').addEventListener('change', (ev) => {
    if (!ev.target.matches('[data-daily-toggle]')) return;
    setDailyOn(ev.target.checked);
    save();
    renderRecList();
    render({ keepScroll: true });
    if (ev.target.checked && !state.daily.length) openDailyForm();
  });

  // ---------- ฟอร์มรายจ่ายรายวัน ----------
  const dailyFormDialog = q('#dailyFormDialog');
  const dailyForm = q('#dailyForm');
  let editingDailyId = null;
  function dailyFormPreview() {
    const fixed = dailyForm.dmode.value === 'fixed';
    q('#dailyAmountWrap').hidden = !fixed;
    dailyForm.amount.required = fixed;
    if (fixed) { q('#dailyPreview').textContent = 'ขึ้นยอดนี้ทุกวัน แก้ก่อนยืนยันได้'; return; }
    const a = avgPerDay([...state.daily.filter((x) => x.id !== editingDailyId), { mode: 'avg' }]);
    q('#dailyPreview').textContent = a.avail > 0
      ? `วันนี้ประมาณ ${fmt(a.per)} (${avgText(a)} — คงเหลือคิดหลังหักรายการประจำที่ยังไม่ยืนยันแล้ว) ยอดจะปรับเองทุกวัน`
      : 'ตอนนี้ยอดคงเหลือเดือนนี้หมดแล้ว จะขึ้น ฿0 ให้แก้ยอดเองก่อนยืนยัน';
  }
  function openDailyForm(id) {
    editingDailyId = id || null;
    const d = id ? state.daily.find((x) => x.id === id) : null;
    q('#dailyFormTitle').textContent = d ? 'แก้ไขรายจ่ายรายวัน' : 'รายจ่ายรายวันใหม่';
    dailyForm.name.value = d?.name ?? (state.daily.length ? '' : 'ค่าอาหาร');
    dailyForm.dmode.value = d?.mode === 'fixed' ? 'fixed' : 'avg';
    dailyForm.amount.value = d?.amount || '';
    renderCatGrid(q('#dailyCats'), dailyForm.categoryId, 'expense', d?.categoryId || 'c-food');
    dailyFormPreview();
    q('#dailyDeleteBtn').hidden = !d;
    dailyFormDialog.showModal();
  }
  dailyForm.addEventListener('change', (ev) => { if (ev.target.name === 'dmode') dailyFormPreview(); });
  dailyForm.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const name = dailyForm.name.value.trim();
    const mode = dailyForm.dmode.value === 'fixed' ? 'fixed' : 'avg';
    const amount = round2(dailyForm.amount.value) || 0;
    if (!name || !dailyForm.categoryId.value || (mode === 'fixed' && !(amount > 0))) return;
    const data = { name, categoryId: dailyForm.categoryId.value, mode, amount: mode === 'fixed' ? amount : 0 };
    if (editingDailyId) Object.assign(state.daily.find((x) => x.id === editingDailyId), data);
    else state.daily.push({ id: uid(), createdAt: Date.now(), skips: [], ...data });
    save();
    dailyFormDialog.close();
    if (recDialog.open) renderRecList();
    render({ keepScroll: true });
    toast('บันทึกรายจ่ายรายวันแล้ว');
  });
  q('#dailyDeleteBtn').addEventListener('click', async () => {
    const d = state.daily.find((x) => x.id === editingDailyId);
    if (!(await askConfirm({ title: `ลบ "${d.name}"?`, text: 'รายการที่บันทึกไปแล้วยังอยู่', ok: 'ลบ', danger: true }))) return;
    state.daily = state.daily.filter((x) => x.id !== editingDailyId);
    save();
    dailyFormDialog.close();
    if (recDialog.open) renderRecList();
    render({ keepScroll: true });
  });

  /* ---------- คลิกในหน้าเดือน ---------- */
  q('#app').addEventListener('click', (ev) => {
    const el = ev.target.closest('[data-mact]');
    if (!el) return;
    const { mact, id, ym } = el.dataset;
    if (mact === 'month') location.hash = `#/money/${el.dataset.to}`;
    else if (mact === 'filter') { filterCat = id && filterCat !== id ? id : null; render({ keepScroll: true }); }
    else if (mact === 'txn') openTxnForm({ txnId: id });
    else if (mact === 'pending-ok') confirmRecurring(id, ym);
    else if (mact === 'pending-edit') openTxnForm({ recurringId: id, period: ym });
    else if (mact === 'daily-ok') confirmDaily(id);
    else if (mact === 'daily-edit') openTxnForm({ dailyId: id });
    else if (mact === 'recurring') openRecList();
    else if (mact === 'categories') openCatList();
    else if (mact === 'save-left') openSaveLeft();
    else if (mact === 'budget') Budget.open();
    else if (mact === 'stats') location.hash = `#/stats/${lastMonth || curMonth()}`;
  });

  /* ================= ฟอร์มรายรับ/รายจ่าย ================= */
  const txnDialog = q('#txnDialog');
  const txnForm = q('#txnForm');
  let txnCtx = {}; // { txnId } | { recurringId, period } | { month }

  function renderCatGrid(container, input, type, selected, onPick) {
    const cats = catsOfType(type);
    if (!cats.some((c) => c.id === selected)) selected = cats[0]?.id || '';
    input.value = selected;
    container.innerHTML = cats
      .map((c) => `<button type="button" class="${c.id === selected ? 'sel' : ''}" data-v="${c.id}" style="--c:${c.color}">${ico(c.icon)}<span>${esc(c.name)}</span></button>`)
      .join('') + `<button type="button" class="add-cat" data-add-cat="${type}">${ico('plus')}<span>เพิ่มหมวด</span></button>`;
    container.onclick = (ev) => {
      const add = ev.target.closest('[data-add-cat]');
      if (add) return openCatForm({ type: add.dataset.addCat, onSaved: (cid) => { renderCatGrid(container, input, type, cid, onPick); onPick?.(cid); } });
      const b = ev.target.closest('[data-v]');
      if (!b) return;
      input.value = b.dataset.v;
      container.querySelectorAll('[data-v]').forEach((x) => x.classList.toggle('sel', x === b));
      onPick?.(b.dataset.v);
    };
    onPick?.(selected);
  }

  // แสดงช่องเลือกเป้าเมื่อเลือกหมวด "เงินออม" หรือ "ผ่อน/หนี้" (รายจ่าย)
  function toggleGoalPick(wrap, select, type, catId, preferGoal) {
    const list = type === 'expense' ? goalsForCat(catId) : [];
    const show = list.length > 0;
    wrap.hidden = !show;
    if (!show) return;
    wrap.firstChild.textContent = catId === DEBT_CAT ? 'ตัดยอดหนี้' : autoPickCat(catId) ? 'เข้าเป้าหมาย' : 'เชื่อมเป้าหมาย (ไม่บังคับ)';
    // หมวดทั่วไป: เริ่มที่ "ไม่เชื่อมเป้า" ทุกครั้งที่เปลี่ยนหมวด (กันรายจ่ายทั่วไปเข้าเป้าโดยไม่ตั้งใจ)
    let cur = preferGoal !== undefined ? preferGoal : autoPickCat(catId) ? select.value : '';
    if (!list.some((g) => g.id === cur)) cur = preferGoal === '' || !autoPickCat(catId) ? '' : list[0].id;
    select.innerHTML = goalOptions(cur, list);
  }

  function setTxnType(type, selected, preferGoal) {
    txnForm.ttype.value = type;
    q('#txnFirstWrap').hidden = type !== 'income';
    q('#txnDialogTitle').textContent = (txnCtx.txnId ? 'แก้ไข' : 'บันทึก') + (type === 'income' ? 'รายรับ' : 'รายจ่าย');
    let first = true;
    renderCatGrid(q('#txnCats'), txnForm.categoryId, type, selected, (cid) => {
      toggleGoalPick(q('#txnGoalWrap'), txnForm.goalId, type, cid, first ? preferGoal : undefined);
      first = false;
    });
  }

  function openTxnForm(ctx = {}) {
    txnCtx = ctx;
    const t = ctx.txnId ? state.txns.find((x) => x.id === ctx.txnId) : null;
    const r = ctx.recurringId ? state.recurring.find((x) => x.id === ctx.recurringId) : null;
    const dl = ctx.dailyId ? state.daily.find((x) => x.id === ctx.dailyId) : null;
    const month = ctx.month || curMonth();
    const defDate = month === curMonth() ? today() : dateInMonth(month, 1);
    const type = t?.type || r?.type || 'expense';
    txnForm.amount.value = t?.amount ?? r?.amount ?? (dl ? dailyAmount(dl) || '' : '');
    txnForm.date.value = t?.date || (r ? dateInMonth(ctx.period, r.day) : dl ? today() : defDate);
    txnForm.note.value = t?.note ?? r?.name ?? dl?.name ?? '';
    txnForm.goalId.innerHTML = '';
    txnForm.first.checked = !!(t ? t.first : r?.first);
    const le = t ? linkedEntry(t) : null;
    const preferGoal = t ? (le ? le.goalId : '') : r ? (r.goalId && goalById(r.goalId) ? r.goalId : '') : undefined;
    setTxnType(type, t?.categoryId || r?.categoryId || dl?.categoryId, preferGoal);
    const info = q('#txnLinkInfo');
    info.hidden = true;
    if (le) { info.hidden = false; info.textContent = 'รายการนี้ผูกกับยอดฝากในเป้าออม แก้/ลบที่นี่ ยอดฝากจะเปลี่ยนตาม'; }
    else if (t?.recurringId || r) { info.hidden = false; info.textContent = `รายการประจำ${r ? ` "${r.name}" เดือน${fmtMonth(ctx.period)}` : ''}`; }
    else if (t?.dailyId || dl) { info.hidden = false; info.textContent = dl ? `รายจ่ายรายวัน "${dl.name}" · ${dailyNote(dl)}` : 'รายจ่ายรายวัน'; }
    q('#txnDeleteBtn').hidden = !t;
    q('#txnSkipBtn').hidden = !r && !dl;
    q('#txnSkipBtn').textContent = dl ? 'วันนี้ไม่มี' : 'ข้ามเดือนนี้';
    txnDialog.showModal();
    if (!t && !r) setTimeout(() => txnForm.amount.focus(), 250);
  }

  txnForm.addEventListener('change', (ev) => {
    if (ev.target.name === 'ttype') setTxnType(ev.target.value);
  });

  txnForm.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const amount = round2(txnForm.amount.value);
    if (!(amount > 0) || !txnForm.categoryId.value) return;
    const data = {
      type: txnForm.ttype.value,
      amount,
      categoryId: txnForm.categoryId.value,
      date: txnForm.date.value || today(),
      note: txnForm.note.value.trim(),
      first: txnForm.ttype.value === 'income' && txnForm.first.checked,
    };
    const goalId = q('#txnGoalWrap').hidden ? '' : txnForm.goalId.value;
    let t;
    if (txnCtx.txnId) {
      t = state.txns.find((x) => x.id === txnCtx.txnId);
      Object.assign(t, data);
    } else {
      t = { id: uid(), createdAt: Date.now(), ...data };
      if (txnCtx.recurringId) { t.recurringId = txnCtx.recurringId; t.period = txnCtx.period; }
      if (txnCtx.dailyId) t.dailyId = txnCtx.dailyId;
      state.txns.push(t);
    }
    linkTxnToGoal(t, goalId);
    save();
    txnDialog.close();
    render({ keepScroll: true });
    toast(t.goalEntryId ? `ออม ${fmt(amount)} เข้า "${goalName(goalId)}" แล้ว` : `${data.type === 'income' ? 'รายรับ' : 'รายจ่าย'} ${fmt(amount)} บันทึกแล้ว`);
  });

  q('#txnDeleteBtn').addEventListener('click', async () => {
    const t = state.txns.find((x) => x.id === txnCtx.txnId);
    if (!(await askConfirm({ title: 'ลบรายการนี้?', text: linkedEntry(t) ? 'ยอดในเป้าที่ผูกไว้จะถูกลบด้วย' : '', ok: 'ลบ', danger: true }))) return;
    deleteTxn(t.id);
    save();
    txnDialog.close();
    render({ keepScroll: true });
    toast('ลบแล้ว');
  });

  q('#txnSkipBtn').addEventListener('click', () => {
    txnDialog.close();
    if (txnCtx.dailyId) skipDaily(txnCtx.dailyId);
    else skipRecurring(txnCtx.recurringId, txnCtx.period);
  });

  function deleteTxn(id) {
    const t = state.txns.find((x) => x.id === id);
    if (!t) return;
    state.txns = state.txns.filter((x) => x.id !== id);
    if (t.goalEntryId) state.entries = state.entries.filter((e) => e.id !== t.goalEntryId);
  }

  // เรียกจาก app.js เมื่อแก้/ลบยอดฝากในเป้าออมที่ผูกกับรายจ่าย
  function onEntryChanged(entry) {
    if (!entry.txnId) return;
    const t = state.txns.find((x) => x.id === entry.txnId);
    if (t) { t.amount = entry.amount; t.date = entry.date; }
  }
  function onGoalDeleted(goalId, removedEntryIds) {
    const ids = new Set(removedEntryIds);
    for (const t of state.txns) if (ids.has(t.goalEntryId)) delete t.goalEntryId;
    for (const r of state.recurring) if (r.goalId === goalId) r.goalId = '';
  }
  function onEntryDeleted(entry) {
    if (entry.txnId) state.txns = state.txns.filter((x) => x.id !== entry.txnId);
  }

  function confirmRecurring(id, ym) {
    const r = state.recurring.find((x) => x.id === id);
    const t = {
      id: uid(), createdAt: Date.now(), type: r.type, amount: r.amount, categoryId: r.categoryId,
      date: dateInMonth(ym, r.day), note: r.name, recurringId: r.id, period: ym,
    };
    if (r.type === 'income' && r.first) t.first = true;
    state.txns.push(t);
    linkTxnToGoal(t, r.goalId);
    save();
    render({ keepScroll: true });
    toast(t.goalEntryId ? `ออม "${r.name}" ${fmt(r.amount)} เข้า "${goalName(r.goalId)}" แล้ว` : `ยืนยัน "${r.name}" ${fmt(r.amount)} แล้ว`);
  }

  /* ================= Google Calendar (ลิงก์เพิ่มนัด ไม่ต้องขอสิทธิ์) ================= */
  // วันครบกำหนดครั้งถัดไป (เดือนนี้ถ้ายังไม่ถึง ไม่งั้นเดือนหน้า) → นัดทั้งวันที่ซ้ำทุกเดือน
  function nextDue(day) {
    const ym = curMonth();
    const thisMonth = dateInMonth(ym, day);
    return thisMonth >= today() ? thisMonth : dateInMonth(shiftMonth(ym, 1), day);
  }
  function calendarUrl(r) {
    const start = nextDue(r.day);
    const d = new Date(start + 'T00:00:00');
    d.setDate(d.getDate() + 1);
    const end = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
    // วันที่ 29-31: เดือนที่ไม่มีวันนั้นให้ใช้วันสุดท้ายของเดือน
    const rule = r.day > 28
      ? `RRULE:FREQ=MONTHLY;BYMONTHDAY=${r.day},-1;BYSETPOS=1`
      : `RRULE:FREQ=MONTHLY;BYMONTHDAY=${r.day}`;
    const c = catOf(r.categoryId);
    const isIn = r.type === 'income';
    const goal = r.goalId && goalName(r.goalId);
    const params = new URLSearchParams({
      action: 'TEMPLATE',
      text: `${isIn ? '💰' : '💳'} ${r.name} ${fmt(r.amount)}`,
      dates: `${start.replaceAll('-', '')}/${end}`,
      recur: rule,
      ctz: 'Asia/Bangkok',
      details: [
        `${isIn ? 'รายรับประจำ' : 'รายจ่ายประจำ'} ${fmt(r.amount)} ทุกวันที่ ${r.day}`,
        `หมวด: ${c.name}${goal ? ` → เป้า "${goal}"` : ''}`,
        '',
        `ยืนยันรายการในแอปกระปุกออม: ${location.origin}${location.pathname}#/money`,
      ].join('\n'),
    });
    return 'https://calendar.google.com/calendar/render?' + params.toString().replace(/\+/g, '%20');
  }
  function addToCalendar(r) {
    window.open(calendarUrl(r), '_blank', 'noopener');
  }

  /* ================= รายการประจำ ================= */
  const recDialog = q('#recDialog');
  const recFormDialog = q('#recFormDialog');
  const recForm = q('#recForm');
  let editingRecId = null;

  function openRecList() {
    renderRecList();
    recDialog.showModal();
  }

  function renderRecList() {
    const group = (type) => state.recurring.filter((r) => r.type === type).sort((a, b) => a.day - b.day);
    const total = (type) => group(type).reduce((s, r) => s + r.amount, 0);
    const rows = (type) => group(type)
      .map((r) => {
        const c = catOf(r.categoryId);
        return `
        <div class="entry" data-rec="${r.id}">
          ${catBadge(c)}
          <div class="meta"><div class="note">${esc(r.name)}</div><div class="date">ทุกวันที่ ${r.day} · ${esc(c.name)}${r.goalId && goalName(r.goalId) ? ' → ' + esc(goalName(r.goalId)) : ''}</div></div>
          <div class="amt ${type === 'income' ? 'in' : 'out'}">${fmt(r.amount)}</div>
          <button type="button" class="icon-btn small cal-btn" data-cal="${r.id}" aria-label="เพิ่ม ${esc(r.name)} ลง Google Calendar">${ico('calendar-plus')}</button>
        </div>`;
      })
      .join('') || `<div class="muted small pad">ยังไม่มี</div>`;
    const inc = total('income'), exp = total('expense');
    q('#recBody').innerHTML = `
      <h2>${ico('repeat')} รายการประจำ</h2>
      <p class="muted small">ทุกเดือนจะขึ้นให้กดยืนยันในหน้ารายรับรายจ่าย แก้ยอดก่อนยืนยันได้ · กด 📅 เพื่อเพิ่มนัดเตือนใน Google Calendar</p>
      <div class="rec-sum">
        <div><span class="k">รับประจำ</span><b class="amt in">${fmt(inc)}</b></div>
        <div><span class="k">จ่ายประจำ</span><b class="amt out">${fmt(exp)}</b></div>
        <div><span class="k">เหลือ/เดือน</span><b>${inc - exp < 0 ? '−' : ''}${fmt(Math.abs(inc - exp))}</b></div>
      </div>
      <div class="sub-head"><span>รายรับประจำ</span></div>
      <div class="card entry-list">${rows('income')}</div>
      <div class="sub-head"><span>รายจ่ายประจำ</span></div>
      <div class="card entry-list">${rows('expense')}</div>
      <button type="button" class="btn block" data-rec-add>${ico('plus')} เพิ่มรายการประจำ</button>
      ${dailySettingsHtml()}
      <div class="actions">
        <span class="spacer"></span>
        <button type="button" class="btn primary" data-close>เสร็จ</button>
      </div>`;
  }

  q('#recBody').addEventListener('click', (ev) => {
    const cal = ev.target.closest('[data-cal]');
    if (cal) return addToCalendar(state.recurring.find((x) => x.id === cal.dataset.cal));
    const drow = ev.target.closest('[data-daily]');
    if (drow) return openDailyForm(drow.dataset.daily);
    if (ev.target.closest('[data-daily-add]')) return openDailyForm();
    const row = ev.target.closest('[data-rec]');
    if (row) return openRecForm(row.dataset.rec);
    if (ev.target.closest('[data-rec-add]')) openRecForm();
  });

  function setRecType(type, selected, preferGoal) {
    recForm.rtype.value = type;
    q('#recFirstWrap').hidden = type !== 'income';
    let first = true;
    renderCatGrid(q('#recCats'), recForm.categoryId, type, selected, (cid) => {
      toggleGoalPick(q('#recGoalWrap'), recForm.goalId, type, cid, first ? preferGoal : undefined);
      first = false;
    });
  }

  function openRecForm(id) {
    editingRecId = id || null;
    const r = id ? state.recurring.find((x) => x.id === id) : null;
    q('#recFormTitle').textContent = r ? 'แก้ไขรายการประจำ' : 'รายการประจำใหม่';
    recForm.name.value = r?.name || '';
    recForm.amount.value = r?.amount ?? '';
    recForm.day.value = r?.day ?? new Date().getDate();
    recForm.goalId.innerHTML = '';
    recForm.first.checked = !!r?.first;
    setRecType(r?.type || 'expense', r?.categoryId, r ? (r.goalId && goalById(r.goalId) ? r.goalId : '') : undefined);
    q('#recDeleteBtn').hidden = !r;
    q('#recCalBtn').hidden = !r;
    recFormDialog.showModal();
  }

  recForm.addEventListener('change', (ev) => {
    if (ev.target.name === 'rtype') setRecType(ev.target.value);
  });

  recForm.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const amount = round2(recForm.amount.value);
    const day = Math.min(31, Math.max(1, parseInt(recForm.day.value, 10) || 1));
    const name = recForm.name.value.trim();
    if (!name || !(amount > 0) || !recForm.categoryId.value) return;
    const data = { type: recForm.rtype.value, name, amount, day, categoryId: recForm.categoryId.value };
    data.goalId = q('#recGoalWrap').hidden ? '' : recForm.goalId.value;
    data.first = data.type === 'income' && recForm.first.checked;
    if (editingRecId) Object.assign(state.recurring.find((x) => x.id === editingRecId), data);
    else state.recurring.push({ id: uid(), createdAt: Date.now(), startMonth: curMonth(), skips: [], ...data });
    save();
    recFormDialog.close();
    if (recDialog.open) renderRecList();
    render({ keepScroll: true });
    toast('บันทึกรายการประจำแล้ว');
  });

  q('#recCalBtn').addEventListener('click', () => {
    const r = state.recurring.find((x) => x.id === editingRecId);
    // ใช้ค่าที่กำลังแก้ในฟอร์ม (ยังไม่ต้องกดบันทึก)
    addToCalendar({
      ...r,
      name: recForm.name.value.trim() || r.name,
      amount: round2(recForm.amount.value) || r.amount,
      day: Math.min(31, Math.max(1, parseInt(recForm.day.value, 10) || r.day)),
      type: recForm.rtype.value,
      categoryId: recForm.categoryId.value || r.categoryId,
    });
  });

  q('#recDeleteBtn').addEventListener('click', async () => {
    const r = state.recurring.find((x) => x.id === editingRecId);
    if (!(await askConfirm({ title: `ลบรายการประจำ "${r.name}"?`, text: 'รายการที่ยืนยันไปแล้วยังอยู่', ok: 'ลบ', danger: true }))) return;
    state.recurring = state.recurring.filter((x) => x.id !== editingRecId);
    save();
    recFormDialog.close();
    if (recDialog.open) renderRecList();
    render({ keepScroll: true });
  });

  /* ================= หมวดหมู่ ================= */
  const catDialog = q('#catDialog');
  const catFormDialog = q('#catFormDialog');
  const catForm = q('#catForm');
  let catCtx = {};

  function openCatList() {
    renderCatList();
    catDialog.showModal();
  }

  function renderCatList() {
    const used = (id) => state.txns.filter((t) => t.categoryId === id).length;
    const rows = (type) => catsOfType(type)
      .map((c) => `
        <div class="entry" data-cat="${c.id}">
          ${catBadge(c)}
          <div class="meta"><div class="note">${esc(c.name)}</div><div class="date">${used(c.id)} รายการ</div></div>
          ${ico('chevron-right', 'muted-ico')}
        </div>`)
      .join('') || `<div class="muted small pad">ยังไม่มี</div>`;
    q('#catBody').innerHTML = `
      <h2>${ico('tags')} หมวดหมู่</h2>
      <div class="sub-head"><span>รายจ่าย</span></div>
      <div class="card entry-list">${rows('expense')}</div>
      <div class="sub-head"><span>รายรับ</span></div>
      <div class="card entry-list">${rows('income')}</div>
      <div class="actions">
        <button type="button" class="btn" data-cat-add>${ico('plus')} เพิ่มหมวด</button>
        <span class="spacer"></span>
        <button type="button" class="btn primary" data-close>เสร็จ</button>
      </div>`;
  }

  q('#catBody').addEventListener('click', (ev) => {
    const row = ev.target.closest('[data-cat]');
    if (row) return openCatForm({ id: row.dataset.cat });
    if (ev.target.closest('[data-cat-add]')) openCatForm({});
  });

  let selectCatIcon, selectCatColor;
  function openCatForm(ctx) {
    catCtx = ctx;
    if (!selectCatIcon) {
      selectCatIcon = pickerRow(q('#catIconRow'), CAT_ICONS, catForm.icon, false);
      selectCatColor = pickerRow(q('#catColorRow'), CAT_COLORS, catForm.color, true);
    }
    const c = ctx.id ? catById(ctx.id) : null;
    q('#catFormTitle').textContent = c ? 'แก้ไขหมวดหมู่' : 'หมวดหมู่ใหม่';
    catForm.ctype.value = c?.type || ctx.type || 'expense';
    catForm.name.value = c?.name || '';
    selectCatIcon(c?.icon || 'sparkles');
    selectCatColor(c?.color || CAT_COLORS[state.categories.length % CAT_COLORS.length]);
    q('#catDeleteBtn').hidden = !c || c.id === SAVING_CAT;
    catFormDialog.showModal();
  }

  catForm.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const name = catForm.name.value.trim();
    if (!name) return;
    const data = { type: catForm.ctype.value, name, icon: catForm.icon.value, color: catForm.color.value };
    let id = catCtx.id;
    if (id) Object.assign(catById(id), data);
    else {
      id = uid();
      state.categories.push({ id, createdAt: Date.now(), ...data });
    }
    save();
    catFormDialog.close();
    if (catDialog.open) renderCatList();
    catCtx.onSaved?.(id);
    render({ keepScroll: true });
  });

  q('#catDeleteBtn').addEventListener('click', async () => {
    const c = catById(catCtx.id);
    const n = state.txns.filter((t) => t.categoryId === c.id).length;
    if (!(await askConfirm({ title: `ลบหมวด "${c.name}"?`, text: n ? `${n} รายการเดิมจะแสดงเป็น "ไม่มีหมวด"` : '', ok: 'ลบ', danger: true }))) return;
    state.categories = state.categories.filter((x) => x.id !== c.id);
    save();
    catFormDialog.close();
    if (catDialog.open) renderCatList();
    render({ keepScroll: true });
  });

  /* ================= ออมเงินที่เหลือ → เป้าออม ================= */
  const saveLeftDialog = q('#saveLeftDialog');
  const saveLeftForm = q('#saveLeftForm');

  function openSaveLeft() {
    const savingGoals = goalsForCat(SAVING_CAT);
    if (!savingGoals.length) {
      toast('สร้างเป้าหมายการออมก่อน (แท็บเงินออม)');
      return;
    }
    const ym = lastMonth;
    const list = txnsOf(ym);
    const left = sumType(list, 'income') - sumType(list, 'expense');
    saveLeftForm.goalId.innerHTML = savingGoals.map((g) => `<option value="${g.id}">${esc(g.name)}</option>`).join('');
    saveLeftForm.amount.value = Math.max(0, round2(left));
    q('#saveLeftInfo').textContent = `${fmtMonth(ym)} เหลือ ${fmt(left)} — บันทึกเป็นรายจ่ายหมวด "เงินออม" และเป็นยอดฝากในเป้าที่เลือก`;
    saveLeftDialog.showModal();
  }

  saveLeftForm.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const amount = round2(saveLeftForm.amount.value);
    if (!(amount > 0)) return;
    const g = goalById(saveLeftForm.goalId.value);
    const ym = lastMonth;
    const date = ym === curMonth() ? today() : dateInMonth(ym, 31);
    ensureSavingCat();
    const entry = { id: uid(), createdAt: Date.now(), goalId: g.id, type: 'in', amount, date, note: `จากรายรับรายจ่าย ${fmtMonth(ym)}` };
    const txn = { id: uid(), createdAt: Date.now(), type: 'expense', amount, categoryId: SAVING_CAT, date, note: `ออมเข้า "${g.name}"`, goalEntryId: entry.id };
    entry.txnId = txn.id;
    state.entries.push(entry);
    state.txns.push(txn);
    save();
    saveLeftDialog.close();
    render({ keepScroll: true });
    toast(`ออม ${fmt(amount)} เข้า "${g.name}" แล้ว`);
  });

  return { calendarUrl, renderMoney, openTxnForm, ensureCategories, onEntryChanged, onEntryDeleted, onGoalDeleted, pendingOf, curMonth, txnsOf, catOf, lastDay, shiftMonth };
})();
