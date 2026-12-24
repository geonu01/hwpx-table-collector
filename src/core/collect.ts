// 문서마다 읽은 표를 같은 열끼리 한 표로 모으고, 사람이 봐야 할 곳을 찾는다.
// 값을 고치거나 빈 칸을 채우지 않는다. 바꿔 읽은 것은 모두 notes에, 확신할 수 없는 것은 issues에 남긴다.
import type { Cell, SourceTable } from "./hwpx.ts";
import { findUnit, findUnknownUnit, formatNumber, formatWon, isDash, parseCount, parseWon, removeUnit, type Unit } from "./values.ts";

export interface SourceDocument {
  name: string;
  tables: SourceTable[];
  failure: { message: string; advice: string } | null;
}

export type ColumnKind = "text" | "money" | "count";

export interface Column {
  /** 띄어쓰기를 뺀 이름. 문서끼리 열을 맞출 때 쓴다. */
  key: string;
  /** 화면과 엑셀에 보여 줄 이름 */
  label: string;
  kind: ColumnKind;
  /** 세로로 더해도 뜻이 있는 열인지. 단가는 더하지 않는다. */
  summed: boolean;
  /** 기준 표에 있는 열인지. 없는 문서가 있으면 알려야 할 열이다. */
  expected: boolean;
}

/** 자동으로 고른 기준을 사용자가 바꾼 것 */
export interface Choices {
  /** `문서번호:표번호` → 모을지 여부 */
  tables?: Record<string, boolean>;
  kinds?: Record<string, ColumnKind>;
  /** 겹침을 볼 열. null이면 줄 전체가 같은지 본다. */
  duplicateKey?: string | null;
}

export interface Value {
  /** 문서에 적힌 글자 그대로 */
  text: string;
  /** 금액·수량 열에서 읽은 숫자. 읽지 못했으면 null */
  number: number | null;
  /** 위 줄과 합쳐진 칸이라 숫자를 한 번만 적은 자리 */
  covered: boolean;
  /** 원본 표에서 이 값이 들어 있는 칸 */
  cell: Cell;
}

export interface Row {
  document: number;
  table: number;
  /** 원본 표의 행 번호. 0부터 센다. */
  y: number;
  /** 머리글 아래 몇 번째 줄인지. 1부터 센다. */
  line: number;
  /** columns와 같은 순서. 문서에 없는 열은 null */
  values: (Value | null)[];
}

export type IssueKind = "failed" | "shape" | "columns" | "unit" | "empty" | "number" | "merged" | "duplicate" | "total" | "content";

export interface Place {
  document: number;
  table: number | null;
  y: number | null;
  /** 원본 표의 열 번호. 줄 전체를 가리키면 null */
  x: number | null;
  /** 모은 표의 줄·열 번호. 모은 표에 없는 곳이면 null */
  row: number | null;
  column: number | null;
}

export interface Issue {
  id: number;
  kind: IssueKind;
  title: string;
  detail: string;
  places: Place[];
}

export interface TableReport {
  no: number;
  included: boolean;
  /** 자동으로 고른 결과. 사용자가 바꿨는지 보여 주는 데 쓴다. */
  suggested: boolean;
  columns: string[];
  rows: number;
  /** 원본 표를 그릴 때 머리글로 볼 줄 수 */
  headerRows: number;
}

export interface DocumentReport {
  name: string;
  /** 여러 파일 이름에서 겹치는 앞뒤를 뺀 짧은 이름 */
  label: string;
  status: "ok" | "check" | "skipped" | "failed";
  rows: number;
  tables: TableReport[];
  /** 묻지 않고 맞춘 것 */
  notes: string[];
}

export interface Total {
  column: number;
  value: bigint;
  /** 숫자로 읽지 못해 합계에서 뺀 칸 수 */
  unread: number;
}

export interface Collection {
  documents: DocumentReport[];
  columns: Column[];
  rows: Row[];
  issues: Issue[];
  totals: Total[];
  duplicateKey: string | null;
}

// ── 이름으로 짐작하는 규칙 ─────────────────────────────────────────────────

const MONEY_NAME = /(금액|비용|사업비|예산|단가|가격|대금|액)$/;
const UNIT_PRICE_NAME = /(단가|가격)$/;
const COUNT_NAME = /(수량|인원|개수|건수|매수|부수)$/;
const KEY_NAME = /(신청|접수|관리|주문|요청|등록|문서|계약|발주|구매|신고|청구)번호$/;
const LINE_NUMBER_NAME = /^(연번|순번|번호|no\.?)$/i;
const OPTIONAL_NAME = /(비고|참고|메모|기타|특이사항)$/;
const TOTAL_LABEL = /^(합계|총합계|총계|계|소계|누계)$/;

const compact = (text: string) => text.replace(/\s+/g, "");

/** '금  액'처럼 한 글자씩 벌려 쓴 이름은 붙이고, 나머지 띄어쓰기는 한 칸으로 줄인다. */
function tidy(text: string): string {
  const words = text.trim().split(/\s+/);
  return words.every((w) => [...w].length === 1) ? words.join("") : words.join(" ");
}

function guessKind(key: string): ColumnKind {
  const parts = key.split("·");
  if (parts.some((p) => MONEY_NAME.test(p))) return "money";
  if (parts.some((p) => COUNT_NAME.test(p))) return "count";
  return "text";
}

// ── 표 하나 풀기 ──────────────────────────────────────────────────────────

interface Heading {
  key: string;
  label: string;
  unit: Unit | null;
  /** 머리글에 적힌 그대로. 비어 있으면 이름이 없는 열이다. */
  raw: string;
}

interface Layout {
  document: number;
  table: SourceTable;
  /** grid[y][x]: 그 자리를 덮는 칸 */
  grid: (Cell | undefined)[][];
  headings: Heading[];
  /** 자료가 시작되는 행 */
  bodyStart: number;
}

function layOut(document: number, table: SourceTable): Layout {
  const grid = Array.from({ length: table.height }, () => new Array<Cell | undefined>(table.width));
  for (const cell of table.cells)
    for (let y = cell.y; y < cell.y + cell.h; y++) for (let x = cell.x; x < cell.x + cell.w; x++) grid[y]![x] = cell;

  // 표 맨 위의 한 줄짜리 제목('비품 신청 내역')은 머리글이 아니다.
  const first = grid[0]?.[0];
  const top = first && table.width > 1 && table.height > 2 && first.w === table.width && first.h === 1 ? 1 : 0;

  let bodyStart = top + 1;
  for (const cell of grid[top] ?? []) if (cell) bodyStart = Math.max(bodyStart, cell.y + cell.h);
  while (bodyStart < table.height && grid[bodyStart]!.some((c) => c?.heading) && grid[bodyStart - 1]!.some((c) => c?.heading)) bodyStart++;

  const used = new Map<string, number>();
  const headings = Array.from({ length: table.width }, (_, x): Heading => {
    const cells = new Set<Cell>();
    for (let y = top; y < bodyStart; y++) {
      const cell = grid[y]?.[x];
      if (cell) cells.add(cell);
    }
    const texts = [...cells].map((c) => c.text).filter(Boolean);
    const label = texts.map((t) => tidy(removeUnit(t))).join("·") || `${x + 1}열`;
    const key = compact(label);
    const count = (used.get(key) ?? 0) + 1;
    used.set(key, count);
    const suffix = count > 1 ? `(${count})` : "";
    return {
      key: key + suffix,
      label: label + suffix,
      unit: texts.map(findUnit).find((u) => u !== null) ?? null,
      raw: texts.join(" "),
    };
  });
  return { document, table, grid, headings, bodyStart };
}

/** 한 문서가 기준 표를 고르는 데 보탤 수 있는 최대 몫(글자가 든 칸 수) */
const VOTE_LIMIT = 20;

/**
 * 가장 여러 문서에 걸쳐 자료가 많이 든 모양을 기준 표로 삼는다.
 * 문서 수만 보면 모든 문서에 있는 결재란이 뽑히고, 칸 수만 보면 한 문서에만 있는 큰 표가 뽑힌다.
 * 그래서 문서마다 몫을 정해 두고 더한다. 몫이 같으면 똑같은 열을 쓰는 문서가 많은 쪽을 고른다.
 */
function chooseBase(layouts: Layout[]): Layout | null {
  const filled = new Map(layouts.map((l) => [l, l.table.cells.filter((c) => c.y >= l.bodyStart && c.text).length]));
  const signature = (l: Layout) => l.headings.map((h) => h.key).sort().join("|");
  const same = new Map<string, Layout[]>();
  for (const l of layouts) same.set(signature(l), [...(same.get(signature(l)) ?? []), l]);

  let best: { layout: Layout; score: number; same: number } | null = null;
  for (const group of same.values()) {
    const layout = group[0]!;
    const votes = new Map<number, number>();
    for (const l of layouts) if (looksLike(l, layout)) votes.set(l.document, (votes.get(l.document) ?? 0) + filled.get(l)!);
    const score = [...votes.values()].reduce((sum, v) => sum + Math.min(v, VOTE_LIMIT), 0);
    const count = new Set(group.map((l) => l.document)).size;
    if (score > 0 && (!best || score > best.score || (score === best.score && count > best.same))) best = { layout, score, same: count };
  }
  return best?.layout ?? null;
}

function looksLike(layout: Layout, base: Layout): boolean {
  if (layout.table.height <= layout.bodyStart) return false;
  if (layout === base) return true;
  // 이름이 없는 열은 자리만 같을 뿐 같은 열이라는 근거가 없다.
  const keys = new Set(layout.headings.filter((h) => h.raw).map((h) => h.key));
  const shared = base.headings.filter((h) => h.raw && keys.has(h.key)).length;
  return shared >= Math.max(1, Math.ceil(base.headings.length / 2));
}

// ── 모으기 ────────────────────────────────────────────────────────────────

export const tableId = (document: number, table: number) => `${document}:${table}`;

export function collect(sources: SourceDocument[], choices: Choices = {}): Collection {
  const labels = shortNames(sources.map((s) => s.name));
  const layouts = sources.flatMap((source, d) => source.tables.map((t) => layOut(d, t)));
  const base = chooseBase(layouts);
  const suggested = (l: Layout) => base !== null && looksLike(l, base);
  const included = (l: Layout) => choices.tables?.[tableId(l.document, l.table.no)] ?? suggested(l);
  const chosen = layouts.filter(included);

  const columns = unionColumns(base, chosen, choices);
  const columnIndex = new Map(columns.map((c, i) => [c.key, i]));

  const documents: DocumentReport[] = sources.map((source, d) => ({
    name: source.name,
    label: labels[d]!,
    status: source.failure ? "failed" : "ok",
    rows: 0,
    tables: layouts
      .filter((l) => l.document === d)
      .map((l) => ({
        no: l.table.no,
        included: included(l),
        suggested: suggested(l),
        columns: l.headings.map((h) => h.label),
        rows: 0,
        headerRows: l.bodyStart,
      })),
    notes: [],
  }));

  const rows: Row[] = [];
  const issues: Issue[] = [];
  const report = (kind: IssueKind, title: string, detail: string, places: Place[]) =>
    issues.push({ id: issues.length, kind, title, detail, places });

  sources.forEach((source, d) => {
    const nowhere: Place = { document: d, table: null, y: null, x: null, row: null, column: null };
    if (source.failure) {
      report("failed", source.failure.message.replace(/\.$/, ""), source.failure.advice, [nowhere]);
      return;
    }
    const mine = chosen.filter((l) => l.document === d);
    const removed = mine.length === 0 && layouts.some((l) => l.document === d && suggested(l));
    if (removed) {
      documents[d]!.status = "skipped";
      documents[d]!.notes.push("고르지 않아 모으지 않았습니다");
    } else if (mine.length === 0) {
      documents[d]!.status = "skipped";
      const empty = layouts.every((l) => l.document !== d || l.table.height <= l.bodyStart);
      report(
        "shape",
        empty ? "표에 자료가 적힌 줄이 없습니다" : "표 모양이 달라 모으지 않았습니다",
        empty
          ? "머리글 아래가 비어 있거나 한 줄짜리 표만 있습니다. 원본을 확인하세요."
          : "다른 문서의 표와 겹치는 열이 절반이 안 됩니다. 그래도 모으려면 문서 목록에서 표를 골라 주세요.",
        [{ ...nowhere, table: source.tables[0]!.no }],
      );
    }
    for (const layout of mine) readRows(layout, documents[d]!);
    const left = documents[d]!.tables.filter((t) => !t.included).length;
    if (left > 0 && mine.length > 0) documents[d]!.notes.push(`모양이 다른 표 ${left}개는 모으지 않았습니다`);
  });

  findDuplicates();

  for (const issue of issues)
    for (const place of issue.places) {
      const doc = documents[place.document]!;
      if (doc.status === "ok") doc.status = "check";
    }

  const totals = columns.flatMap((column, i): Total[] => {
    if (!column.summed) return [];
    let value = 0n;
    let unread = 0;
    for (const row of rows) {
      const v = row.values[i];
      if (v?.number != null) value += BigInt(v.number);
      else if (v && v.text && !v.covered && !isDash(v.text)) unread += 1;
    }
    return [{ column: i, value, unread }];
  });

  return { documents, columns, rows, issues, totals, duplicateKey: duplicateKey() };

  // ── 표 하나의 줄 읽기 ──

  function readRows(layout: Layout, doc: DocumentReport): void {
    const { table, grid, headings, bodyStart, document } = layout;
    const place = (y: number | null, x: number | null, row: number | null = null): Place => ({
      document,
      table: table.no,
      y,
      x,
      row,
      column: x === null ? null : (columnIndex.get(headings[x]!.key) ?? null),
    });

    const mine = headings.map((h) => columns[columnIndex.get(h.key)!]!);
    // '구분 (단위: 천원)'처럼 글자 열의 머리글에 적힌 단위는 표 전체에 대한 말이다.
    const tableNotes = [table.lead, ...headings.filter((_, x) => mine[x]!.kind === "text").map((h) => h.raw)];
    const leadUnit = tableNotes.map(findUnit).find((u) => u !== null) ?? null;
    const units = headings.map((h, x) => (mine[x]!.kind === "money" ? h.unit : null) ?? leadUnit ?? "원");
    const unknownUnit = [...tableNotes, ...headings.map((h) => h.raw)].map(findUnknownUnit).find((u) => u !== null);
    if (unknownUnit && !leadUnit && mine.some((c) => c.kind === "money"))
      report("unit", "표에 적힌 단위를 적용하지 못했습니다", `'${unknownUnit}'이라고 적혀 있습니다. 숫자에 곱하지 않았으니 금액을 확인하세요.`, [place(null, null)]);
    noteHeadings(layout, doc);

    const missing = columns.filter((c) => c.expected && !headings.some((h) => h.key === c.key));
    if (missing.length > 0)
      report(
        "columns",
        `${quote(missing.map((c) => c.label))} 열이 없습니다`,
        `다른 문서에는 있는 열입니다. 이 문서의 줄은 그 열을 비워 두었습니다.`,
        [place(null, null)],
      );
    if (table.misaligned)
      report("content", "표의 칸 위치 정보가 어긋나 있습니다", "보이는 순서대로 읽었습니다. 원본과 줄·열이 맞는지 확인하세요.", [place(null, null)]);

    const reading = headings.map(() => ({ sum: 0n, unread: 0 }));
    /** 합계 줄마다, 그 줄까지의 합과 바로 앞 합계 줄 다음부터의 합 */
    const stated: { y: number; before: bigint[]; since: bigint[] }[] = [];
    let lastTotal = headings.map(() => 0n);
    let subtotals = 0;
    const converted = new Set<Unit>();
    const spread = new Set<string>();
    let bareNumbers = 0;
    let blanks = 0;
    let asides = 0;

    for (let y = bodyStart; y < table.height; y++) {
      const cells = grid[y]!;
      const filled = cells.map((cell, x) => ({ cell, x })).filter(({ cell }) => cell?.text);
      if (filled.every(({ x }) => LINE_NUMBER_NAME.test(headings[x]!.key))) {
        blanks += 1;
        continue;
      }
      const first = filled[0]!.cell!;
      // 표를 가로지르는 안내 글, 쪽이 바뀌며 되풀이된 머리글
      const isAside = first.w === table.width && table.width > 2;
      const isHeading = filled.length > 1 && filled.every(({ cell, x }) => compact(removeUnit(cell!.text)) === headings[x]!.key);
      if (isAside || isHeading) {
        asides += 1;
        continue;
      }
      // 합계 줄까지 모으면 금액이 두 번 더해진다. 첫 칸이 '합계'인 줄은 줄의 합과 대조하고, 그 밖의 소계는 빼기만 한다.
      const label = filled.find(({ cell, x }) => mine[x]!.kind === "text" && TOTAL_LABEL.test(compact(cell!.text)))?.cell;
      if (label) {
        const sums = reading.map((r) => r.sum);
        if (label === first && compact(label.text) !== "소계") stated.push({ y, before: sums, since: sums.map((sum, x) => sum - lastTotal[x]!) });
        else subtotals += 1;
        lastTotal = sums;
        continue;
      }

      const row: Row = { document, table: table.no, y, line: y - bodyStart + 1, values: columns.map(() => null) };
      const rowIndex = rows.length;
      rows.push(row);
      doc.rows += 1;
      doc.tables.find((t) => t.no === table.no)!.rows += 1;

      cells.forEach((cell, x) => {
        if (!cell) return;
        const column = mine[x]!;
        const value: Value = { text: cell.text, number: null, covered: false, cell };
        row.values[columnIndex.get(column.key)!] = value;
        const here = place(y, x, rowIndex);
        const isStart = cell.y === y && cell.x === x;

        if (isStart && cell.hasObject)
          report("content", `${quote([column.label])} 칸에 그림이나 도형이 있습니다`, "그림 속 글자는 읽지 않습니다. 원본에서 내용을 확인하세요.", [here]);
        if (isStart && cell.tracked)
          report("content", `${quote([column.label])} 칸에 변경 추적이 남아 있습니다`, "지운 글자는 빼고, 새로 쓴 글자는 넣어 읽었습니다.", [here]);

        if (!cell.text) {
          if (isStart && !cell.hasObject && !OPTIONAL_NAME.test(column.key))
            report("empty", `${topic(column.label)} 비어 있습니다`, "채우지 않고 비워 두었습니다. 원본을 쓴 사람에게 확인하세요.", [here]);
          return;
        }
        if (column.kind === "text") {
          if (cell.h > 1 && cell.y === y && cell.x === x) spread.add(column.label);
          return;
        }
        if (isDash(cell.text)) return;

        // 합친 칸은 여러 줄에 걸쳐 보이지만 숫자는 한 번만 적어야 합계가 맞는다.
        if (cell.w > 1) {
          value.covered = !isStart;
          if (isStart) {
            reading[x]!.unread += 1;
            report("number", "여러 열에 걸쳐 합친 칸입니다", `적힌 글자는 '${clip(cell.text)}'입니다. 어느 열의 값인지 알 수 없어 합계에서 뺐습니다.`, [here]);
          }
          return;
        }
        if (cell.y !== y) {
          value.covered = true;
          return;
        }

        value.number = column.kind === "money" ? parseWon(cell.text, units[x]) : parseCount(cell.text);
        if (value.number === null) {
          reading[x]!.unread += 1;
          report(
            "number",
            `${object(column.label)} 숫자로 읽지 못했습니다`,
            `적힌 글자는 '${clip(cell.text)}'입니다. ${column.summed ? "그대로 옮기고 합계에서는 뺐습니다" : "숫자로 바꾸지 않고 그대로 옮겼습니다"}.`,
            [here],
          );
          return;
        }
        reading[x]!.sum += BigInt(value.number);
        if (column.kind === "money") {
          const own = /(천|만|백만|억)\s*원?/.exec(cell.text)?.[1];
          if (own) converted.add(`${own}원` as Unit);
          else if (!/원/.test(cell.text) && units[x] !== "원") bareNumbers += 1;
        }
        if (cell.h > 1)
          report(
            "merged",
            `${topic(column.label)} ${cell.h}줄에 걸쳐 합쳐져 있습니다`,
            `'${cell.text}'은 첫 줄에 한 번만 적었습니다. 줄마다 나눠야 하면 엑셀에서 고쳐 주세요.`,
            [here],
          );
      });
    }

    checkStatedTotals();

    if (bareNumbers > 0) {
      const own = headings.map((h, x) => (mine[x]!.kind === "money" ? h.unit : null)).find((u) => u !== null);
      if (own) doc.notes.push(`머리글의 '${own}' 단위를 곱해 원으로 바꿨습니다`);
      else
        report(
          "unit",
          `'단위: ${leadUnit}'에 맞춰 금액을 바꿨습니다`,
          "표 위나 머리글에 적힌 단위를 숫자에 곱했습니다. 이 표에 적용되는 단위가 맞는지 확인하세요.",
          [place(null, null)],
        );
    }
    if (converted.size > 0) doc.notes.push(`${[...converted].map((u) => `'${u}'`).join(", ")} 표기를 원으로 바꿨습니다`);
    if (spread.size > 0) doc.notes.push(`세로로 합친 ${quote([...spread])} 칸을 줄마다 채웠습니다`);
    if (blanks > 0) doc.notes.push(`빈 줄 ${blanks}개는 뺐습니다`);
    if (subtotals > 0) doc.notes.push(`소계 ${subtotals}줄은 뺐습니다`);
    if (asides > 0) doc.notes.push(`표 안의 안내 글이나 되풀이된 머리글 ${asides}줄은 뺐습니다`);

    function checkStatedTotals(): void {
      let compared = 0;
      let wrong = 0;
      for (const { y, before, since } of stated)
        headings.forEach((_, x) => {
          const cell = grid[y]![x];
          const column = mine[x]!;
          if (!cell?.text || cell.x !== x || cell.w > 1 || column.kind === "text" || UNIT_PRICE_NAME.test(column.key)) return;
          const written = column.kind === "money" ? parseWon(cell.text, units[x]) : parseCount(cell.text);
          // 읽지 못한 칸이 있으면 맞는지 틀리는지 말할 수 없다. 그 칸은 따로 알린다.
          if (written === null || reading[x]!.unread > 0) return;
          compared += 1;
          // 합계는 표 끝에도, 맨 위에도, 묶음마다도 적힌다. 어느 쪽으로든 맞으면 맞는 합계로 본다.
          const sum = reading[x]!.sum;
          if ([sum, before[x], since[x]].includes(BigInt(written))) return;
          wrong += 1;
          const show = column.kind === "money" ? formatWon : formatNumber;
          report(
            "total",
            "문서에 적힌 합계가 맞지 않습니다",
            `${column.label} 합계가 문서에는 ${show(written)}, 줄을 모두 더하면 ${show(sum)}입니다.`,
            [place(y, x)],
          );
        });
      if (stated.length === 0 || wrong > 0) return;
      doc.notes.push(compared > 0 ? "합계 줄은 빼고, 적힌 합계가 맞는지 확인했습니다" : "합계 줄은 뺐습니다. 대조할 값이 없거나 읽지 못한 값이 있어 합계는 확인하지 못했습니다");
    }
  }

  function noteHeadings(layout: Layout, doc: DocumentReport): void {
    if (!base || layout === base) return;
    const known = layout.headings.map((h) => base.headings.findIndex((b) => b.key === h.key)).filter((i) => i >= 0);
    if (known.some((v, i) => i > 0 && v < known[i - 1]!)) doc.notes.push("열 순서를 다른 문서에 맞췄습니다");
    const spaced = layout.headings
      .map((h) => removeUnit(h.raw).trim())
      .filter((written, i) => written && !written.includes("\n") && written !== columns[columnIndex.get(layout.headings[i]!.key)!]!.label);
    if (spaced.length > 0) doc.notes.push(`${quote([spaced.at(-1)!])}처럼 띄어 쓴 머리글 ${spaced.length}개를 같은 열로 모았습니다`);
    const extra = layout.headings.filter((h) => !base.headings.some((b) => b.key === h.key)).map((h) => h.label);
    if (extra.length > 0) doc.notes.push(`${quote(extra)} 열을 표 끝에 더했습니다`);
  }

  // ── 겹치는 줄 ──

  function duplicateKey(): string | null {
    if (choices.duplicateKey !== undefined) return choices.duplicateKey;
    return columns.find((c) => KEY_NAME.test(c.key))?.key ?? null;
  }

  /**
   * 같은 번호가 여러 문서에 있거나, 내용까지 똑같은 줄이 있으면 겹친 것으로 본다.
   * 한 문서에서 번호 하나에 품목 여러 줄이 달린 것은 흔한 양식이라 알리지 않는다.
   */
  function findDuplicates(): void {
    const key = duplicateKey();
    const at = key === null ? -1 : (columnIndex.get(key) ?? -1);
    const keyOf = (r: number) => (at < 0 ? "" : compact(rows[r]!.values[at]?.text ?? ""));
    const contentOf = (r: number) =>
      rows[r]!.values.map((v, i) => (v?.text && !LINE_NUMBER_NAME.test(columns[i]!.key) ? compact(v.text) : "")).join("\u0000");
    const group = (list: number[], by: (r: number) => string) => {
      const groups = new Map<string, number[]>();
      for (const r of list) {
        const name = by(r);
        const found = groups.get(name);
        if (found) found.push(r);
        else groups.set(name, [r]);
      }
      return [...groups.values()].filter((g) => g.length > 1);
    };
    const all = rows.map((_, r) => r);
    const documentsIn = (list: number[]) => new Set(list.map((r) => rows[r]!.document)).size;

    for (const hits of group(all.filter(keyOf), keyOf)) {
      if (documentsIn(hits) === 1) {
        for (const same of group(hits, contentOf)) reportDuplicate(same, true);
        continue;
      }
      const seen = new Set<number>();
      reportDuplicate(
        hits.filter((r) => !seen.has(rows[r]!.document) && seen.add(rows[r]!.document)),
        true,
      );
    }
    // 번호가 없는 줄은 세 칸 이상이 모두 같을 때만 본다. 두어 칸이 같은 일은 우연히도 생긴다.
    const unnumbered = all.filter((r) => !keyOf(r) && rows[r]!.values.filter((v) => v?.text).length >= 3);
    for (const hits of group(unnumbered, contentOf)) reportDuplicate(hits, false);

    function reportDuplicate(hits: number[], byKey: boolean): void {
      const number = byKey ? `${columns[at]!.label} ${topic(rows[hits[0]!]!.values[at]!.text)}` : "";
      const differing = columns.filter((_, i) => new Set(hits.map((r) => compact(rows[r]!.values[i]?.text ?? ""))).size > 1);
      const across = documentsIn(hits);
      report(
        "duplicate",
        !byKey ? `똑같은 줄이 ${hits.length}번 나옵니다` : across > 1 ? `${number} ${across}개 문서에 있습니다` : `${number} ${hits.length}번 나옵니다`,
        differing.length === 0
          ? "내용까지 같은 줄입니다. 두 번 낸 것이면 엑셀에서 한 줄을 지워 주세요. 지금은 합계에 모두 들어 있습니다."
          : `${quote(differing.map((c) => c.label))} 내용이 서로 다릅니다. 두 번 낸 것인지 확인하세요. 지금은 합계에 모두 들어 있습니다.`,
        hits.map((r) => {
          const row = rows[r]!;
          return { document: row.document, table: row.table, y: row.y, x: byKey ? row.values[at]!.cell.x : null, row: r, column: byKey ? at : null };
        }),
      );
    }
  }

  function unionColumns(from: Layout | null, layouts: Layout[], { kinds }: Choices): Column[] {
    const result = new Map<string, Column>();
    for (const layout of from && layouts.length > 0 ? [from, ...layouts] : layouts)
      for (const { key, label } of layout.headings) {
        if (result.has(key)) continue;
        // 기준 표를 사용자가 뺐으면 다른 표에도 있는 열만 남긴다.
        if (layout === from && !layouts.some((l) => l.headings.some((h) => h.key === key))) continue;
        const kind = kinds?.[key] ?? guessKind(key);
        result.set(key, { key, label, kind, summed: kind === "money" && !UNIT_PRICE_NAME.test(key), expected: layout === from });
      }
    return [...result.values()];
  }
}

// ── 글 다듬기 ─────────────────────────────────────────────────────────────

/** 설명에 넣을 만큼만 남긴다. 전체 글자는 표와 원본에 있다. */
const clip = (text: string) => (text.length > 60 ? `${text.slice(0, 60)}…` : text);

const quote = (names: string[]) => names.map((n) => `'${n}'`).join(", ");

/** 받침이 있는지. 숫자는 읽는 소리로 본다(영·일·삼·육·칠·팔). */
function hasFinal(word: string): boolean {
  const last = word.at(-1) ?? "";
  if (/\d/.test(last)) return "013678".includes(last);
  const code = last.charCodeAt(0) - 0xac00;
  return code >= 0 && code <= 11171 && code % 28 > 0;
}
const topic = (word: string) => `${word}${hasFinal(word) ? "이" : "가"}`;
const objectParticle = (word: string) => (hasFinal(word) ? "을" : "를");
const object = (word: string) => word + objectParticle(word);

/** '비품신청서_총무팀.hwpx' 여러 개에서 공통된 앞뒤를 떼어 '총무팀'만 남긴다. */
export function shortNames(names: string[]): string[] {
  const stems = names.map((n) => n.replace(/\.hwpx?$/i, ""));
  if (stems.length < 2) return stems;
  const tokens = stems.map((s) => s.split(/([_\-\s.]+)/));
  const shared = (pick: (t: string[], i: number) => string | undefined) => {
    let i = 0;
    while (tokens.every((t) => t.length > i && pick(t, i) === pick(tokens[0]!, i))) i++;
    return i;
  };
  const head = shared((t, i) => t[i]);
  const tail = shared((t, i) => t[t.length - 1 - i]);
  const cut = tokens.map((t) => t.slice(head, t.length - tail).join(""));
  return cut.every((c) => c.trim()) && new Set(cut).size === cut.length ? cut : stems;
}
