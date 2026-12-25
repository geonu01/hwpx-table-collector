// 모은 결과를 엑셀 파일 한 개로 만든다.
// 문서에서 온 글자는 '=1+1'이나 '-2000'이 적혀 있어도 계산식으로 실행되지 않고 모양도 바뀌지 않아야 한다.
// 글자 열은 '텍스트' 형식으로 적는다. 금액·수량 열은 그러면 안 된다. 사람이 노란 칸에 숫자를 고쳐 적어도
// 글자로 저장되어 합계가 그대로이기 때문이다. 그 열의 글자는 숫자 형식에 작은따옴표 표시(quotePrefix)를 함께 준다.
import writeExcelFile, { type CellObject, type Feature, type Row as SheetRow, type Sheet } from "write-excel-file/universal-single-thread";
import type { FileContent } from "write-excel-file/universal-single-thread";
import { lineOf, sumLabel, type Collection, type Issue, type Value } from "./collect.ts";

export const SHEETS = { collected: "모은 표", issues: "확인할 곳", original: "원문", documents: "문서별 결과" } as const;

const FONT = "맑은 고딕";
const HIGHLIGHT = "#FFF1A6";
const HEAD = { fontWeight: "bold", backgroundColor: "#E6EFE9", bottomBorderStyle: "thin", bottomBorderColor: "#8FA89A", alignVertical: "center", height: 24 } as const;
const STATUS = { ok: "모음", check: "모음, 확인할 곳 있음", skipped: "모으지 않음", failed: "읽지 못함" } as const;

/** 엑셀 한 칸에 들어가는 글자 수 */
const CELL_LIMIT = 32_767;
const CUT_MARK = " …(길어서 자름)";

type CellInput = CellObject | null;

function text(value: string, more: Partial<CellObject> = {}): CellInput {
  if (!value) return Object.keys(more).length > 0 ? ({ value: "", type: String, ...more } as CellObject) : null;
  const kept = value.length > CELL_LIMIT ? value.slice(0, CELL_LIMIT - CUT_MARK.length) + CUT_MARK : value;
  return { value: kept, type: String, format: "@", alignVertical: "top", indent: 1, wrap: kept.includes("\n"), ...more } as CellObject;
}

const NUMBER = "#,##0";

/**
 * 금액·수량 열에서 숫자로 읽지 못한 글자. 오른쪽에 맞춘 글자 칸은 이 칸뿐이고, 아래 numberColumnText가 그것을 보고 서식을 바꾼다.
 * 빈 칸도 숫자 형식으로 두어 바로 채울 수 있게 한다.
 */
function textInNumberColumn(value: string, more: Partial<CellObject> = {}): CellInput {
  if (!value) return Object.keys(more).length > 0 ? ({ value: null, type: Number, format: NUMBER, ...more } as CellObject) : null;
  return text(value, { align: "right", indent: undefined, ...more });
}

/** 라이브러리는 글자 칸에 텍스트 형식(49)만 허용하므로, 만들어진 서식 목록에서 숫자 형식(3)과 작은따옴표 표시로 바꾼다. */
const numberColumnText: Feature<string | FileContent> = {
  files: {
    transform: {
      "xl/styles.xml": {
        transform: (styles) => styles.replace(/<xf numFmtId="49"([^>]*)>(<alignment horizontal="right")/g, '<xf numFmtId="3" quotePrefix="1"$1>$2'),
      },
    },
  },
};

const number = (value: number, more: Partial<CellObject> = {}) =>
  ({ value, type: Number, format: NUMBER, alignVertical: "top", ...more }) as CellObject;

/** 제목 줄. numeric에 적은 열은 아래 숫자와 같이 오른쪽에 맞춘다. */
const head = (labels: string[], numeric: number[] = []): SheetRow =>
  labels.map((label, i) => ({ value: label, type: String, ...(numeric.includes(i) ? { align: "right" } : { align: "left", indent: 1 }), ...HEAD }) as CellObject);

function columnLetter(index: number): string {
  let letters = "";
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) letters = String.fromCharCode(65 + ((n - 1) % 26)) + letters;
  return letters;
}

/** '모은 표'와 '원문'은 칸 자리가 같다. 앞의 세 열은 문서 번호, 원본 문서, 줄 번호다. */
const LEADING_HEADS = ["문서 번호", "원본 문서", "줄"];
const LEADING = LEADING_HEADS.length;
const LEADING_WIDTHS = [{ width: 10 }, { width: 18 }, { width: 6 }];
export const cellAddress = (row: number, column: number | null) => `${columnLetter(column === null ? 1 : column + LEADING)}${row + 2}`;

export async function buildExcel(result: Collection): Promise<ArrayBuffer> {
  const sheets: Sheet<FileContent>[] = [collectedSheet(result), issueSheet(result), originalSheet(result), documentSheet(result)];
  return writeExcelFile(sheets, { fontFamily: FONT, fontSize: 10, features: [numberColumnText] }).toArrayBuffer();
}

function collectedSheet({ columns, rows, issues, documents }: Collection): Sheet<FileContent> {
  const flags = new Map<string, Issue[]>();
  const open = issues.filter((i) => !i.settled);
  for (const issue of open)
    for (const place of issue.places) {
      if (place.row === null) continue;
      const key = `${place.row}:${place.column ?? ""}`;
      flags.set(key, [...(flags.get(key) ?? []), issue]);
    }

  const wholeTable = (document: number, table: number) =>
    open.filter((i) => ["columns", "unit"].includes(i.kind) && i.places.some((p) => p.document === document && p.table === table)).map((i) => i.title);

  const body = rows.map((row, r): SheetRow => {
    const mark = (column: number | "") => (flags.has(`${r}:${column}`) ? { backgroundColor: HIGHLIGHT } : {});
    const reasons = new Set([...columns.keys(), "" as const].flatMap((c) => flags.get(`${r}:${c}`) ?? []).map((i) => i.title));
    return [
      number(row.document + 1),
      text(documents[row.document]!.label, mark("")),
      number(row.line),
      ...row.values.map((value, c) => {
        if (value?.number != null) return number(value.number, mark(c));
        return (columns[c]!.kind === "text" ? text : textInNumberColumn)(shownText(value), mark(c));
      }),
      text([...reasons, ...wholeTable(row.document, row.table)].join(" / ")),
    ];
  });
  return {
    sheet: SHEETS.collected,
    data: [head([...LEADING_HEADS, ...columns.map((c) => c.label), "확인할 점"], [0, 2, ...columns.flatMap((c, i) => (c.kind === "text" ? [] : [i + LEADING]))]), ...body],
    columns: [...LEADING_WIDTHS, ...columns.map((c) => ({ width: c.kind === "text" ? 18 : 14 })), { width: 44 }],
    stickyRowsCount: 1,
    orientation: "landscape",
    autoFilter: { from: { row: 1, column: 1 }, to: { row: rows.length + 1, column: columns.length + LEADING + 1 } },
  };
}

/** 위 줄과 합쳐진 금액 칸은 비워야 열을 더했을 때 합계가 맞는다. */
const shownText = (value: Value | null) => (value && !value.covered ? value.text : "");

function issueSheet({ issues, hints, documents, columns, rows }: Collection): Sheet<FileContent> {
  // 화면의 총액 옆에서 알린 것도 적는다. 받은 파일만 보는 사람은 그 알림을 볼 수 없다.
  const body = [...issues.filter((i) => !i.settled), ...hints].flatMap((issue) =>
    issue.places.map((place): SheetRow => {
      const address = place.row === null ? null : cellAddress(place.row, place.column);
      const line = lineOf({ documents, rows }, place);
      return [
        number(issue.id + 1),
        text(documents[place.document]!.label),
        line === null ? null : number(line),
        text(place.column === null ? "" : columns[place.column]!.label),
        text(issue.title, { wrap: true }),
        text(issue.detail, { wrap: true }),
        address
          ? ({ value: address, type: String, formula: `HYPERLINK("#'${SHEETS.collected}'!${address}","${address}")`, textColor: "#1F6B47", alignVertical: "top" } as CellObject)
          : null,
      ];
    }),
  );
  return {
    sheet: SHEETS.issues,
    data: [head(["번호", "원본 문서", "줄", "열", "확인할 곳", "설명", "바로 가기"], [0, 2]), ...body],
    columns: [{ width: 6 }, { width: 18 }, { width: 6 }, { width: 14 }, { width: 38 }, { width: 66 }, { width: 10 }],
    stickyRowsCount: 1,
    orientation: "landscape",
  };
}

function originalSheet({ columns, rows, documents }: Collection): Sheet<FileContent> {
  return {
    sheet: SHEETS.original,
    data: [
      head([...LEADING_HEADS, ...columns.map((c) => c.label)], [0, 2]),
      ...rows.map((row): SheetRow => [number(row.document + 1), text(documents[row.document]!.label), number(row.line), ...row.values.map((v) => text(v?.text ?? ""))]),
    ],
    columns: [...LEADING_WIDTHS, ...columns.map(() => ({ width: 18 }))],
    stickyRowsCount: 1,
    orientation: "landscape",
  };
}

function documentSheet({ columns, rows, documents, totals, issues }: Collection): Sheet<FileContent> {
  const last = rows.length + 1;
  const range = (letter: string) => `'${SHEETS.collected}'!$${letter}$2:$${letter}$${last}`;
  const total = (formula: string, value: number, more: Partial<CellObject> = {}) =>
    ({ value, type: Number, formula, format: NUMBER, alignVertical: "top", ...more }) as CellObject;
  // 엑셀에서 틀린 금액을 고치면 합계도 따라 바뀌도록, 우리가 만든 합계만 계산식으로 적는다.
  const usable = rows.length > 0 && totals.every((t) => t.value <= Number.MAX_SAFE_INTEGER && t.value >= Number.MIN_SAFE_INTEGER);

  const body = documents.map((doc, d): SheetRow => {
    const failure = issues.find((i) => (i.kind === "failed" || i.kind === "shape") && i.places[0]?.document === d);
    return [
      number(d + 1),
      text(doc.label),
      text(doc.name),
      text(STATUS[doc.status]),
      number(doc.rows),
      ...totals.map((t) => {
        const sum = rows.reduce((s, row) => (row.document === d ? s + (row.values[t.column]?.number ?? 0) : s), 0);
        // 이름으로 더하면 엑셀이 '1'과 '01', 'a'와 'A'를 같게 보고 섞는다. 그래서 문서 번호로 더한다.
        return usable ? total(`SUMIF(${range("A")},A${d + 2},${range(columnLetter(t.column + LEADING))})`, sum) : number(sum);
      }),
      text(failure ? `${failure.title}. ${failure.detail}` : doc.notes.join("\n"), { wrap: true }),
    ];
  });
  const sumRow: SheetRow = [
    null,
    text("합계", { fontWeight: "bold" }),
    null,
    null,
    number(rows.length, { fontWeight: "bold" }),
    ...totals.map((t) =>
      usable
        ? total(`SUM(${range(columnLetter(t.column + LEADING))})`, Number(t.value), { fontWeight: "bold" })
        : text(t.value.toString(), { fontWeight: "bold" }),
    ),
    null,
  ];
  // 고칠 때마다 줄어든다. 0이 되어야 합계에 모든 칸이 들어간 것이다. '-'만 적힌 칸은 없다는 뜻이라 세지 않는다.
  const leftOut: SheetRow = [
    null,
    text("숫자가 아니어서 빠진 칸"),
    null,
    null,
    null,
    ...totals.map((t) => {
      const letters = range(columnLetter(t.column + LEADING));
      return rows.length > 0 ? total(`SUMPRODUCT(ISTEXT(${letters})*(LEN(SUBSTITUTE(${letters},"-",""))>0))`, t.unread) : number(0);
    }),
    null,
  ];
  return {
    sheet: SHEETS.documents,
    data: [head(["문서 번호", "원본 문서", "파일 이름", "결과", "모은 줄", ...totals.map((t) => sumLabel(columns[t.column]!.label)), "맞춘 것 / 읽지 못한 이유"], [0, 4, ...totals.map((_, i) => i + 5)]), ...body, sumRow, leftOut],
    columns: [{ width: 10 }, { width: 24 }, { width: 34 }, { width: 20 }, { width: 10 }, ...totals.map(() => ({ width: 16 })), { width: 60 }],
    stickyRowsCount: 1,
    orientation: "landscape",
  };
}
