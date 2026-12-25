// 표에서 합계 줄을 가려낸다. 합계를 자료로 더하면 총액이 부풀고, 자료를 합계로 빼면 총액이 줄어든다.
// 이름만 믿지 않고 이름, 금액, 줄의 모양을 함께 본다. 근거가 모자라면 ask를 켜서 사람에게 묻게 한다.
//
// 언제나 지키는 규칙: 합계 이름이 없는 줄을 뺄 때는 다른 근거가 아무리 맞아도 묻는다(judgeRows의 마지막 줄).
// 적힌 합계도 틀릴 수 있어서, 금액이 맞아떨어진다는 것만으로는 남의 자료를 말없이 뺄 수 없다.

export type Role = "data" | "total";
export type LabelKind = "total" | "subtotal" | "running";

export interface Label {
  kind: LabelKind;
  /** '강남 합계', '급여총액'처럼 다른 말이 붙은 이름. 그 자체가 자료의 이름일 수도 있다. */
  compound: boolean;
}

/** 줄 하나에서 읽은 사실. 금액 열이 없는 표는 수량 열을 main으로 넣는다. */
export interface RowFacts {
  label: Label | null;
  /** 합계 이름 말고도 품명처럼 자료로 보이는 글자가 있는지 */
  otherText: boolean;
  /** 이름 칸이 머리글보다 여러 열에 걸쳐 합쳐져 있는지 */
  merged: boolean;
  /** 이름만 있고, 다른 줄은 채우는 칸이 비어 있는지 */
  thin: boolean;
  named: boolean;
  /** 이름 하나와 숫자만 있는 줄인지. 신청번호나 부서가 함께 적혀 있으면 그 자체로 한 건이다. */
  solo: boolean;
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

export type Reason = "plain" | "label" | "mixed" | "compound" | "same" | "above" | "below" | "size" | "near" | "name" | "shape" | "group" | "user";

export interface Verdict {
  role: Role;
  ask: boolean;
  reason: Reason;
}

// ── 이름 ──────────────────────────────────────────────────────────────────

const TAIL = String.raw`(?:금액|액)?(?:\d+[가-힣]{0,2}|일금.*)?$`;
const EXACT: [RegExp, LabelKind][] = [
  [new RegExp(`^(?:누계|누적|누적합계)${TAIL}`), "running"],
  [new RegExp(`^(?:소계|부분합|중계|[월일주연년]계|공급가|공급대가|공급가액계)${TAIL}`), "subtotal"],
  [new RegExp(`^(?:전체|최종|총|모두)?(?:합계|총계|총액|총합|총금액|합산|계)${TAIL}`), "total"],
  [/^총\d+(?:건|개|점|종|명|식|품목|매|부|권|대)$/, "total"],
  [/^subtotal$/, "subtotal"],
  [/^(?:grand)?total(?:amount)?$|^sum$/, "total"],
];
const COMPOUND: [RegExp, LabelKind][] = [
  [new RegExp(`누계${TAIL}`), "running"],
  [new RegExp(`(?:소계|합계|총계|총액)${TAIL}`), "subtotal"],
];

/** '합 계 (VAT 포함)', '【합계】', '계(A+B)', 'Sub-total'을 같은 이름으로 본다. */
export function totalLabel(text: string): Label | null {
  const plain = text.normalize("NFKC").toLowerCase().trim();
  if (!plain || plain.length > 60) return null;
  const inner = /^[[(【〔<《「『]([^\])】〕>》」』]*)[\])】〕>》」』]$/.exec(plain)?.[1] ?? plain;
  const name = inner.replace(/[[(【〔<《「『][^\])】〕>》」』]*[\])】〕>》」』]/g, "").replace(/[^가-힣a-z0-9]/g, "");
  for (const [pattern, kind] of EXACT) if (pattern.test(name)) return { kind, compound: false };
  for (const [pattern, kind] of COMPOUND) if (pattern.test(name)) return { kind, compound: true };
  // '총무팀 계'처럼 띄어 쓴 '계'만 받는다. 붙여 쓴 '온도계'는 물건이다.
  return /[가-힣a-z0-9]{2,}\s+계$/.test(inner.trim()) ? { kind: "subtotal", compound: true } : null;
}

/** 이 말만으로는 합계라고 할 수 없다. 금액이 함께 맞아떨어지거나 유난히 클 때만 근거로 쓴다. */
export const isHint = (text: string) =>
  /^(총\s*(비용|금액|지출|예산|사업비|소요|결제|지급|매출|매입|공사비|원가)|전체|모두|최종|합산|결제|청구|납부|납입|지불|지급|입금|amount|balance|due)/i.test(text.trim()) ||
  /^(총\s*)?(견적|계약|도급|산출|정산|집행|신청|요청)\s*(금액|액|가|비용)$/.test(text.trim());

// ── 합 ────────────────────────────────────────────────────────────────────

class Tally {
  main: bigint[];
  side: bigint[];
  rows = 0;
  /** '강남 합계'처럼 그 자체가 합계 이름인 줄을 뺀 줄 수 */
  plainRows = 0;
  unread = false;
  constructor(like: RowFacts) {
    this.main = like.main.map(() => 0n);
    this.side = like.side.map(() => 0n);
  }
  add(row: RowFacts): void {
    row.main.forEach((v, i) => (this.main[i]! += v ?? 0n));
    row.side.forEach((v, i) => (this.side[i]! += v ?? 0n));
    this.rows += 1;
    if (!row.label) this.plainRows += 1;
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
  settleWithStated(rows, verdicts);
  return verdicts.map((v, i) => (v.role === "total" && !rows[i]!.label && v.reason !== "user" ? { ...v, ask: true } : v));

  function judge(row: RowFacts, i: number): Verdict {
    if (row.fixed) return { role: row.fixed, ask: false, reason: "user" };
    const following = rows.slice(i + 1);
    const isLast = following.every((r) => r.label);
    const above = [before, since].find((t) => t.matches(row));
    const below = before.rows === 0 && tally(following.filter((r) => !r.label), row);
    const odd = row.merged || row.thin || row.hinted || !row.named;
    const isBelow = below && (below.rows >= 2 || odd) && below.matches(row);
    const exceeds = before.isExceededBy(row);

    if (row.label) {
      const end = following.findIndex((r) => r.label);
      const next = tally(end < 0 ? following : following.slice(0, end), row);
      const source = above ?? (isBelow ? below : next.matches(row) ? next : (row.label.kind === "total" ? undefined : endingRun(i, row)));
      // 묶음 합계끼리는 서로의 합계가 아니다. '강남 100, 서초 200, 송파 300'에서 송파는 우연히 앞의 둘과 같다.
      const fits = source !== undefined && !(row.label.compound && source.plainRows === 0);
      if (row.otherText) return { role: fits ? "total" : "data", ask: true, reason: "mixed" };
      if (fits || (!row.label.compound && !row.priced)) return { role: "total", ask: false, reason: "label" };
      return { role: row.label.compound && isLast && exceeds && before.plainRows >= 2 ? "total" : "data", ask: true, reason: "compound" };
    }

    const group = groups.get(i);
    if (group) return { role: group, ask: true, reason: "group" };
    // 품목이 하나뿐인 표의 합계는 그 품목과 금액이 같다. 수량과 단가까지 옮겨 적기도 한다.
    if (above?.rows === 1 && i === 1 && isLast && (odd || row.solo) && (!row.priced || above.sideMatches(row))) return { role: odd ? "total" : "data", ask: true, reason: "same" };
    if (row.priced) return { role: "data", ask: false, reason: "plain" };

    // 바로 앞뒤에 같은 금액의 '합계'가 있으면 이 줄까지 합계일 까닭이 없다. 합계를 적은 앞뒤로 줄을 더한 표에 가깝다.
    const isRepeated = [rows[i - 1], rows[i + 1]].some((r) => r?.label && row.main.every((v, n) => v === r.main[n]));
    const isStrong = (sum: Tally) => odd || (sum.sideMatches(row) && !isRepeated);
    // 금액이 같은 두 줄은 흔하다. 다만 이미 소계가 나온 표라면 한 줄짜리 묶음의 소계일 수 있다.
    if (above && (above.rows >= 2 || odd || verdicts.some((v) => v.role === "total"))) return { role: isStrong(above) ? "total" : "data", ask: true, reason: "above" };
    if (isBelow) return { role: isStrong(below) ? "total" : "data", ask: true, reason: "below" };

    // 여기부터는 합이 맞지 않는다. 계산이 틀린 합계이거나 읽지 못한 값이 섞인 합계일 수 있다.
    if (row.merged && before.rows > 0) return exceeds && isLast ? { role: "total", ask: true, reason: "size" } : { role: "data", ask: true, reason: "shape" };
    if (exceeds && before.rows > 0 && (odd || (before.rows >= 2 && before.sideMatches(row)))) return { role: "data", ask: true, reason: "size" };
    if (before.rows > 0 && (!row.named || (row.hinted && isLast))) return { role: "data", ask: true, reason: "name" };
    if (isLast && before.rows >= 2 && before.isNear(row)) return { role: "data", ask: true, reason: "near" };
    return { role: "data", ask: false, reason: "plain" };
  }

  /** 바로 앞에 이어진 줄 몇 개의 합과 같은지. 소계는 여러 겹일 수 있다. */
  function endingRun(i: number, row: RowFacts): Tally | undefined {
    const run = new Tally(row);
    for (let n = i - 1; n >= 0; n--) {
      if (verdicts[n]!.role === "total") continue;
      run.add(rows[n]!);
      if (run.rows >= 2 && run.matches(row)) return run;
    }
    return undefined;
  }
}

/**
 * 자료로 넣은 줄의 합이 분명한 합계 줄과 같으면, 넣어 둔 것이 맞다는 뜻이므로 더 묻지 않는다.
 * 같지 않으면 애매한 줄을 반대로 보았을 때 맞는지 살핀다. 뺀 줄을 자료로 되돌리는 것은 자유롭게 하지만,
 * 자료를 빼려면 근거가 더 있어야 한다. 합계 바로 앞의 줄과 금액이 같으면, 마지막 줄을 더하고 합계를 안 고친 표와
 * 구별할 수 없다. 합계 뒤에 줄이 더 있으면 합계를 적은 뒤에 자료를 더한 표일 수 있다.
 */
function settleWithStated(rows: RowFacts[], verdicts: Verdict[]): void {
  const stated = rows.flatMap((row, i) => (row.label?.kind === "total" && !row.label.compound && verdicts[i]!.role === "total" && !row.fixed ? [i] : []));
  if (stated.length === 0) return;
  const doubtful = verdicts.flatMap((v, i) => (v.ask ? [i] : []));
  const sameAmount = (a: number, b: number) => rows[a]!.main.every((v, i) => v === rows[b]!.main[i]);
  const hasDataAfter = (s: number) => verdicts.slice(s + 1).some((v) => v.role === "data");
  const lastBefore = (s: number) => verdicts.slice(0, s).findLastIndex((v) => v.role === "data");
  const removed = doubtful.filter((i) => verdicts[i]!.role === "total");
  const removable = doubtful.filter((i) => verdicts[i]!.reason === "above" && stated.some((s) => s > i && !hasDataAfter(s) && !sameAmount(lastBefore(s), i)));

  const flipped = (i: number): Role => (verdicts[i]!.role === "data" ? "total" : "data");
  const agrees = (flips: number[]) => {
    const sum = tally(rows.filter((_, i) => (flips.includes(i) ? flipped(i) : verdicts[i]!.role) === "data"), rows[0]!);
    return stated.some((s) => sum.matches(rows[s]!));
  };
  const flips = [[], ...removed.map((i) => [i]), removed, ...removable.filter((i) => verdicts[i]!.role === "data").map((i) => [i])].find(agrees);
  if (!flips) return;
  for (const i of doubtful) {
    const role = flips.includes(i) ? flipped(i) : verdicts[i]!.role;
    verdicts[i] = { role, ask: role === "total", reason: verdicts[i]!.reason };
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
