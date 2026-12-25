// 표에서 합계 줄을 가려낸다. 합계를 자료로 더하면 총액이 부풀고, 자료를 합계로 빼면 총액이 줄어든다.
// 이름만 믿지 않고 이름, 금액, 줄의 모양을 함께 본다. 근거가 모자라면 ask를 켜서 사람에게 묻게 한다.
//
// 언제나 지키는 규칙: 합계 이름이 없는 줄을 뺄 때는 다른 근거가 아무리 맞아도 묻는다(judgeRows의 마지막 줄).
// 적힌 합계도 틀릴 수 있어서, 금액이 맞아떨어진다는 것만으로는 남의 자료를 말없이 뺄 수 없다.
// 여기서 자료로 보고 묻지 않은 줄도 끝이 아니다. double-count.ts가 금액만으로 한 번 더 살펴 총액 옆에서 알린다.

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
  /** 수량×단가가 금액과 같은지. 그러면 대개 한 건이지만, 묶음 제목도 '1식'으로 이렇게 적는다. */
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
  const { groups, pairs } = findGroups(rows);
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
  // 짝 가운데 한 줄을 이미 물었으면 다시 묻지 않는다.
  for (const pair of pairs) if (pair.every((i) => verdicts[i]!.reason === "plain")) for (const i of pair.slice(0, -1)) verdicts[i] = { role: "data", ask: true, reason: "group" };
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
    if (group === "total") return { role: "total", ask: true, reason: "group" };
    // 품목이 하나뿐인 표의 합계는 그 품목과 금액이 같다. 수량과 단가까지 옮겨 적기도 한다.
    if (above?.rows === 1 && i === 1 && isLast && (odd || row.solo) && (!row.priced || above.sideMatches(row))) return { role: odd ? "total" : "data", ask: true, reason: "same" };
    // 묶음이 아니라면 그 줄 자체로 한 건이다. 견줄 금액이 없는 줄은 합계를 부풀리지 않는다.
    if (row.priced || (!row.unread && row.main.every((v) => v === null))) return { role: "data", ask: false, reason: "plain" };

    // 바로 앞뒤에 같은 금액의 '합계'가 있으면 이 줄까지 합계일 까닭이 없다. 합계를 적은 앞뒤로 줄을 더한 표에 가깝다.
    const isRepeated = [rows[i - 1], rows[i + 1]].some((r) => r?.label && row.main.every((v, n) => v === r.main[n]));
    const isStrong = (sum: Tally) => odd || (sum.sideMatches(row) && !isRepeated);
    // 금액이 같은 두 줄은 흔하다. 다만 이미 소계가 나온 표라면 한 줄짜리 묶음의 소계일 수 있다.
    if (above && (above.rows >= 2 || odd || verdicts.some((v) => v.role === "total"))) return { role: isStrong(above) ? "total" : "data", ask: true, reason: "above" };
    if (isBelow) return { role: isStrong(below) ? "total" : "data", ask: true, reason: "below" };
    if (group) return { role: "data", ask: true, reason: "group" };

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

const GROUP_LIMIT = 5000;
/** 음수가 있으면 합이 줄어들 수도 있어 중간에 멈출 수 없다. 그런 표는 작을 때만 본다. */
const SIGNED_LIMIT = 300;
/** 우연히 맞는 갈래가 너무 많아지지 않게 자리마다 남기는 수 */
const BRANCH_LIMIT = 40;
/** 같은 금액이 이어질 때 '회계 > 분야 > 사업'처럼 겹쳐 적은 것으로 볼 수 있는 수. 더 길면 값이 같은 자료다. */
const ECHO_LIMIT = 2;

/** order에서 at번째 줄이 바로 뒤부터 end 앞까지를 묶는다는 해석 하나 */
interface Bundle {
  at: number;
  end: number;
  children: (Bundle | number)[];
  heads: number;
  /** 금액이 같은 줄끼리만 묶여 있으면 겹친 수, 아니면 0. 금액이 같은 줄은 흔해서 이것만으로는 묶음이라고 할 수 없다. */
  echoes: number;
}

const headsIn = (bundle: Bundle): Bundle[] => [bundle, ...bundle.children.flatMap((c) => (typeof c === "number" ? [] : headsIn(c)))];
const leavesIn = (bundle: Bundle): number[] => bundle.children.flatMap((c) => (typeof c === "number" ? [c] : leavesIn(c)));

/**
 * 예산표처럼 '회계 > 프로그램 > 세부사업'으로 금액을 되풀이해 적은 표에서, 줄마다 무엇을 묶을 수 있는지 모두 찾는다.
 * 뒤쪽 줄부터 보면 안쪽 묶음을 먼저 알 수 있어 몇 겹이든 한 번에 찾는다.
 * 하나로 정하지 않고 갈래를 남겨 두는 까닭은, 안쪽에서 우연히 맞은 줄 때문에 바깥 묶음을 놓치지 않기 위해서다.
 */
function findBundles(rows: RowFacts[], order: number[]): Bundle[][] {
  const canStop = order.every((i) => rows[i]!.main.every((v) => v === null || v >= 0n));
  const found: Bundle[][] = order.map(() => []);
  if (!canStop && order.length > SIGNED_LIMIT) return found;

  type Path = { sum: bigint[]; children: (Bundle | number)[]; heads: number; echoes: number | null };
  for (let at = order.length - 1; at >= 0; at--) {
    const { main, unread } = rows[order[at]!]!;
    if (unread || !main.some((v) => v)) continue;
    const reached = new Map<number, Map<string, Path>>([[at + 1, new Map([["", { sum: main.map(() => 0n), children: [], heads: 0, echoes: null }]])]]);
    for (let next = at + 1; next < order.length && reached.size > 0; next++) {
      const paths = reached.get(next);
      if (!paths) continue;
      reached.delete(next);
      const row = rows[order[next]!]!;
      if (row.unread) continue;
      for (const path of paths.values()) {
        const sum = path.sum.map((v, c) => v + (row.main[c] ?? 0n));
        if (canStop && main.some((v, c) => v !== null && sum[c]! > v)) continue;
        for (const child of [next, ...found[next]!]) {
          const isHead = typeof child !== "number";
          const end = isHead ? child.end : next + 1;
          const alone = isHead ? child.echoes && child.echoes + 1 : 1;
          const echoes = path.echoes === null ? alone : 0;
          const grown: Path = { sum, children: [...path.children, child], heads: path.heads + (isHead ? child.heads : 0), echoes };
          if (main.every((v, c) => v === null || v === sum[c]) && echoes <= ECHO_LIMIT) addBundle(found[at]!, { at, end, children: grown.children, heads: grown.heads + 1, echoes });
          const there = reached.get(end) ?? new Map<string, Path>();
          const key = `${sum.join()} ${echoes}`;
          const known = there.get(key);
          if ((!known && there.size < BRANCH_LIMIT) || (known && known.heads < grown.heads)) there.set(key, grown);
          reached.set(end, there);
        }
      }
    }
  }
  return found;
}

function addBundle(list: Bundle[], bundle: Bundle): void {
  const same = list.findIndex((b) => b.end === bundle.end);
  if (same < 0) list.push(bundle);
  else if (list[same]!.heads < bundle.heads) list[same] = bundle;
}

interface Reading {
  order: number[];
  bundles: Bundle[];
  /** 어느 묶음에도 들지 않은 줄 수 */
  alone: number;
  /** 금액이 같은 줄끼리만 묶인 줄 수 */
  echoed: number;
}

/**
 * 표를 묶음으로 나누는 해석 하나를 고른다. 빈틈없이 나뉘는 해석이 있으면 그것을 먼저 쓴다.
 * 우연히 맞은 묶음을 고르느라 남는 줄이 생기면, 묶인 표인데도 묻지 못하고 두 번 더하게 된다.
 * 그런 해석이 없으면 금액이 같은 줄은 근거로 치지 않고 고른다.
 */
function chooseReading(order: number[], found: Bundle[][]): Reading {
  const whole = choose((alone, echoed) => [alone, echoed]);
  return whole.alone === 0 ? whole : choose((alone, echoed) => [alone + echoed, alone]);

  function choose(rank: (alone: number, echoed: number) => [number, number]): Reading {
    type Best = { alone: number; echoed: number; heads: number; pick: Bundle | null };
    const isBetter = (a: Best, b: Best) => {
      const [[a1, a2], [b1, b2]] = [rank(a.alone, a.echoed), rank(b.alone, b.echoed)];
      return (a1 - b1 || a2 - b2 || b.heads - a.heads) < 0;
    };
    const best: Best[] = Array(found.length + 1);
    best[found.length] = { alone: 0, echoed: 0, heads: 0, pick: null };
    for (let at = found.length - 1; at >= 0; at--) {
      best[at] = { ...best[at + 1]!, alone: best[at + 1]!.alone + 1, pick: null };
      for (const pick of found[at]!) {
        const rest = best[pick.end]!;
        const next = { alone: rest.alone, echoed: rest.echoed + (pick.echoes ? pick.end - at : 0), heads: rest.heads + pick.heads, pick };
        if (isBetter(next, best[at]!)) best[at] = next;
      }
    }
    const bundles: Bundle[] = [];
    for (let at = 0; at < found.length; at = best[at]!.pick?.end ?? at + 1) if (best[at]!.pick) bundles.push(best[at]!.pick!);
    return { order, bundles, alone: best[0]!.alone, echoed: best[0]!.echoed };
  }
}

/**
 * 찾은 묶음 가운데 우연한 일치가 아닐 만한 것만 고른다.
 * 표 전체가 여러 묶음으로 빈틈없이 나뉘거나, 둘 이상의 묶음이 표의 절반 이상을 차지하거나, 묶음의 세부 줄만 더한 값이
 * 적힌 합계와 같거나, 서로 상관없는 금액 열이 함께 맞거나, 줄의 모양까지 다르면 근거가 충분하다. 바깥 묶음을 믿으면 안쪽 묶음도 믿는다. 안쪽 제목을 한 번만 세어야
 * 바깥 합이 맞기 때문이다.
 */
function findGroups(rows: RowFacts[]): { groups: Map<number, Role>; pairs: number[][] } {
  const groups = new Map<number, Role>();
  // 금액이 없는 줄은 합에 영향을 주지 않으므로 빼고 본다.
  const plain = rows.flatMap((row, i) => (row.label || (!row.unread && !row.main.some((v) => v)) ? [] : [i]));
  if (plain.length < 2 || plain.length > GROUP_LIMIT) return { groups, pairs: [] };
  // 묶는 줄이 위에 있는 표와 아래에 있는 표가 있다. 아래에 있으면 거꾸로 훑는다.
  const [down, up] = [plain, [...plain].reverse()].map((order) => chooseReading(order, findBundles(rows, order))) as [Reading, Reading];
  const isUp = down.alone === 0 || up.alone === 0 ? up.alone < down.alone || (up.alone === down.alone && up.echoed < down.echoed) : up.alone + up.echoed < down.alone + down.echoed;
  const { order, bundles, alone } = isUp ? up : down;
  const heads = bundles.flatMap(headsIn).map((b) => rows[order[b.at]!]!);
  const sum = tally(plain.map((i) => rows[i]!), rows[0]!);
  /** 적힌 합계가 모든 줄의 합에서 이 줄들을 뺀 값과 같은지 */
  const isStatedWithout = (left: RowFacts[]) => {
    const { main } = tally(left, rows[0]!);
    return !sum.unread && rows.some((row) => row.label?.kind === "total" && !row.label.compound && row.main.some((v) => v) && row.main.every((v, c) => v === null || v === sum.main[c]! - main[c]!));
  };
  const proven = bundles.filter((b) => !b.echoes).length;
  const isWhole = alone === 0 && heads.length >= 2 && proven > 0;
  const isMostly = proven >= 2 && alone * 2 <= plain.length;
  const isExplained = isWhole || isMostly || (heads.length > 0 && isStatedWithout(heads));
  // 적힌 합계가 한 줄만 빠진 합과 같으면, 줄을 더하고 합계를 안 고친 표일 수 있어 빼지 않는다.
  const isSure = isExplained && !plain.some((i) => isStatedWithout([rows[i]!]));
  for (const bundle of bundles) if (isSure || !bundle.echoes) accept(bundle, isSure);
  if (alone > 0 || isSure) return { groups, pairs: [] };

  // 한 줄짜리 묶음은 금액이 같은 줄로 나타난다. 표가 모두 그런 짝이면, 뺄 근거는 못 되어도 묻기는 한다.
  const isTelling = bundles.length === 1 ? hasUnrelatedAmounts(rows[order[0]!]!) : bundles.some((b) => !sameMain(b.at, 0));
  return { groups, pairs: isTelling ? bundles.filter((b) => b.echoes).map((b) => [...headsIn(b).map((h) => order[h.at]!), ...leavesIn(b).map((n) => order[n]!)]) : [] };

  function accept(bundle: Bundle, isInside: boolean): void {
    const row = rows[order[bundle.at]!]!;
    const inside = leavesIn(bundle).map((n) => rows[order[n]!]!);
    const isProven = isInside || row.merged || row.thin || row.hinted || !row.named || hasIndependentColumns(inside);
    if (isProven) groups.set(order[bundle.at]!, "total");
    else if (tally(inside, row).sideMatches(row)) groups.set(order[bundle.at]!, "data");
    for (const child of bundle.children) if (typeof child !== "number") accept(child, isProven);
  }

  function sameMain(a: number, b: number): boolean {
    return rows[order[a]!]!.main.every((v, c) => v === rows[order[b]!]!.main[c]);
  }
}

/** 한 줄에 서로에게서 계산되지 않는 금액이 둘 이상인지. 공급가액, 세액, 합계 금액은 하나를 알면 나머지가 정해진다. */
function hasUnrelatedAmounts({ main }: RowFacts): boolean {
  const isTax = (a: bigint, b: bigint) => [[1n, 1n], [10n, 1n], [11n, 1n], [11n, 10n]].some(([p, q]) => a * p! === b * q! || b * p! === a * q!);
  return main.some((a, x) => main.some((b, y) => y > x && a && b && !isTax(a, b)));
}

/** 금액 열 두 개가 서로 다른 비율로 움직이는지. 세액처럼 늘 10%인 열은 함께 맞아도 새 근거가 아니다. */
function hasIndependentColumns(rows: RowFacts[]): boolean {
  const [first, ...rest] = rows;
  if (!first) return false;
  return first.main.some((a, x) => first.main.some((b, y) => y > x && rest.some((r) => (a ?? 0n) * (r.main[y] ?? 0n) !== (b ?? 0n) * (r.main[x] ?? 0n))));
}
