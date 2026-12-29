/*
 * Source artwork for the examination backgrounds. Every pack is one 320 x 320
 * tile of faint line drawings that repeats behind the page. render.mjs turns
 * each entry into a transparent WebP in public/backgrounds/.
 *
 * Keep drawings light: strokes are low-opacity so questions and options stay
 * readable on top of them.
 */

export const NAVY = "#12264a";
export const GOLD = "#b8892e";
export const ORANGE = "#d97020";
export const GREEN = "#2d684c";
export const TEAL = "#0f706e";

const sty = (o = {}) =>
  `stroke="${o.c ?? NAVY}" stroke-opacity="${o.op ?? 0.16}" stroke-width="${o.sw ?? 1.4}" fill="${o.fc ?? o.c ?? NAVY}" fill-opacity="${o.f ?? 0}" stroke-linecap="round" stroke-linejoin="round"${o.dash ? ` stroke-dasharray="${o.dash}"` : ""}`;

export const R = (x, y, w, h, o = {}) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${o.r ?? 0}" ${sty(o)}/>`;
export const P = (d, o = {}) => `<path d="${d}" ${sty(o)}/>`;
export const C = (cx, cy, r, o = {}) => `<circle cx="${cx}" cy="${cy}" r="${r}" ${sty(o)}/>`;
export const H = (x1, x2, y, o = {}) => P(`M${x1} ${y}H${x2}`, o);
export const V = (x, y1, y2, o = {}) => P(`M${x} ${y1}V${y2}`, o);
export const RL = (x1, x2, y0, step, n, o = {}) =>
  Array.from({ length: n }, (_, i) => H(x1, x2, y0 + i * step, o)).join("");
/** Small figure or word, monospace unless `serif` is set. */
export const T = (x, y, s, o = {}) =>
  `<text x="${x}" y="${y}" fill="${o.c ?? NAVY}" fill-opacity="${o.op ?? 0.26}" font-family="${o.serif ? "Georgia, serif" : "monospace"}" font-size="${o.size ?? 9}" text-anchor="${o.a ?? "start"}">${s}</text>`;

/** Pie chart split into fractions (sum 1), one colour per slice. */
export function pie(cx, cy, r, fractions, colours) {
  let a = -Math.PI / 2;
  return fractions
    .map((f, i) => {
      const b = a + f * 2 * Math.PI;
      const x1 = cx + r * Math.cos(a), y1 = cy + r * Math.sin(a);
      const x2 = cx + r * Math.cos(b), y2 = cy + r * Math.sin(b);
      a = b;
      return P(`M${cx} ${cy}L${x1.toFixed(1)} ${y1.toFixed(1)}A${r} ${r} 0 ${f > 0.5 ? 1 : 0} 1 ${x2.toFixed(1)} ${y2.toFixed(1)}Z`, { c: colours[i], op: 0.24, f: 0.1, sw: 1.2 });
    })
    .join("");
}

/** Gear outline with `teeth` teeth. */
export function gear(cx, cy, r, teeth = 8, depth = 5, o = {}) {
  const pts = [];
  for (let i = 0; i < teeth * 2; i++) {
    const a = (i * Math.PI) / teeth;
    const rr = i % 2 === 0 ? r + depth : r;
    pts.push(`${(cx + rr * Math.cos(a)).toFixed(1)} ${(cy + rr * Math.sin(a)).toFixed(1)}`);
  }
  return P(`M${pts.join("L")}Z`, o) + C(cx, cy, r * 0.42, o);
}

/** T-account with Dr / Cr sides and two sample figures. */
const tAccount = (x, y, w, h, left = "25,000", right = "10,000") =>
  R(x, y, w, h, { op: 0.16 }) +
  H(x, x + w, y + 18, { op: 0.16 }) +
  V(x + w / 2, y, y + h, { op: 0.16 }) +
  T(x + 6, y + 13, "Dr") +
  T(x + w / 2 + 6, y + 13, "Cr") +
  T(x + w / 2 - 6, y + h - 8, left, { a: "end" }) +
  T(x + w - 6, y + h - 8, right, { a: "end" }) +
  H(x, x + w, y + h - 18, { op: 0.09 });

/** Small banknote: rectangle with an oval in the middle and corner marks. */
const note = (x, y, w, h, c = GREEN) =>
  R(x, y, w, h, { r: 3, c, op: 0.22 }) +
  C(x + w / 2, y + h / 2, Math.min(w, h) / 4, { c, op: 0.2 }) +
  T(x + 6, y + 12, "100", { c, op: 0.3, size: 8 });

/** Cheque: rectangle with payee lines, amount box and signature squiggle. */
const cheque = (x, y, w, h) =>
  R(x, y, w, h, { r: 3, op: 0.2 }) +
  H(x + 10, x + w - 60, y + 16, { op: 0.12 }) +
  R(x + w - 52, y + 8, 44, 16, { op: 0.16 }) +
  H(x + 10, x + w - 60, y + 36, { op: 0.1 }) +
  H(x + 10, x + w - 60, y + 50, { op: 0.1 }) +
  P(`M${x + w - 70} ${y + h - 12}q8-14 14 0t10-4 18 4`, { op: 0.22, c: NAVY });

/** Small invoice / document sheet with a few ruled rows. */
const sheet = (x, y, w, h, rows = 5) =>
  R(x, y, w, h, { r: 3, op: 0.16 }) + RL(x + 8, x + w - 8, y + 22, 14, rows, { op: 0.08 });

/** Shipping container with ribs on a base. */
const container = (x, y, w = 56, h = 30, c = NAVY) =>
  R(x, y, w, h, { r: 2, c, op: 0.2 }) +
  Array.from({ length: Math.floor(w / 8) }, (_, i) => V(x + 8 + i * 8, y + 4, y + h - 4, { c, op: 0.1 })).join("");

/** Coin with a rupee-style mark, simple. */
const coin = (cx, cy, r, c = GOLD) => C(cx, cy, r, { c, op: 0.26, f: 0.1 }) + C(cx, cy, r * 0.6, { c, op: 0.14 });

/** Tag: a label shape with a punched hole. */
const tag = (x, y, w = 40, h = 22, c = ORANGE) =>
  P(`M${x} ${y}h${w - 8}l8 ${h / 2}-8 ${h / 2}H${x}Z`, { c, op: 0.22, f: 0.08 }) + C(x + 5, y + h / 2, 2.2, { c, op: 0.3, f: 0.3 });

/** Bar chart baseline with axes. */
const axes = (x, y, w, h, o = {}) => P(`M${x} ${y - h}V${y}H${x + w}`, { op: 0.22, ...o });

/** Rising / falling curves for economics and markets. */
const demandSupply = (x, y, w, h) =>
  axes(x, y, w, h) +
  P(`M${x + 10} ${y - h + 14}C${x + w * 0.45} ${y - h * 0.35} ${x + w * 0.55} ${y - h * 0.55} ${x + w - 10} ${y - h * 0.15}`, { c: ORANGE, op: 0.3, sw: 1.6 }) +
  P(`M${x + 10} ${y - h * 0.15}C${x + w * 0.45} ${y - h * 0.55} ${x + w * 0.55} ${y - h * 0.4} ${x + w - 10} ${y - h + 14}`, { c: TEAL, op: 0.3, sw: 1.6 }) +
  C(x + w * 0.5, y - h * 0.4, 3.2, { c: NAVY, op: 0.3, f: 0.3 });

// ---------- Accountancy (17) ----------
export const ART = {
  /* Journal entries: ruled journal page, Dr / Cr double columns. */
  journal: () =>
    R(22, 22, 276, 276, { r: 6, op: 0.12 }) +
    RL(22, 298, 66, 22, 11, { op: 0.07 }) +
    V(196, 22, 298, { op: 0.14 }) + V(200, 22, 298, { op: 0.14, c: GOLD }) +
    V(252, 22, 298, { op: 0.14 }) + V(256, 22, 298, { op: 0.14, c: GOLD }) +
    H(22, 298, 44, { op: 0.2 }) +
    T(30, 38, "JOURNAL", { size: 11, op: 0.34 }) +
    T(222, 38, "Dr", { a: "middle" }) + T(278, 38, "Cr", { a: "middle" }) +
    T(30, 88, "Cash A/c ............ Dr") + T(246, 88, "25,000", { a: "end" }) +
    T(30, 110, "     To Capital A/c") + T(292, 110, "25,000", { a: "end" }) +
    T(30, 154, "Purchases A/c ..... Dr") + T(246, 154, "8,400", { a: "end" }) +
    T(30, 176, "     To Bank A/c") + T(292, 176, "8,400", { a: "end" }) +
    T(30, 220, "Depreciation A/c .. Dr") + T(246, 220, "1,200", { a: "end" }) +
    T(30, 242, "     To Machinery A/c") + T(292, 242, "1,200", { a: "end" }) +
    P("M244 272l7 7 15-18", { c: GREEN, op: 0.34, sw: 2 }),

  /* Ledger accounts: ruled ledger paper with four T-accounts. */
  ledger: () =>
    RL(16, 304, 20, 16, 19, { op: 0.05 }) +
    tAccount(30, 36, 130, 112) + tAccount(170, 36, 120, 112, "18,000", "4,500") +
    tAccount(30, 176, 130, 112, "9,750", "9,750") + tAccount(170, 176, 120, 112, "600", "12,300") +
    T(160, 160, "balances", { a: "middle", size: 8 }),

  /* Trial balance: worksheet with debit and credit columns and totals. */
  "trial-balance": () => {
    const rows = [
      ["Capital", "", "58,000"], ["Drawings", "2,000", ""], ["Sales", "", "41,200"],
      ["Purchases", "23,400", ""], ["Debtors", "9,800", ""], ["Creditors", "", "6,350"],
      ["Furniture", "12,000", ""], ["Cash in hand", "3,150", ""],
    ];
    return (
      R(22, 26, 276, 270, { r: 4, op: 0.14 }) +
      H(22, 298, 56, { op: 0.2 }) +
      V(190, 26, 296, { op: 0.12 }) + V(246, 26, 296, { op: 0.12 }) +
      T(30, 46, "Particulars", { op: 0.32 }) + T(240, 46, "Debit", { a: "end", op: 0.32 }) + T(292, 46, "Credit", { a: "end", op: 0.32 }) +
      rows.map(([a, d, c], i) => T(30, 76 + i * 22, a) + (d ? T(240, 76 + i * 22, d, { a: "end" }) : "") + (c ? T(292, 76 + i * 22, c, { a: "end" }) : "") + H(22, 298, 84 + i * 22, { op: 0.05 })).join("") +
      H(22, 298, 262, { op: 0.26 }) + H(22, 298, 265, { op: 0.26 }) +
      T(30, 280, "Total", { op: 0.34 }) + T(240, 280, "34,750", { a: "end", op: 0.34 }) + T(292, 280, "34,750", { a: "end", op: 0.34 })
    );
  },

  /* Balance sheet: liabilities and capital on the left, assets on the right. */
  "balance-sheet": () =>
    R(20, 36, 280, 248, { r: 4, op: 0.16 }) +
    V(160, 36, 284, { op: 0.16 }) +
    H(20, 300, 72, { op: 0.16 }) +
    T(30, 62, "LIABILITIES", { op: 0.32, size: 9 }) + T(170, 62, "ASSETS", { op: 0.32, size: 9 }) +
    T(30, 98, "Capital", { op: 0.24 }) + T(150, 98, "58,000", { a: "end" }) +
    T(30, 120, "Reserves", { op: 0.24 }) + T(150, 120, "6,500", { a: "end" }) +
    T(30, 142, "Creditors", { op: 0.24 }) + T(150, 142, "6,350", { a: "end" }) +
    T(170, 98, "Furniture", { op: 0.24 }) + T(292, 98, "12,000", { a: "end" }) +
    T(170, 120, "Debtors", { op: 0.24 }) + T(292, 120, "9,800", { a: "end" }) +
    T(170, 142, "Cash", { op: 0.24 }) + T(292, 142, "3,150", { a: "end" }) +
    H(20, 300, 252, { op: 0.26 }) + H(20, 300, 256, { op: 0.26 }) +
    T(30, 276, "Total", { op: 0.34 }) + T(150, 276, "70,850", { a: "end", op: 0.34 }) + T(292, 276, "70,850", { a: "end", op: 0.34 }),

  /* Profit and loss: revenue and cost bars with a gross profit line. */
  "profit-loss": () =>
    axes(40, 262, 260, 200) +
    [[70, 150, GREEN], [110, 120, ORANGE], [150, 88, GREEN], [190, 60, ORANGE], [230, 40, GREEN]]
      .map(([x, h, c]) => R(x, 262 - h, 26, h, { c, op: 0.2, f: 0.1 })).join("") +
    P("M83 110L123 142L163 174L203 130L243 90", { c: GOLD, op: 0.34, sw: 1.6 }) +
    [[83, 110], [123, 142], [163, 174], [203, 130], [243, 90]].map(([x, y]) => C(x, y, 2.6, { c: GOLD, op: 0.4, f: 0.4 })).join("") +
    T(70, 278, "Sales", { size: 8 }) + T(110, 278, "Cost", { size: 8 }) + T(150, 278, "Gross", { size: 8 }) +
    T(190, 278, "Exp", { size: 8 }) + T(230, 278, "Net", { size: 8 }) +
    T(44, 52, "Gross profit", { size: 9, op: 0.3 }),

  /* Cash book: receipts and payments columns with cash and bank, plus notes. */
  "cash-book": () =>
    R(20, 24, 280, 164, { r: 4, op: 0.16 }) +
    V(160, 24, 188, { op: 0.16 }) + V(90, 24, 188, { op: 0.1 }) + V(230, 24, 188, { op: 0.1 }) + V(300, 24, 188, { op: 0.0 }) +
    H(20, 300, 50, { op: 0.2 }) +
    T(30, 40, "Receipts", { op: 0.3 }) + T(170, 40, "Payments", { op: 0.3 }) +
    RL(20, 300, 70, 20, 6, { op: 0.06 }) +
    T(30, 84, "Cash", { op: 0.24 }) + T(88, 84, "8,000", { a: "end" }) + T(170, 84, "Rent", { op: 0.24 }) + T(228, 84, "1,200", { a: "end" }) +
    T(30, 104, "Bank", { op: 0.24 }) + T(88, 104, "5,500", { a: "end" }) + T(170, 104, "Wages", { op: 0.24 }) + T(228, 104, "900", { a: "end" }) +
    T(30, 124, "Sales", { op: 0.24 }) + T(88, 124, "2,200", { a: "end" }) + T(170, 124, "Purchase", { op: 0.24 }) + T(228, 124, "3,100", { a: "end" }) +
    note(44, 214, 116, 60) + note(186, 222, 110, 52, ORANGE) + coin(96, 200, 9) + coin(118, 204, 7) + coin(262, 200, 8),

  /* Bank reconciliation: passbook page, a cheque and a reconciliation statement. */
  "bank-reconciliation": () =>
    R(22, 36, 150, 232, { r: 4, op: 0.16 }) +
    RL(22, 172, 66, 18, 10, { op: 0.07 }) +
    V(70, 36, 268, { op: 0.12 }) + V(118, 36, 268, { op: 0.12 }) +
    T(26, 52, "Date", { op: 0.3, size: 8 }) + T(74, 52, "Narration", { op: 0.3, size: 8 }) +
    [0, 1, 2, 3, 4, 5, 6].map((i) => P(`M150 ${84 + i * 18}l3 3 6-7`, { c: GREEN, op: 0.3, sw: 1.6 })).join("") +
    cheque(186, 52, 118, 62) +
    R(186, 140, 118, 118, { r: 4, op: 0.16 }) +
    T(194, 158, "Bank", { op: 0.3, size: 8 }) + T(194, 180, "+ Cheque", { size: 8 }) + T(194, 202, "- Deposit", { size: 8 }) +
    H(186, 304, 218, { op: 0.14 }) + T(194, 240, "Adjusted", { op: 0.3, size: 8 }) + T(296, 240, "=", { a: "end", op: 0.3 }),

  /* Depreciation: fixed asset register and a declining balance curve. */
  depreciation: () =>
    R(22, 28, 276, 100, { r: 4, op: 0.14 }) +
    RL(22, 298, 52, 18, 4, { op: 0.07 }) +
    V(120, 28, 128, { op: 0.1 }) + V(200, 28, 128, { op: 0.1 }) + V(256, 28, 128, { op: 0.1 }) +
    T(28, 44, "Asset", { op: 0.3, size: 8 }) + T(126, 44, "Cost", { op: 0.3, size: 8 }) + T(206, 44, "Rate", { op: 0.3, size: 8 }) + T(262, 44, "Dep.", { op: 0.3, size: 8 }) +
    T(28, 70, "Machinery", { size: 8 }) + T(116, 70, "60,000", { a: "end", size: 8 }) + T(248, 70, "10%", { a: "end", size: 8 }) +
    T(28, 88, "Furniture", { size: 8 }) + T(116, 88, "12,000", { a: "end", size: 8 }) + T(248, 88, "10%", { a: "end", size: 8 }) +
    axes(40, 290, 250, 120) +
    P("M44 170C80 200 110 220 150 232S230 250 292 260", { c: ORANGE, op: 0.34, sw: 1.8 }) +
    P("M44 170 L292 260", { op: 0.07, dash: "3 4" }) +
    T(44, 160, "Book value", { size: 8, op: 0.3 }),

  /* Final accounts: trading and profit and loss T-accounts above a balance sheet. */
  "final-accounts": () =>
    R(20, 30, 134, 112, { r: 3, op: 0.16 }) + V(87, 30, 142, { op: 0.16 }) + H(20, 154, 50, { op: 0.16 }) +
    T(26, 44, "Trading A/c", { size: 8, op: 0.3 }) +
    R(166, 30, 134, 112, { r: 3, op: 0.16 }) + V(233, 30, 142, { op: 0.16 }) + H(166, 300, 50, { op: 0.16 }) +
    T(172, 44, "P and L A/c", { size: 8, op: 0.3 }) +
    R(20, 164, 280, 136, { r: 3, op: 0.16 }) + V(160, 164, 300, { op: 0.16 }) + H(20, 300, 186, { op: 0.16 }) +
    T(28, 180, "Balance Sheet", { size: 8, op: 0.3 }) +
    T(28, 214, "Capital 58,000", { size: 8 }) + T(28, 240, "Creditors 6,350", { size: 8 }) +
    T(168, 214, "Stock 9,400", { size: 8 }) + T(168, 240, "Cash 3,150", { size: 8 }) +
    H(20, 300, 282, { op: 0.26 }) + H(20, 300, 285, { op: 0.26 }) + T(28, 298, "Total 70,850", { size: 8, op: 0.34 }),

  /* Cost accounting: cost sheet with gears and a labour clock. */
  "cost-accounting": () =>
    R(24, 30, 180, 240, { r: 4, op: 0.14 }) +
    T(34, 52, "Cost Sheet", { size: 10, op: 0.32 }) +
    RL(24, 204, 64, 22, 9, { op: 0.06 }) +
    T(34, 84, "Direct material", { size: 8 }) + T(194, 84, "40,000", { a: "end", size: 8 }) +
    T(34, 106, "Direct labour", { size: 8 }) + T(194, 106, "22,000", { a: "end", size: 8 }) +
    T(34, 128, "Factory overhead", { size: 8 }) + T(194, 128, "9,500", { a: "end", size: 8 }) +
    T(34, 150, "Prime cost", { size: 8, op: 0.34 }) + T(194, 150, "62,000", { a: "end", size: 8, op: 0.34 }) +
    T(34, 172, "Works cost", { size: 8, op: 0.34 }) + T(194, 172, "71,500", { a: "end", size: 8, op: 0.34 }) +
    H(24, 204, 186, { op: 0.26 }) + H(24, 204, 189, { op: 0.26 }) +
    gear(252, 104, 22, 9, 5, { c: TEAL, op: 0.18, f: 0.04 }) +
    gear(236, 196, 14, 8, 4, { c: GOLD, op: 0.18, f: 0.04 }) +
    C(252, 250, 26, { c: NAVY, op: 0.18 }) + V(252, 250, 232, { c: NAVY, op: 0.3 }) + V(252, 250, 262, { c: NAVY, op: 0.22 }),

  /* GST and tax: a tax invoice with CGST, SGST and IGST boxes. */
  "gst-tax": () =>
    R(44, 26, 232, 200, { r: 4, op: 0.16 }) +
    T(56, 48, "TAX INVOICE", { size: 11, op: 0.34 }) +
    RL(44, 276, 62, 18, 7, { op: 0.06 }) +
    T(56, 94, "Item", { size: 8, op: 0.3 }) + T(260, 94, "Amount", { size: 8, a: "end", op: 0.3 }) +
    T(56, 114, "Goods A", { size: 8 }) + T(260, 114, "10,000", { size: 8, a: "end" }) +
    T(56, 132, "Goods B", { size: 8 }) + T(260, 132, "4,000", { size: 8, a: "end" }) +
    H(44, 276, 146, { op: 0.2 }) + T(56, 164, "Taxable value", { size: 8 }) + T(260, 164, "14,000", { size: 8, a: "end" }) +
    [["CGST", "9%", 44], ["SGST", "9%", 124], ["IGST", "18%", 204]].map(([l, p, x]) =>
      R(x, 244, 68, 46, { r: 4, c: TEAL, op: 0.22, f: 0.05 }) +
      T(x + 34, 262, l, { a: "middle", c: TEAL, op: 0.36, size: 9 }) +
      T(x + 34, 280, p, { a: "middle", c: TEAL, op: 0.32, size: 8 })
    ).join("") +
    T(262, 226, "%", { a: "end", op: 0.22, size: 14 }),

  /* Auditing: checklist with ticked boxes, a verification stamp and a magnifier. */
  auditing: () =>
    R(40, 30, 200, 232, { r: 4, op: 0.16 }) +
    T(52, 52, "Audit checklist", { size: 9, op: 0.32 }) +
    [0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
      const y = 70 + i * 22;
      return R(52, y, 12, 12, { r: 2, op: 0.22 }) + H(72, 226, y + 10, { op: 0.06 }) +
        (i % 3 !== 2 ? P(`M54 ${y + 6}l3 3 6-6`, { c: GREEN, op: 0.4, sw: 1.8 }) : "");
    }).join("") +
    C(246, 236, 26, { op: 0.2 }) + P("M262 254l22 22", { op: 0.22, sw: 4 }) +
    C(96, 280, 26, { c: GREEN, op: 0.24, dash: "3 3" }) + T(96, 284, "AUDITED", { a: "middle", c: GREEN, op: 0.34, size: 7 }),

  /* Financial accounting: calculator beside a spreadsheet grid. */
  "financial-accounting": () =>
    R(26, 40, 112, 150, { r: 10, op: 0.2 }) + R(38, 54, 88, 26, { r: 3, op: 0.2 }) +
    [58, 90, 122, 154].flatMap((y) => [44, 72, 100].map((x) => R(x, y, 22, 18, { r: 3, op: 0.18 }))).join("") +
    R(160, 60, 134, 118, { r: 2, op: 0.16 }) +
    RL(160, 294, 80, 20, 5, { op: 0.08 }) + V(200, 60, 178, { op: 0.08 }) + V(240, 60, 178, { op: 0.08 }) +
    T(166, 74, "Sum", { size: 8, op: 0.3 }) + T(206, 74, "=A1", { size: 8, op: 0.3 }) + T(246, 74, "fx", { size: 8, op: 0.3 }) +
    T(166, 118, "1,20,000", { size: 8 }) + T(206, 118, "0.18", { size: 8 }) +
    P("M160 214h134M160 234h134", { op: 0.06 }) + P("M176 252L216 230", { c: GOLD, op: 0.26, sw: 1.8 }),

  /* Partnership accounts: profit-sharing deed with a 3 : 2 : 1 pie chart. */
  partnership: () =>
    R(30, 36, 250, 170, { r: 10, op: 0.16 }) +
    RL(46, 262, 60, 16, 8, { op: 0.07 }) +
    T(46, 52, "Partnership deed", { size: 9, op: 0.32, serif: true }) +
    T(46, 100, "Capital accounts", { size: 8 }) + T(46, 120, "Profit sharing 3 : 2 : 1", { size: 8 }) +
    T(46, 140, "Interest on capital", { size: 8 }) + T(46, 160, "Salary to partners", { size: 8 }) +
    pie(232, 252, 44, [0.5, 0.333, 0.167], [GREEN, GOLD, ORANGE]) +
    C(232, 252, 44, { op: 0.16 }),

  /* Company accounts: share certificate with a seal, dividend and debenture lines. */
  "company-accounts": () =>
    R(22, 44, 276, 214, { r: 6, op: 0.16 }) + R(30, 52, 260, 198, { r: 4, op: 0.08 }) +
    RL(40, 280, 66, 6, 5, { op: 0.05, c: GOLD }) +
    T(44, 92, "Share capital", { size: 10, op: 0.34, serif: true }) +
    T(44, 118, "Equity shares of Rs 10 each", { size: 8 }) +
    T(44, 140, "Debentures 10 percent", { size: 8 }) +
    T(44, 162, "Dividend 12 percent", { size: 8 }) +
    H(44, 200, 184, { op: 0.16 }) +
    T(44, 206, "Authorised capital 5,00,000", { size: 8, op: 0.3 }) +
    C(236, 206, 30, { c: GOLD, op: 0.3, f: 0.06 }) + C(236, 206, 22, { c: GOLD, op: 0.18 }) +
    P("M230 206l4 4 8-9", { c: GOLD, op: 0.36, sw: 2 }),

  /* Business mathematics: formulas, a growth curve and statistics axes. */
  "business-math": () =>
    T(26, 56, "x = Σx / n", { size: 13, serif: true, op: 0.3 }) +
    T(26, 92, "σ = √(Σ(x − x̄)² / n)", { size: 10, serif: true, op: 0.26 }) +
    T(26, 124, "CI = P × r × t / 100", { size: 10, serif: true, op: 0.26 }) +
    T(26, 156, "A = P(1 + r)ⁿ", { size: 11, serif: true, op: 0.3 }) +
    T(180, 62, "%  ÷  ×  √", { size: 12, op: 0.3 }) +
    axes(40, 290, 252, 150) +
    P("M48 260C100 252 150 214 190 186S260 120 290 98", { c: TEAL, op: 0.34, sw: 1.8 }) +
    [60, 110, 160, 210, 260].map((x, i) => R(x, 290 - (40 + i * 20), 12, 40 + i * 20, { c: GOLD, op: 0.12, f: 0.08 })).join(""),

  /* Accounting office: desk with a calculator, pencils, a monitor and papers. */
  "accounting-office": () =>
    H(16, 304, 268, { op: 0.22 }) +
    R(34, 196, 42, 70, { r: 3, op: 0.18 }) + [0, 1, 2].map((i) => P(`M${44 + i * 10} 196 L${46 + i * 10} 170`, { c: ORANGE, op: 0.3, sw: 2.2 })).join("") +
    R(96, 226, 74, 40, { r: 3, op: 0.18 }) +
    R(190, 80, 116, 90, { r: 4, op: 0.2 }) + R(200, 90, 96, 60, { op: 0.08 }) + RL(200, 296, 100, 12, 4, { op: 0.07 }) +
    P("M240 170v22M228 192h24", { op: 0.2 }) +
    R(236, 252, 30, 16, { r: 2, op: 0.18 }) +
    R(180, 218, 74, 46, { r: 4, op: 0.16 }) + RL(188, 246, 228, 9, 3, { op: 0.08 }) +
    R(254, 170, 40, 40, { r: 6, op: 0.16 }) + [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => R(260 + c * 9, 176 + r * 9, 6, 6, { r: 1, op: 0.18 }))).join(""),

  // ---------- Commerce (18) ----------
  /* Principles of commerce: an exchange cycle, coins and price tags. */
  "principles-commerce": () =>
    P("M86 162A74 74 0 0 1 226 138", { c: TEAL, op: 0.26, sw: 1.8 }) +
    P("M226 158A74 74 0 0 1 86 182", { c: ORANGE, op: 0.26, sw: 1.8 }) +
    P("M226 138l-2 14-12-6", { c: TEAL, op: 0.3, sw: 1.8 }) +
    P("M86 182l2-14 12 6", { c: ORANGE, op: 0.3, sw: 1.8 }) +
    T(120, 160, "buy", { size: 9, op: 0.3 }) + T(184, 160, "sell", { size: 9, op: 0.3 }) +
    coin(56, 70, 14, GOLD) + coin(270, 70, 14, GOLD) + coin(56, 262, 14, GOLD) + coin(270, 262, 14, GOLD) +
    tag(206, 36, 52, 24) + tag(50, 214, 52, 24, GREEN) + tag(220, 220, 52, 24, GREEN),

  /* International trade: containers on a ship, a globe with routes, a bill of exchange. */
  "international-trade": () =>
    container(26, 214, 52, 28) + container(82, 214, 52, 28, ORANGE) + container(138, 214, 52, 28, TEAL) +
    P("M190 234H292L278 260H200Z", { op: 0.22, f: 0.06 }) +
    R(214, 210, 36, 24, { op: 0.16 }) + R(256, 214, 24, 20, { op: 0.16 }) +
    C(252, 90, 44, { op: 0.2 }) + P("M252 46V134M208 90H296", { op: 0.1 }) + P("M252 46C230 70 230 110 252 134", { op: 0.12 }) +
    P("M250 112Q196 100 180 150", { op: 0.26, dash: "4 4", c: ORANGE }) +
    sheet(24, 36, 118, 92, 4) + T(34, 56, "Bill of exchange", { size: 8, op: 0.3 }) +
    C(214, 148, 6, { c: ORANGE, op: 0.3, f: 0.3 }),

  /* Banking: cheques, a passbook and a coin stack. */
  banking: () =>
    cheque(22, 40, 176, 86) + cheque(60, 150, 150, 74) +
    R(228, 150, 74, 126, { r: 4, op: 0.18 }) + RL(236, 294, 168, 14, 7, { op: 0.07 }) +
    T(236, 162, "Passbook", { size: 7, op: 0.3 }) + T(236, 196, "Dep 5,000", { size: 7 }) + T(236, 224, "Wdl 1,200", { size: 7 }) +
    coin(40, 282, 8) + coin(52, 282, 8) + coin(64, 282, 8) + coin(46, 270, 8) + coin(58, 270, 8) + coin(52, 258, 8),

  /* Marketing: megaphone, a target with arrow and a campaign curve. */
  marketing: () =>
    P("M40 150L120 126V186L40 162Z", { c: ORANGE, op: 0.26, f: 0.06 }) +
    R(26, 146, 16, 20, { r: 2, op: 0.22 }) +
    P("M120 126Q196 100 210 40V270Q196 210 120 186", { c: ORANGE, op: 0.22 }) +
    C(248, 220, 46, { c: TEAL, op: 0.16 }) + C(248, 220, 30, { c: TEAL, op: 0.2 }) + C(248, 220, 13, { c: TEAL, op: 0.28, f: 0.2 }) +
    P("M248 220L292 176", { c: TEAL, op: 0.3, sw: 1.6 }) + P("M286 170l8 6-6 8", { c: TEAL, op: 0.3, sw: 1.6 }) +
    P("M40 280C90 270 120 240 150 252S200 190 290 78", { c: GREEN, op: 0.22, sw: 1.6, dash: "4 4" }) +
    tag(30, 30, 60, 24, ORANGE) + T(42, 46, "SALE 20%", { size: 8, op: 0.34 }),

  /* Business organisation: an ownership chart with four forms. */
  "business-organisation": () =>
    R(102, 30, 116, 36, { r: 4, op: 0.22, f: 0.04 }) + T(160, 53, "Business", { a: "middle", size: 9, op: 0.34 }) +
    H(56, 264, 92, { op: 0.16 }) + V(160, 66, 92, { op: 0.16 }) +
    [["Sole", 16], ["Partner", 92], ["Company", 168], ["Co-op", 244]].map(([l, x]) =>
      V(x + 24, 92, 118, { op: 0.16 }) + R(x, 118, 48, 30, { r: 3, op: 0.2 }) + T(x + 24, 137, l, { a: "middle", size: 8, op: 0.3 })
    ).join("") +
    R(16, 176, 288, 110, { r: 6, op: 0.12 }) +
    T(30, 200, "Unlimited liability   Limited liability", { size: 8, op: 0.26 }) +
    RL(30, 290, 214, 18, 4, { op: 0.07 }) + T(30, 262, "Registered, shares, dividend", { size: 8, op: 0.24 }),

  /* Entrepreneurship: stairs with a flag, a bulb and a business plan sheet. */
  entrepreneurship: () =>
    P("M30 280V236H72V200H114V164H156V128H198V92H240V56H282V280Z", { op: 0.16, f: 0.03 }) +
    P("M240 56V16M240 16l22 8-22 8", { c: ORANGE, op: 0.3, sw: 1.6 }) +
    C(88, 88, 22, { c: GOLD, op: 0.3, f: 0.06 }) + R(80, 110, 16, 14, { r: 2, op: 0.22 }) +
    P("M74 74L66 66M102 74L110 66M88 62V52", { c: GOLD, op: 0.3, sw: 1.4 }) +
    sheet(160, 120, 80, 100, 6) + T(168, 136, "Plan", { size: 8, op: 0.3 }) +
    T(60, 262, "Idea → Plan → Launch", { size: 8, op: 0.26 }),

  /* Consumer protection: product label with barcode, a quality seal and a bill. */
  "consumer-protection": () =>
    R(24, 30, 150, 90, { r: 5, op: 0.18 }) + RL(36, 162, 50, 14, 4, { op: 0.07 }) +
    [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => R(40 + i * 11, 96, i % 3 === 0 ? 4 : 2, 22, { op: 0.22, f: 0.2 })).join("") +
    sheet(196, 40, 100, 120, 6) +
    P("M246 200l12 4 4 12 12 2-4 12 4 12-12 6-12-6-12 0 4-12-4-12 12-2z", { c: GREEN, op: 0.28, f: 0.06 }) +
    C(246, 230, 6, { c: GREEN, op: 0.3 }) +
    T(64, 150, "QUALITY CHECKED", { size: 8, op: 0.3 }) + R(24, 180, 170, 92, { r: 6, op: 0.12 }) +
    T(34, 202, "Bill of supply", { size: 8, op: 0.26 }) + H(34, 184, 218, { op: 0.06 }) + T(34, 240, "Receipt  Rs 1,250", { size: 8, op: 0.26 }),

  /* Insurance: policy document, a shield and an umbrella. */
  insurance: () =>
    sheet(30, 34, 130, 150, 8) + T(44, 58, "POLICY", { size: 9, op: 0.34 }) +
    P("M236 100Q270 92 290 64V126Q282 170 236 192Q190 170 182 126V64Q202 92 236 100Z", { c: TEAL, op: 0.24, f: 0.07 }) +
    P("M236 128l8 8 16-16", { c: TEAL, op: 0.3, sw: 2 }) +
    P("M150 280Q170 220 210 230Q230 214 258 226Q282 240 290 280", { op: 0.2 }) + V(220, 230, 280, { op: 0.2 }) +
    R(176, 208, 40, 22, { r: 2, op: 0.18 }) + T(180, 223, "Rs 450", { size: 7, op: 0.3 }) +
    T(30, 200, "Premium receipt", { size: 8, op: 0.26 }) + RL(30, 160, 210, 14, 3, { op: 0.07 }),

  /* Stock exchange: candlestick chart, a share certificate and a ticker. */
  "stock-exchange": () =>
    axes(24, 214, 160, 170, { op: 0.2 }) +
    [[40, 90, 110], [62, 110, 80], [84, 80, 120], [106, 104, 70], [128, 60, 90], [150, 70, 50]].map(([x, top, bot], i) =>
      V(x, top - 10, bot + 10, { op: 0.2, sw: 1 }) + R(x - 5, top, 10, bot - top, { c: i % 2 ? ORANGE : GREEN, op: 0.22, f: 0.14 })
    ).join("") +
    P("M30 180L70 140L110 150L160 80", { c: TEAL, op: 0.3, sw: 1.4 }) + P("M160 80l-8 2m8-2l-2 8", { c: TEAL, op: 0.3, sw: 1.4 }) +
    R(206, 40, 96, 130, { r: 4, op: 0.18 }) + C(254, 92, 16, { c: GOLD, op: 0.22 }) + RL(216, 290, 124, 12, 4, { op: 0.07 }) +
    T(216, 60, "SHARE", { size: 8, op: 0.3 }) +
    R(20, 260, 280, 34, { r: 4, op: 0.12 }) + T(28, 282, "RELIANCE 2,410  ↑   TCS 3,920  ↓", { size: 8, op: 0.26 }),

  /* E-commerce: a shopping cart, a card and a phone with a payment receipt. */
  "e-commerce": () =>
    P("M24 60H54L72 170H160L178 86H66", { op: 0.22, sw: 1.8 }) +
    C(86, 196, 7, { op: 0.22 }) + C(146, 196, 7, { op: 0.22 }) +
    R(96, 110, 56, 30, { r: 4, op: 0.2 }) + R(96, 118, 56, 6, { op: 0.2, f: 0.2 }) +
    R(190, 40, 96, 150, { r: 14, op: 0.2 }) + R(200, 58, 76, 112, { r: 3, op: 0.1 }) +
    T(210, 80, "PAID", { size: 14, op: 0.32 }) + T(210, 104, "Rs 1,250", { size: 8, op: 0.26 }) + RL(210, 268, 124, 14, 4, { op: 0.07 }) +
    R(26, 236, 110, 56, { r: 3, op: 0.18 }) + H(26, 136, 258, { op: 0.14 }) + P("M26 250l12 12 12-12", { op: 0.2 }) +
    P("M48 210Q76 190 108 210", { c: ORANGE, op: 0.26, sw: 1.6, dash: "3 3" }),

  /* Business economics: demand and supply curves crossing at equilibrium. */
  "business-economics": () =>
    axes(40, 280, 240, 220) +
    P("M52 60L270 240", { c: ORANGE, op: 0.3, sw: 1.8 }) + T(278, 246, "D", { size: 10, op: 0.34 }) +
    P("M52 250L270 70", { c: TEAL, op: 0.3, sw: 1.8 }) + T(278, 66, "S", { size: 10, op: 0.34 }) +
    P("M160 160V280M40 160H160", { op: 0.14, dash: "3 4" }) + C(160, 160, 4, { c: NAVY, op: 0.36, f: 0.4 }) +
    T(164, 154, "E", { size: 9, op: 0.34 }) + T(20, 84, "Price", { size: 8, op: 0.26 }) + T(230, 296, "Quantity", { size: 8, op: 0.26 }),

  /* Logistics and warehousing: shelves, a truck and an inventory register. */
  "logistics-warehousing": () =>
    R(22, 36, 170, 130, { r: 3, op: 0.16 }) + H(22, 192, 100, { op: 0.16 }) + H(22, 192, 132, { op: 0.16 }) + V(90, 36, 166, { op: 0.12 }) + V(140, 36, 166, { op: 0.12 }) +
    container(30, 52, 22, 16, NAVY) + container(102, 52, 22, 16, ORANGE) + container(40, 112, 20, 14, TEAL) + container(110, 112, 22, 16, NAVY) +
    R(210, 36, 88, 110, { r: 3, op: 0.16 }) + RL(218, 292, 54, 14, 6, { op: 0.07 }) + T(218, 48, "Stock", { size: 8, op: 0.3 }) +
    R(40, 210, 118, 56, { r: 6, op: 0.18 }) + R(158, 226, 48, 40, { r: 3, op: 0.18 }) +
    C(70, 272, 10, { op: 0.2 }) + C(140, 272, 10, { op: 0.2 }) + C(172, 272, 8, { op: 0.2 }) + C(196, 272, 8, { op: 0.2 }) +
    P("M212 240L208 226H158", { op: 0.1 }),

  /* Business law: scales of justice, a contract with seal and signature lines. */
  "business-law": () =>
    V(120, 56, 270, { op: 0.22, sw: 2.4 }) + H(70, 170, 56, { op: 0.22, sw: 2.4 }) + P("M70 56L54 120M70 56L86 120M170 56L154 120M170 56L186 120", { op: 0.16 }) +
    P("M46 120H94Q94 140 70 140Q46 140 46 120Z", { op: 0.24, f: 0.04 }) + P("M146 120H194Q194 140 170 140Q146 140 146 120Z", { op: 0.24, f: 0.04 }) +
    R(206, 150, 90, 130, { r: 4, op: 0.18 }) + RL(216, 288, 174, 14, 5, { op: 0.07 }) +
    C(248, 266, 12, { c: GOLD, op: 0.3, f: 0.06 }) + P("M212 282Q240 250 262 276T290 262", { op: 0.26 }) +
    R(24, 200, 110, 70, { r: 4, op: 0.16 }) + RL(34, 124, 218, 14, 3, { op: 0.07 }),

  /* Trade documentation: purchase order, sales invoice, delivery challan and bill of exchange. */
  "trade-documentation": () =>
    sheet(24, 24, 116, 118, 6) + T(34, 44, "PO", { size: 9, op: 0.34 }) +
    sheet(160, 24, 116, 118, 6) + T(170, 44, "Invoice", { size: 9, op: 0.34 }) +
    sheet(24, 170, 116, 118, 6) + T(34, 190, "Challan", { size: 9, op: 0.34 }) + P("M96 240l8 8 14-18", { c: GREEN, op: 0.34, sw: 2 }) +
    sheet(160, 170, 116, 118, 6) + T(170, 190, "BOE", { size: 9, op: 0.34 }) + C(218, 240, 14, { c: ORANGE, op: 0.26 }),

  /* Human resource management: employee ID cards, a payroll sheet and an attendance grid. */
  "human-resource": () =>
    R(24, 30, 92, 62, { r: 6, op: 0.18 }) + C(48, 58, 8, { op: 0.2 }) + RL(64, 106, 52, 9, 3, { op: 0.1 }) +
    R(132, 30, 92, 62, { r: 6, op: 0.18 }) + C(156, 58, 8, { op: 0.2 }) + RL(172, 214, 52, 9, 3, { op: 0.1 }) +
    R(24, 114, 200, 130, { r: 4, op: 0.16 }) + RL(24, 224, 134, 16, 7, { op: 0.07 }) +
    T(34, 128, "Name           Salary", { size: 8, op: 0.3 }) +
    [0, 1, 2, 3, 4].map((i) => T(34, 150 + i * 16, "Rs" + (i + 2) + "0,000", { size: 8 })).join("") +
    R(236, 114, 60, 130, { r: 4, op: 0.16 }) + [0, 1, 2, 3, 4, 5].flatMap((r) => [0, 1, 2].map((c) => R(244 + c * 16, 122 + r * 18, 10, 10, { r: 2, op: 0.18 }))).join("") +
    P("M168 262L178 272L198 250", { c: GREEN, op: 0.3, sw: 1.8 }),

  /* Business management: planning Gantt chart, organisation layers and a flag. */
  "business-management": () =>
    P("M160 30L278 110H42Z", { op: 0.2, f: 0.04 }) + H(60, 260, 110, { op: 0.16 }) +
    P("M60 138H260M60 170H260M60 202H260", { op: 0.1 }) +
    R(70, 128, 110, 14, { r: 3, c: TEAL, op: 0.2, f: 0.14 }) + R(120, 160, 120, 14, { r: 3, c: ORANGE, op: 0.2, f: 0.14 }) + R(96, 192, 150, 14, { r: 3, c: GREEN, op: 0.2, f: 0.14 }) +
    V(60, 120, 226, { op: 0.2 }) + H(60, 280, 226, { op: 0.2 }) +
    T(60, 252, "Q1     Q2     Q3     Q4", { size: 8, op: 0.26 }) +
    P("M244 210V270M244 210h24l-6 6 6 6h-24", { c: GOLD, op: 0.3, sw: 1.6 }),

  /* Retail business: shop shelves, a billing counter with receipt and barcode. */
  "retail-business": () =>
    R(24, 30, 152, 110, { r: 3, op: 0.16 }) + H(24, 176, 76, { op: 0.14 }) + H(24, 176, 120, { op: 0.14 }) +
    [0, 1, 2, 3, 4, 5].map((i) => R(34 + i * 24, 42, 16, 28, { r: 2, c: [TEAL, ORANGE, GOLD][i % 3], op: 0.22, f: 0.1 })).join("") +
    [0, 1, 2, 3, 4].map((i) => R(34 + i * 28, 84, 20, 26, { r: 2, op: 0.2 })).join("") +
    R(204, 40, 92, 170, { r: 4, op: 0.18 }) + RL(214, 286, 70, 14, 9, { op: 0.06 }) +
    T(214, 60, "BILL", { size: 9, op: 0.34 }) + T(286, 60, "Rs", { a: "end", size: 8, op: 0.26 }) +
    [0, 1, 2].map((i) => T(214, 96 + i * 16, "Item " + (i + 1), { size: 8, op: 0.26 })).join("") +
    H(214, 286, 146, { op: 0.16 }) + T(214, 164, "Total 2,460", { size: 8, op: 0.34 }) +
    [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((i) => R(30 + i * 9, 170, i % 2 ? 2 : 4, 40, { op: 0.22, f: 0.2 })).join("") +
    R(24, 230, 110, 60, { r: 4, op: 0.16 }) + T(34, 254, "Price tags", { size: 8, op: 0.26 }) + tag(40, 262, 40, 16, GREEN),

  /* Business communication: memo, speech bubbles, a meeting table and a presentation board. */
  "business-communication": () =>
    sheet(24, 30, 110, 130, 7) + T(34, 50, "MEMO", { size: 9, op: 0.34 }) +
    R(160, 40, 92, 52, { r: 12, op: 0.2 }) + P("M176 92l-8 12 16-12", { op: 0.2 }) + RL(172, 240, 56, 10, 3, { op: 0.08 }) +
    R(190, 110, 96, 40, { r: 12, c: ORANGE, op: 0.2 }) + P("M270 150l10 8-14-2", { c: ORANGE, op: 0.2 }) +
    R(30, 200, 150, 90, { r: 4, op: 0.16 }) + V(105, 200, 290, { op: 0.1 }) + H(30, 180, 245, { op: 0.1 }) +
    C(105, 250, 34, { op: 0.14 }) + [0, 1, 2, 3].map((i) => C(60 + i * 30, 222, 6, { op: 0.2 })).join("") +
    R(196, 200, 92, 90, { r: 4, op: 0.16 }) + V(212, 280, 290, { op: 0.2 }) + V(232, 262, 290, { op: 0.2 }) + V(252, 240, 290, { op: 0.2 }) + V(272, 228, 290, { op: 0.2 }) + P("M200 212L226 232L252 220L282 206", { c: TEAL, op: 0.3, sw: 1.6 }),
};

/** Full SVG document for a pack, 320 x 320 units. */
export function svgFor(id) {
  const body = ART[id]();
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 320" width="640" height="640">${body}</svg>`;
}
