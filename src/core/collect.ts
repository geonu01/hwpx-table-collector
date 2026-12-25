// 문서마다 읽은 표를 같은 열끼리 한 표로 모으고, 사람이 봐야 할 곳을 찾는다.
// 값을 고치거나 빈 칸을 채우지 않는다. 바꿔 읽은 것은 모두 notes에, 확신할 수 없는 것은 issues에 남긴다.
import { findRepeatedTables, findRepeats, findSplitRows, type RepeatedTable, type TableAmounts } from "./double-count.ts";
import type { Cell, SourceTable } from "./hwpx.ts";
import { isHint, judgeRows, totalLabel, type Label, type Reason, type Role, type RowFacts } from "./total-rows.ts";
import { findUnit, findUnitInNote, findUnknownUnit, formatNumber, formatWon, isDash, parseCount, parseWon, removeUnit, type Unit } from "./values.ts";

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
  /** 합계인지 애매한 줄을 사용자가 정한 것. 키는 rowId() */
  rows?: Record<string, Role>;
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

export type IssueKind = "failed" | "shape" | "columns" | "unit" | "empty" | "number" | "merged" | "duplicate" | "total" | "total-row" | "uncovered" | "content" | "repeat" | "twins" | "repeated-table";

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
  /** 넣을지 뺄지 사용자가 바꿀 수 있는 줄과 지금 처리. 표를 통째로 물을 때는 줄 대신 그 문서의 표 번호를 적는다. */
  decision?: { rows: string[]; tables?: number[]; role: Role };
  /** 사용자가 정해서 더 확인할 것이 없는지 */
  settled?: boolean;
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
  /**
   * 같은 돈을 두 번 더했을 수 있지만 우연일 수도 있는 곳. 확인할 곳으로 세지 않고 총액 옆에서 알린다.
   * 번호는 issues에 이어서 매긴다.
   */
  hints: Issue[];
  totals: Total[];
  duplicateKey: string | null;
}

// ── 이름으로 짐작하는 규칙 ─────────────────────────────────────────────────

const MONEY_NAME = /(금액|비용|사업비|예산|단가|가격|대금|액)$/;
/** 이름만으로는 금액인지 알 수 없어 적힌 숫자의 모양도 함께 보는 이름 */
const MAYBE_MONEY_NAME = /(금|비|료|세|가|요금|급여|수당|매출|매입|지출|수입)$/;
const SUM_NAME = /(합계|총계|소계|계)$/;
const UNIT_PRICE_NAME = /단가$/;
/** 단가일 수도, 그 자체가 금액일 수도 있는 이름 */
const PRICE_NAME = /가격$|^단위당?(금액|비용)$/;
const COUNT_NAME = /(수량|인원|개수|건수|매수|부수)$/;
const KEY_NAME = /(신청|접수|관리|주문|요청|등록|문서|계약|발주|구매|신고|청구)번호$/;
const LINE_NUMBER_NAME = /^(연번|순번|번호|no\.?)$/i;
const OPTIONAL_NAME = /(비고|참고|메모|기타|특이사항)$/;
/** 왼쪽에 적는 항목 이름. 이런 말 옆에 값이 놓인 표는 열 제목이 위에 있는 표가 아니다. */
const FORM_FIELD =
  /^(성명|이름|신청인|신청자|담당자|담당부서|책임자|작성자|대표자|연락처|전화|전화번호|휴대폰|휴대전화|이메일|주소|소속|부서|부서명|직위|직급|생년월일|일자|날짜|신청일|작성일|기간|일시|장소|목적|사유|용도|제목|상호|업체명|기관명|은행|계좌번호|사업자번호|사업자등록번호|업태|종목)$/;

const compact = (text: string) => text.replace(/\s+/g, "");

/** '금  액'처럼 한 글자씩 벌려 쓴 이름은 붙이고, 나머지 띄어쓰기는 한 칸으로 줄인다. */
function tidy(text: string): string {
  const words = text.trim().split(/\s+/);
  return words.every((w) => [...w].length === 1) ? words.join("") : words.join(" ");
}

/** '신청 금액(부가세 포함)', '금액(2)'에서 괄호 설명을 뗀 이름. 두 줄 머리글이면 줄마다 하나씩이다. */
const nameParts = (key: string) => key.replace(/[(（[][^)）\]]*[)）\]]/g, "").split("·");
const isNamed = (key: string, pattern: RegExp) => nameParts(key).some((part) => pattern.test(part));

/** 열 이름으로 금액·수량 열을 고른다. 이름이 애매하면 적힌 값이 금액 모양인지 본다. */
function guessKind(key: string, texts: string[]): ColumnKind {
  if (isNamed(key, MONEY_NAME)) return "money";
  if (isNamed(key, COUNT_NAME)) return "count";
  const written = texts.filter((t) => t && !isDash(t) && !totalLabel(t));
  const amounts = written.flatMap((t) => parseWon(t) ?? []);
  if (written.length < 2 || amounts.length < written.length * 0.8) return "text";
  const most = (test: (text: string) => boolean) => written.filter(test).length > written.length / 2;
  if (most((t) => /[원₩￦]|\d\s*[천만억]/.test(t))) return "money";
  if (!most((t) => /\d,\d{3}/.test(t))) return "text";
  // '합계' 열은 사람 수일 수도 있다. 만 단위를 넘는 값이 대부분일 때만 금액으로 본다.
  const isLarge = amounts.filter((n) => Math.abs(n) >= 10_000).length > amounts.length / 2;
  return isNamed(key, MAYBE_MONEY_NAME) || (isLarge && isNamed(key, SUM_NAME)) ? "money" : "text";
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
  /** '성명 | 홍길동'처럼 항목과 값이 좌우로 놓인 양식인지 */
  isForm: boolean;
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
    // 단위 안내를 떼고 남는 것이 없으면 적힌 그대로를 이름으로 쓴다. 열 이름을 잃는 것보다 낫다.
    const label = texts.map((t) => tidy(removeUnit(t))).filter(Boolean).join("·") || tidy(texts.join(" ")) || `${x + 1}열`;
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
  return { document, table, grid, headings, bodyStart, isForm: isForm(grid) };
}

function isForm(grid: Layout["grid"]): boolean {
  const isField = (cell: Cell | undefined) => FORM_FIELD.test(compact(cell?.text ?? "").replace(/[:：]$/, ""));
  const hasPair = (line: (Cell | undefined)[], y: number) =>
    line.some((cell, x) => cell?.y === y && isField(cell) && line[x + 1] && line[x + 1] !== cell && !isField(line[x + 1]));
  // 첫 줄이 모두 항목 이름이면 그것이 열 제목이다.
  if (grid[0]!.every(isField)) return false;
  const pairs = grid.filter(hasPair).length;
  return pairs >= 2 && pairs >= grid.length * 0.6;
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
    if (layout.isForm) continue;
    for (const l of layouts) if (looksLike(l, layout)) votes.set(l.document, (votes.get(l.document) ?? 0) + filled.get(l)!);
    const score = [...votes.values()].reduce((sum, v) => sum + Math.min(v, VOTE_LIMIT), 0);
    const count = new Set(group.map((l) => l.document)).size;
    if (score > 0 && (!best || score > best.score || (score === best.score && count > best.same))) best = { layout, score, same: count };
  }
  return best?.layout ?? null;
}

function looksLike(layout: Layout, base: Layout): boolean {
  if (layout.table.height <= layout.bodyStart || layout.isForm) return false;
  if (layout === base) return true;
  // 이름이 없는 열은 자리만 같을 뿐 같은 열이라는 근거가 없다.
  const keys = new Set(layout.headings.filter((h) => h.raw).map((h) => h.key));
  const shared = base.headings.filter((h) => h.raw && keys.has(h.key)).length;
  return shared >= Math.max(1, Math.ceil(base.headings.length / 2));
}

// ── 줄 하나에서 읽는 사실 ───────────────────────────────────────────────────

type Reading = { state: "number"; value: number } | { state: "blank" | "covered" | "wide" | "unread"; value: null };

const nothing = (state: "blank" | "covered" | "wide" | "unread"): Reading => ({ state, value: null });

function readNumber(cell: Cell | undefined, x: number, y: number, mine: Column[], unit: Unit): Reading {
  if (!cell?.text || isDash(cell.text)) return nothing("blank");
  const column = mine[x]!;
  // 금액 칸을 비고 같은 글자 칸과 합쳤으면 그 금액은 이 열의 값이다. 숫자 열끼리 합쳤으면 어느 열의 값인지 알 수 없다.
  const isWithText = cell.x === x && mine.slice(x + 1, x + cell.w).every((c) => c.kind === "text");
  // 합친 칸은 여러 자리에 걸쳐 보이지만 숫자는 한 번만 읽어야 합계가 맞는다.
  if (cell.w > 1 && !isWithText) return nothing(cell.x === x && cell.y === y ? "wide" : "covered");
  if (cell.y !== y) return nothing("covered");
  const value = column.kind === "money" ? parseWon(cell.text, unit) : parseCount(cell.text);
  return value === null ? nothing("unread") : { state: "number", value };
}

/** 본문 줄을 자료 후보, 빈 줄, 되풀이된 머리글, 표를 가로지르는 안내 글로 나눈다. */
function sortLines({ table, grid, headings, bodyStart }: Layout, mine: Column[]) {
  const lines = { data: [] as number[], blank: 0, repeated: 0, asides: [] as { y: number; text: string }[] };
  for (let y = bodyStart; y < table.height; y++) {
    const filled = grid[y]!.map((cell, x) => ({ cell, x })).filter(({ cell }) => cell?.text);
    if (filled.every(({ x }) => LINE_NUMBER_NAME.test(mine[x]!.key))) lines.blank += 1;
    else if (table.width > 2 && filled[0]!.cell!.w === table.width) lines.asides.push({ y, text: filled[0]!.cell!.text });
    // 쪽이 바뀌며 머리글이 되풀이되는 표가 있다.
    else if (filled.length > 1 && filled.every(({ cell, x }) => compact(removeUnit(cell!.text)) === headings[x]!.key)) lines.repeated += 1;
    else lines.data.push(y);
  }
  return lines;
}

const fold = (cell: Cell | undefined) => compact(cell?.text ?? "");

function factsOf({ grid, bodyStart }: Layout, mine: Column[], y: number, numberAt: (y: number, x: number) => Reading, usuallyFilled: (y: number, x: number) => boolean): RowFacts {
  const cells = grid[y]!;
  const columnsOf = (test: (c: Column) => boolean) => mine.flatMap((c, x) => (test(c) ? [x] : []));
  const money = columnsOf((c) => c.summed);
  const counts = columnsOf((c) => c.kind === "count");
  const [main, side] = money.length > 0 ? [money, counts] : [counts, []];
  const valueAt = (x: number) => {
    const { value } = numberAt(y, x);
    return value === null ? null : BigInt(value);
  };

  // 이 줄에서 시작한 글자 칸만 본다. 위에서 내려온 합친 칸은 묶음 이름이다.
  const own = cells.flatMap((cell, x) => (cell?.text && cell.y === y && cell.x === x && !isDash(cell.text) ? [{ cell, x }] : []));
  let label: Label | null = null;
  let labelAt = -1;
  for (const { cell, x } of own) {
    if (mine[x]!.kind !== "text" && numberAt(y, x).state === "number") continue;
    label = totalLabel(cell.text);
    if (label) {
      labelAt = x;
      break;
    }
  }
  // 글자 열에 적힌 금액이나 비율(42.7, 42.7%)은 줄의 이름이 아니다.
  const isFigure = (text: string) => parseWon(text) !== null || /^[-−△▲+]?[\d.,\s]+%?$/.test(text);
  const words = own.filter(({ cell, x }) => mine[x]!.kind === "text" && !isFigure(cell.text) && !LINE_NUMBER_NAME.test(mine[x]!.key) && !isNamed(mine[x]!.key, OPTIONAL_NAME));
  /** '총무팀 | 소계'의 총무팀처럼 이웃한 줄에도 적힌 묶음 이름 */
  const isGroupName = (x: number) => [y - 1, y + 1].some((n) => n >= bodyStart && fold(grid[n]?.[x]) === fold(cells[x]) && !totalLabel(grid[n]![x]!.text));

  const first = words[0];
  const price = columnsOf((c) => c.kind === "money" && !c.summed).map(valueAt).find((v) => v !== null);
  const count = counts.map(valueAt).find((v) => v !== null);

  return {
    label,
    otherText: words.some(({ x }) => x !== labelAt && !isGroupName(x)),
    merged: !!first && first.cell.w > (grid[bodyStart - 1]?.[first.x]?.w ?? 1),
    thin: words.length <= 1 && mine.some((c, x) => !fold(cells[x]) && !isNamed(c.key, OPTIONAL_NAME) && usuallyFilled(y, x)),
    named: words.length > 0,
    solo: own.filter(({ x }) => mine[x]!.kind === "text").length === 1,
    hinted: words.some(({ cell }) => isHint(cell.text)),
    priced: price != null && count != null && money.map(valueAt).includes(price * count),
    main: main.map(valueAt),
    side: side.map(valueAt),
    unread: main.some((x) => ["unread", "wide"].includes(numberAt(y, x).state)),
  };
}

interface StatedCheck {
  /** 자료 후보 줄 가운데 몇 번째인지 */
  index: number;
  label: Label;
  result: "same" | "different" | "unknown";
  /** 적힌 값이 어느 줄들의 합인지 */
  covers: number[];
}

/** 바로 앞에 이어진 줄 몇 개의 합과 같은지. 소계는 여러 겹일 수 있다. */
function endingRun(earlier: number[], valueOf: (n: number) => bigint, stated: bigint): number[] | undefined {
  let sum = 0n;
  for (let n = earlier.length - 1; n >= 0; n--) {
    sum += valueOf(earlier[n]!);
    if (sum === stated) return earlier.slice(n);
  }
  return undefined;
}

/** "'가', '나' 줄", 많으면 "'가', '나', '다' 등 7줄" */
const listOf = (names: string[]) => (names.length > 3 ? `${names.slice(0, 3).join(", ")} 등 ${names.length}줄` : `${names.join(", ")} 줄`);

const TOTAL_REASONS: Record<Reason, string> = {
  plain: "",
  label: "",
  user: "",
  mixed: "합계를 뜻하는 이름이 있지만 다른 내용도 함께 적혀 있습니다.",
  compound: "합계를 뜻하는 이름이지만 다른 줄의 합과 같지 않습니다.",
  same: "앞줄과 금액이 같습니다. 품목이 하나뿐인 표의 합계일 수 있습니다.",
  above: "앞줄들을 더한 값과 같습니다.",
  below: "아래 줄들을 더한 값과 같습니다.",
  size: "앞줄을 모두 더한 값보다 작지 않습니다.",
  name: "자료의 이름이 없거나, 합계를 뜻할 수 있는 이름입니다.",
  near: "맨 끝 줄인데 앞줄을 모두 더한 값과 비슷합니다.",
  shape: "여러 열을 합쳐 이름을 적은 줄입니다.",
  group: "앞이나 뒤에 이어진 줄을 더한 값과 같습니다.",
};

// ── 모으기 ────────────────────────────────────────────────────────────────

export const tableId = (document: number, table: number) => `${document}:${table}`;
export const rowId = (document: number, table: number, y: number) => `${document}:${table}:${y}`;

/** 다른 표와 합이 같은 표와, 그 표를 지금 넣었는지 */
interface TableRepeat extends RepeatedTable {
  document: number;
  /** 합이 같은 금액 열의 이름 */
  label: string;
  role: Role;
  settled: boolean;
}

/**
 * 한 번 모아 본 결과에서 총괄표와 세부표처럼 같은 돈을 두 번 적은 표를 찾고, 있으면 그 표를 빼거나 알리며 다시 모은다.
 * 표를 빼면 열과 기준 표가 달라질 수 있어 줄만 지우지 않고 처음부터 다시 한다.
 */
export function collect(sources: SourceDocument[], choices: Choices = {}): Collection {
  const chosen = choices.tables ?? {};
  // 사용자가 뺀 표도 일단 넣고 견준다. 그래야 왜 뺐는지 남기고 되돌릴 수 있게 한다.
  const added = Object.fromEntries(Object.entries(chosen).filter(([, on]) => on));
  const all = gather(sources, { ...choices, tables: added }, []);
  const money = all.totals.map((t) => t.column);
  const repeats = sources.flatMap((_, d) =>
    findRepeatedTables(amountsOf(all.rows, money, d), (no) => chosen[tableId(d, no)] === false).map((found): TableRepeat => {
      const decided = found.tables.map((no) => chosen[tableId(d, no)]);
      const settled = decided.every((on) => on !== undefined);
      const { label } = all.columns[money[found.column]!]!;
      return { ...found, document: d, label, settled, role: (settled ? decided.includes(false) : found.evidence === "summary") ? "total" : "data" };
    }),
  );
  if (repeats.length === 0 && Object.keys(added).length === Object.keys(chosen).length) return all;
  const removed = repeats.filter((r) => r.role === "total").flatMap((r) => r.tables.map((no) => [tableId(r.document, no), false]));
  return gather(sources, { ...choices, tables: { ...Object.fromEntries(removed), ...chosen } }, repeats);
}

/** 한 문서에서 더하기로 한 줄을 표별로 나눠, 금액 열의 값만 남긴다. */
function amountsOf(rows: Row[], money: number[], document: number): TableAmounts[] {
  const tables = new Map<number, TableAmounts>();
  for (const row of rows) {
    if (row.document !== document) continue;
    const table = tables.get(row.table) ?? { no: row.table, rows: [] };
    table.rows.push(money.map((c) => (row.values[c]?.number == null ? null : BigInt(row.values[c]!.number!))));
    tables.set(row.table, table);
  }
  return [...tables.values()];
}

function gather(sources: SourceDocument[], choices: Choices, repeats: TableRepeat[]): Collection {
  const labels = shortNames(sources.map((s) => s.name));
  const layouts = sources.flatMap((source, d) => source.tables.map((t) => layOut(d, t)));
  const base = chooseBase(layouts);
  const suggested = (l: Layout) => base !== null && looksLike(l, base);
  const included = (l: Layout) => choices.tables?.[tableId(l.document, l.table.no)] ?? suggested(l);
  const chosen = layouts.filter(included);

  const columns = unionColumns(base, chosen, choices);
  const columnIndex = new Map(columns.map((c, i) => [c.key, i]));
  const money = columns.flatMap((c, i) => (c.summed ? [i] : []));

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
  const hints: Issue[] = [];
  /** 적힌 합계가 모은 줄의 합과 같은 표 */
  const stated = new Set<string>();
  const report = (kind: IssueKind, title: string, detail: string, places: Place[], more: Pick<Issue, "decision" | "settled"> = {}, list = issues) =>
    list.push({ id: list.length, kind, title, detail, places, ...more });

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
      const own = layouts.filter((l) => l.document === d);
      const form = own.find((l) => l.isForm);
      const [title, detail] = form
        ? ["항목과 값이 좌우로 놓인 양식입니다", "'성명 | 홍길동'처럼 왼쪽에 항목, 오른쪽에 값을 적는 표는 모으지 못합니다. 열 제목이 맨 위에 있는 표만 모읍니다."]
        : own.every((l) => l.table.height <= l.bodyStart)
          ? ["표에 자료가 적힌 줄이 없습니다", "머리글 아래가 비어 있거나 한 줄짜리 표만 있습니다. 원본을 확인하세요."]
          : ["표 모양이 달라 모으지 않았습니다", "다른 문서의 표와 겹치는 열이 절반이 안 됩니다. 그래도 모으려면 문서 목록에서 표를 골라 주세요."];
      report("shape", title!, detail!, [{ ...nowhere, table: (form ?? own[0]!).table.no }]);
    }
    for (const layout of mine) readRows(layout, documents[d]!);
    reportRepeatedTables(d);
    reportSplitRows(d);
    const left = documents[d]!.tables.filter((t) => !t.included && !t.suggested).length;
    if (left > 0 && mine.length > 0) documents[d]!.notes.push(`모양이 다른 표 ${left}개는 모으지 않았습니다`);
  });

  findDuplicates();

  for (const issue of issues)
    for (const place of issue.settled ? [] : issue.places) {
      const doc = documents[place.document]!;
      if (doc.status === "ok") doc.status = "check";
    }
  // 사용자가 줄을 모두 빼면 확인할 것은 없지만 모은 것도 없다.
  for (const doc of documents) if (doc.status === "ok" && doc.rows === 0) doc.status = "skipped";

  const totals = money.map((i): Total => {
    let value = 0n;
    let unread = 0;
    for (const row of rows) {
      const v = row.values[i];
      if (v?.number != null) value += BigInt(v.number);
      else if (v && v.text && !v.covered && !isDash(v.text)) unread += 1;
    }
    return { column: i, value, unread };
  });

  hints.forEach((hint, i) => (hint.id = issues.length + i));
  return { documents, columns, rows, issues, hints, totals, duplicateKey: duplicateKey() };

  // ── 같은 돈을 두 번 적은 표 ──

  function reportRepeatedTables(d: number): void {
    const numbers = (list: number[]) => list.map((no) => `표 ${no}`).join(", ");
    for (const { document, tables, same, label, amount, evidence, role, settled } of repeats) {
      if (document !== d) continue;
      const names = numbers(tables);
      const others = numbers(same);
      const all = [...tables, ...same].sort((x, y) => x - y);
      const places = all.map((no): Place => ({ document: d, table: no, y: null, x: null, row: null, column: null }));
      const say = (title: string, detail: string, list = issues) => report("repeated-table", title, detail, places, { decision: { rows: [], tables, role }, settled }, list);
      const note = (text: string) => documents[d]!.notes.push(`${withParticle(names, "은", "는")} ${text}`);
      const sum = `${quote([label])} 합은 ${tables.length > 1 ? "모두" : "양쪽 모두"} ${formatWon(amount)}입니다.`;
      if (settled) {
        note(`직접 ${role === "total" ? "빼기로" : "넣기로"} 정했습니다`);
        say(`${withParticle(names, "은", "는")} 직접 정했습니다`, role === "total" ? "뺐습니다." : "다른 표와 함께 더했습니다.");
      } else if (role === "total") {
        note(`${others}의 총괄표로 보고 뺐습니다. 확인할 곳에 올렸습니다`);
        say(
          `${object(names)} 총괄표로 보고 뺐습니다`,
          `${withParticle(names, "은", "는")} 줄마다 ${others}에 이어진 줄들의 합과 같습니다. ${sum} 함께 더하면 같은 돈이 두 번 들어가, 세부 내역인 ${others}만 더했습니다. 서로 다른 돈이면 '모두 더하기'를 고르세요.`,
        );
      } else {
        say(
          same.length > 1 ? `${names}의 합이 ${object(others)} 더한 값과 같습니다` : `${numbers(all)}의 합이 같습니다`,
          `${sum} 같은 돈을 다르게 정리한 표라면 지금은 ${tables.length > 1 ? "여러" : "두"} 번 더해져 있으니 ${object(names)} 빼 주세요. 서로 다른 돈이면 그대로 두면 됩니다.`,
          evidence === "weak" ? hints : issues,
        );
      }
    }
  }

  /** 총괄표와 세부표의 항목이 서로 달라 합이 맞지 않는 문서에서는, 세부 내역이 따로 적힌 줄을 짚는다. */
  function reportSplitRows(d: number): void {
    const reported = new Set(repeats.flatMap((r) => (r.document === d ? r.tables : [])));
    const asked = new Set([...issues, ...hints].flatMap((i) => i.decision?.rows ?? []));
    const mine = amountsOf(rows, money, d).filter((t) => !reported.has(t.no));
    for (const { table, rows: heads, others, column, isLikely } of findSplitRows(mine, (no) => stated.has(tableId(d, no)))) {
      // 표마다 모은 줄이 이어져 있으므로, 첫 줄의 자리에 줄 번호를 더하면 모은 표의 자리가 된다.
      const start = rows.findIndex((r) => r.document === d && r.table === table);
      const list = heads.map((i) => ({ index: start + i, row: rows[start + i]! })).filter(({ row }) => !asked.has(rowId(d, table, row.y)));
      if (list.length === 0) continue;
      const names = listOf(list.map(({ row }) => nameIn(row.values.map((v) => v?.cell), row.y)));
      const isInside = others[0] === table;
      const where = isInside ? "이 표의 다른 줄" : others.map((no) => `표 ${no}`).join(", ");
      const [only] = list.length === 1 ? list : [];
      report(
        "repeat",
        only ? `${names}이 ${where}의 합과 같습니다` : `${names}의 내역이 ${where}에 또 있는 것 같습니다`,
        [
          only
            ? `${columns[money[column]!]!.label} ${formatWon(only.row.values[money[column]!]!.number!)}이 ${object(where)} 모두 더한 값입니다.`
            : `줄마다 ${topic(columns[money[column]!]!.label)} ${where}에 이어진 줄들의 합과 같습니다.`,
          "세부 내역을 따로 적은 것이면 지금은 같은 돈이 두 번 더해져 있으니 빼 주세요. 서로 다른 돈이면 그대로 두면 됩니다.",
        ].join(" "),
        [
          ...list.slice(0, 3).map(({ index, row }): Place => ({ document: d, table, y: row.y, x: null, row: index, column: null })),
          ...(isInside ? [] : others).map((no): Place => ({ document: d, table: no, y: null, x: null, row: null, column: null })),
        ],
        { decision: { rows: list.map(({ row }) => rowId(d, table, row.y)), role: "data" } },
        isLikely ? issues : hints,
      );
    }
  }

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
    // 표 안을 가로지르는 제목이나 안내 글에 적힌 것도 마찬가지다.
    const acrossTable = table.cells.filter((c) => c.w === table.width && table.width > 1).map((c) => c.text);
    const notes = [...table.lead.split("\n").reverse(), ...acrossTable];
    const names = headings.filter((_, x) => mine[x]!.kind === "text").map((h) => h.raw);
    const leadUnit = [...notes.map(findUnitInNote), ...names.map(findUnit)].find((u) => u !== null) ?? null;
    const units = headings.map((h, x) => (mine[x]!.kind === "money" ? h.unit : null) ?? leadUnit ?? "원");
    const unknownUnit = [...notes, ...headings.map((h) => h.raw)].map(findUnknownUnit).find((u) => u !== null);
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

    const lines = sortLines(layout, mine);
    const readings = new Map<number, Reading>();
    const numberAt = (y: number, x: number): Reading => {
      const at = y * table.width + x;
      let reading = readings.get(at);
      if (!reading) readings.set(at, (reading = readNumber(grid[y]![x], x, y, mine, units[x]!)));
      return reading;
    };
    const filled = headings.map((_, x) => lines.data.filter((y) => fold(grid[y]![x])).length);
    /** 이 줄을 뺀 나머지 줄은 대부분 채우는 열인지 */
    const usuallyFilled = (y: number, x: number) => {
      const others = lines.data.length - 1;
      return others > 0 && filled[x]! - (fold(grid[y]![x]) ? 1 : 0) >= others * 0.6;
    };
    const facts = lines.data.map((y) => factsOf(layout, mine, y, numberAt, usuallyFilled));
    facts.forEach((f, i) => (f.fixed = choices.rows?.[rowId(document, table.no, lines.data[i]!)]));
    const verdicts = judgeRows(facts);
    const dataLines = lines.data.filter((_, i) => verdicts[i]!.role === "data");

    const converted = new Set<Unit>();
    const spread = new Set<string>();
    let bareNumbers = 0;

    const rowIndexes = lines.data.map((y, i) => (verdicts[i]!.role === "data" ? readRow(y) : null));
    const checks = checkStatedTotals();
    const uncovered = findUncovered(checks);
    askAboutTotals(uncovered);
    noteTotals(checks, uncovered.size > 0);
    // 문서에 적힌 합계가 모은 줄의 합과 같으면 이 표 안에서 두 번 더한 것은 없다.
    const isStated = checkAsides() || checks.some((c) => c.result === "same" && c.label.kind === "total" && c.covers.length === dataLines.length);
    if (isStated) stated.add(tableId(document, table.no));
    else hintRepeats(uncovered);
    noteLines();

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

    function readRow(y: number): number {
      const cells = grid[y]!;
      const row: Row = { document, table: table.no, y, line: y - bodyStart + 1, values: columns.map(() => null) };
      const rowIndex = rows.push(row) - 1;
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
          if (isStart && !cell.hasObject && !isNamed(column.key, OPTIONAL_NAME))
            report("empty", `${topic(column.label)} 비어 있습니다`, "채우지 않고 비워 두었습니다. 원본을 쓴 사람에게 확인하세요.", [here]);
          return;
        }
        if (column.kind === "text") {
          if (cell.h > 1 && isStart) spread.add(column.label);
          return;
        }

        const read = numberAt(y, x);
        value.covered = read.state === "covered";
        if (read.state === "wide")
          report("number", "여러 열에 걸쳐 합친 칸입니다", `적힌 글자는 '${clip(cell.text)}'입니다. 어느 열의 값인지 알 수 없어 합계에서 뺐습니다.`, [here]);
        if (read.state === "unread")
          report(
            "number",
            `${object(column.label)} 숫자로 읽지 못했습니다`,
            `적힌 글자는 '${clip(cell.text)}'입니다. ${column.summed ? "그대로 옮기고 합계에서는 뺐습니다" : "숫자로 바꾸지 않고 그대로 옮겼습니다"}.`,
            [here],
          );
        if (read.state !== "number") return;

        value.number = read.value;
        if (column.kind === "money") {
          const own = /(천|만|백만|억)\s*원?/.exec(cell.text)?.[1];
          if (own) converted.add(`${own}원` as Unit);
          else if (!/원/.test(cell.text) && units[x] !== "원") bareNumbers += 1;
        }
        if (cell.h > 1)
          report(
            "merged",
            `${topic(column.label)} ${cell.h}줄에 걸쳐 합쳐져 있습니다`,
            `'${cell.text}' 값은 첫 줄에 한 번만 적었습니다. 줄마다 나눠야 하면 엑셀에서 고쳐 주세요.`,
            [here],
          );
      });
      return rowIndex;
    }

    function nameOf(y: number): string {
      return nameIn(grid[y]!, y);
    }

    function amountOf(y: number): string {
      const x = mine.findIndex((c, i) => c.summed && numberAt(y, i).state === "number");
      return x < 0 ? "" : `${mine[x]!.label} ${formatWon(numberAt(y, x).value!)}`;
    }

    /** 확실하지 않으면 조용히 넣거나 빼지 않는다. 지금 어떻게 했는지 알리고 바꿀 수 있게 한다. */
    function askAboutTotals(uncovered: Set<number>): void {
      const together = new Map<string, number[]>();
      verdicts.forEach(({ role, ask, reason }, i) => {
        const y = lines.data[i]!;
        const name = nameOf(y);
        if (reason === "user") {
          doc.notes.push(`${name} 줄은 직접 ${role === "total" ? "빼기로" : "넣기로"} 정했습니다`);
          report("total-row", `${name} 줄은 직접 정했습니다`, role === "total" ? "뺐습니다." : "자료로 넣었습니다.", [place(y, null, rowIndexes[i])], {
            decision: { rows: [rowId(document, table.no, y)], role },
            settled: true,
          });
        } else if (ask && !uncovered.has(i)) {
          // 사정이 같은 줄은 한 번에 묻는다. 묶음 제목이나 지점 합계는 한 표에 여러 줄이 함께 나온다.
          const key = reason === "group" || reason === "compound" ? `${reason} ${role}` : `${i}`;
          together.set(key, [...(together.get(key) ?? []), i]);
        }
      });
      for (const list of together.values()) {
        const { role, reason } = verdicts[list[0]!]!;
        const ys = list.map((i) => lines.data[i]!);
        const amount = list.length === 1 ? amountOf(ys[0]!) : "";
        const names = listOf(ys.map(nameOf));
        report(
          "total-row",
          role === "total" ? `${names}을 합계로 보고 뺐습니다` : `${names}이 합계인지 확인하세요`,
          [
            amount && `${amount}입니다.`,
            TOTAL_REASONS[reason],
            role === "total" ? "합계 줄이 아니면 자료로 넣어야 합니다." : "지금은 자료로 넣었습니다. 합계 줄이면 빼야 두 번 더해지지 않습니다.",
          ]
            .filter(Boolean)
            .join(" "),
          list.map((i) => place(lines.data[i]!, null, rowIndexes[i])),
          { decision: { rows: ys.map((y) => rowId(document, table.no, y)), role } },
        );
      }
    }

    /**
     * 더하기로 한 줄 가운데 다른 줄들의 합과 같은 줄이 남아 있으면 총액 옆에서 알린다.
     * 묶음 제목일 수도, 우연히 같은 금액일 수도 있어 지금은 그대로 더한다.
     */
    function hintRepeats(uncovered: Set<number>): void {
      const data = verdicts.flatMap((v, i) => (v.role === "data" ? [i] : []));
      const summed = mine.flatMap((c, x) => (c.summed ? [x] : []));
      const lineAt = (n: number) => lines.data[data[n]!]!;
      const amountAt = (n: number, x: number) => numberAt(lineAt(n), x).value;
      const isKnown = (n: number) => verdicts[data[n]!]!.ask || verdicts[data[n]!]!.reason === "user" || uncovered.has(data[n]!);
      const amounts = summed.map((x) => data.map((_, n) => (amountAt(n, x) === null ? null : BigInt(amountAt(n, x)!))));
      const { sums, twins } = findRepeats(amounts, isKnown);

      const namesOf = (list: number[]) => listOf(list.map((n) => nameOf(lineAt(n))));
      const hint = (kind: IssueKind, title: string, detail: string, heads: number[]) => {
        const places = heads.slice(0, 3).map((n) => place(lineAt(n), null, rowIndexes[data[n]!]));
        report(kind, title, detail, places, { decision: { rows: heads.map((n) => rowId(document, table.no, lineAt(n))), role: "data" } }, hints);
      };
      const [first] = sums;
      if (first) {
        const where = `바로 ${first.parts[0]! > first.at ? "아래" : "위"} ${first.parts.length}줄의`;
        const equals = sums.slice(0, 3).map(({ at, parts, column }) => {
          const x = summed[column]!;
          return `${nameOf(lineAt(at))} 줄의 ${mine[x]!.label} ${formatWon(amountAt(at, x)!)}은 ${namesOf(parts)}을 더한 값입니다.`;
        });
        hint(
          "repeat",
          `${namesOf(sums.map((s) => s.at))}이 ${sums.length === 1 ? where : "저마다 이어진 줄의"} 합과 같습니다`,
          `${equals.join(" ")} 묶음 제목이면 같은 돈이 두 번 더해져 있으니 빼 주세요. 우연히 같은 금액이면 그대로 두면 됩니다.`,
          sums.map((s) => s.at),
        );
      }
      if (twins.length > 0)
        hint(
          "twins",
          `${namesOf(twins[0]!)}의 금액이 같습니다${twins.length > 1 ? `. 이런 곳이 ${twins.length}군데입니다` : ""}`,
          "제목과 그 내역을 이어 적은 것이면 같은 돈이 두 번 더해져 있으니 앞줄을 빼 주세요. 서로 다른 자료면 그대로 두면 됩니다.",
          twins.map((t) => t[0]!),
        );
    }

    /** 합계 이름이 적힌 줄마다 실제로 어느 줄들의 합과 같은지 견준다. 같지 않으면 그 자리에서 알린다. */
    function checkStatedTotals(): StatedCheck[] {
      return lines.data.flatMap((y, i): StatedCheck[] => {
        const { label } = facts[i]!;
        if (!label || verdicts[i]!.role !== "total" || verdicts[i]!.reason === "user") return [];
        const check: StatedCheck = { index: i, label, result: "unknown", covers: [] };
        let isPartial = false;
        const isData = (n: number) => verdicts[n]!.role === "data";
        const between = (from: number, to: number) => Array.from({ length: Math.max(0, to - from) }, (_, n) => from + n).filter(isData);
        const whole = between(0, verdicts.length);
        if (whole.length === 0) return [check];
        const earlier = between(0, i);
        const lastTotal = verdicts.slice(0, i).findLastIndex((v) => v.role === "total");
        const nextTotal = verdicts.findIndex((v, n) => n > i && v.role === "total");
        // 합계는 표 끝에도, 맨 위에도, 묶음마다도 적힌다.
        const ranges = [whole, earlier, between(lastTotal + 1, i), between(i + 1, nextTotal < 0 ? verdicts.length : nextTotal)];

        headings.forEach((_, x) => {
          const column = mine[x]!;
          const written = numberAt(y, x);
          if (column.kind === "text" || (column.kind === "money" && !column.summed) || written.state !== "number") return;
          const stated = BigInt(written.value);
          const valueOf = (n: number) => BigInt(numberAt(lines.data[n]!, x).value ?? 0);
          const sumOf = (list: number[]) => list.reduce((sum, n) => sum + valueOf(n), 0n);
          const isUnread = whole.some((n) => ["unread", "wide"].includes(numberAt(lines.data[n]!, x).state));
          // 읽지 못한 칸이 있으면 맞는지 말할 수 없다. 다만 읽은 것만 더해도 이미 넘으면 틀린 합계다.
          if (isUnread && (stated >= sumOf(earlier) || label.kind !== "total")) {
            isPartial = true;
            return;
          }

          let covers = isUnread ? undefined : ranges.find((list) => list.length > 0 && sumOf(list) === stated);
          if (!covers && !isUnread && label.kind !== "total") covers = endingRun(earlier, valueOf, stated);
          if (covers) {
            if (check.result === "unknown") check.result = "same";
            if (column.kind === "money" || check.covers.length === 0) check.covers = covers;
            return;
          }
          check.result = "different";
          const show = column.kind === "money" ? formatWon : formatNumber;
          const nearest = sumOf(label.kind === "subtotal" ? ranges[2]! : whole);
          const kindName = { total: "합계", subtotal: "소계", running: "누계" }[label.kind];
          report(
            "total",
            `적힌 ${topic(kindName)} 줄의 합과 다릅니다`,
            `${nameOf(y)} 줄의 ${topic(column.label)} 문서에는 ${show(written.value)}, 줄을 더하면 ${show(nearest)}입니다. ${label.kind === "running" ? "앞선 문서의 금액이 들어 있는 누계인지 확인하세요." : "이 줄은 합계로 보고 뺐습니다."}`,
            [place(y, x)],
            { decision: { rows: [rowId(document, table.no, y)], role: "total" } },
          );
        });
        // 견주지 못한 열이 하나라도 있으면 나머지가 같아도 같다고 하지 않는다.
        if (isPartial && check.result === "same") check.result = "unknown";
        return [check];
      });
    }

    /** 표를 가로지르는 줄은 자료로 넣을 칸이 없다. 금액이 적혀 있으면 합계는 견주고, 아니면 사람에게 알린다. 맞는 합계가 있었는지 돌려준다. */
    function checkAsides(): boolean {
      let isStated = false;
      const x = mine.findIndex((c) => c.summed);
      for (const { y, text } of lines.asides) {
        const amounts = text.match(/[-△]?\d{1,3}(?:,\d{3})+|\d+(?=\s*[천만억]?\s*원)/g) ?? [];
        if (amounts.length === 0 || x < 0) continue;
        const isTotal = totalLabel(text.replace(/[(（].*$/s, ""))?.kind === "total";
        const written = isTotal && amounts.length === 1 ? parseWon(/[-△]?\d[\d,]*\s*(?:십만|백만|천만|천|만|억)?\s*원?/.exec(text.slice(text.indexOf(amounts[0]!)))![0], units[x]) : null;
        const sum = dataLines.reduce((s, line) => s + BigInt(numberAt(line, x).value ?? 0), 0n);
        if (written !== null && BigInt(written) === sum) {
          isStated = true;
          continue;
        }
        report(
          isTotal ? "total" : "content",
          isTotal ? "적힌 합계가 줄의 합과 다릅니다" : "표를 가로지르는 줄에 금액이 적혀 있습니다",
          isTotal
            ? `'${clip(text)}'이라고 적혀 있고, 줄을 더하면 ${formatWon(sum)}입니다.`
            : `'${clip(text)}'은 칸이 나뉘어 있지 않아 모으지 않았습니다. 더해야 하는 금액인지 확인하세요.`,
          [place(y, null)],
        );
      }
      return isStated;
    }

    /**
     * 적힌 합계가 맞더라도 그 합계에 들어 있지 않은 줄이 있으면 총액은 적힌 합계와 다르다.
     * 합계를 적은 뒤에 줄을 더한 표가 그렇다. 자료로 넣되 반드시 알린다.
     */
    function findUncovered(checks: StatedCheck[]): Set<number> {
      const isPlainTotal = (c: StatedCheck) => c.label.kind === "total" && !c.label.compound;
      if (!checks.some((c) => isPlainTotal(c) && c.result === "same") || checks.some((c) => c.result !== "same")) return new Set();
      const covered = new Set(checks.flatMap((c) => c.covers));
      const missing = verdicts.flatMap((v, i) => (v.role === "data" && v.reason !== "user" && !covered.has(i) ? [i] : []));
      if (missing.length === 0) return new Set();
      const ys = missing.map((i) => lines.data[i]!);
      const [stated] = checks.filter(isPlainTotal).slice(-1);
      const x = mine.findIndex((c, n) => c.summed && numberAt(lines.data[stated!.index]!, n).state === "number");
      const sum = x < 0 ? "" : `적힌 합계는 ${amountOf(lines.data[stated!.index]!)}, 모은 줄의 합은 ${formatWon(dataLines.reduce((s, y) => s + BigInt(numberAt(y, x).value ?? 0), 0n))}입니다. `;
      report(
        "uncovered",
        `${listOf(ys.map(nameOf))}은 적힌 합계에 들어 있지 않습니다`,
        `${sum}합계를 적은 뒤에 더한 줄인지 확인하세요. 지금은 자료로 넣었습니다.`,
        missing.map((i) => place(lines.data[i]!, null, rowIndexes[i])),
        { decision: { rows: ys.map((y) => rowId(document, table.no, y)), role: "data" } },
      );
      return new Set(missing);
    }

    /** '같습니다'는 실제로 견줘서 같은 줄에만 적는다. */
    function noteTotals(checks: StatedCheck[], hasUncovered: boolean): void {
      // 적힌 합계에 들어 있지 않은 줄이 있으면, 그 합계는 일부 줄의 합과만 같은 것이다.
      const checked = new Map(checks.map((c) => [c.index, hasUncovered && c.result === "same" ? "part" : c.result]));
      const endings: [string, (i: number) => boolean][] = [
        [". 적힌 값과 줄의 합이 같습니다", (i) => checked.get(i) === "same"],
        [". 적힌 값은 일부 줄의 합과만 같습니다", (i) => checked.get(i) === "part"],
        [". 적힌 값과 줄의 합이 다릅니다", (i) => checked.get(i) === "different"],
        [". 읽지 못한 값이 있거나 견줄 값이 없어 맞는지는 보지 못했습니다", (i) => checked.get(i) === "unknown"],
        [". 합계라는 이름이 없어 확인할 곳에 올렸습니다", (i) => !checked.has(i)],
      ];
      for (const [ending, belongs] of endings) {
        const names = verdicts.flatMap((v, i) => (v.role === "total" && v.reason !== "user" && belongs(i) ? [nameOf(lines.data[i]!)] : []));
        if (names.length > 0) doc.notes.push(`${listOf(names)}은 합계로 보고 뺐습니다${ending}`);
      }
    }

    function noteLines(): void {
      if (lines.blank > 0) doc.notes.push(`빈 줄 ${lines.blank}개는 뺐습니다`);
      if (lines.repeated > 0) doc.notes.push(`되풀이된 머리글 ${lines.repeated}줄은 뺐습니다`);
      if (lines.asides.length > 0)
        doc.notes.push(`표를 가로지르는 글은 모으지 않았습니다: ${quote(lines.asides.slice(0, 3).map(({ text }) => clip(text, 30)))}${lines.asides.length > 3 ? ` 등 ${lines.asides.length}줄` : ""}`);
      if (dataLines.length === 0 && !verdicts.some((v) => v.reason === "user"))
        report(
          "shape",
          "이 표에서 모은 줄이 없습니다",
          lines.data.length > 0 ? "모든 줄을 합계로 보고 뺐습니다. 원본을 확인하세요." : "표의 줄이 비어 있거나 안내 글뿐입니다. 원본을 확인하세요.",
          [place(null, null)],
        );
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
    return columns.find((c) => isNamed(c.key, KEY_NAME))?.key ?? null;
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

  function textsIn(layouts: Layout[], key: string): string[] {
    return layouts.flatMap(({ grid, headings, bodyStart }) => {
      const x = headings.findIndex((h) => h.key === key);
      return x < 0 ? [] : grid.slice(bodyStart).flatMap((line) => line[x]?.text ?? []);
    });
  }

  function unionColumns(from: Layout | null, layouts: Layout[], { kinds }: Choices): Column[] {
    const result = new Map<string, Column>();
    for (const layout of from && layouts.length > 0 ? [from, ...layouts] : layouts)
      for (const { key, label } of layout.headings) {
        if (result.has(key)) continue;
        // 기준 표를 사용자가 뺐으면 다른 표에도 있는 열만 남긴다.
        if (layout === from && !layouts.some((l) => l.headings.some((h) => h.key === key))) continue;
        const kind = kinds?.[key] ?? guessKind(key, textsIn(layouts, key));
        result.set(key, { key, label, kind, summed: kind === "money" && !isNamed(key, UNIT_PRICE_NAME), expected: layout === from });
      }
    const list = [...result.values()];
    // '가격', '단위금액'은 수량이나 금액 열이 따로 있으면 단가이고, 혼자 있으면 그 자체가 금액이다.
    for (const column of list)
      if (isNamed(column.key, PRICE_NAME)) column.summed &&= !list.some((c) => c !== column && c.kind !== "text");
    return list;
  }
}

// ── 글 다듬기 ─────────────────────────────────────────────────────────────

/** 설명에 넣을 만큼만 남긴다. 전체 글자는 표와 원본에 있다. */
const clip = (text: string, limit = 60) => (text.length > limit ? `${text.slice(0, limit)}…` : text);

/** '금액 합계'. 열 이름이 이미 '합계'이면 되풀이하지 않는다. */
export const sumLabel = (label: string) => (/(합계|총계)$/.test(label) ? label : `${label} 합계`);

/** 원본 표에서 머리글 아래 몇 번째 줄인지. 합계로 보고 뺀 줄은 모은 표에 없어서 원본에서 센다. */
export function lineOf({ documents, rows }: Pick<Collection, "documents" | "rows">, place: Place): number | null {
  if (place.row !== null) return rows[place.row]!.line;
  const table = documents[place.document]!.tables.find((t) => t.no === place.table);
  return place.y === null || !table ? null : place.y - table.headerRows + 1;
}

/** 이 줄에서 시작한 칸 가운데 숫자가 아닌 첫 글자를 이름으로 쓴다. */
function nameIn(cells: (Cell | undefined)[], y: number): string {
  const text = cells.find((cell) => cell?.text && cell.y === y && !/^[\d,.\s원△-]+$/.test(cell.text))?.text;
  return text ? `'${clip(text.replace(/\s+/g, " "), 24)}'` : "이름 없는";
}

const quote = (names: string[]) => names.map((n) => `'${n}'`).join(", ");

/** 받침이 있는지. 숫자는 읽는 소리로 본다(영·일·삼·육·칠·팔). */
function hasFinal(word: string): boolean {
  const last = word.at(-1) ?? "";
  if (/\d/.test(last)) return "013678".includes(last);
  const code = last.charCodeAt(0) - 0xac00;
  return code >= 0 && code <= 11171 && code % 28 > 0;
}
const withParticle = (word: string, afterFinal: string, afterVowel: string) => word + (hasFinal(word) ? afterFinal : afterVowel);
const topic = (word: string) => withParticle(word, "이", "가");
const object = (word: string) => withParticle(word, "을", "를");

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
