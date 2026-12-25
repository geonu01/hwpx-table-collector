// 판단이 끝난 뒤, 더하기로 한 줄과 표를 금액만으로 한 번 더 살핀다. 같은 돈이 두 번 들어가면 총액이 말없이 부풀기 때문이다.
// 줄의 이름이나 모양, 수량×단가, 금액 열의 수로 예외를 두지 않는다. 예외로 둔 모양에서 같은 잘못이 되풀이됐다.
// 여기서는 찾기만 한다. 우연히 같은 금액일 수도 있으므로 넣고 빼는 일과 알리는 방법은 부르는 쪽이 정한다.

/** 한 줄의 금액이 바로 앞이나 뒤에 이어진 두 줄 이상의 합과 같은 곳 */
export interface Repeat {
  at: number;
  parts: number[];
  column: number;
}

/**
 * 앞에서부터 더해 가며, 뒤에 이어진 두 줄 이상의 합과 같은 줄을 찾는다. 결과는 그 합이 끝나는 자리다.
 * 누적합을 뒤에서부터 적어 두므로 표가 길거나 음수가 섞여도 한 번만 훑는다.
 */
function sumsAfter(values: bigint[]): (number | undefined)[] {
  const upTo = [0n];
  for (const v of values) upTo.push(upTo.at(-1)! + v);
  const nearest = new Map<bigint, number>();
  const ends: (number | undefined)[] = [];
  for (let i = values.length - 1; i >= 0; i--) {
    if (i + 3 <= values.length) nearest.set(upTo[i + 3]!, i + 3);
    ends[i] = nearest.get(upTo[i + 1]! + values[i]!);
  }
  return ends;
}

/**
 * 이어진 줄만 보면 되는 까닭: 몇 겹으로 묶은 표라도 가장 안쪽 묶음은 제목 한 줄과 거기에 바로 이어진 세부 줄이다.
 * 그 제목은 세부 줄의 합과 같으므로, 더하기로 한 줄에 묶음이 하나라도 남아 있으면 여기에 걸린다.
 * 세부 줄이 하나뿐이면 제목과 금액이 같은 두 줄로 나타나므로 twins에 걸린다.
 *
 * @param columns 금액 열마다 더하기로 한 줄의 금액. 하나라도 맞으면 그 열의 총액이 부풀 수 있어 열마다 따로 본다.
 * @param known 이미 묻고 있거나 사용자가 정한 줄. 제목으로는 다시 보지 않지만 세부 줄일 수는 있다.
 */
export function findRepeats(columns: (bigint | null)[][], known: (row: number) => boolean): { sums: Repeat[]; twins: number[][] } {
  const sums: Repeat[] = [];
  const twins: number[][] = [];
  const used = new Set<number>();
  const seen = new Set<number>();
  columns.forEach((amounts, column) => {
    const down = amounts.flatMap((v, i) => (v ? [i] : []));
    for (const order of [down, [...down].reverse()])
      sumsAfter(order.map((i) => amounts[i]!)).forEach((end, i) => {
        const parts = end === undefined ? [] : order.slice(i + 1, end);
        const at = order[i]!;
        // 겹치는 것은 하나만 알린다. 사용자가 그것을 정하면 다시 셀 때 나머지가 나온다.
        if (parts.length === 0 || known(at) || [at, ...parts].some((n) => used.has(n))) return;
        for (const n of [at, ...parts]) used.add(n);
        sums.push({ at, parts: parts.sort((a, b) => a - b), column });
      });
    for (let i = 0, next = 0; i < down.length; i = next) {
      for (next = i + 1; next < down.length && amounts[down[next]!] === amounts[down[i]!]; ) next += 1;
      const same = down.slice(i, next);
      if (same.length > 1 && !same.some((n) => known(n) || seen.has(n))) twins.push(same);
      for (const n of same) if (same.length > 1) seen.add(n);
    }
  });
  return { sums: sums.sort((a, b) => a.at - b.at), twins: twins.sort((a, b) => a[0]! - b[0]!) };
}

/** 표 하나에서 더하기로 한 줄마다 금액 열의 값. 사용자가 뺀 표는 넣지 않는다. */
export interface TableAmounts {
  no: number;
  rows: (bigint | null)[][];
}

export interface RepeatedTable {
  /** 다른 표와 합이 같은 표. 줄이 적은 쪽이고, 같으면 앞의 표다. */
  tables: number[];
  /** 그 합을 이루는 다른 표 */
  same: number[];
  column: number;
  amount: bigint;
  /**
   * summary: 줄마다 다른 표의 이어진 줄들의 합과 같아 총괄표가 분명하다.
   * sum: 여러 줄을 더한 값끼리 같다.
   * weak: 한 줄짜리 표이거나 여러 표 가운데 몇 개의 합이라 우연일 수 있다.
   */
  evidence: "summary" | "sum" | "weak";
}

/**
 * 한 문서에서 합이 같은 표를 찾는다. 총괄표 아래에 세부표를 붙이거나, 같은 예산을 재원별과 사업별로 두 번 적은 문서다.
 * 줄이 적은 표부터 보고, 찾은 표는 빼고 나머지를 본다. 그래야 세 표가 같은 돈이어도 하나는 남는다.
 */
export function findRepeatedTables(tables: TableAmounts[]): RepeatedTable[] {
  const width = tables[0]?.rows[0]?.length ?? 0;
  const sums = new Map(tables.map((t) => [t, Array.from({ length: width }, (_, c) => t.rows.reduce((s, row) => s + (row[c] ?? 0n), 0n))]));
  const sumOf = (t: TableAmounts, c: number) => sums.get(t)![c]!;
  const found: RepeatedTable[] = [];
  let pool = tables;
  for (const table of [...tables].sort((a, b) => a.rows.length - b.rows.length || a.no - b.no)) {
    const others = pool.filter((t) => t !== table);
    const match = matchOf(table, others);
    if (!match) continue;
    pool = others;
    const { column } = match;
    const same = match.same.map((t) => t.no);
    const evidence = evidenceOf(table, match.same, column, others);
    // 표 1 = 표 2이고 표 2 = 표 3이면 따로 묻지 않고 하나로 묻는다.
    const chain = found.find((f) => f.same.length === 1 && [table.no, ...(same.length === 1 ? same : [])].includes(f.same[0]!));
    if (chain && chain.evidence !== "summary" && evidence !== "summary") Object.assign(chain, { tables: [...chain.tables, table.no], same });
    else found.push({ tables: [table.no], same, column, amount: sumOf(table, column), evidence });
  }
  return found.map((f) => ({ ...f, tables: f.tables.sort((a, b) => a - b) }));

  /** 합이 이 표와 같은 다른 표. 여러 개면 문서에서 이어진 표만 본다. */
  function matchOf(table: TableAmounts, others: TableAmounts[]): { column: number; same: TableAmounts[] } | undefined {
    for (let column = 0; column < width; column++) {
      const target = sumOf(table, column);
      if (!target) continue;
      const list = others.filter((t) => sumOf(t, column));
      const starts = new Map([[0n, 0]]);
      let sum = 0n;
      for (let end = 1; end <= list.length; end++) {
        sum += sumOf(list[end - 1]!, column);
        const start = starts.get(sum - target);
        if (start !== undefined) return { column, same: list.slice(start, end) };
        starts.set(sum, end);
      }
    }
    return undefined;
  }

  function evidenceOf(table: TableAmounts, same: TableAmounts[], column: number, others: TableAmounts[]): RepeatedTable["evidence"] {
    const agrees = sums.get(table)!.every((v, c) => !v || same.every((t) => !sumOf(t, c)) || v === same.reduce((s, t) => s + sumOf(t, c), 0n));
    const amounts = (t: TableAmounts) => t.rows.flatMap((row) => row[column] || []);
    if (agrees && isSplitInto(amounts(table), same.flatMap(amounts))) return "summary";
    const isWhole = same.length === 1 ? amounts(same[0]!).length > 1 : same.length === others.filter((t) => sumOf(t, column)).length;
    return amounts(table).length > 1 && isWhole ? "sum" : "weak";
  }
}

/** 앞의 금액마다 뒤의 이어진 금액들로 차례대로 나뉘는지. 줄 수가 같으면 나눈 것이 아니라 똑같은 표다. */
const isSplitInto = (amounts: bigint[], parts: bigint[]) => amounts.length > 1 && parts.length > amounts.length && splitFrom(amounts, parts, 0) === parts.length;

/** 금액마다 parts의 이어진 금액들로 차례대로 나누고, 다 나누면 끝난 자리를 돌려준다. */
function splitFrom(amounts: bigint[], parts: bigint[], start: number): number | undefined {
  let at: number | undefined = start;
  for (const amount of amounts) if (at !== undefined) at = runEnd(parts, at, amount);
  return at;
}

/** 음수가 있으면 합이 줄어들 수도 있어 넘어도 멈출 수 없다. 그런 표에서 한 번에 볼 줄 수 */
const SIGNED_LIMIT = 300;

/** start부터 이어진 금액의 합이 target이 되는 자리 */
function runEnd(parts: bigint[], start: number, target: bigint): number | undefined {
  let sum = 0n;
  let isSigned = false;
  for (let i = start; i < parts.length; i++) {
    sum += parts[i]!;
    isSigned ||= parts[i]! < 0n;
    if (sum === target) return i + 1;
    if (sum > target && (!isSigned || i - start > SIGNED_LIMIT)) return undefined;
  }
  return undefined;
}

/** 다른 표나 같은 표의 떨어진 자리에 세부 내역이 적혀 있는 것으로 보이는 줄 */
export interface SplitRows {
  table: number;
  rows: number[];
  /** rows와 같은 순서로, 그 줄을 나눠 적은 줄들 */
  parts: { table: number; row: number }[][];
  /** 세부 내역이 적힌 표. 같은 표 안이면 table과 같다. */
  others: number[];
  column: number;
  /** 두 줄 이상이고 총괄표의 절반을 차지해 우연으로 보기 어려운지. 표가 많은 문서에서는 두어 줄쯤 우연히 맞는다. */
  isLikely: boolean;
}

/**
 * 총괄표와 세부표의 합이 서로 달라도, 총괄 줄들은 세부 줄들로 차례대로 나뉜다. 다음 세 모양을 본다.
 * 하나씩은 우연히도 맞으므로 표의 시작이나 끝까지 맞아떨어질 때만 고른다.
 * 1. 총괄표의 일부 줄이 다른 표들로 남김없이 나뉜다. 세부 내역이 없는 항목이 총괄표에 더 있는 문서다.
 * 2. 총괄표의 모든 줄이 다른 표의 일부로 나뉜다. 총괄표에 없는 항목이 세부표에 더 있는 문서다.
 * 3. 한 표의 앞쪽 줄들이 뒤쪽 줄들로, 또는 뒤쪽이 앞쪽으로 나뉜다. 한 표에 총괄과 세부를 이어 적은 것이다.
 */
export function findSplitRows(tables: TableAmounts[], isStated: (no: number) => boolean): SplitRows[] {
  const width = tables[0]?.rows[0]?.length ?? 0;
  const found: SplitRows[] = [];
  for (let column = 0; column < width; column++) {
    const lists = tables.map(({ no, rows }) => {
      const lines = rows.flatMap((row, i) => (row[column] ? [i] : []));
      return { no, lines, amounts: lines.map((i) => rows[i]![column]!) };
    });
    for (const list of lists) {
      if (found.some((f) => f.table === list.no)) continue;
      const others = lists.filter((l) => l !== list && l.amounts.length > 0);
      const match = intoTables(list, others) ?? intoPart(list, others) ?? (isStated(list.no) ? undefined : withinTable(list));
      if (!match) continue;
      const { heads, others: where, from } = match;
      const isWhole = where[0] === list.no || heads.length * 2 >= list.lines.length;
      // 찾을 때와 같이 앞에서부터 차례대로 나누면 줄마다 어느 줄들로 나뉘었는지 나온다.
      const pieces = lists.filter((l) => where.includes(l.no)).flatMap((l) => l.lines.map((row, i) => ({ table: l.no, row, amount: l.amounts[i]! }))).slice(from);
      const amounts = pieces.map((p) => p.amount);
      let at = 0;
      const parts = heads.map((i) => pieces.slice(at, (at = runEnd(amounts, at, list.amounts[i]!)!)).map(({ table, row }) => ({ table, row })));
      found.push({ table: list.no, rows: heads.map((i) => list.lines[i]!), parts, others: where, column, isLikely: heads.length > 1 && isWhole });
    }
  }
  return found;
}

type List = { no: number; amounts: bigint[] };
/** from: 나눠 적은 줄이 others의 몇 번째 줄부터 시작하는지 */
type Match = { heads: number[]; others: number[]; from: number };

function intoTables({ amounts }: List, others: List[]): Match | undefined {
  const parts = others.flatMap((l) => l.amounts);
  // 표가 시작하는 자리마다 몇 번째 표인지. 마지막 표가 끝나는 자리도 넣는다.
  const edges = new Map<number, number>();
  let edge = 0;
  others.forEach((l, n) => {
    edges.set(edge, n);
    edge += l.amounts.length;
  });
  edges.set(edge, others.length);

  let best: Match | undefined;
  for (const [start, first] of edges) {
    const reached = new Map<number, number[]>([[start, []]]);
    amounts.forEach((amount, i) => {
      for (const [at, heads] of [...reached]) {
        const end = runEnd(parts, at, amount);
        if (end !== undefined && !reached.has(end)) reached.set(end, [...heads, i]);
      }
    });
    for (const [end, heads] of reached) {
      const last = edges.get(end);
      // 줄마다 하나씩 짝지어지면 나눈 것이 아니다. 금액이 같은 두 줄은 흔하다.
      if (last !== undefined && end - start > heads.length && heads.length > (best?.heads.length ?? 0)) best = { heads, others: others.slice(first, last).map((l) => l.no), from: 0 };
    }
  }
  return best;
}

function intoPart({ amounts }: List, others: List[]): Match | undefined {
  if (amounts.length < 2) return undefined;
  for (const { no, amounts: parts } of others)
    for (let start = 0; start + amounts.length < parts.length; start++) {
      const end = splitFrom(amounts, parts, start);
      if (end !== undefined && end - start > amounts.length) return { heads: amounts.map((_, i) => i), others: [no], from: start };
    }
  return undefined;
}

function withinTable({ no, amounts }: List): Match | undefined {
  const all = amounts.map((_, i) => i);
  const total = amounts.reduce((s, v) => s + v, 0n);
  let sum = 0n;
  for (let cut = 1; cut < amounts.length; cut++) {
    sum += amounts[cut - 1]!;
    if (sum * 2n !== total) continue;
    const [front, back] = [amounts.slice(0, cut), amounts.slice(cut)];
    if (isSplitInto(front, back)) return { heads: all.slice(0, cut), others: [no], from: cut };
    if (isSplitInto(back, front)) return { heads: all.slice(cut), others: [no], from: 0 };
  }
  return undefined;
}
