// 표에서 합계 줄을 가려낸다. 합계를 자료로 더하면 총액이 부풀고, 자료를 합계로 빼면 총액이 줄어든다.
// 이름만 믿지 않고 이름, 금액, 줄의 모양을 함께 본다. 근거가 모자라면 sure를 false로 두어 사람에게 묻게 한다.

export type Role = "data" | "total";
export type LabelKind = "total" | "subtotal" | "running";

/** 줄 하나에서 읽은 사실. 금액 열이 없는 표는 수량 열을 main으로 넣는다. */
export interface RowFacts {
  label: LabelKind | null;
  /** 합계 이름 말고도 품명처럼 자료로 보이는 글자가 있는지 */
  otherText: boolean;
  /** 이름 칸이 머리글보다 여러 열에 걸쳐 합쳐져 있는지 */
  merged: boolean;
  /** 이름만 있고, 다른 줄은 채우는 칸이 비어 있는지 */
  thin: boolean;
  named: boolean;
  /** 이름이 '전체', '결제하실 금액'처럼 합계일 수도 있는 말인지 */
  hinted: boolean;
  /** 수량×단가가 금액과 같은지. 그러면 그 줄 자체로 한 건이다. */
  priced: boolean;
  main: (bigint | null)[];
  side: (bigint | null)[];
  /** main 열에 숫자로 읽지 못한 값이 있는지 */
  unread: boolean;
  /** 사용자가 직접 정한 것 */
  fixed?: Role;
}

export type Reason = "plain" | "label" | "mixed" | "above" | "below" | "size" | "near" | "name" | "shape" | "group" | "user";

export interface Verdict {
  role: Role;
  sure: boolean;
  reason: Reason;
}

// ── 이름 ──────────────────────────────────────────────────────────────────

const COUNTED = String.raw`(?:금액|액)?(?:\d+[가-힣]{0,2})?`;
const LABELS: [RegExp, LabelKind][] = [
  [new RegExp(`(?:^누계|누계)${COUNTED}$`), "running"],
  [new RegExp(`(?:소계|^부분합|^중계)${COUNTED}$`), "subtotal"],
  [/^subtotal$/, "subtotal"],
  [new RegExp(`(?:합계|총계|총액|^총합|^총금액|^합산|^계)${COUNTED}$`), "total"],
  [/^총\d+(?:건|개|점|종|명|식|품목|매|부|권|대)$/, "total"],
  [/^(?:grand)?total(?:amount)?$|^sum$/, "total"],
];

/** '합 계 (VAT 포함)', '【합계】', '계(A+B)', 'Sub-total'을 같은 이름으로 본다. */
export function totalLabel(text: string): LabelKind | null {
  const plain = text.normalize("NFKC").toLowerCase().trim();
  if (!plain || plain.length > 60) return null;
  const inner = /^[[(【〔<《「『]([^\])】〕>》」』]*)[\])】〕>》」』]$/.exec(plain)?.[1] ?? plain;
  const name = inner.replace(/[[(【〔<《「『][^\])】〕>》」』]*[\])】〕>》」』]/g, "").replace(/[^가-힣a-z0-9]/g, "");
  for (const [pattern, kind] of LABELS) if (pattern.test(name)) return kind;
  // '총무팀 계'처럼 띄어 쓴 '계'만 받는다. 붙여 쓴 '온도계'는 물건이다.
  return /[가-힣a-z0-9]{2,}\s+계$/.test(inner.trim()) ? "subtotal" : null;
}

/** 이 말만으로는 합계라고 할 수 없다. 금액이 함께 맞아떨어지거나 유난히 클 때만 근거로 쓴다. */
export const isHint = (text: string) =>
  /^(총\s*(비용|금액|지출|예산|사업비|소요|결제|지급|매출|매입|공사비|원가)|전체|모두|최종|합산|결제|청구|납부|납입|지불|지급|입금|공급가|amount|balance|due)/i.test(text.trim());

// ── 합 ────────────────────────────────────────────────────────────────────

class Tally {
  main: bigint[];
  side: bigint[];
  rows = 0;
  unread = false;
  constructor(like: RowFacts) {
    this.main = like.main.map(() => 0n);
    this.side = like.side.map(() => 0n);
  }
  add(row: RowFacts): void {
    row.main.forEach((v, i) => (this.main[i]! += v ?? 0n));
    row.side.forEach((v, i) => (this.side[i]! += v ?? 0n));
    this.rows += 1;
    this.unread ||= row.unread;
  }
  /** 적힌 값이 모두 이 합과 같은지. 0원끼리 같은 것은 근거로 치지 않는다. */
  matches(row: RowFacts): boolean {
    return !this.unread && !row.unread && this.rows > 0 && row.main.some((v) => v) && row.main.every((v, i) => v === null || v === this.main[i]);
  }
  sideMatches(row: RowFacts): boolean {
    return row.side.some((v) => v) && row.side.every((v, i) => v === null || v === this.side[i]);
  }
  /** 합과 10% 안으로 비슷한지. 합계를 손으로 적다가 틀린 줄을 찾는 데 쓴다. */
  isNear(row: RowFacts): boolean {
    const gap = (v: bigint, sum: bigint) => (v > sum ? v - sum : sum - v) * 10n <= sum;
    return row.main.some((v) => v) && row.main.every((v, i) => v === null || (this.main[i]! > 0n && gap(v, this.main[i]!)));
  }
  /** 한 줄의 금액이 앞줄을 모두 더한 것 이상인지 */
  isExceededBy(row: RowFacts): boolean {
    return row.main.some((v) => v !== null && v > 0n) && row.main.every((v, i) => v === null || v >= this.main[i]!);
  }
}

function tally(rows: RowFacts[], like: RowFacts): Tally {
  const sum = new Tally(like);
  for (const row of rows) sum.add(row);
  return sum;
}

// ── 판단 ──────────────────────────────────────────────────────────────────

export function judgeRows(rows: RowFacts[]): Verdict[] {
  if (rows.length === 0) return [];
  const groups = findGroups(rows);
  const verdicts: Verdict[] = [];
  let before = new Tally(rows[0]!);
  let since = new Tally(rows[0]!);
  rows.forEach((row, i) => {
    const verdict = judge(row, i);
    verdicts.push(verdict);
    if (verdict.role === "total") {
      since = new Tally(row);
      return;
    }
    before.add(row);
    since.add(row);
  });
  confirmWithStated(rows, verdicts);
  return verdicts;

  function judge(row: RowFacts, i: number): Verdict {
    if (row.fixed) return { role: row.fixed, sure: true, reason: "user" };
    const following = rows.slice(i + 1);
    const above = [before, since].find((t) => t.matches(row));
    const below = before.rows === 0 && tally(following.filter((r) => !r.label), row);
    const odd = row.merged || row.thin || row.hinted || !row.named;
    const isBelow = below && (below.rows >= 2 || odd) && below.matches(row);

    if (row.label) {
      const end = following.findIndex((r) => r.label);
      const next = tally(end < 0 ? following : following.slice(0, end), row);
      const fits = above || isBelow || next.matches(row);
      if (!row.otherText && (fits || !row.priced)) return { role: "total", sure: true, reason: "label" };
      return { role: fits ? "total" : "data", sure: false, reason: "mixed" };
    }

    const group = groups.get(i);
    if (group) return { role: group, sure: false, reason: "group" };
    if (row.priced) return { role: "data", sure: true, reason: "plain" };

    // 금액이 같은 두 줄은 흔하다. 다만 이미 소계가 나온 표라면 한 줄짜리 묶음의 소계일 수 있다.
    if (above && (above.rows >= 2 || odd || verdicts.some((v) => v.role === "total"))) return { role: odd || above.sideMatches(row) ? "total" : "data", sure: false, reason: "above" };
    if (isBelow) return { role: odd || below.sideMatches(row) ? "total" : "data", sure: false, reason: "below" };

    // 여기부터는 합이 맞지 않는다. 계산이 틀린 합계이거나 읽지 못한 값이 섞인 합계일 수 있다.
    const exceeds = before.isExceededBy(row);
    const isLast = following.every((r) => r.label);
    if (row.merged && before.rows > 0) {
      return exceeds && isLast ? { role: "total", sure: false, reason: "size" } : { role: "data", sure: false, reason: "shape" };
    }
    if (exceeds && before.rows > 0 && (odd || (before.rows >= 2 && before.sideMatches(row)))) return { role: "data", sure: false, reason: "size" };
    if (before.rows > 0 && (!row.named || (row.hinted && isLast))) return { role: "data", sure: false, reason: "name" };
    if (isLast && before.rows >= 2 && before.isNear(row)) return { role: "data", sure: false, reason: "near" };
    return { role: "data", sure: true, reason: "plain" };
  }
}

/**
 * '합계'라고 분명히 적힌 줄이 지금 해석과 맞으면 물어볼 필요가 없다.
 * 맞지 않으면 애매한 줄 하나, 또는 전부를 반대로 보았을 때 맞는지 살핀다.
 */
function confirmWithStated(rows: RowFacts[], verdicts: Verdict[]): void {
  const doubtful = verdicts.flatMap((v, i) => (v.sure ? [] : [i]));
  const stated = rows.filter((row, i) => row.label === "total" && verdicts[i]!.role === "total" && verdicts[i]!.sure && !row.fixed);
  if (doubtful.length === 0 || stated.length === 0) return;

  const flipped = (role: Role): Role => (role === "data" ? "total" : "data");
  const agrees = (flips: Set<number>) => {
    const data = rows.filter((_, i) => (flips.has(i) ? flipped(verdicts[i]!.role) : verdicts[i]!.role) === "data");
    const sum = tally(data, rows[0]!);
    return stated.some((row) => sum.matches(row));
  };
  const options = [[], ...doubtful.map((i) => [i]), doubtful];
  const found = options.find((flips) => agrees(new Set(flips)));
  if (!found) return;
  for (const i of doubtful) {
    const { role, reason } = verdicts[i]!;
    verdicts[i] = { role: found.includes(i) ? flipped(role) : role, sure: true, reason };
  }
}

// ── 묶음 ──────────────────────────────────────────────────────────────────

const GROUP_LIMIT = 400;

/**
 * 예산표처럼 '인건비 = 급여 + 수당'이 되풀이되는 표를 찾는다.
 * 우연한 일치에 속지 않도록, 표 전체가 빈틈없이 묶음으로 나뉠 때만 인정한다.
 */
function findGroups(rows: RowFacts[]): Map<number, Role> {
  const found = new Map<number, Role>();
  const plain = rows.flatMap((row, i) => (row.label || row.fixed ? [] : [i]));
  const contiguous = plain.every((i, n) => n === 0 || i === plain[n - 1]! + 1);
  if (!contiguous || plain.length < 5 || plain.length > GROUP_LIMIT) return found;
  if (plain.some((i) => rows[i]!.unread || rows[i]!.main[0] == null)) return found;

  const amount = (i: number) => rows[i]!.main[0]!;
  for (const order of [plain, [...plain].reverse()])
    for (const [body, grand] of [[order, null], [order.slice(1), order[0]!], [order.slice(0, -1), order.at(-1)!]] as const) {
      const heads = splitIntoGroups(body.map(amount));
      if (!heads) continue;
      const parents = heads.parents.map((n) => body[n]!);
      if (grand !== null) {
        if (amount(grand) !== parents.reduce((sum, i) => sum + amount(i), 0n)) continue;
        parents.push(grand);
      }
      if (parents.some((i) => rows[i]!.priced)) continue;
      const role: Role = heads.strong >= 2 ? "total" : "data";
      for (const i of parents) found.set(i, role);
      return found;
    }
  return found;
}

/** 값의 줄을 '제목 = 뒤따르는 값들의 합'인 묶음으로 끝까지 나눈다. 나눌 수 없으면 null */
function splitIntoGroups(values: bigint[]): { parents: number[]; strong: number } | null {
  const best: ({ parents: number[]; strong: number } | null)[] = Array(values.length + 1).fill(null);
  best[values.length] = { parents: [], strong: 0 };
  for (let i = values.length - 2; i >= 0; i--) {
    if (values[i] === 0n) continue;
    let sum = 0n;
    for (let j = i + 1; j < values.length; j++) {
      sum += values[j]!;
      const rest = best[j + 1];
      if (sum !== values[i] || !rest) continue;
      const strong = rest.strong + (j - i >= 2 ? 1 : 0);
      if (!best[i] || strong > best[i]!.strong) best[i] = { parents: [i, ...rest.parents], strong };
    }
  }
  const whole = best[0];
  return whole && whole.parents.length >= 2 && whole.strong >= 1 ? whole : null;
}
