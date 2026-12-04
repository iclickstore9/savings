// สลิปสรุปรายเดือน → รูป PNG (วาดด้วย canvas ไม่ใช้ไลบรารี) เปิดจากเมนู ⋮
(() => {
  const W = 360, S = 3;            // วาดที่กว้าง 360 แล้วขยาย 3 เท่า → รูปกว้าง 1080px คมชัด
  const PL = 16, PR = W - 16;      // ขอบกระดาษ
  const L = 36, R = W - 36;        // ขอบเนื้อหา
  const INK = '#1f2937', MUTED = '#6b7280', LINE = '#cbd5e1', IN = '#15803d', OUT = '#c2410c';
  // สลิปเป็นกระดาษสีขาวเสมอ → ใช้สีธีมโหมดสว่าง
  const ACCENTS = { blue: '#1d4ed8', purple: '#6d28d9', pink: '#be185d', gold: '#a16207', slate: '#334155' };
  const accent = () => ACCENTS[document.documentElement.dataset.accent] || '#0f766e';
  const F = (w, size) => `${w} ${size}px Prompt, system-ui, sans-serif`;
  const pad = (n) => String(n).padStart(2, '0');

  function slipData(ym) {
    const list = Money.txnsOf(ym);
    const sum = (type) => list.filter((t) => t.type === type).reduce((s, t) => s + t.amount, 0);
    const income = sum('income'), expense = sum('expense');
    const group = (type) => {
      const m = new Map();
      for (const t of list) if (t.type === type) m.set(t.categoryId, (m.get(t.categoryId) || 0) + t.amount);
      return [...m].map(([id, amount]) => ({ name: Money.catOf(id).name, color: Money.catOf(id).color, amount })).sort((a, b) => b.amount - a.amount);
    };
    const top = (arr, n) => arr.length <= n ? arr
      : [...arr.slice(0, n - 1), { name: `อื่นๆ (${arr.length - n + 1} หมวด)`, color: '#94a3b8', amount: arr.slice(n - 1).reduce((s, c) => s + c.amount, 0) }];

    // เงินออม: นับแบบเดียวกับหน้าแรก (ไม่รวมเป้าที่ติ๊กไม่นับรวม และเงินสะสม)
    const kind = (g) => (isAccrue(g) ? 'accrue' : goalType(g));
    const counted = state.goals.filter((g) => !g.excludeTotal);
    const savingIds = new Set(counted.filter((g) => kind(g) === 'saving').map((g) => g.id));
    const debtIds = new Set(state.goals.filter((g) => kind(g) === 'debt').map((g) => g.id));
    const inMonth = (e) => e.date.startsWith(ym);
    const savedMonth = state.entries.filter((e) => savingIds.has(e.goalId) && inMonth(e)).reduce((s, e) => s + signed(e), 0);
    const savingTotal = counted.filter((g) => ['saving', 'invest'].includes(kind(g))).reduce((s, g) => s + goalValue(g), 0);
    const debtPaid = state.entries.filter((e) => debtIds.has(e.goalId) && inMonth(e) && e.type === 'in').reduce((s, e) => s + e.amount, 0);

    let perDay = null;
    if (ym === Money.curMonth()) {
      const daysLeft = Money.lastDay(ym) - parseInt(today().slice(8), 10) + 1;
      perDay = { daysLeft, per: income - expense > 0 ? Math.floor((income - expense) / daysLeft) : 0 };
    }
    // แยกรายการ: เรียงตามวัน (รายรับที่ปัก "ต้นเดือน" มาก่อน) พร้อมยอดคงเหลือสะสมหลังแต่ละรายการ
    let bal = 0;
    const items = [...list]
      .sort((a, b) => (b.first ? 1 : 0) - (a.first ? 1 : 0) || a.date.localeCompare(b.date) || a.createdAt - b.createdAt)
      .map((t) => {
        bal += t.type === 'income' ? t.amount : -t.amount;
        const cat = Money.catOf(t.categoryId).name;
        return { date: t.date, type: t.type, amount: t.amount, bal, title: t.note || cat, sub: t.note && t.note !== cat ? cat : '' };
      });
    return {
      ym, income, expense, balance: income - expense, count: list.length, items,
      expCats: top(group('expense'), 8), incCats: top(group('income'), 5),
      hasGoals: state.goals.length > 0, savedMonth, savingTotal, debtPaid, perDay,
    };
  }

  function loadIcon(name, color) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[name] || ''}</svg>`;
    const img = new Image();
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    return img.decode().then(() => img, () => null);
  }

  const fit = (ctx, s, maxW) => {
    if (ctx.measureText(s).width <= maxW) return s;
    while (s.length > 1 && ctx.measureText(s + '…').width > maxW) s = s.slice(0, -1);
    return s + '…';
  };
  const signedFmt2 = (v) => `${v >= 0 ? '+' : '−'}${fmt(Math.abs(v))}`;

  // วาดทั้งสลิป คืนค่าความสูงทั้งหมด (รอบแรกวาดทิ้งเพื่อหาความสูง รอบสองวาดจริง)
  function layout(ctx, d, icon, H, mark, mode) {
    const A = accent();
    const text = (s, x, y, { w = 400, size = 13, color = INK, align = 'left', max } = {}) => {
      ctx.font = F(w, size); ctx.fillStyle = color; ctx.textAlign = align;
      ctx.fillText(max ? fit(ctx, s, max) : s, x, y);
    };
    const bg = () => { ctx.fillStyle = '#ffffff'; ctx.fill(); ctx.save(); ctx.globalAlpha = 0.12; ctx.fillStyle = A; ctx.fill(); ctx.restore(); };
    const TOP = 16;

    if (H) {
      // พื้นหลัง + กระดาษขอบล่างหยัก
      ctx.beginPath(); ctx.rect(0, 0, W, H); bg();
      const bottom = H - 16, tooth = 12, depth = 7;
      ctx.beginPath();
      ctx.moveTo(PL, TOP + 16); ctx.arcTo(PL, TOP, PL + 16, TOP, 16); ctx.lineTo(PR - 16, TOP); ctx.arcTo(PR, TOP, PR, TOP + 16, 16);
      ctx.lineTo(PR, bottom - depth);
      const n = Math.round((PR - PL) / tooth), tw = (PR - PL) / n;
      for (let i = 0; i < n; i++) { ctx.lineTo(PR - tw * (i + 0.5), bottom); ctx.lineTo(PR - tw * (i + 1), bottom - depth); }
      ctx.closePath();
      ctx.save(); ctx.shadowColor = 'rgba(15,23,42,.10)'; ctx.shadowBlur = 12; ctx.shadowOffsetY = 3; ctx.fillStyle = '#ffffff'; ctx.fill(); ctx.restore();
      // หัวสลิปสีธีม
      ctx.save(); ctx.beginPath();
      ctx.moveTo(PL, TOP + 16); ctx.arcTo(PL, TOP, PL + 16, TOP, 16); ctx.lineTo(PR - 16, TOP); ctx.arcTo(PR, TOP, PR, TOP + 16, 16); ctx.lineTo(PR, TOP + 84); ctx.lineTo(PL, TOP + 84); ctx.closePath();
      ctx.fillStyle = A; ctx.fill();
      // ลวดลายวงกลมโปร่งบนหัวสลิป
      ctx.clip(); ctx.fillStyle = '#fff';
      for (const [cx, cy, r, a] of [[PR - 30, TOP + 6, 46, 0.10], [PR - 82, TOP + 78, 30, 0.08], [PR - 6, TOP + 70, 22, 0.12], [PR - 128, TOP + 14, 12, 0.10]]) {
        ctx.globalAlpha = a; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
      // ลายน้ำ: กระปุกหมูใหญ่จางๆ กลางสลิป + ชื่อแอปเอียงซ้ำๆ
      ctx.save(); ctx.beginPath(); ctx.rect(PL, TOP + 84, PR - PL, H - TOP - 84 - 30); ctx.clip();
      if (mark) { ctx.globalAlpha = 0.06; ctx.drawImage(mark, W / 2 - 120, (TOP + 84 + H) / 2 - 120, 240, 240); }
      ctx.globalAlpha = 0.035; ctx.fillStyle = A; ctx.font = F(600, 13); ctx.textAlign = 'center';
      ctx.translate(W / 2, H / 2); ctx.rotate(-Math.PI / 7);
      for (let yy = -H; yy < H; yy += 70) for (let xx = -W; xx < W; xx += 130) ctx.fillText('กระปุกออม', xx + ((yy / 70) % 2 ? 65 : 0), yy);
      ctx.restore();
    }
    let y = TOP;
    // หัว
    ctx.save(); ctx.globalAlpha = 0.18; ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(L + 22, y + 42, 22, 0, Math.PI * 2); ctx.fill(); ctx.restore();
    if (icon) ctx.drawImage(icon, L + 10, y + 30, 24, 24);
    text('กระปุกออม', L + 56, y + 38, { w: 600, size: 18, color: '#fff' });
    ctx.save(); ctx.globalAlpha = 0.85; text(mode === 'items' ? 'รายการรับ-จ่าย พร้อมยอดคงเหลือ' : 'สลิปสรุปรายรับรายจ่าย', L + 56, y + 58, { size: 12, color: '#fff' }); ctx.restore();
    y += 84;

    y += 34; text('สรุปยอดประจำเดือน', W / 2, y, { size: 13, color: MUTED, align: 'center' });
    y += 28; text(fmtMonth(d.ym), W / 2, y, { w: 600, size: 20, align: 'center' });
    y += 32; text('คงเหลือ', W / 2, y, { size: 12, color: MUTED, align: 'center' });
    y += 38; text(`${d.balance < 0 ? '−' : ''}${fmt(Math.abs(d.balance))}`, W / 2, y, { w: 700, size: 34, color: d.balance < 0 ? OUT : A, align: 'center' });
    if (d.perDay) {
      y += 26;
      text(d.balance > 0 ? `เฉลี่ยใช้ได้วันละ ${fmt(d.perDay.per)} · เหลือ ${d.perDay.daysLeft} วัน` : `คงเหลือหมดแล้ว · เหลืออีก ${d.perDay.daysLeft} วัน`,
        W / 2, y, { size: 12, color: MUTED, align: 'center' });
    }

    // เส้นประ + รอยเว้าสองข้างแบบสลิป
    const cut = () => {
      y += 22;
      if (H) { ctx.beginPath(); ctx.arc(PL, y, 8, 0, Math.PI * 2); ctx.arc(PR, y, 8, 0, Math.PI * 2); bg(); }
      ctx.save(); ctx.strokeStyle = LINE; ctx.setLineDash([5, 4]); ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(L - 8, y); ctx.lineTo(R + 8, y); ctx.stroke(); ctx.restore();
      y += 4;
    };
    const row = (label, value, color = INK) => {
      y += 26; text(label, L, y, { size: 14 }); text(value, R, y, { w: 600, size: 14, color, align: 'right' });
    };
    const heading = (s) => { y += 30; text(s, L, y, { w: 600, size: 14 }); y += 2; };

    cut();
    row('รายรับ', `+${fmt(d.income)}`, IN);
    row('รายจ่าย', `−${fmt(d.expense)}`, OUT);
    row('จำนวนรายการ', `${d.count} รายการ`);

    if (mode === 'items') {
      cut();
      heading('รายการ');
      y += 20;
      text('วันที่', L, y, { size: 10, color: MUTED });
      text('รายการ', L + 46, y, { size: 10, color: MUTED });
      text('จำนวนเงิน / คงเหลือ', R, y, { size: 10, color: MUTED, align: 'right' });
      y += 8;
      if (!d.items.length) { y += 24; text('ยังไม่มีรายการ', L, y, { size: 13, color: MUTED }); }
      let prevDate = '';
      for (const it of d.items) {
        ctx.fillStyle = '#e5e7eb'; ctx.fillRect(L, y, R - L, 0.75);
        y += 20;
        const inc = it.type === 'income';
        const amt = `${inc ? '+' : '−'}${fmt(it.amount)}`;
        ctx.font = F(600, 13); const aw = ctx.measureText(amt).width;
        if (it.date !== prevDate) {
          const dt = new Date(it.date + 'T00:00:00');
          text(dt.toLocaleDateString('th-TH', { day: 'numeric', month: 'short' }), L, y, { size: 11, color: MUTED });
          prevDate = it.date;
        }
        text(it.title, L + 46, y, { size: 13, max: R - L - 46 - aw - 10 });
        text(amt, R, y, { w: 600, size: 13, color: inc ? IN : OUT, align: 'right' });
        y += 17;
        const balTxt = `คงเหลือ ${it.bal < 0 ? '−' : ''}${fmt(Math.abs(it.bal))}`;
        ctx.font = F(400, 11); const bw = ctx.measureText(balTxt).width;
        if (it.sub) text(it.sub, L + 46, y, { size: 11, color: MUTED, max: R - L - 46 - bw - 10 });
        text(balTxt, R, y, { size: 11, color: it.bal < 0 ? OUT : MUTED, align: 'right' });
        y += 9;
      }
      if (d.items.length) {
        ctx.fillStyle = '#e5e7eb'; ctx.fillRect(L, y, R - L, 0.75);
        y += 24; text('คงเหลือสิ้นสุด', L, y, { w: 600, size: 14 });
        text(`${d.balance < 0 ? '−' : ''}${fmt(Math.abs(d.balance))}`, R, y, { w: 700, size: 15, color: d.balance < 0 ? OUT : A, align: 'right' });
      }
    }

    if (mode !== 'items') {
    cut();
    heading('รายจ่ายตามหมวด');
    if (!d.expCats.length) { y += 24; text('ยังไม่มีรายจ่าย', L, y, { size: 13, color: MUTED }); }
    else {
      // กราฟโดนัทสัดส่วนรายจ่าย ยอดรวมอยู่ตรงกลาง
      const cy = y + 84, rO = 66, rI = 44;
      let ang = -Math.PI / 2;
      for (const c of d.expCats) {
        const sweep = (c.amount / (d.expense || 1)) * Math.PI * 2;
        ctx.beginPath(); ctx.arc(W / 2, cy, rO, ang, ang + sweep); ctx.arc(W / 2, cy, rI, ang + sweep, ang, true); ctx.closePath();
        ctx.fillStyle = c.color; ctx.fill();
        if (d.expCats.length > 1) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke(); }
        ang += sweep;
      }
      text('รายจ่ายรวม', W / 2, cy - 4, { size: 10, color: MUTED, align: 'center' });
      text(fmt(d.expense), W / 2, cy + 14, { w: 600, size: d.expense >= 1e6 ? 11 : 13, color: OUT, align: 'center' });
      y = cy + rO + 6;
    }
    for (const c of d.expCats) {
      y += 26;
      ctx.fillStyle = c.color; ctx.beginPath(); ctx.arc(L + 5, y - 5, 5, 0, Math.PI * 2); ctx.fill();
      const pct = d.expense ? Math.round((c.amount / d.expense) * 100) : 0;
      ctx.font = F(600, 13); const aw = ctx.measureText(fmt(c.amount)).width;
      ctx.font = F(400, 11); const pw = ctx.measureText(`${pct}%`).width;
      text(c.name, L + 18, y, { size: 13, max: R - L - 18 - aw - pw - 24 });
      ctx.font = F(400, 13); const nw = ctx.measureText(fit(ctx, c.name, R - L - 18 - aw - pw - 24)).width;
      text(`${pct}%`, L + 18 + nw + 6, y, { size: 11, color: MUTED });
      text(fmt(c.amount), R, y, { w: 600, size: 13, align: 'right' });
      y += 8;
      ctx.fillStyle = '#eef2f6'; ctx.beginPath(); ctx.roundRect(L + 18, y, R - L - 18, 4, 2); ctx.fill();
      ctx.fillStyle = c.color; ctx.beginPath(); ctx.roundRect(L + 18, y, Math.max(4, (R - L - 18) * (c.amount / (d.expense || 1))), 4, 2); ctx.fill();
      y += 4;
    }

    if (d.incCats.length) {
      heading('รายรับตามหมวด');
      for (const c of d.incCats) {
        y += 24;
        ctx.fillStyle = c.color; ctx.beginPath(); ctx.arc(L + 5, y - 5, 5, 0, Math.PI * 2); ctx.fill();
        ctx.font = F(600, 13); const aw = ctx.measureText(fmt(c.amount)).width;
        text(c.name, L + 18, y, { size: 13, max: R - L - 18 - aw - 16 });
        text(fmt(c.amount), R, y, { w: 600, size: 13, color: IN, align: 'right' });
      }
    }

    if (d.hasGoals) {
      cut();
      heading('เงินออม');
      row('ออมเพิ่มเดือนนี้', signedFmt2(d.savedMonth), d.savedMonth < 0 ? OUT : A);
      row('เงินออมทั้งหมด', fmt(d.savingTotal));
      if (d.debtPaid > 0) row('ชำระหนี้/ผ่อนเดือนนี้', fmt(d.debtPaid));
    }
    }

    cut();
    const now = new Date();
    const ref = `KO-${d.ym.slice(2, 4)}${d.ym.slice(5)}-${pad(Math.round(d.income * 7 + d.expense * 13 + d.count * 31) % 10000).padStart(4, '0')}`;
    y += 22;
    text(`ออกเมื่อ ${now.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' })} ${pad(now.getHours())}:${pad(now.getMinutes())} น.`, L, y, { size: 11, color: MUTED });
    text(`เลขที่ ${ref}`, R, y, { size: 11, color: MUTED, align: 'right' });
    y += 22; text('ออมทีละนิด ถึงเป้าแน่นอน', W / 2, y, { size: 11, color: A, align: 'center' });
    y += 26;  // ก่อนขอบหยัก
    return y + 7 + 16;
  }

  async function renderSlip(ym, mode = 'summary') {
    if (document.fonts?.load) {
      await Promise.all([400, 600, 700].map((w) => document.fonts.load(F(w, 16), 'กขค ฿0123')).concat(document.fonts.ready)).catch(() => {});
    }
    const d = slipData(ym);
    const icon = await loadIcon('piggy-bank', '#ffffff');
    const mark = await loadIcon('piggy-bank', accent());
    const tmp = document.createElement('canvas').getContext('2d');
    const H = Math.ceil(layout(tmp, d, null, 0, null, mode));
    // รายการเยอะ → ลดความละเอียดลง ไม่ให้เกินขนาด canvas ที่มือถือรับได้ (iPhone ~16 ล้านพิกเซล)
    const sc = Math.min(S, Math.sqrt(16e6 / (W * H)), 32000 / H);
    const c = document.createElement('canvas');
    c.width = Math.floor(W * sc); c.height = Math.floor(H * sc);
    const ctx = c.getContext('2d');
    ctx.scale(sc, sc);
    layout(ctx, d, icon, H, mark, mode);
    return c;
  }

  /* ---------- หน้าต่างสลิป ---------- */
  const dlg = document.getElementById('slipDialog');
  let curYm = null, curBlob = null, curUrl = null, seq = 0;
  const curMode = () => (dlg.querySelector('[name=slipMode]:checked')?.value || 'summary');
  const fileName = () => `สลิป-${curYm}${curMode() === 'items' ? '-รายการ' : ''}.png`;

  async function show(ym) {
    curYm = ym;
    document.getElementById('slipMonth').textContent = fmtMonth(ym);
    document.getElementById('slipNext').disabled = ym >= Money.curMonth();
    const img = document.getElementById('slipImg');
    img.style.opacity = '.4';
    const my = ++seq;
    const c = await renderSlip(ym, curMode());
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    if (my !== seq) return;  // กดเปลี่ยนเดือน/แบบเร็วๆ → ใช้ผลล่าสุดเท่านั้น
    curBlob = blob;
    if (curUrl) URL.revokeObjectURL(curUrl);
    curUrl = URL.createObjectURL(curBlob);
    img.src = curUrl;
    img.style.opacity = '';
  }

  window.openSlip = (ym) => {
    document.getElementById('slipShare').hidden = !(navigator.canShare && navigator.canShare({ files: [new File([''], 'a.png', { type: 'image/png' })] }));
    if (!dlg.open) dlg.showModal();
    show(ym || Money.curMonth());
  };
  dlg.querySelectorAll('[name=slipMode]').forEach((r) => r.addEventListener('change', () => show(curYm)));
  document.getElementById('slipPrev').addEventListener('click', () => show(Money.shiftMonth(curYm, -1)));
  document.getElementById('slipNext').addEventListener('click', () => show(Money.shiftMonth(curYm, 1)));
  document.getElementById('slipSave').addEventListener('click', () => {
    if (!curUrl) return;
    const a = document.createElement('a');
    a.href = curUrl; a.download = fileName();
    document.body.append(a); a.click(); a.remove();
    toast('บันทึกรูปสลิปแล้ว');
  });
  document.getElementById('slipShare').addEventListener('click', async () => {
    if (!curBlob) return;
    try { await navigator.share({ files: [new File([curBlob], fileName(), { type: 'image/png' })], title: `สลิป ${fmtMonth(curYm)}` }); }
    catch (e) { /* ผู้ใช้กดยกเลิก */ }
  });
  window.Slip = { slipData, renderSlip };
})();
