// レシート家計簿 Web版：画面やFirebaseに依存しない計算ロジック（Android版と同じ結果になるように移植）

export const DEFAULT_CATEGORIES = [
  ["FOOD", "食費", "🥬", 0xFF43A047, false],
  ["DINING", "外食", "🍜", 0xFFF4511E, false],
  ["DAILY", "日用品", "🧻", 0xFF1E88E5, false],
  ["HEALTH", "医療・健康", "💊", 0xFFE53935, false],
  ["CLOTHING", "衣服・美容", "👕", 0xFF8E24AA, false],
  ["TRANSPORT", "交通・車", "🚃", 0xFF00897B, false],
  ["HOBBY", "趣味・娯楽", "🎮", 0xFFFDD835, false],
  ["EDUCATION", "教育・書籍", "📚", 0xFF6D4C41, false],
  ["HOUSING", "住居・光熱", "🏠", 0xFF546E7A, false],
  ["COMM", "通信", "📱", 0xFF3949AB, false],
  ["SOCIAL", "交際費", "🎁", 0xFFD81B60, false],
  ["FURUSATO", "ふるさと納税", "🏯", 0xFF5D4037, false],
  ["OTHER", "その他", "📦", 0xFF9E9E9E, false],
  ["SALARY", "給与", "💴", 0xFF2E7D32, true],
  ["BONUS", "賞与", "🎉", 0xFF00838F, true],
  ["SIDE_INCOME", "副収入", "💼", 0xFF6A1B9A, true],
  ["TRIP_ALLOWANCE", "出張手当", "🧳", 0xFF0277BD, true],
  ["POINT_CASHBACK", "ポイント・還元", "🪙", 0xFFEF6C00, true],
  ["INCOME_OTHER", "その他収入", "💰", 0xFF827717, true],
].map(([id, label, emoji, color, income], order) => ({ id, label, emoji, color, order, hidden: false, builtin: true, income, split: id === "DINING" ? "even" : "default" }));

export const OTHER_ID = "OTHER";
export const INCOME_OTHER_ID = "INCOME_OTHER";
export const PAYMENT_METHODS = ["現金", "クレジットカード", "QRコード決済", "交通系・電子マネー", "デビット・口座振替", "その他"];
export const DEFAULT_AI_MODEL = "gemini-3.5-flash";

/** Androidの 0xFFRRGGBB を CSS の色に */
export function cssColor(argb) {
  const n = Number(argb) >>> 0;
  return "#" + (n & 0xffffff).toString(16).padStart(6, "0");
}

/** まだ設定していないカテゴリは、名前から貯蓄らしいもの（投資信託・積立保険・iDeCoなど）を初期値で貯蓄扱いにする */
export const looksLikeSavings = (label = "") =>
  /投資|投信|積立|積み立て|貯蓄|貯金|預金|ideco|イデコ|確定拠出|nisa|ニーサ/i.test(label);

/** 収支と貯蓄率。savings = 支出のうち貯蓄に数えるカテゴリの合計 */
export function balance(income, expense, savings = 0) {
  const net = income - expense;
  const saved = savings + net;
  return { income, expense, savings, net, saved, rate: income > 0 ? Math.trunc((saved * 100) / income) : null };
}

// ---------------- 負担のしかた（割り勘）：Android の Split / Splitter と同じ ----------------

export const SPLIT_MODES = [
  { id: "default", label: "共通", hint: "標準の割合で分ける" },
  { id: "even", label: "半分ずつ", hint: "人数で均等に分ける" },
  { id: "ratio", label: "割合を指定", hint: "この明細だけ別の割合" },
  { id: "amount", label: "金額を指定", hint: "相手の負担額を円で入れる" },
  { id: "payer", label: "払った人だけ", hint: "個人の出費。精算に入らない" },
  { id: "other", label: "相手の分（立替）", hint: "全額を相手が負担" },
];
export const splitLabel = (id) => SPLIT_MODES.find((m) => m.id === id)?.label ?? "共通";

/** 既定の負担をまだ決めていないカテゴリの初期値：貯蓄は払った人だけ、外食は半分ずつ */
/** カテゴリの支払いルール → 明細の負担の既定値 */
export const categorySplit = (c) => ({ mode: c?.split ?? "default", weights: c?.splitWeights ?? {}, amounts: c?.splitAmounts ?? {} });
export const defaultSplitFor = (c) => (c.income ? "default" : c.savings || c.id === "FURUSATO" ? "payer" : c.id === "DINING" ? "even" : "default");

/** 明細の負担のしかた。splitMode がない古い明細は shared から */
export function splitOf(t) {
  const mode = SPLIT_MODES.some((m) => m.id === t.splitMode) ? t.splitMode : (t.shared === false ? "payer" : "default");
  return { mode, weights: t.splitWeights ?? {}, amounts: t.splitAmounts ?? {} };
}
/** 家族の共通の出費か（精算の対象） */
export const isShared = (t) => !t.isIncome && !t.business && splitOf(t).mode !== "payer";
/** 家計の支出として数えるか（会社経費は数えない） */
export const counts = (t) => !t.business;
/** 毎月の支出・予算として数えるか（会社経費・特別費を除く） */
export const everyday = (t) => !t.business && !t.special;

/** 保存するフィールド（shared は古い版との互換のため残す） */
export function splitFields(split) {
  return {
    splitMode: split.mode,
    splitWeights: split.mode === "ratio" && Object.keys(split.weights ?? {}).length ? split.weights : null,
    splitAmounts: split.mode === "amount" && Object.keys(split.amounts ?? {}).length ? split.amounts : null,
    shared: split.mode !== "payer",
  };
}

/** 割合で配分し、端数は小数部の大きい人から1円ずつ。割合が全員0なら均等 */
export function distribute(amount, people, weights) {
  if (!people.length) return {};
  const w = people.reduce((s, p) => s + (weights[p] ?? 0), 0) > 0 ? weights : Object.fromEntries(people.map((p) => [p, 1]));
  const sum = people.reduce((s, p) => s + (w[p] ?? 0), 0);
  const sign = amount < 0 ? -1 : 1;
  const abs = amount * sign;
  const raw = Object.fromEntries(people.map((p) => [p, (abs * (w[p] ?? 0)) / sum]));
  const out = Object.fromEntries(people.map((p) => [p, Math.floor(raw[p])]));
  let rest = abs - Object.values(out).reduce((a, b) => a + b, 0);
  const order = [...people].sort((a, b) => (raw[b] - Math.floor(raw[b])) - (raw[a] - Math.floor(raw[a])));
  for (const p of order) { if (rest <= 0) break; out[p] += 1; rest -= 1; }
  return Object.fromEntries(people.map((p) => [p, out[p] * sign]));
}

/** 1件の明細を、誰がいくら負担するかに分ける（合計は必ず amount） */
export function shares(amount, payer, split, members, defaultWeights = {}) {
  const people = [...new Set([...members, payer])].filter(Boolean);
  if (!people.length || !amount) return {};
  const std = Object.fromEntries(people.map((p) => [p, Math.max(0, defaultWeights[p] ?? 1)]));
  switch (split.mode) {
    case "payer": return { [payer]: amount };
    case "even": return distribute(amount, people, Object.fromEntries(people.map((p) => [p, 1])));
    case "ratio": return distribute(amount, people, Object.fromEntries(people.map((p) => [p, Math.max(0, split.weights?.[p] ?? 0)])));
    case "other": {
      const others = people.filter((p) => p !== payer);
      return others.length ? distribute(amount, others, std) : { [payer]: amount };
    }
    case "amount": {
      // 全員の額が決まっている（支払いルール：家賃 5万・3万など）ときは、その割合で分ける
      if (people.every((p) => (split.amounts?.[p] ?? -1) >= 0) && people.reduce((s, p) => s + split.amounts[p], 0) > 0) {
        return distribute(amount, people, Object.fromEntries(people.map((p) => [p, split.amounts[p]])));
      }
      const sign = amount < 0 ? -1 : 1;
      let left = amount * sign;
      const fixed = {};
      for (const p of people) {
        if (split.amounts?.[p] == null) continue;
        const v = Math.min(Math.max(0, split.amounts[p]), left);
        fixed[p] = v; left -= v;
      }
      let restPeople = people.filter((p) => !(p in fixed));
      if (!restPeople.length) restPeople = [payer];
      const rest = distribute(left, restPeople, Object.fromEntries(restPeople.map((p) => [p, 1])));
      return Object.fromEntries(people.map((p) => [p, ((fixed[p] ?? 0) + (rest[p] ?? 0)) * sign]));
    }
    default: return distribute(amount, people, std);
  }
}

/** 家計簿のカテゴリ一覧（保存済みの設定＋標準） */
export class Categories {
  constructor(stored = []) {
    const ids = new Set(stored.map((c) => c.id));
    const defIncome = Object.fromEntries(DEFAULT_CATEGORIES.map((c) => [c.id, c.income]));
    const merged = [
      ...stored.map((c) => {
        const x = { ...c, income: c.income ?? defIncome[c.id] ?? false, savings: c.savings ?? looksLikeSavings(c.label) };
        return { ...x, split: SPLIT_MODES.some((m) => m.id === c.split) && c.split !== "other" ? c.split : defaultSplitFor(x) };
      }),
      ...DEFAULT_CATEGORIES.filter((c) => !ids.has(c.id)),
    ];
    this.all = merged.sort((a, b) => (a.order ?? 999) - (b.order ?? 999) || a.label.localeCompare(b.label));
    this.byId = Object.fromEntries(this.all.map((c) => [c.id, c]));
  }
  get(id) { return this.byId[id] ?? this.byId[OTHER_ID]; }
  has(id) { return id in this.byId; }
  get visible() { return this.all.filter((c) => !c.income && (!c.hidden || c.id === OTHER_ID)); }
  get incomeVisible() { return this.all.filter((c) => c.income && (!c.hidden || c.id === INCOME_OTHER_ID)); }
}

/** 全角英数字・記号を半角に */
export function normalize(s) {
  let out = "";
  for (const c of String(s ?? "")) {
    const code = c.codePointAt(0);
    if (code >= 0xff10 && code <= 0xff19) out += String.fromCharCode(code - 0xff10 + 48);
    else if (code >= 0xff21 && code <= 0xff3a) out += String.fromCharCode(code - 0xff21 + 65);
    else if (code >= 0xff41 && code <= 0xff5a) out += String.fromCharCode(code - 0xff41 + 97);
    else out += ({ "￥": "¥", "，": ",", "、": ",", "．": ".", "－": "-", "−": "-", "‐": "-", "―": "-", "　": " ", "＠": "@", "＊": "*", "×": "x", "ｘ": "x", "Ｘ": "x", "（": "(", "）": ")", "％": "%", "：": ":", "／": "/" })[c] ?? c;
  }
  return out;
}

/** 照合用キー（Android の CategoryClassifier.key と同じ） */
export function key(s) {
  let out = "";
  for (const c of normalize(s).toUpperCase()) {
    const code = c.codePointAt(0);
    if (code >= 0x3041 && code <= 0x3096) out += String.fromCharCode(code + 0x60);
    else if (/\s/.test(c) || "*※・/".includes(c)) continue;
    else out += c;
  }
  return out;
}

/** 品名の掃除（軽減税率マークや末尾の数量を除く） */
export function cleanName(s) {
  return String(s ?? "")
    .replace(/^[0-9]{3,}\s+/, "")
    .replace(/^[\s◎○〇●◇◆□■☆★*※©®•・#>＞]+/, "")
    .replace(/[*※]+/g, "")
    .replace(/\s*[x×]\s*[0-9]{1,3}$/, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

// ---------------- 日付 ----------------

export const pad2 = (n) => String(n).padStart(2, "0");
export const ymd = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
export const ym = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
export const slashDate = (d) => `${d.getFullYear()}/${pad2(d.getMonth() + 1)}/${pad2(d.getDate())}`;
export const dayOnly = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
export const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
export const addMonths = (d, n) => new Date(d.getFullYear(), d.getMonth() + n, 1);
/** 明細の date（端末の現地時刻での0時のミリ秒。Android と同じ） */
export const millisOf = (d) => dayOnly(d).getTime();
export const dateOf = (millis) => dayOnly(new Date(millis));

export function parseDateInput(s) {
  const m = String(s ?? "").trim().match(/^(\d{4})[/\-.](\d{1,2})[/\-.](\d{1,2})$/);
  if (!m) return null;
  const d = new Date(+m[1], +m[2] - 1, +m[3]);
  return d.getMonth() === +m[2] - 1 ? d : null;
}

const WEEK = ["日", "月", "火", "水", "木", "金", "土"];

export class Period {
  constructor(type, start, end, weekStartsMonday = true) {
    Object.assign(this, { type, start, end, weekStartsMonday });
  }
  static of(type, anchor, weekStartsMonday = true) {
    const a = dayOnly(anchor);
    if (type === "week") {
      const first = weekStartsMonday ? 1 : 0;
      const back = (a.getDay() - first + 7) % 7;
      const s = addDays(a, -back);
      return new Period(type, s, addDays(s, 7), weekStartsMonday);
    }
    if (type === "month") {
      const s = new Date(a.getFullYear(), a.getMonth(), 1);
      return new Period(type, s, addMonths(s, 1), weekStartsMonday);
    }
    const s = new Date(a.getFullYear(), 0, 1);
    return new Period(type, s, new Date(a.getFullYear() + 1, 0, 1), weekStartsMonday);
  }
  get days() { return Math.round((this.end - this.start) / 86400000); }
  get label() {
    const md = (d) => `${d.getMonth() + 1}/${d.getDate()}`;
    if (this.type === "week") return `${md(this.start)}〜${md(addDays(this.end, -1))}`;
    if (this.type === "month") return `${this.start.getFullYear()}年${this.start.getMonth() + 1}月`;
    return `${this.start.getFullYear()}年`;
  }
  shift(n) {
    if (this.type === "week") return Period.of("week", addDays(this.start, 7 * n), this.weekStartsMonday);
    if (this.type === "month") return Period.of("month", addMonths(this.start, n), this.weekStartsMonday);
    return Period.of("year", new Date(this.start.getFullYear() + n, 0, 1), this.weekStartsMonday);
  }
  contains(d) { return d >= this.start && d < this.end; }
  buckets() {
    if (this.type === "year") {
      return Array.from({ length: 12 }, (_, m) => {
        const s = new Date(this.start.getFullYear(), m, 1);
        return { label: `${m + 1}月`, start: s, end: addMonths(s, 1) };
      });
    }
    return Array.from({ length: this.days }, (_, i) => {
      const d = addDays(this.start, i);
      return { label: this.type === "week" ? WEEK[d.getDay()] : String(d.getDate()), start: d, end: addDays(d, 1) };
    });
  }
}

export function aggregate(txns, period) {
  const inRange = txns.filter((t) => period.contains(dateOf(t.date)));
  const map = new Map();
  for (const t of inRange) {
    const c = map.get(t.category) ?? { id: t.category, amount: 0, count: 0 };
    c.amount += t.amount; c.count += 1; map.set(t.category, c);
  }
  const buckets = period.buckets().map((b) => {
    const m = {};
    for (const t of inRange) {
      const d = dateOf(t.date);
      if (d >= b.start && d < b.end) m[t.category] = (m[t.category] ?? 0) + t.amount;
    }
    return m;
  });
  return {
    total: inRange.reduce((s, t) => s + t.amount, 0),
    count: inRange.length,
    byCategory: [...map.values()].sort((a, b) => b.amount - a.amount),
    buckets,
  };
}

/** その月に適用される予算（適用開始月がその月以前で最も新しいもの）。budgets = [{month:'yyyy-MM', total, categories}] */
export function resolveBudget(month, budgets) {
  return budgets.filter((b) => b.month <= month).sort((a, b) => b.month.localeCompare(a.month))[0] ?? null;
}

export function budgetFor(period, budgets) {
  if (period.type === "week") return null;
  if (period.type === "month") return resolveBudget(ym(period.start), budgets);
  const months = Array.from({ length: 12 }, (_, m) => resolveBudget(`${period.start.getFullYear()}-${pad2(m + 1)}`, budgets)).filter(Boolean);
  if (!months.length) return null;
  const totals = months.map((b) => b.total).filter((v) => v != null);
  const categories = {};
  for (const b of months) for (const [k, v] of Object.entries(b.categories ?? {})) categories[k] = (categories[k] ?? 0) + v;
  return { month: ym(period.start), total: totals.length ? totals.reduce((a, b) => a + b, 0) : null, categories };
}

export function perDayLeft(spent, budget, period, today) {
  if (period.type !== "month" || !period.contains(dayOnly(today))) return null;
  const left = Math.round((period.end - dayOnly(today)) / 86400000);
  return left <= 0 ? null : Math.max(0, Math.floor((budget - spent) / left));
}

export function isOverPace(spent, budget, period, today) {
  if (period.type !== "month" || budget <= 0 || !period.contains(dayOnly(today))) return false;
  const elapsed = Math.round((dayOnly(today) - period.start) / 86400000) + 1;
  return spent / budget > elapsed / period.days + 0.05;
}

// ---------------- 立替・精算 ----------------

export const payerOf = (t) => t.paidBy || t.createdBy;

export function settlement(expenses, members, weights = {}, records = [], carry = {}) {
  const shared = expenses.filter(isShared);
  const people = [...new Set([...members, ...shared.map(payerOf), ...Object.keys(carry), ...records.flatMap((r) => [r.from, r.to])])].filter(Boolean);
  if (!people.length) return { total: 0, members: [], transfers: [] };
  const paid = {}, share = {};
  for (const t of shared) {
    const p = payerOf(t);
    paid[p] = (paid[p] ?? 0) + t.amount;
    for (const [u, v] of Object.entries(shares(t.amount, p, splitOf(t), members, weights))) share[u] = (share[u] ?? 0) + v;
  }
  const balances = people.map((p) => {
    const sent = records.filter((r) => r.from === p).reduce((s, r) => s + r.amount, 0);
    const received = records.filter((r) => r.to === p).reduce((s, r) => s + r.amount, 0);
    const c = carry[p] ?? 0;
    return { uid: p, paid: paid[p] ?? 0, share: share[p] ?? 0, sent, received, carry: c, balance: c + (paid[p] ?? 0) - (share[p] ?? 0) + sent - received };
  });
  return { total: shared.reduce((s, t) => s + t.amount, 0), members: balances, transfers: transfersOf(balances) };
}

/** 精算に入った明細の内訳（日付順）。各明細の shares を足すと settlement の負担額になる */
export function settlementLines(expenses, members, weights = {}) {
  return expenses.filter(isShared)
    .sort((a, b) => (a.date - b.date) || ((a.createdAt ?? 0) - (b.createdAt ?? 0)))
    .map((t) => ({ txn: t, shares: shares(t.amount, payerOf(t), splitOf(t), members, weights) }));
}

/** 精算に入らなかった明細の件数（自分だけの明細は数えない） */
export function settlementExcluded(expenses) {
  const v = expenses.filter((t) => !t.isIncome && !t.onlyMe);
  return { business: v.filter((t) => t.business).length, payerOnly: v.filter((t) => !t.business && splitOf(t).mode === "payer").length };
}

function transfersOf(balances) {
  const debtors = balances.filter((b) => b.balance < 0).map((b) => [b.uid, -b.balance]).sort((a, b) => b[1] - a[1]);
  const creditors = balances.filter((b) => b.balance > 0).map((b) => [b.uid, b.balance]).sort((a, b) => b[1] - a[1]);
  const transfers = [];
  while (debtors.length && creditors.length) {
    const [d, dv] = debtors[0]; const [c, cv] = creditors[0];
    const x = Math.min(dv, cv);
    if (x > 0) transfers.push({ from: d, to: c, amount: x });
    if (dv === x) debtors.shift(); else debtors[0] = [d, dv - x];
    if (cv === x) creditors.shift(); else creditors[0] = [c, cv - x];
  }
  return transfers;
}

/** 前の月までの未精算（繰越） */
export function carryOver(prior, members, weights, priorRecords) {
  const out = {};
  for (const m of settlement(prior, members, weights, priorRecords).members) if (m.balance) out[m.uid] = m.balance;
  return out;
}

/** LINE などで送る精算の文面（Android と同じ） */
export function summaryText(monthLabel, r, nameOf, ratioLabel) {
  const ms = r.members.filter((m) => m.paid || m.share || m.carry || m.sent || m.received);
  const lines = [`【${monthLabel}の家計の精算】`, `共通の出費 ${yen(r.total)}`,
    "　払った額：" + ms.map((m) => `${nameOf(m.uid)} ${yen(m.paid)}`).join("／"),
    "　負担額：" + ms.map((m) => `${nameOf(m.uid)} ${yen(m.share)}`).join("／") + (ratioLabel ? `（${ratioLabel}）` : "")];
  if (ms.some((m) => m.carry)) lines.push("　前月までの未精算：" + ms.filter((m) => m.carry).map((m) => `${nameOf(m.uid)} ${m.carry > 0 ? "受け取り" : "支払い"} ${yen(Math.abs(m.carry))}`).join("／"));
  for (const m of r.members.filter((m) => m.sent > 0)) lines.push(`　精算済み：${nameOf(m.uid)}が ${yen(m.sent)} を渡した`);
  lines.push(r.transfers.length ? r.transfers.map((t) => `→ ${nameOf(t.from)}から${nameOf(t.to)}へ ${yen(t.amount)}`).join("\n") : "→ 精算は必要ありません");
  return lines.join("\n");
}

export function goalSaved(g) { return (g.deposits ?? []).reduce((s, d) => s + (d.amount ?? 0), 0); }

export function monthlyNeeded(g, today) {
  const m = String(g.deadline ?? "").match(/^(\d{4})-(\d{2})$/);
  if (!m) return null;
  const left = g.target - goalSaved(g);
  if (left <= 0) return null;
  const months = (+m[1] - today.getFullYear()) * 12 + (+m[2] - (today.getMonth() + 1)) + 1;
  return months <= 0 ? left : Math.ceil(left / months);
}

// ---------------- レシート（AIの結果 → 確認画面 → 保存） ----------------

/** 家族の学習ルール（品名キー → カテゴリ）を最長一致で引く */
export function learnedFor(name, rules, cats) {
  const k = key(name);
  if (!k) return null;
  const ok = (id) => (id && (!cats || cats.has(id)) ? id : null);
  if (rules[k]) return ok(rules[k]);
  let best = null;
  for (const [kw, id] of Object.entries(rules)) if (kw.length >= 2 && k.includes(kw) && (!best || kw.length > best[0].length)) best = [kw, id];
  return best ? ok(best[1]) : null;
}

export function aiPrompt(cats) {
  const list = cats.visible.map((c) => `- ${c.id}: ${c.label}`).join("\n");
  return `あなたは日本のレシートを読み取るアシスタントです。画像のレシート（複数枚なら上から順につながった1枚）を読み、
次の形のJSONだけを返してください。説明文は不要です。
{"store":"店名（チェーンは正式名。例: ファミリーマート）","branch":"支店名（なければ空文字）",
 "date":"YYYY-MM-DD（読めなければ空文字）","total":支払合計の整数,
 "taxMode":"included か excluded か unknown",
 "items":[{"name":"品名","price":値引き後の金額の整数,"category":"カテゴリID"}]}
ルール:
- 値引き・割引の行は直前の品目の金額から差し引き、単独の品目にしない
- 小計・合計・消費税・お預り・お釣り・ポイントは items に含めない
- 品名の先頭の軽減税率マーク（◎ ※ * など）は除く
- 数量だけの行（「×2」など）は品名に含めない
- 飲食店（レストラン・居酒屋・カフェ）のレシートでは、料理や飲み物は DINING にする
- total は「合計」の金額
- category は次のIDから最も合うものを選ぶ:
${list}`;
}

export function reviewFromAi(json, cats, rules, renames, today = new Date()) {
  const cleaned = String(json).trim().replace(/^```json/, "").replace(/^```/, "").replace(/```$/, "").trim();
  const o = JSON.parse(cleaned);
  const items = [];
  for (const it of Array.isArray(o.items) ? o.items : []) {
    const raw = cleanName(it?.name);
    const price = Math.round(Number(it?.price ?? 0));
    if (!raw || !price) continue;
    const name = renames[key(raw)] ?? raw;
    const aiCat = cats.has(it?.category) && !cats.get(it.category).income ? it.category : null;
    const c = learnedFor(name, rules, cats) ?? aiCat ?? OTHER_ID;
    items.push({ id: items.length, name, price, category: c, suggested: c, ocrName: raw });
  }
  let date = parseDateInput(String(o.date ?? "").replace(/-/g, "/"));
  if (!date || date > addDays(dayOnly(today), 1)) date = dayOnly(today);
  const total = Math.round(Number(o.total ?? 0)) || items.reduce((s, i) => s + i.price, 0);
  const taxMode = o.taxMode === "included" ? "included" : o.taxMode === "excluded" ? "excluded" : "unknown";
  return { store: String(o.store ?? "").trim(), branch: String(o.branch ?? "").trim(), date, items, total, taxMode, source: "ai" };
}

export const itemsSum = (r) => r.items.reduce((s, i) => s + i.price, 0);
export const difference = (r) => (r.total > 0 && r.items.length ? r.total - itemsSum(r) : 0);

export function adjustment(r) {
  const diff = difference(r);
  if (diff === 0 || r.taxMode === "included") return 0;
  const sum = itemsSum(r);
  if (sum <= 0) return 0;
  const limit = Math.floor((sum * 11) / 100) + 1;
  return Math.abs(diff) <= limit ? diff : 0;
}

export const isConsistent = (r) => r.items.length > 0 && r.total > 0 && (difference(r) === 0 || adjustment(r) !== 0);

/** カテゴリ別の金額（外税などの差額は金額比で按分。合計はレシート合計と一致） */
export function categoryTotals(r, keyOf = (i) => i.category, fallback = OTHER_ID) {
  const base = {};
  for (const i of r.items) base[keyOf(i)] = (base[keyOf(i)] ?? 0) + i.price;
  for (const k of Object.keys(base)) if (base[k] === 0) delete base[k];
  const keys = Object.keys(base);
  if (!keys.length) return r.total > 0 ? { [fallback]: r.total } : {};
  const adj = adjustment(r);
  if (!adj) return base;
  const sum = keys.reduce((s, k) => s + base[k], 0);
  const raw = Object.fromEntries(keys.map((k) => [k, (adj * base[k]) / sum]));
  const result = Object.fromEntries(keys.map((k) => [k, base[k] + Math.floor(raw[k])]));
  let rest = adj - keys.reduce((s, k) => s + Math.floor(raw[k]), 0);
  const order = [...keys].sort((a, b) => (raw[b] - Math.floor(raw[b])) - (raw[a] - Math.floor(raw[a])));
  for (let i = 0; rest > 0 && order.length; i++, rest--) result[order[i % order.length]] += 1;
  return result;
}

/** 確認画面の内容を、Android と同じ形式の保存データにする */
export function buildSave(r, { uid, name, receiptId, now, payment, paidBy, split }) {
  const dateMs = millisOf(r.date);
  const store = [r.store, r.branch].filter(Boolean).join(" ");
  // 「相手の分」の品目は別の明細にして、全額を相手の負担にする
  const parts = categoryTotals(r, (i) => i.category + (i.forOther ? "|other" : "|"), OTHER_ID + "|");
  const totals = categoryTotals(r);
  const base = split ?? { mode: "default" };
  const txns = Object.entries(parts).map(([k, amount]) => {
    const [cat, tag] = k.split("|");
    const other = tag === "other";
    const names = r.items.filter((i) => i.category === cat && !!i.forOther === other).map((i) => i.name);
    return {
      amount, category: cat, date: dateMs, store,
      memo: (other ? "相手の分：" : "") + names.slice(0, 5).join("、") + (names.length > 5 ? ` ほか${names.length - 5}点` : ""),
      createdBy: uid, createdByName: name, receiptId, createdAt: now,
      payment: payment ?? "", paidBy: paidBy ?? "", recurringId: null,
      ...splitFields(other ? { mode: "other" } : base),
      business: false, updatedAt: 0, source: "",
    };
  });
  const receipt = {
    store: r.store, branch: r.branch, date: dateMs, total: Object.values(totals).reduce((a, b) => a + b, 0),
    items: r.items.map((i) => ({ name: i.name, price: i.price, category: i.category })),
    source: r.source ?? "ai", createdBy: uid, createdByName: name, createdAt: now,
  };
  const rules = [];
  for (const i of r.items) {
    const k = key(i.name);
    if (i.category !== i.suggested && k.length >= 2) rules.push({ type: "category", keyword: k, category: i.category, value: null });
    const ok = key(i.ocrName ?? i.name);
    if (i.name !== i.ocrName && ok.length >= 2 && ok !== k) rules.push({ type: "rename", keyword: ok, category: null, value: i.name });
  }
  return { txns, receipt, rules };
}

/** ルールの保存先ドキュメントID（Android と同じ） */
export function ruleDocId(r) {
  const safe = r.keyword.replace(/\//g, "_").replace(/\./g, "_").slice(0, 100);
  return r.type === "category" ? safe : `${r.type}_${safe}`;
}

/** AI の利用回数（Android と同じ規則） */
export function normalizeUsage(u, today) {
  const d = ymd(today); const m = ym(today);
  return {
    day: d, dayCount: u?.day === d ? u.dayCount ?? 0 : 0,
    month: m, monthCount: u?.month === m ? u.monthCount ?? 0 : 0,
    blockedDay: u?.blockedDay ?? "",
  };
}

export function reserveDecision(u, s, today) {
  const n = normalizeUsage(u, today);
  if (n.blockedDay === ymd(today)) return { kind: "blocked", next: null };
  if (n.dayCount >= s.aiDailyLimit) return { kind: "limit", daily: true, next: null };
  if (n.monthCount >= s.aiMonthlyLimit) return { kind: "limit", daily: false, next: null };
  const next = { ...n, dayCount: n.dayCount + 1, monthCount: n.monthCount + 1 };
  return { kind: "ok", next, dayLeft: s.aiDailyLimit - next.dayCount, monthLeft: s.aiMonthlyLimit - next.monthCount };
}

export const DEFAULT_SETTLE_START = "2026-11";
export const settingsFrom = (m) => ({
  aiEnabled: m?.aiEnabled ?? true, aiAuto: m?.aiAuto ?? true,
  aiDailyLimit: m?.aiDailyLimit ?? 20, aiMonthlyLimit: m?.aiMonthlyLimit ?? 100,
  aiModel: m?.aiModel || DEFAULT_AI_MODEL, weekStartsMonday: m?.weekStartsMonday ?? true, split: m?.split ?? {},
  tripDaily: m?.tripDaily ?? 3500, tripHolidayTravel: m?.tripHolidayTravel ?? 1500, settleStart: m?.settleStart || DEFAULT_SETTLE_START, payout: m?.payout ?? {},
  cardPayers: m?.cardPayers ?? {}, noticeUsers: m?.noticeUsers ?? {},
});

// ---------------- 表示 ----------------

export const yen = (n) => "¥" + Math.round(n).toLocaleString("ja-JP");
export const signedYen = (n) => (n > 0 ? "+" : n < 0 ? "−" : "±") + yen(Math.abs(n));
export function yenShort(n) {
  if (n >= 1e8) return (n / 1e8).toFixed(1) + "億";
  if (n >= 1e4) return (n / 1e4).toFixed(1).replace(/\.0$/, "") + "万";
  return Math.round(n).toLocaleString("ja-JP");
}

// ---------------- 固定費（Android の Recurring と同じ） ----------------

/** 固定費・定期収入を今日までに記録すべき月（yyyy-MM、最大12か月分さかのぼる） */
export function monthsToPost(r, today) {
  if (r.active === false || !(r.amount > 0)) return [];
  const parse = (s) => (/^\d{4}-\d{2}$/.test(s ?? "") ? new Date(+s.slice(0, 4), +s.slice(5, 7) - 1, 1) : null);
  const now = new Date(today.getFullYear(), today.getMonth(), 1);
  const start = parse(r.startMonth) ?? now;
  const last = parse(r.lastPosted);
  let m = last && last >= start ? addMonths(last, 1) : start;
  const floor = addMonths(now, -11);
  if (m < floor) m = floor;
  const out = [];
  while (m <= now) {
    const postDay = Math.min(Math.max(1, r.day ?? 1), daysIn(m));
    if (m < now || today.getDate() >= postDay) out.push(ym(m));
    m = addMonths(m, 1);
  }
  return out;
}
const daysIn = (m) => new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate();
/** 固定費を記録する日（その月の day 日。月末を超えるときは月末） */
export function recurringDate(r, month) {
  const m = new Date(+month.slice(0, 4), +month.slice(5, 7) - 1, 1);
  return new Date(m.getFullYear(), m.getMonth(), Math.min(Math.max(1, r.day ?? 1), daysIn(m)));
}

// ---------------- カテゴリの保存（Android の CategoryDef.toMap と同じ形） ----------------

export function categoryToStored(c, order) {
  const split = c.income ? "default" : c.split ?? "default";
  return {
    id: c.id, label: c.label, emoji: c.emoji, color: Number(c.color) >>> 0, order,
    hidden: !!c.hidden, builtin: !!c.builtin, income: !!c.income, savings: !!c.savings, split,
    splitWeights: split === "ratio" && Object.keys(c.splitWeights ?? {}).length ? c.splitWeights : null,
    splitAmounts: split === "amount" && Object.keys(c.splitAmounts ?? {}).length ? c.splitAmounts : null,
  };
}
/** CSS の #rrggbb → Android の 0xFFRRGGBB */
export const argbOf = (hex) => (0xff000000 + parseInt(String(hex).replace("#", ""), 16)) >>> 0;

// ---------------- 医療費控除（Android の Medical と同じ） ----------------

export const MEDICAL_THRESHOLD = 100000;
export const medicalEstimate = (total, reimbursed) => Math.min(2000000, Math.max(0, total - reimbursed - MEDICAL_THRESHOLD));
export function medicalKind(store) {
  const s = String(store ?? "");
  if (/薬局|ドラッグ|薬品|マツモトキヨシ|ウエルシア|サンドラッグ|ツルハ|スギ|ココカラ/.test(s)) return "医薬品購入";
  if (/病院|クリニック|医院|診療所|歯科|眼科|皮膚科|耳鼻|整形|内科|外科|小児科|産婦人科|整骨|接骨|鍼|灸/.test(s)) return "診療・治療";
  if (/介護/.test(s)) return "介護保険サービス";
  return "その他の医療費";
}
/** 国税庁の「医療費集計フォーム」の項目順の CSV（Excel で開けるよう BOM 付き） */
export function medicalCsv(rows, nameOf) {
  const q = (v) => (/[",\r\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  const lines = [["医療を受けた方の氏名", "病院・薬局などの支払先の名称", "医療費の区分", "支払った医療費の額", "左のうち、補填される金額", "支払年月日"]];
  for (const t of [...rows].sort((a, b) => a.date - b.date)) {
    lines.push([nameOf(payerOf(t)), t.store ?? "", medicalKind(t.store), t.amount, 0, slashDate(new Date(t.date))]);
  }
  return "﻿" + lines.map((l) => l.map(q).join(",")).join("\r\n") + "\r\n";
}

// ---------------- 家計簿（自分・相手・ふたり）。Android の stats/Book.kt と同じ ----------------

export const BOTH = "both";
/** その人の負担額 */
export function shareOf(t, uid, members, weights = {}) {
  if (isShared(t)) return shares(t.amount, payerOf(t), splitOf(t), members, weights)[uid] ?? 0;
  return payerOf(t) === uid ? t.amount : 0;
}
/** book（uid か BOTH）の家計簿で見た明細。共通の出費は負担分にして、元の金額を fullAmount に残す */
export function bookView(txns, book, members, weights = {}) {
  if (book === BOTH) return txns.filter((t) => !t.onlyMe);
  if (members.length < 2) return txns;
  const out = [];
  for (const t of txns) {
    if (t.onlyMe || t.isIncome || t.business) { if (payerOf(t) === book) out.push(t); continue; }
    const v = shareOf(t, book, members, weights);
    if (v === 0) continue;
    out.push(v === t.amount ? t : { ...t, amount: v, fullAmount: t.amount });
  }
  return out;
}
/** 目標・予算の持ち主がこの家計簿か（持ち主が空 = ふたり） */
export const ownsBook = (owner, book) => (book === BOTH ? !owner : owner === book);

// ---------------- ふるさと納税の上限の目安。Android の stats/Personal.kt（Furusato）と同じ ----------------

export function salaryDeduction(salary) {
  if (salary <= 1900000) return Math.min(salary, 650000);
  if (salary <= 3600000) return Math.floor((salary * 30) / 100) + 80000;
  if (salary <= 6600000) return Math.floor((salary * 20) / 100) + 440000;
  if (salary <= 8500000) return Math.floor((salary * 10) / 100) + 1100000;
  return 1950000;
}
function incomeTaxBasic(income, year) {
  if (year < 2025 || year > 2026) return income <= 23500000 ? 580000 : 0;
  if (income <= 1320000) return 950000;
  if (income <= 3360000) return 880000;
  if (income <= 4890000) return 680000;
  if (income <= 6550000) return 630000;
  if (income <= 23500000) return 580000;
  return 0;
}
function incomeTaxRate(taxable) {
  const steps = [[1949000, 0.05], [3299000, 0.1], [6949000, 0.2], [8999000, 0.23], [17999000, 0.33], [39999000, 0.4]];
  for (const [lim, r] of steps) if (taxable <= lim) return r;
  return 0.45;
}
const floorThousand = (v) => (v <= 0 ? 0 : Math.floor(v / 1000) * 1000);
export function furusatoLimit(salary, social, ideco, other, year) {
  if (!(salary > 0)) return 0;
  const income = Math.max(0, salary - salaryDeduction(salary));
  const common = (social || 0) + (ideco || 0) + (other || 0);
  const residentTaxable = floorThousand(income - common - 430000);
  const shotokuwari = Math.max(0, Math.trunc(residentTaxable / 10) - 2500);
  const taxable = floorThousand(income - common - incomeTaxBasic(income, year));
  const rate = incomeTaxRate(taxable);
  if (shotokuwari <= 0) return 0;
  return Math.floor((shotokuwari * 0.2) / (0.9 - rate * 1.021)) + 2000;
}

// ---------------- 7. 予算の自動提案（Android の BudgetSuggest と同じ） ----------------

/** month（yyyy-MM）の前の months か月の毎月の支出の平均から、千円単位で切り上げた予算案 */
export function suggestBudget(txns, month, months = 3) {
  const base = new Date(+month.slice(0, 4), +month.slice(5, 7) - 1, 1);
  const keys = new Set(Array.from({ length: months }, (_, i) => ym(addMonths(base, -(i + 1)))));
  const inRange = txns.filter((t) => everyday(t) && !t.isIncome && keys.has(ym(new Date(t.date))));
  if (!inRange.length) return null;
  const sums = {};
  for (const t of inRange) sums[t.category] = (sums[t.category] ?? 0) + t.amount;
  const categories = Object.fromEntries(Object.entries(sums).map(([k, v]) => [k, Math.ceil(v / months / 1000) * 1000]).filter(([, v]) => v > 0));
  return { total: Object.values(categories).reduce((a, b) => a + b, 0), categories };
}

// ---------------- 8. おかしな出費（Android の Anomalies と同じ考え方） ----------------

const dayMs = 86400000;
const mdText = (ms) => { const d = new Date(ms); return `${d.getMonth() + 1}/${d.getDate()}`; };
export function anomalies(recent, history, today) {
  const out = [];
  // 二重の支払い：同じ店・同じ金額が2日以内
  const list = recent.filter((t) => !t.isIncome && t.store && t.amount > 0).sort((a, b) => a.date - b.date);
  const seen = new Set();
  list.forEach((a, i) => {
    if (seen.has(a.id)) return;
    const b = list.slice(i + 1).find((x) => !seen.has(x.id) && x.store.trim() === a.store.trim() && x.amount === a.amount && x.date - a.date <= 2 * dayMs && (!a.receiptId || a.receiptId !== x.receiptId));
    if (!b) return;
    seen.add(a.id); seen.add(b.id);
    out.push({ kind: "dup", title: "二重の支払い？", detail: `${a.store} ${yen(a.amount)} が ${mdText(a.date)} と ${mdText(b.date)} にあります`, ids: [a.id, b.id] });
  });
  // 値上がり：同じ店で25〜35日おきに3回以上、最後が前回より高い
  const key = (s) => String(s).normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  const groups = {};
  for (const t of history.filter((t) => !t.isIncome && t.amount > 0 && counts(t) && t.store)) (groups[key(t.store)] ??= []).push(t);
  for (const g of Object.values(groups)) {
    const h = [...g].sort((a, b) => a.date - b.date).filter((t, i, arr) => !i || ymd(new Date(t.date)) !== ymd(new Date(arr[i - 1].date)));
    if (h.length < 3) continue;
    const gaps = h.slice(1).map((t, i) => Math.round((t.date - h[i].date) / dayMs));
    if (gaps.filter((x) => x >= 25 && x <= 35).length < gaps.length - 1) continue;
    const last = h.at(-1), prev = h.at(-2);
    if (last.amount > prev.amount && today - last.date <= 45 * dayMs)
      out.push({ kind: "up", title: "値上がり", detail: `${last.store} が ${yen(prev.amount)} → ${yen(last.amount)}（${mdText(last.date)}）`, ids: [last.id] });
  }
  // 大きい出費：そのカテゴリのいつもの金額（中央値）の3倍以上、5,000円以上
  const byCat = {};
  for (const t of history.filter((t) => everyday(t) && !t.isIncome && !recent.some((r) => r.id === t.id))) (byCat[t.category] ??= []).push(t.amount);
  const med = Object.fromEntries(Object.entries(byCat).filter(([, l]) => l.length >= 4).map(([k, l]) => [k, [...l].sort((a, b) => a - b)[Math.floor(l.length / 2)]]));
  for (const t of recent.filter((t) => everyday(t) && !t.isIncome && t.amount >= 5000)) {
    const m = med[t.category];
    if (m > 0 && t.amount >= m * 3) out.push({ kind: "large", title: "いつもより大きい出費", detail: `${t.store || "店名なし"} ${yen(t.amount)}（いつもは ${yen(m)} くらい）`, ids: [t.id] });
  }
  return out;
}

// ---------------- 5. ライフプラン（Android の LifePlan と同じ） ----------------

export function monthlySaving(txns, incomes, month, months = 3) {
  const base = new Date(+month.slice(0, 4), +month.slice(5, 7) - 1, 1);
  const keys = new Set(Array.from({ length: months }, (_, i) => ym(addMonths(base, -(i + 1)))));
  const inc = incomes.filter((t) => keys.has(ym(new Date(t.date)))).reduce((a, t) => a + t.amount, 0);
  const out = txns.filter((t) => everyday(t) && !t.isIncome && keys.has(ym(new Date(t.date)))).reduce((a, t) => a + t.amount, 0);
  return Math.trunc((inc - out) / months);
}
export function lifePlan(start, saving, from, months, events, spent) {
  const base = new Date(+from.slice(0, 4), +from.slice(5, 7) - 1, 1);
  const outs = events.filter((e) => !e.closed && e.budget > 0 && /^\d{4}-\d{2}/.test(e.start ?? "")).map((e) => {
    const left = Math.max(0, e.budget - (spent[e.id] ?? 0));
    const m = e.start.slice(0, 7) < from ? from : e.start.slice(0, 7);
    return { m, name: e.name, left };
  }).filter((x) => x.left > 0);
  let bal = start;
  return Array.from({ length: months + 1 }, (_, i) => {
    const m = ym(addMonths(base, i));
    if (i > 0) bal += saving;
    const hits = outs.filter((x) => x.m === m);
    bal -= hits.reduce((a, x) => a + x.left, 0);
    return { month: m, balance: bal, events: hits.map((x) => `${x.name} -${yen(x.left)}`) };
  });
}

// ---------------- 6. 毎月のレポート ----------------

export function monthReport(txns, incomes, prev, budget) {
  const spend = txns.filter((t) => everyday(t) && !t.isIncome);
  const byCat = {};
  for (const t of spend) byCat[t.category] = (byCat[t.category] ?? 0) + t.amount;
  const over = Object.entries(budget?.categories ?? {}).map(([c, lim]) => [c, (byCat[c] ?? 0) - lim]).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  return {
    spend: spend.reduce((a, t) => a + t.amount, 0), income: incomes.reduce((a, t) => a + t.amount, 0), count: spend.length,
    prevSpend: prev ? prev.filter((t) => everyday(t) && !t.isIncome).reduce((a, t) => a + t.amount, 0) : null,
    top: Object.entries(byCat).sort((a, b) => b[1] - a[1]).slice(0, 3), over,
  };
}

// ---------------- 11. 保証期限 ----------------

export function warrantyList(txns, today) {
  const t0 = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  return txns.filter((t) => /^\d{4}-\d{2}-\d{2}$/.test(t.warrantyUntil ?? ""))
    .map((t) => { const [y, m, d] = t.warrantyUntil.split("-").map(Number); const until = new Date(y, m - 1, d).getTime(); return { t, until, days: Math.round((until - t0) / dayMs) }; })
    .sort((a, b) => a.until - b.until);
}
// ---------------- 店名・品名からカテゴリを推定（Android の CategoryClassifier と同じ辞書。自動生成） ----------------

export const STORE_KEYWORDS = {"FOOD": ["スーパー", "イオン", "AEON", "イトーヨーカドー", "ヨーカドー", "西友", "SEIYU", "ライフ", "サミット", "マルエツ", "オーケーストア", "OKストア", "いなげや", "成城石井", "業務スーパー", "まいばすけっと", "ベルク", "ヤオコー", "東急ストア", "京王ストア", "小田急OX", "ザ・ガーデン", "コープ", "生協", "セブンイレブン", "セブン-イレブン", "7-ELEVEN", "ファミリーマート", "FAMILYMART", "ローソン", "LAWSON", "ミニストップ", "デイリーヤマザキ", "NEWDAYS", "ニューデイズ", "精肉", "鮮魚", "青果", "ベーカリー", "コストコ", "COSTCO", "ビッグ・エー", "ロピア", "マックスバリュ", "カスミ"], "DINING": ["マクドナルド", "MCDONALD", "モスバーガー", "ケンタッキー", "KFC", "すき家", "吉野家", "松屋", "なか卯", "サイゼリヤ", "ガスト", "バーミヤン", "ジョナサン", "デニーズ", "ロイヤルホスト", "丸亀製麺", "スシロー", "くら寿司", "はま寿司", "かっぱ寿司", "CoCo壱", "ココイチ", "大戸屋", "やよい軒", "王将", "日高屋", "スターバックス", "STARBUCKS", "ドトール", "DOUTOR", "タリーズ", "TULLY", "コメダ", "カフェ", "CAFE", "食堂", "レストラン", "居酒屋", "酒場", "ダイニング", "寿司", "鮨", "焼肉", "焼鳥", "やきとり", "ラーメン", "らーめん", "中華", "そば処", "蕎麦", "うどん", "鳥貴族", "ミスタードーナツ", "ミスド", "ピザ", "PIZZA", "珈琲店", "喫茶", "ビストロ", "トラットリア"], "DAILY": ["ドラッグ", "マツモトキヨシ", "マツキヨ", "ウエルシア", "サンドラッグ", "ツルハ", "ココカラファイン", "スギ薬局", "クリエイト", "ダイソー", "DAISO", "セリア", "SERIA", "キャンドゥ", "無印良品", "MUJI", "カインズ", "コーナン", "ホームセンター", "ビバホーム", "ケーヨーデイツー", "ロフト", "LOFT", "ハンズ", "3COINS", "スリーコインズ"], "HEALTH": ["調剤", "病院", "クリニック", "医院", "歯科", "眼科", "皮膚科", "整骨", "接骨", "薬局"], "TRANSPORT": ["ENEOS", "エネオス", "出光", "APOLLOSTATION", "コスモ石油", "シェル", "ガソリンスタンド", "駐車場", "パーキング", "タイムズ", "TIMES", "リパーク", "NEXCO", "JR", "京王電鉄", "小田急電鉄", "東急電鉄", "タクシー", "交通"], "CLOTHING": ["ユニクロ", "UNIQLO", "ジーユー", "しまむら", "ZARA", "H&M", "ABCマート", "美容室", "ヘアサロン", "理容", "クリーニング", "ワークマン"], "HOBBY": ["シネマ", "映画館", "TOHO", "ゲオ", "GEO", "TSUTAYA", "ツタヤ", "ヨドバシ", "ビックカメラ", "ヤマダ電機", "ヤマダデンキ", "ケーズデンキ", "ノジマ", "ラウンドワン", "カラオケ", "アニメイト"], "EDUCATION": ["紀伊國屋", "紀伊国屋", "丸善", "ジュンク堂", "書店", "ブックオフ", "BOOKOFF", "有隣堂", "三省堂", "文教堂", "くまざわ書店"], "HOUSING": ["ニトリ", "IKEA", "イケア", "東京電力", "東京ガス"], "COMM": ["ドコモ", "DOCOMO", "auショップ", "ソフトバンク", "SOFTBANK", "楽天モバイル", "ワイモバイル"], "OTHER": ["ホテル", "旅館", "スーパーホテル", "東横イン", "ルートイン", "ドーミーイン", "アパホテル", "HOTEL"]};
export const ITEM_KEYWORDS = {"FOOD": ["牛乳", "ミルク", "卵", "たまご", "玉子", "パン", "食パン", "米", "こめ", "豆腐", "とうふ", "納豆", "なっとう", "肉", "豚", "牛", "鶏", "とり", "ささみ", "ひき肉", "ミンチ", "ハム", "ベーコン", "ソーセージ", "ウインナー", "魚", "鮭", "さけ", "まぐろ", "鮪", "さば", "鯖", "刺身", "さしみ", "しらす", "野菜", "キャベツ", "レタス", "トマト", "きゅうり", "なす", "玉ねぎ", "たまねぎ", "人参", "にんじん", "じゃがいも", "大根", "だいこん", "ねぎ", "もやし", "ほうれん草", "小松菜", "ピーマン", "ブロッコリー", "きのこ", "しめじ", "えのき", "まいたけ", "バナナ", "りんご", "みかん", "いちご", "ぶどう", "キウイ", "果物", "ヨーグルト", "チーズ", "バター", "味噌", "みそ", "醤油", "しょうゆ", "塩", "砂糖", "酢", "油", "マヨネーズ", "ケチャップ", "ソース", "だし", "ドレッシング", "麺", "うどん", "そば", "ラーメン", "パスタ", "スパゲティ", "冷凍", "弁当", "おにぎり", "惣菜", "サラダ", "菓子", "チョコ", "ポテト", "スナック", "アイス", "ガム", "飴", "クッキー", "ビスケット", "せんべい", "お茶", "緑茶", "茶", "水", "天然水", "ジュース", "コーヒー", "珈琲", "紅茶", "ビール", "発泡酒", "酒", "ワイン", "チューハイ", "ハイボール", "炭酸", "コーラ", "飲料", "豆乳", "カレールー", "シリアル", "調味料", "漬物", "キムチ", "海苔", "のり", "わかめ", "ツナ", "缶詰", "はちみつ", "ジャム", "茶碗蒸", "おでん", "唐揚", "からあげ", "ファミチキ", "Lチキ", "ななチキ", "チキン", "肉まん", "あんまん", "サンド", "サンドイッチ", "ホットドッグ", "コロッケ", "メンチ", "天ぷら", "焼鳥", "焼き鳥", "餃子", "ぎょうざ", "シュウマイ", "春巻", "ハンバーグ", "カツ", "コロッケ", "寿司", "巻寿司", "いなり", "パスタ", "カップ麺", "カップヌードル", "焼そば", "焼きそば", "そうめん", "冷やし", "グラタン", "ドリア", "プリン", "ゼリー", "シュークリーム", "ケーキ", "ドーナツ", "大福", "団子", "だんご", "羊羹", "ようかん", "グミ", "ラムネ", "ポッキー", "じゃがりこ", "カール", "柿の種", "ナッツ", "アーモンド", "干し", "十六茶", "麦茶", "烏龍", "ウーロン", "爽健美茶", "綾鷹", "伊右衛門", "生茶", "おーいお茶", "お~いお茶", "午後の紅茶", "カフェラテ", "ラテ", "缶コーヒー", "BOSS", "ジョージア", "ワンダ", "エナジー", "レッドブル", "モンスター", "スポーツドリンク", "アクエリアス", "ポカリ", "カルピス", "ヤクルト", "乳酸菌", "野菜ジュース", "サワー", "ストロング", "焼酎", "日本酒", "ウイスキー", "スーパードライ", "一番搾り", "プレミアムモルツ", "氷", "ロックアイス", "パックご飯", "サトウのごはん", "味付海苔", "ふりかけ", "卵焼", "玉子焼", "漬", "ブロッコリー", "アボカド", "レモン", "グレープフルーツ", "オレンジ", "メロン", "スイカ", "桃", "梨", "柿", "しいたけ", "エリンギ", "豆苗", "オクラ", "かぼちゃ", "ごぼう", "れんこん", "生姜", "しょうが", "にんにく", "ツナ", "かまぼこ", "ちくわ", "はんぺん", "明太", "たらこ", "いくら", "えび", "海老", "いか", "たこ", "あさり", "牛肩", "豚バラ", "豚こま", "鶏むね", "鶏もも", "手羽", "合挽", "ロース", "ヒレ", "サーロイン", "片栗粉", "小麦粉", "薄力粉", "パン粉", "コンソメ", "鶏がら", "ポン酢", "みりん", "料理酒", "ごま油", "オリーブ"], "DINING": ["定食", "ランチ", "ディナー", "コース", "飲み放題", "食べ放題", "お通し", "生ビール", "中ジョッキ", "イートイン", "店内", "テイクアウト", "持ち帰り", "丼", "セットメニュー", "ドリンクバー"], "DAILY": ["ティッシュ", "トイレット", "ペーパー", "キッチンペーパー", "洗剤", "柔軟剤", "漂白", "シャンプー", "リンス", "コンディショナー", "ボディソープ", "石鹸", "せっけん", "ハンドソープ", "歯ブラシ", "歯磨", "はみがき", "綿棒", "ゴミ袋", "ごみ袋", "ポリ袋", "ラップ", "アルミホイル", "スポンジ", "電池", "乾電池", "マスク", "消臭", "芳香剤", "除菌", "ハンガー", "洗濯", "掃除", "クイックル", "食器", "紙コップ", "紙皿", "割り箸", "ジップロック", "保存袋", "ナプキン", "おむつ", "カイロ", "電球", "レジ袋", "ウェットティッシュ", "キッチンハイター", "詰替", "つめかえ", "トイレクリーナー", "排水口ネット", "ビニール手袋", "キッチンタオル", "ボックスティッシュ", "洗顔", "ボディタオル", "カミソリ", "髭剃", "生理用", "おしりふき", "液体洗剤", "アタック", "ボールド", "ジョイ", "キュキュット", "ファブリーズ", "ハイター", "マジックリン", "バスマジック", "ウタマロ", "サランラップ", "クレラップ", "コットン", "ヘアゴム", "つめかえ用", "替刃", "ゴミ箱", "LED電球", "延長コード"], "HEALTH": ["薬", "くすり", "医薬", "目薬", "湿布", "絆創膏", "ばんそうこう", "サプリ", "ビタミン", "胃腸", "風邪", "かぜ", "頭痛", "鎮痛", "ロキソニン", "バファリン", "診療", "処方", "調剤", "体温計", "プロテイン", "うがい", "のど", "コンタクト", "保険診療", "絆創膏", "キズパワー", "マスク", "冷えピタ", "ムヒ", "正露丸", "パブロン", "ルル錠", "イブA錠", "葛根湯", "ユンケル", "リポビタン"], "CLOTHING": ["シャツ", "パンツ", "ズボン", "靴下", "くつした", "下着", "肌着", "靴", "スニーカー", "ジャケット", "コート", "セーター", "パーカー", "帽子", "ベルト", "化粧", "化粧水", "乳液", "美容液", "ファンデ", "口紅", "リップ", "マスカラ", "日焼け止め", "ヘアカット", "カット料金", "クリーニング", "ヘアオイル"], "TRANSPORT": ["ガソリン", "レギュラー", "ハイオク", "軽油", "駐車", "パーキング", "高速", "ETC", "運賃", "乗車券", "切符", "定期", "タクシー", "洗車", "オイル交換", "タイヤ", "特急券", "IC運賃", "Suica", "PASMO", "チャージ", "バス運賃", "新幹線", "航空券"], "HOBBY": ["映画", "チケット", "入場", "ゲーム", "DVD", "ブルーレイ", "玩具", "おもちゃ", "カラオケ", "ゴルフ", "ガチャ", "フィギュア", "プラモ", "キャンプ", "釣り", "Switch", "PS5", "プレイステーション", "トレカ", "ポケモンカード", "一番くじ", "コミケ", "ライブ"], "EDUCATION": ["書籍", "文庫", "新書", "参考書", "教材", "雑誌", "マンガ", "漫画", "コミック", "ノート", "ボールペン", "文具", "文房具", "受講", "講座", "検定", "ジャンプ", "マガジン", "サンデー", "週刊", "月刊", "文春", "新潮", "日経", "新聞"], "HOUSING": ["電気料金", "ガス料金", "水道", "家賃", "管理費", "家具", "カーテン", "照明", "収納"], "COMM": ["携帯", "スマホ", "通信料", "インターネット", "プロバイダ", "SIM", "充電ケーブル", "iPhone", "スマホケース", "保護フィルム", "モバイルバッテリー", "イヤホン"], "SOCIAL": ["ギフト", "贈答", "プレゼント", "御祝", "お祝", "香典", "のし", "熨斗", "花束", "手土産"]};

// ======================= 確認待ち（Android の InboxLogic と同じ） =======================

const HOUR_MS = 3_600_000;
/** スマホから取り込んだもの（払った人は取り込んだ人） */
export const PHONE_SOURCES = ["paypay", "ic", "applepay"];
export const CARD_SOURCES = ["smbc", "jcb", "bank"];

export function inboxFromDoc(id, d = {}) {
  return {
    id, source: d.source ?? "", kind: d.kind ?? "purchase", date: d.date ?? 0, store: d.store ?? "", amount: d.amount ?? 0,
    card: d.card ?? "", status: d.status ?? "pending", auto: !!d.auto, note: d.note ?? "", txnId: d.txnId ?? "",
    createdAt: d.createdAt ?? 0, pairId: d.pairId ?? "",
    lines: (d.items ?? []).filter((l) => l?.name).map((l) => ({ name: l.name, qty: l.qty ?? 1, price: l.price ?? 0, category: l.category ?? "", furusato: !!l.furusato })),
    orderId: d.orderId ?? "", cardAmount: d.cardAmount ?? 0, subject: d.subject ?? "", text: d.text ?? "",
    parsedAt: d.parsedAt ?? 0, link: d.link ?? "", category: d.category ?? "", by: d.by ?? "",
  };
}

export function sourceLabel(it) {
  switch (it.source) {
    case "smbc": return "三井住友カード";
    case "jcb": return "JCBカード";
    case "bank": return it.card || "銀行";
    case "amazon": return "Amazon";
    case "rakutenpay": return "楽天ペイ";
    case "mail": return "注文メール";
    case "paypay": return "PayPay";
    case "ic": return it.card || "交通系IC";
    case "applepay": return it.card ? `Apple Pay（${it.card}）` : "Apple Pay";
    case "superhotel": return "スーパーホテル";
    default: return it.source;
  }
}

export const fromPhone = (it) => PHONE_SOURCES.includes(it.source);

/** 一覧にまだ出さないもの：AIで読む前の銀行・通知、カード明細を待っている注文 */
export function inboxWaiting(it, now) {
  if ((it.kind === "bank" || it.kind === "notice") && !it.parsedAt) return true;
  if (it.kind !== "order" || it.status !== "pending" || it.link) return false;
  const needsAi = it.source === "mail" && !it.parsedAt && !!it.text;
  const wait = it.source === "rakutenpay" ? 2 * HOUR_MS : 72 * HOUR_MS;
  return needsAi || now - it.date < wait;
}

const normStore = (s) => normalize(s).trim().toLowerCase().replace(/\s+/g, "");

/** 数分以内に同じ利用先・同じ金額が続いたもの（2件目以降のID） */
export function possibleDuplicates(items, windowMs = 10 * 60_000) {
  const ps = items.filter((i) => i.kind === "purchase" && i.status !== "cancelled").sort((a, b) => a.date - b.date);
  const out = new Set();
  ps.forEach((a, i) => {
    for (const b of ps.slice(i + 1)) {
      if (b.date - a.date > windowMs) break;
      if (b.amount === a.amount && normStore(b.store) === normStore(a.store)) out.add(b.id);
    }
  });
  return out;
}

/** 取消と元の買物の組 [買物, 取消] */
export function pairCancels(items) {
  const cancels = items.filter((i) => i.kind === "cancel" && i.status === "pending").sort((a, b) => a.date - b.date);
  const used = new Set();
  const out = [];
  for (const c of cancels) {
    const p = items.filter((i) => i.kind === "purchase" && !used.has(i.id) && (i.status === "pending" || i.status === "registered") &&
      i.amount === c.amount && normStore(i.store) === normStore(c.store) && i.date <= c.date).sort((a, b) => b.date - a.date)[0];
    if (!p) continue;
    used.add(p.id);
    out.push([p, c]);
  }
  return out;
}

/** 商品をカテゴリごとにまとめ、支払った額を商品の金額の割合で按分（端数は合計が一致するように配る） */
export function lineGroups(lines, total, fallback, categoryOf = (l) => l.category) {
  if (!lines.length) return [{ category: fallback, amount: total, names: [] }];
  const cat = lines.map((l) => categoryOf(l) || fallback);
  const weights = lines.reduce((s, l) => s + l.price, 0) > 0 ? lines.map((l) => Math.max(0, l.price)) : lines.map(() => 1);
  const wsum = weights.reduce((a, b) => a + b, 0);
  const sign = total < 0 ? -1 : 1;
  const abs = total * sign;
  const raw = weights.map((w) => (abs * w) / wsum);
  const out = raw.map((r) => Math.floor(r));
  let rest = abs - out.reduce((a, b) => a + b, 0);
  for (const i of raw.map((_, i) => i).sort((a, b) => (raw[b] - Math.floor(raw[b])) - (raw[a] - Math.floor(raw[a])))) {
    if (rest <= 0) break;
    out[i]++; rest--;
  }
  const groups = new Map();
  lines.forEach((l, i) => {
    const g = groups.get(cat[i]) ?? { category: cat[i], amount: 0, names: [] };
    g.amount += out[i] * sign; g.names.push(l.name);
    groups.set(cat[i], g);
  });
  return [...groups.values()].sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount));
}

export function shortNames(names, max = 60) {
  const s = names.map((n) => n.replace(/[【[［][^】\]］]*[】\]］]/g, "").trim().slice(0, 24) || n.slice(0, 24)).join(" / ");
  return s.length > max ? s.slice(0, max - 1) + "…" : s;
}

const TRAVEL_WORDS = [
  "jr", "shinkansen", "新幹線", "みどりの窓口", "えきねっと", "ekinet", "smart ex", "スマートex",
  "ana", "jal", "air do", "airdo", "ibex", "ソラシド", "スターフライヤー", "skymark", "スカイマーク", "peach",
  "hotel", "ホテル", "inn", "旅館", "東横", "ドーミー", "dormy", "スーパーホテル", "ルートイン", "アパホテル", "apa hotel",
  "jalan", "じゃらん", "楽天トラベル", "rakuten travel", "一休", "ikyu",
  "レンタカー", "レンタリース", "rent", "カーレンタル", "toyota card", "taxi", "タクシー", "nexco", "高速", "etc", "parking", "パーキング", "駐車",
  "eneos", "出光", "apollostation", "コスモ石油",
  "電車・バス", "suica", "pasmo", "icoca",
];
const BOOKING_WORDS = ["jalan", "じゃらん", "楽天トラベル", "rakuten travel", "shinkansen", "新幹線", "えきねっと", "ekinet", "smart ex", "ana", "jal"];
const normSpaced = (s) => normalize(s).trim().toLowerCase().replace(/\s+/g, " ");
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const hitWord = (s, w) => (/^[a-z ]+$/.test(w) ? new RegExp("(^|[^a-z])" + escRe(w)).test(s) : s.includes(w));

/** 会社経費らしいか：予約サイト・新幹線・航空券、または出張日の交通・宿泊など。tripDates は "yyyy-mm-dd" の Set */
export function looksBusiness(store, dateMillis, tripDates = new Set()) {
  const s = normSpaced(store);
  if (BOOKING_WORDS.some((w) => hitWord(s, w))) return true;
  return tripDates.has(ymd(new Date(dateMillis))) && TRAVEL_WORDS.some((w) => hitWord(s, w));
}

const dayDiff = (a, b) => Math.round((dayOnly(new Date(a)).getTime() - dayOnly(new Date(b)).getTime()) / 86_400_000);

/**
 * すでに登録した明細の候補：日付±1日で金額が1件またはレシート1枚分と一致するもの。
 * 外貨の明細は、カードの円の額が換算と少しずれるので、±5%（最低300円）・カードが5日後までを候補にする。
 */
export function receiptMatches(item, txns) {
  if (item.kind !== "purchase") return [];
  const manual = txns.filter((t) => !t.isIncome && !t.source);
  const near = manual.filter((t) => Math.abs(dayDiff(t.date, item.date)) <= 1);
  const out = [];
  const byReceipt = new Map();
  near.filter((t) => t.receiptId).forEach((t) => byReceipt.set(t.receiptId, [...(byReceipt.get(t.receiptId) ?? []), t]));
  for (const list of byReceipt.values()) {
    if (list.reduce((a, t) => a + t.amount, 0) === item.amount) out.push({ ids: list.map((t) => t.id), label: `レシート：${list[0].store || "店名なし"}`, amount: item.amount, date: list[0].date });
  }
  near.filter((t) => !t.receiptId && t.amount === item.amount && !isForeign(t))
    .forEach((t) => out.push({ ids: [t.id], label: `記録済み：${t.store || t.memo || "店名なし"}`, amount: t.amount, date: t.date }));
  manual.filter((t) => isForeign(t) && !t.receiptId && dayDiff(item.date, t.date) >= -1 && dayDiff(item.date, t.date) <= 5 &&
    Math.abs(t.amount - item.amount) <= Math.max(300, Math.round(item.amount * 0.05)))
    .forEach((t) => out.push({ ids: [t.id], label: `外貨：${t.store || "店名なし"}（${t.currency} ${t.foreignAmount}・換算 ${yen(t.amount)}）`, amount: t.amount, date: t.date, foreign: true }));
  return out;
}

// ---------------- 店名・品名からカテゴリを推定 ----------------

const nfkc = (s) => String(s ?? "").normalize("NFKC");
function bestKeyword(k, table) {
  let best = null, len = 0;
  for (const [cat, words] of Object.entries(table)) for (const w of words) { const wk = key(w); if (wk.length > len && k.includes(wk)) { best = cat; len = wk.length; } }
  return best;
}
function longestRule(k, rules) {
  let best = null;
  for (const [kw, id] of Object.entries(rules ?? {})) if (kw.length >= 2 && k.includes(kw) && (!best || kw.length > best[0].length)) best = [kw, id];
  return best?.[1] ?? null;
}
/** 店名から（店名の学習ルール → 店名の辞書） */
export function classifyStore(store, storeRules = {}, cats = null) {
  const k = key(nfkc(store));
  if (!k) return null;
  const ok = (id) => (id && (!cats || cats.has(id)) ? id : null);
  return ok(longestRule(k, storeRules)) ?? ok(bestKeyword(k, STORE_KEYWORDS));
}
/** 品名から（品名の学習ルール → 品名の辞書）。飲食店の食べ物は外食 */
export function classifyItem(name, rules = {}, cats = null, storeDefault = null) {
  const k = key(nfkc(name));
  if (!k) return storeDefault ?? OTHER_ID;
  const ok = (id) => (id && (!cats || cats.has(id)) ? id : null);
  const learned = ok(rules[k]) ?? ok(longestRule(k, rules));
  if (learned) return learned;
  const byWord = bestKeyword(k, ITEM_KEYWORDS);
  if (byWord === "FOOD" && storeDefault === "DINING") return "DINING";
  return byWord ?? storeDefault ?? OTHER_ID;
}
export function lineCategory(line, rules, cats) {
  if (line.category && (!cats || cats.has(line.category))) return line.category;
  if (line.furusato) return "FURUSATO";
  return classifyItem(line.name, rules, cats, null);
}
/** 確認待ちのカテゴリの推定（推定できなければ null） */
export function guessInboxCategory(it, { rules = {}, storeRules = {}, cats = null } = {}) {
  if (it.category) return it.category;
  if (it.kind === "income") return "POINT_CASHBACK";
  if (it.lines.length) return lineGroups(it.lines, it.amount, OTHER_ID, (l) => lineCategory(l, rules, cats))[0].category;
  if (it.store.includes("加盟店")) return null;
  const byStore = classifyStore(it.store, storeRules, cats);
  if (byStore) return byStore;
  const byItem = classifyItem(it.store, rules, cats, null);
  return byItem !== OTHER_ID ? byItem : null;
}

/** 払った人：スマホから取り込んだものは取り込んだ人、カードは設定で決めた人、なければ登録する人 */
export function inboxPayer(it, cardPayers, members, uid) {
  if (fromPhone(it) && members.includes(it.by)) return it.by;
  const p = cardPayers?.[it.source];
  return p && members.includes(p) ? p : uid;
}

export function inboxPayment(source) {
  switch (source) {
    case "smbc": case "jcb": return "クレジットカード";
    case "bank": return "デビット・口座振替";
    case "rakutenpay": case "paypay": return "QRコード決済";
    case "ic": case "applepay": return "交通系・電子マネー";
    default: return "その他";
  }
}

export function inboxMemoBase(it) {
  switch (it.source) {
    case "smbc": return "三井住友カード（自動取り込み）";
    case "jcb": return "JCBカード（自動取り込み）";
    case "bank": return `${it.card || "銀行"}（自動取り込み）`;
    case "amazon": return "Amazon（自動取り込み）";
    case "rakutenpay": return it.note || "楽天ペイ";
    case "paypay": return "PayPay（通知から取り込み）";
    case "ic": return `${it.card || "交通系IC"}（通知から取り込み）`;
    case "applepay": return `${it.card || "Apple Pay"}（iPhoneから取り込み）`;
    default: return "注文メール（自動取り込み）";
  }
}

/**
 * 確認待ちから作る明細（Android の inboxTxns と同じ）。
 * o: { category, split, business, special, onlyMe, store, useLines, amount, uid, name, now, payer, categoryOf, splitFor }
 */
export function inboxTxns(it, o) {
  if (it.kind === "income") {
    return [{ id: it.id, amount: o.amount, category: o.category, date: it.date, store: o.store, memo: it.note || "自動連携", createdBy: o.uid, createdByName: o.name,
      createdAt: o.now, paidBy: o.payer, isIncome: true, source: it.source, split: { mode: "default" }, payment: "" }];
  }
  const sp = !!o.special && !o.business;
  const mine = !!o.onlyMe && !o.business;
  const refund = it.kind === "refund";
  const total = refund ? -o.amount : o.amount;
  const payer = mine ? o.uid : o.payer;
  const groups = o.useLines && it.lines.length ? lineGroups(it.lines, total, o.category || OTHER_ID, o.categoryOf)
    : [{ category: o.category, amount: total, names: it.lines.map((l) => l.name) }];
  return groups.map((g, i) => ({
    id: i === 0 ? it.id : `${it.id}-${i + 1}`, amount: g.amount, category: g.category, date: it.date, store: o.store.trim(),
    memo: [refund ? "返金" : "", inboxMemoBase(it), shortNames(g.names)].filter(Boolean).join(" / "),
    createdBy: o.uid, createdByName: o.name, createdAt: o.now, payment: inboxPayment(it.source), paidBy: payer,
    split: o.business || mine ? { mode: "payer" } : groups.length === 1 ? o.split : (o.splitFor?.(g.category) ?? { mode: "default" }),
    business: !!o.business, source: it.source, receiptId: groups.length > 1 ? it.id : null, special: sp, onlyMe: mine, isIncome: false,
  }));
}

/** カード・銀行の明細の店名が Suica・PayPay へのチャージらしいとき、そのチャージ先 */
export function chargeSource(store) {
  const s = nfkc(store).toLowerCase();
  if (/paypay|ペイペイ/.test(s)) return "paypay";
  if (/suica|スイカ|pasmo|パスモ|icoca|イコカ/.test(s)) return "ic";
  return null;
}

// ======================= 予算の通知（80%・100%を超えたとき） =======================

/** before → after で超えた段階（100 / 80）。超えていなければ null */
export function budgetCrossing(before, after, limit) {
  if (!(limit > 0)) return null;
  if (before <= limit && after > limit) return 100;
  if (before * 100 < limit * 80 && after * 100 >= limit * 80) return 80;
  return null;
}

// ======================= 会社経費の精算書 =======================

/** month（yyyy-MM）の会社経費と出張手当 */
export function expenseReport(txns, incomes, month) {
  const inMonth = (t) => ym(new Date(t.date)) === month;
  const rows = txns.filter((t) => !t.isIncome && t.business && inMonth(t)).sort((a, b) => a.date - b.date || (a.createdAt ?? 0) - (b.createdAt ?? 0));
  const byCat = {};
  for (const t of rows) byCat[t.category] = (byCat[t.category] ?? 0) + t.amount;
  const trip = incomes.filter((t) => inMonth(t) && (t.category === "TRIP_ALLOWANCE" || t.source === "trip"));
  return {
    month, rows, total: rows.reduce((a, t) => a + t.amount, 0), byCat: Object.entries(byCat).sort((a, b) => b[1] - a[1]),
    unpaid: rows.filter((t) => !t.reimbursed).reduce((a, t) => a + t.amount, 0),
    tripDays: trip.length, tripTotal: trip.reduce((a, t) => a + t.amount, 0), trip: trip.sort((a, b) => a.date - b.date),
  };
}

const csvCell = (v) => {
  const s = String(v ?? "");
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export const csvLine = (cells) => cells.map(csvCell).join(",");

export function expenseCsv(rep, cats, nameOf) {
  const lines = [csvLine(["日付", "店名・内容", "カテゴリ", "金額", "支払方法", "払った人", "メモ", "精算"])];
  for (const t of rep.rows) {
    lines.push(csvLine([slashDate(new Date(t.date)), t.store, cats.get(t.category).label, t.amount, t.payment ?? "", nameOf(payerOf(t)), t.memo ?? "", t.reimbursed ? "済" : "未"]));
  }
  lines.push(csvLine(["合計", "", "", rep.total, "", "", "", ""]));
  if (rep.tripDays) {
    lines.push("");
    lines.push(csvLine(["出張手当", "", "", "", "", "", "", ""]));
    for (const t of rep.trip) lines.push(csvLine([slashDate(new Date(t.date)), t.store || "出張手当", "出張手当", t.amount, "", "", t.memo ?? "", ""]));
    lines.push(csvLine([`${rep.tripDays}日分`, "", "", rep.tripTotal, "", "", "", ""]));
  }
  return "﻿" + lines.join("\r\n") + "\r\n";
}

// ======================= 年払い・大きな支払いの予定 =======================

const daysInYM = (y, m) => new Date(y, m, 0).getDate();
/** 何年ごとか（車検は2年ごと） */
const everyOf = (a) => Math.max(1, Math.round(Number(a.every) || 1));
/** 次の支払日（今日以降）。item: { month 1-12, day 1-31, every 年ごと, startYear 払う年のひとつ } */
export function annualNext(item, today) {
  const t = dayOnly(today);
  const every = everyOf(item), base = Number(item.startYear) || t.getFullYear();
  for (let y = t.getFullYear(); y <= t.getFullYear() + every + 1; y++) {
    if (every > 1 && ((y - base) % every + every) % every !== 0) continue;
    const d = new Date(y, item.month - 1, Math.min(item.day ?? 1, daysInYM(y, item.month)));
    if (d >= t) return d;
  }
  return null;
}

/**
 * これから months か月の予定と、毎月の積立の目安。
 *   level：年間の合計 ÷ 12（ならして積み立てる額）
 *   need：次の支払いまでに間に合わせるための今月の積立（各予定の金額 ÷ 支払月までの月数（今月を含む）の合計）
 */
export function annualPlan(items, today, months = 12) {
  const t = dayOnly(today);
  const active = items.filter((a) => a.active !== false && a.amount > 0 && a.month >= 1 && a.month <= 12);
  const occ = active.map((a) => ({ item: a, date: annualNext(a, t) })).filter((o) => o.date && (o.date.getFullYear() * 12 + o.date.getMonth()) - (t.getFullYear() * 12 + t.getMonth()) < months)
    .sort((a, b) => a.date - b.date);
  const byMonth = [];
  for (const o of occ) {
    const k = ym(o.date);
    const m = byMonth.find((x) => x.month === k) ?? (byMonth.push({ month: k, total: 0, items: [] }), byMonth.at(-1));
    m.total += o.item.amount; m.items.push(o);
  }
  // 2年ごとの車検などは、1年あたりに直す
  const yearly = Math.round(active.reduce((s, a) => s + a.amount / everyOf(a), 0));
  const need = active.reduce((s, a) => {
    const d = annualNext(a, t);
    const left = (d.getFullYear() * 12 + d.getMonth()) - (t.getFullYear() * 12 + t.getMonth()) + 1;
    return s + a.amount / Math.max(1, left);
  }, 0);
  return { occurrences: occ, byMonth, yearly, level: Math.ceil(yearly / 12), need: Math.ceil(need) };
}

const ANNUAL_WORDS = ["自動車税", "軽自動車税", "固定資産税", "車検", "自賠責", "自動車保険", "任意保険", "火災保険", "地震保険", "生命保険", "医療保険",
  "年会費", "nhk", "受信料", "更新料", "プライム会費", "年払い", "年額", "ドメイン", "ふるさと納税"];

/** 過去の明細から年払いの候補（キーワード、または1年おきの同じ店・同じ金額） */
export function annualCandidates(txns, existing, today) {
  const t0 = dayOnly(today).getTime();
  const recent = txns.filter((t) => !t.isIncome && t.amount >= 3000 && t0 - t.date <= 400 * 86_400_000 && t.date <= t0);
  const have = (name, amount, month) => existing.some((a) => key(a.name) === key(name) || (a.amount === amount && a.month === month));
  const out = [];
  const push = (t, why) => {
    const d = new Date(t.date);
    const c = { name: t.store || t.memo || "年払い", amount: t.amount, month: d.getMonth() + 1, day: d.getDate(), category: t.category, why };
    if (!have(c.name, c.amount, c.month) && !out.some((o) => key(o.name) === key(c.name))) out.push(c);
  };
  for (const t of recent) {
    const s = nfkc(`${t.store} ${t.memo ?? ""}`).toLowerCase();
    if (ANNUAL_WORDS.some((w) => s.includes(w))) push(t, "名前から");
  }
  // 1年おき：同じ店で同じくらいの金額（±10%）が 330〜400日あけて2回
  const all = txns.filter((t) => !t.isIncome && t.amount >= 3000 && t.store);
  const byStore = new Map();
  all.forEach((t) => byStore.set(key(t.store), [...(byStore.get(key(t.store)) ?? []), t]));
  for (const list of byStore.values()) {
    const s = list.sort((a, b) => a.date - b.date);
    for (let i = 1; i < s.length; i++) {
      const gap = (s[i].date - s[i - 1].date) / 86_400_000;
      if (gap >= 330 && gap <= 400 && Math.abs(s[i].amount - s[i - 1].amount) <= s[i - 1].amount * 0.1 && t0 - s[i].date <= 400 * 86_400_000) push(s[i], "1年おきの支払いから");
    }
  }
  return out.sort((a, b) => b.amount - a.amount).slice(0, 10);
}

// ======================= 住宅ローン =======================

/** 元利均等の毎月の返済額 */
export function loanPayment(principal, annualRate, months) {
  if (months <= 0) return 0;
  const r = annualRate / 100 / 12;
  if (r === 0) return principal / months;
  const f = Math.pow(1 + r, months);
  return (principal * r * f) / (f - 1);
}

/**
 * 返済の明細（元利均等）。rates：[{ fromYear, rate }]（fromYear 0 から。金利が変わる年に残りの期間で返済額を計算し直す）
 * 5年ルール・125%ルールは考えない（目安）
 */
export function loanSchedule(principal, years, rates) {
  const n = Math.round(years * 12);
  const rs = [...rates].sort((a, b) => a.fromYear - b.fromYear);
  const rateAt = (i) => rs.filter((x) => x.fromYear * 12 <= i).at(-1)?.rate ?? rs[0]?.rate ?? 0;
  let bal = principal, pay = 0, cur = null;
  const months = [];
  for (let i = 0; i < n; i++) {
    const r = rateAt(i);
    if (r !== cur) { cur = r; pay = loanPayment(bal, r, n - i); }
    const interest = bal * r / 100 / 12;
    let princ = pay - interest;
    if (i === n - 1 || princ > bal) princ = bal;
    bal -= princ;
    months.push({ payment: Math.round(princ + interest), interest: Math.round(interest), rate: r, balance: Math.max(0, Math.round(bal)) });
  }
  const total = months.reduce((a, m) => a + m.payment, 0);
  return { months, first: months[0]?.payment ?? 0, max: Math.max(0, ...months.map((m) => m.payment)), total, interest: total - principal };
}

/** 変動金利の金利上昇シナリオ（base は今の金利） */
export function variableScenarios(base) {
  const steps = (list) => [{ fromYear: 0, rate: base }, ...list.map(([y, d]) => ({ fromYear: y, rate: +(base + d).toFixed(3) }))];
  return [
    { id: "flat", label: "このまま変わらない", rates: steps([]) },
    { id: "mid", label: "5年後に+0.5%、10年後に+1.0%", rates: steps([[5, 0.5], [10, 1.0]]) },
    { id: "high", label: "3年後から毎年+0.25%（+2.5%まで）", rates: steps(Array.from({ length: 10 }, (_, i) => [3 + i, 0.25 * (i + 1)])) },
  ];
}

/** 固定（フラット35）と変動（シナリオ別）の比較 */
export function mortgageCompare(h) {
  const principal = Math.max(0, h.loan ?? 0), years = h.years ?? 35;
  const fixed = loanSchedule(principal, years, [{ fromYear: 0, rate: h.fixedRate ?? 0 }]);
  const variable = variableScenarios(h.variableRate ?? 0).map((s) => ({ ...s, ...loanSchedule(principal, years, s.rates) }));
  return { fixed, variable };
}

/**
 * ライフプランに家の購入を足す：購入月に頭金と諸費用を引き、その後は家賃がなくなる代わりに返済と家の費用がかかる。
 * house: { buyMonth "yyyy-MM", down, costs, rent, upkeep }、schedule：loanSchedule の結果
 */
export function withHouse(points, house, schedule) {
  if (!house?.buyMonth || !schedule) return points.map((p) => ({ ...p, events: [...p.events] }));
  let diff = 0, k = 0;
  return points.map((p) => {
    const events = [...p.events];
    if (p.month === house.buyMonth) { diff -= (house.down ?? 0) + (house.costs ?? 0); events.push(`家の購入 -${yen((house.down ?? 0) + (house.costs ?? 0))}`); }
    else if (p.month > house.buyMonth) {
      const pay = schedule.months[k++]?.payment ?? 0;
      diff += (house.rent ?? 0) - pay - (house.upkeep ?? 0);
    }
    return { ...p, balance: p.balance + diff, events };
  });
}

// ======================= 商品の検索と値段の比較 =======================

const itemKey = (s) => key(nfkc(s));

/** レシートの品目から検索（品名に q を含むもの）。新しい順 */
export function itemSearch(receipts, q) {
  const k = itemKey(q);
  if (k.length < 1) return [];
  const rows = [];
  for (const r of receipts) for (const i of r.items ?? []) {
    if (i.price > 0 && itemKey(i.name).includes(k)) rows.push({ name: i.name, price: i.price, store: r.store || "店名なし", date: r.date, category: i.category });
  }
  return rows.sort((a, b) => b.date - a.date);
}

/** 店ごとの最安・平均・最新と、品名ごとの前回からの値上がり */
export function priceSummary(rows) {
  const byStore = new Map();
  rows.forEach((r) => byStore.set(r.store, [...(byStore.get(r.store) ?? []), r]));
  const stores = [...byStore.entries()].map(([store, l]) => ({
    store, count: l.length, min: Math.min(...l.map((r) => r.price)), avg: Math.round(l.reduce((a, r) => a + r.price, 0) / l.length),
    latest: l.reduce((a, r) => (r.date > a.date ? r : a)),
  })).sort((a, b) => a.min - b.min);
  const byName = new Map();
  rows.forEach((r) => byName.set(itemKey(r.name), [...(byName.get(itemKey(r.name)) ?? []), r]));
  const changes = [...byName.values()].filter((l) => l.length >= 2).map((l) => {
    const s = [...l].sort((a, b) => b.date - a.date);
    return { name: s[0].name, latest: s[0], prev: s[1], diff: s[0].price - s[1].price };
  }).filter((c) => c.diff !== 0).sort((a, b) => b.diff - a.diff);
  return { stores, changes, cheapest: stores[0] ?? null };
}

// ======================= 外貨 =======================

/** よく使う通貨（auto：自動でレートを取れる＝欧州中央銀行の参照レートにある） */
export const CURRENCIES = [
  ["EUR", "ユーロ", true], ["USD", "米ドル", true], ["GBP", "英ポンド", true], ["CHF", "スイスフラン", true], ["KRW", "韓国ウォン", true],
  ["CNY", "人民元", true], ["HKD", "香港ドル", true], ["TWD", "台湾ドル", false], ["THB", "タイバーツ", true], ["SGD", "シンガポールドル", true],
  ["AUD", "豪ドル", true], ["CAD", "カナダドル", true], ["NZD", "NZドル", true], ["PHP", "フィリピンペソ", true], ["IDR", "インドネシアルピア", true],
  ["MYR", "マレーシアリンギット", true], ["VND", "ベトナムドン", false], ["INR", "インドルピー", true], ["CZK", "チェココルナ", true], ["HUF", "ハンガリーフォリント", true],
  ["PLN", "ポーランドズロチ", true], ["DKK", "デンマーククローネ", true], ["SEK", "スウェーデンクローナ", true], ["NOK", "ノルウェークローネ", true],
  ["TRY", "トルコリラ", true], ["MXN", "メキシコペソ", true],
];
export const isForeign = (t) => !!t.currency && t.currency !== "JPY";
export const currencyLabel = (c) => CURRENCIES.find((x) => x[0] === c)?.[1] ?? c;
/** 外貨 × レート ×（1 + 手数料%）を円に（四捨五入） */
export const toYen = (foreign, rate, feePct = 0) => Math.round(Number(foreign) * Number(rate) * (1 + (Number(feePct) || 0) / 100));
/** 欧州中央銀行の参照レート（Frankfurter）。date の時点（休日は直前の営業日） */
export const rateUrl = (currency, dateYmd) => `https://api.frankfurter.dev/v1/${dateYmd}?base=${currency}&symbols=JPY`;
export const rateFromJson = (j) => (typeof j?.rates?.JPY === "number" ? j.rates.JPY : null);
/** 日付が期間（start〜end）に入るイベント（終わっていないもの。いちばん新しく始まったもの） */
export function eventForDate(events, dateYmd) {
  return events.filter((e) => !e.closed && e.start && e.start <= dateYmd && (e.end || e.start) >= dateYmd)
    .sort((a, b) => b.start.localeCompare(a.start))[0] ?? null;
}

// ======================= 書き出し（CSV） =======================

export function txCsv(rows, cats, nameOf, eventName = () => "") {
  const head = ["日付", "種類", "カテゴリ", "金額", "店名・入金元", "メモ", "支払方法", "払った人", "負担", "会社経費", "特別費", "自分だけ", "イベント", "外貨", "記録した人"];
  const lines = [csvLine(head)];
  for (const t of [...rows].sort((a, b) => a.date - b.date)) {
    lines.push(csvLine([
      slashDate(new Date(t.date)), t.isIncome ? "収入" : "支出", cats.get(t.category).label, t.amount, t.store ?? "", t.memo ?? "", t.payment ?? "",
      nameOf(payerOf(t)), t.isIncome ? "" : splitLabel(splitOf(t).mode), t.business ? "○" : "", t.special ? "○" : "", t.onlyMe ? "○" : "",
      eventName(t.eventId), isForeign(t) ? `${t.currency} ${t.foreignAmount}` : "", t.createdByName ?? "",
    ]));
  }
  return "﻿" + lines.join("\r\n") + "\r\n";
}
