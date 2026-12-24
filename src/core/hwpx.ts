// HWPX(한글 문서) 한 개에서 표를 꺼낸다. 값의 뜻은 해석하지 않고, 칸의 위치와 글자만 읽는다.
// HWPX는 XML을 담은 ZIP이라 압축 폭탄, 외부 엔티티, 터무니없는 칸 범위를 여기서 먼저 막는다.
import { XMLParser, XMLValidator } from "fast-xml-parser";
import { strFromU8, Unzip, UnzipInflate } from "fflate";

export interface Cell {
  /** 왼쪽 위 칸의 열·행 번호. 0부터 센다. */
  x: number;
  y: number;
  /** 가로·세로로 합친 칸 수 */
  w: number;
  h: number;
  text: string;
  /** 한글에서 '제목 셀'로 지정한 칸 */
  heading: boolean;
  /** 그림·도형·수식처럼 글자로 읽지 못한 것이 들어 있는 칸 */
  hasObject: boolean;
  /** 변경 추적이 남아 있는 칸 */
  tracked: boolean;
}

export interface SourceTable {
  /** 문서 안에서 몇 번째 표인지. 1부터 센다. */
  no: number;
  /** 다른 표의 칸 안에 들어 있으면 바깥 표의 번호 */
  inside: number | null;
  width: number;
  height: number;
  cells: Cell[];
  /** 열마다의 너비. 원본을 비슷한 비율로 다시 그릴 때만 쓴다. */
  columnWidths: number[];
  /** 표 제목이나 표 앞의 문단 몇 개. '(단위: 천원)' 같은 안내를 찾는 데 쓴다. */
  lead: string;
  /** 칸 위치 정보가 어긋나 추정한 곳이 있는지 */
  misaligned: boolean;
}

export const LIMITS = {
  fileBytes: 12 * 1024 * 1024,
  zipEntries: 2000,
  /** 읽을 항목을 모두 풀었을 때의 크기. ZIP에 적힌 값이 아니라 실제로 풀린 양을 잰다. */
  unzippedBytes: 32 * 1024 * 1024,
  rows: 5000,
  columns: 256,
  cells: 100_000,
  tables: 500,
  nesting: 8,
};

export type HwpxErrorCode =
  | "LEGACY_HWP"
  | "NOT_HWPX"
  | "TOO_LARGE"
  | "ENCRYPTED"
  | "BROKEN"
  | "BAD_TABLE"
  | "NO_TABLE";

const MESSAGES: Record<HwpxErrorCode, [message: string, advice: string]> = {
  LEGACY_HWP: ["예전 한글 형식(.hwp)입니다.", "한글에서 열어 '다른 이름으로 저장 → HWPX'로 바꾼 뒤 다시 넣어 주세요."],
  NOT_HWPX: ["HWPX 파일이 아니거나 손상된 파일입니다.", "문서보안 프로그램이 잠근 파일도 이렇게 보입니다. 한글에서 열리는지 먼저 확인해 주세요."],
  TOO_LARGE: ["파일이 너무 크거나 압축이 비정상입니다.", "한 파일에 12MB까지 읽습니다. 그림을 뺀 사본으로 다시 넣어 주세요."],
  ENCRYPTED: ["암호가 걸린 문서입니다.", "암호를 푼 사본으로 다시 넣어 주세요."],
  BROKEN: ["문서 내용을 읽을 수 없습니다.", "한글에서 열어 HWPX로 다시 저장한 뒤 넣어 주세요."],
  BAD_TABLE: ["표의 칸 정보가 깨져 있습니다.", "한글에서 표를 확인하고 다시 저장한 뒤 넣어 주세요."],
  NO_TABLE: ["문서 안에 표가 없습니다.", "표가 그림으로 들어 있으면 읽지 못합니다."],
};

export class HwpxError extends Error {
  readonly code: HwpxErrorCode;
  readonly advice: string;
  constructor(code: HwpxErrorCode) {
    super(MESSAGES[code][0]);
    this.name = "HwpxError";
    this.code = code;
    this.advice = MESSAGES[code][1];
  }
}

// ── ZIP ──────────────────────────────────────────────────────────────────

const WANTED = /^(Contents\/(section\d+\.xml|content\.hpf)|META-INF\/manifest\.xml)$/;

/** 본문·목차·암호 정보만 푼다. 조금씩 풀면서 양을 재므로 크기를 속인 ZIP도 상한에서 멈춘다. */
function unzip(bytes: Uint8Array): Map<string, Uint8Array> {
  const files = new Map<string, Uint8Array>();
  let entries = 0;
  let total = 0;
  const stream = new Unzip((file) => {
    if (++entries > LIMITS.zipEntries) throw new HwpxError("TOO_LARGE");
    if (!WANTED.test(file.name)) return;
    const chunks: Uint8Array[] = [];
    file.ondata = (error, chunk, final) => {
      // 압축을 푸는 코드는 여기서 던진 오류를 붙잡아 다시 이 함수로 넘긴다.
      if (error) throw error instanceof HwpxError ? error : new HwpxError("NOT_HWPX");
      total += chunk.length;
      if (total > LIMITS.unzippedBytes) throw new HwpxError("TOO_LARGE");
      chunks.push(chunk);
      if (final) files.set(file.name, join(chunks));
    };
    file.start();
  });
  stream.register(UnzipInflate);
  const step = 8192;
  try {
    for (let i = 0; i < bytes.length; i += step) stream.push(bytes.subarray(i, i + step), i + step >= bytes.length);
  } catch (error) {
    throw error instanceof HwpxError ? error : new HwpxError("NOT_HWPX");
  }
  return files;
}

function join(chunks: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(chunks.reduce((sum, c) => sum + c.length, 0));
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

// ── XML ──────────────────────────────────────────────────────────────────

type Node = { [tag: string]: unknown };

const USED_ATTRIBUTES = new Set(["rowAddr", "colAddr", "rowSpan", "colSpan", "width", "header", "id", "idref", "href"]);

const parser = new XMLParser({
  preserveOrder: true,
  removeNSPrefix: true,
  ignoreAttributes: (name) => !USED_ATTRIBUTES.has(name),
  parseTagValue: false,
  trimValues: false,
  processEntities: false,
});

function parseXml(bytes: Uint8Array): Node[] {
  const text = strFromU8(bytes);
  // DTD는 외부 참조와 엔티티 폭탄의 통로다. HWPX에는 쓰이지 않으므로 아예 받지 않는다.
  if (/<!(DOCTYPE|ENTITY)/i.test(text) || XMLValidator.validate(text) !== true) throw new HwpxError("BROKEN");
  try {
    return parser.parse(text) as Node[];
  } catch {
    throw new HwpxError("BROKEN");
  }
}

function tagOf(node: Node): string {
  for (const key in node) if (key !== ":@") return key;
  return "";
}

function childrenOf(node: Node): Node[] {
  const value = node[tagOf(node)];
  return Array.isArray(value) ? (value as Node[]) : [];
}

function children(node: Node, tag: string): Node[] {
  return childrenOf(node).filter((child) => tagOf(child) === tag);
}

function attribute(node: Node | undefined, name: string): string | undefined {
  return (node?.[":@"] as Record<string, string> | undefined)?.[`@_${name}`];
}

function descendants(nodes: Node[], tag: string): Node[] {
  return nodes.flatMap((node) => (tagOf(node) === tag ? [node] : descendants(childrenOf(node), tag)));
}

const ENTITIES: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };

function decode(text: string): string {
  return text.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (whole, hex, decimal, name) => {
    if (name) return ENTITIES[name] ?? whole;
    const code = hex ? parseInt(hex, 16) : Number(decimal);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
  });
}

// ── 글자 ─────────────────────────────────────────────────────────────────

interface TextState {
  deleting: boolean;
  tracked: boolean;
  hasObject: boolean;
}

const newTextState = (): TextState => ({ deleting: false, tracked: false, hasObject: false });

/** <hp:t> 하나의 글자. 한글은 줄바꿈·탭·특수 빈칸을 글자가 아니라 태그로 적는다. */
function runText(node: Node, state: TextState): string {
  let out = "";
  for (const child of childrenOf(node)) {
    switch (tagOf(child)) {
      case "deleteBegin":
        state.deleting = state.tracked = true;
        break;
      case "deleteEnd":
        state.deleting = false;
        break;
      case "insertBegin":
        state.tracked = true;
        break;
      case "#text":
        if (!state.deleting) out += decode(String(child["#text"]));
        break;
      case "lineBreak":
        if (!state.deleting) out += "\n";
        break;
      case "tab":
      case "nbSpace":
      case "fwSpace":
        if (!state.deleting) out += " ";
        break;
      case "hypen": // 형식 표준의 철자가 이렇다.
      case "hyphen":
        if (!state.deleting) out += "-";
        break;
    }
  }
  return out;
}

/**
 * 문단 하나의 글자. <hp:t>만 읽는다.
 * 누름틀 설정값, 메모, 그림 설명도 XML에는 글자로 들어 있어서 전부 이어 붙이면 화면에 없던 글이 섞인다.
 */
function paragraphText(paragraph: Node, state: TextState): string {
  let out = "";
  for (const run of children(paragraph, "run"))
    for (const child of childrenOf(run)) {
      const tag = tagOf(child);
      if (tag === "t") out += runText(child, state);
      else if (!["ctrl", "tbl", "secPr", "#text"].includes(tag)) state.hasObject = true;
    }
  return out;
}

function blockText(block: Node, state: TextState): string {
  return children(block, "subList")
    .flatMap((list) => children(list, "p"))
    .map((p) => paragraphText(p, state).trim())
    .join("\n")
    .trim();
}

// ── 표 ───────────────────────────────────────────────────────────────────

/** 단위 안내와 표 사이에 '1. 신청 내역' 같은 제목이 끼는 일이 많아 바로 앞 문단만 보지 않는다. */
const LEAD_PARAGRAPHS = 3;

class TableReader {
  readonly tables: SourceTable[] = [];
  private cellCount = 0;
  private lead: string[] = [];

  /** 본문을 차례로 훑으며 표를 읽는다. */
  walk(nodes: Node[], inside: number | null = null, depth = 0): void {
    for (const node of nodes) {
      const tag = tagOf(node);
      if (tag === "tbl") {
        this.read(node, inside, depth);
        this.lead = [];
        continue;
      }
      // 머리말·꼬리말·각주·메모는 본문이 아니다.
      if (tag === "ctrl") continue;
      if (tag === "p") {
        const text = paragraphText(node, newTextState()).trim();
        if (text) this.lead = [...this.lead, text].slice(-LEAD_PARAGRAPHS);
      }
      this.walk(childrenOf(node), inside, depth);
    }
  }

  private read(node: Node, inside: number | null, depth: number): void {
    if (depth > LIMITS.nesting || this.tables.length >= LIMITS.tables) throw new HwpxError("BAD_TABLE");
    const caption = children(node, "caption")
      .map((c) => blockText(c, newTextState()))
      .join(" ");
    const table: SourceTable = {
      no: this.tables.length + 1,
      inside,
      width: 0,
      height: 0,
      cells: [],
      columnWidths: [],
      lead: [...this.lead, caption].filter(Boolean).join("\n"),
      misaligned: false,
    };
    this.tables.push(table);

    const taken = new Set<number>();
    const key = (x: number, y: number) => y * LIMITS.columns + x;
    const nested: Node[] = [];

    for (const [y, tr] of children(node, "tr").entries()) {
      let next = 0;
      for (const tc of children(tr, "tc")) {
        const address = children(tc, "cellAddr")[0];
        const span = children(tc, "cellSpan")[0];
        const w = toCount(attribute(span, "colSpan") ?? "1", LIMITS.columns);
        const h = toCount(attribute(span, "rowSpan") ?? "1", LIMITS.rows);
        const row = attribute(address, "rowAddr");
        const col = attribute(address, "colAddr");

        let x = next;
        if (row !== undefined && col !== undefined && toIndex(row, LIMITS.rows) === y) x = toIndex(col, LIMITS.columns);
        else table.misaligned = true;
        while (taken.has(key(x, y))) {
          table.misaligned = true;
          x += 1;
        }
        next = x + w;

        this.cellCount += w * h;
        if (x + w > LIMITS.columns || y + h > LIMITS.rows || this.cellCount > LIMITS.cells) throw new HwpxError("BAD_TABLE");
        for (let j = y; j < y + h; j++)
          for (let i = x; i < x + w; i++) {
            if (taken.has(key(i, j))) throw new HwpxError("BAD_TABLE");
            taken.add(key(i, j));
          }

        const state = newTextState();
        const text = blockText(tc, state);
        table.cells.push({
          x,
          y,
          w,
          h,
          text,
          heading: attribute(tc, "header") === "1",
          hasObject: state.hasObject,
          tracked: state.tracked,
        });
        const width = Number(attribute(children(tc, "cellSz")[0], "width"));
        if (w === 1 && width > 0) table.columnWidths[x] ??= width;
        table.width = Math.max(table.width, x + w);
        table.height = Math.max(table.height, y + h);
        // 칸 안의 표는 바깥 표를 다 읽은 뒤 따로 읽는다. 칸의 글자에는 넣지 않으므로 두 번 읽지 않는다.
        nested.push(...children(tc, "subList"));
      }
    }

    if (table.cells.length === 0) this.tables.pop();
    else if (taken.size !== table.width * table.height) table.misaligned = true;
    const known = table.columnWidths.filter(Boolean);
    const average = known.reduce((sum, w) => sum + w, 0) / known.length || 1;
    table.columnWidths = Array.from({ length: table.width }, (_, x) => table.columnWidths[x] ?? average);
    this.lead = [];
    this.walk(nested, table.no, depth + 1);
  }
}

function toIndex(value: string, max: number): number {
  if (!/^\d+$/.test(value) || Number(value) >= max) throw new HwpxError("BAD_TABLE");
  return Number(value);
}

function toCount(value: string, max: number): number {
  const count = toIndex(value, max + 1);
  if (count < 1) throw new HwpxError("BAD_TABLE");
  return count;
}

// ── 문서 ─────────────────────────────────────────────────────────────────

/** 목차(spine)에 적힌 순서가 실제 문서 순서다. 목차에 없는 구역은 번호순으로 뒤에 둔다. */
function sectionsInOrder(files: Map<string, Uint8Array>): string[] {
  const sections = [...files.keys()]
    .filter((name) => /section\d+\.xml$/.test(name))
    .sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
  const contents = files.get("Contents/content.hpf");
  if (!contents) return sections;

  const xml = parseXml(contents);
  const hrefs = new Map(descendants(xml, "item").map((n) => [attribute(n, "id"), attribute(n, "href")?.split("/").at(-1)]));
  const order = descendants(xml, "itemref").map((n) => hrefs.get(attribute(n, "idref")));
  const position = (name: string) => {
    const at = order.indexOf(name.split("/").at(-1));
    return at < 0 ? order.length : at;
  };
  return sections.sort((a, b) => position(a) - position(b));
}

/** HWPX 한 개를 읽어 표 목록을 돌려준다. 읽지 못하면 HwpxError를 던진다. */
export function readHwpx(fileName: string, bytes: Uint8Array): SourceTable[] {
  const isOle = bytes[0] === 0xd0 && bytes[1] === 0xcf;
  if (isOle || /\.hwp$/i.test(fileName)) throw new HwpxError("LEGACY_HWP");
  if (bytes.length > LIMITS.fileBytes) throw new HwpxError("TOO_LARGE");
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw new HwpxError("NOT_HWPX");

  const files = unzip(bytes);
  const manifest = files.get("META-INF/manifest.xml");
  if (manifest && /encryption-data/i.test(strFromU8(manifest))) throw new HwpxError("ENCRYPTED");

  const sections = sectionsInOrder(files);
  if (sections.length === 0) throw new HwpxError("NOT_HWPX");
  const reader = new TableReader();
  for (const name of sections) reader.walk(parseXml(files.get(name)!));
  if (reader.tables.length === 0) throw new HwpxError("NO_TABLE");
  return reader.tables;
}
