// 모은 결과를 엑셀 파일 한 개로 만든다.
// 문서에서 온 글자는 전부 '텍스트' 형식으로 적는다. '=1+1'이나 '-2000'이 적혀 있어도
// 계산식으로 실행되지 않고, 작은따옴표를 붙이지 않으므로 모양도 바뀌지 않는다.
import writeExcelFile, { type CellObject, type Row as SheetRow, type Sheet } from "write-excel-file/universal-single-thread";
import type { FileContent } from "write-excel-file/universal-single-thread";
import type { Collection, Issue, Value } from "./collect.ts";

export const SHEETS = { collected: "모은 표", issues: "확인할 곳", original: "원문", documents: "문서별 결과" } as const;

const FONT = "맑은 고딕";
const HIGHLIGHT = "#FFF1A6";
const HEAD = { fontWeight: "bold", backgroundColor: "#E6EFE9", bottomBorderStyle: "thin", bottomBorderColor: "#8FA89A", alignVertical: "center", height: 24 } as const;
const STATUS = { ok: "정상", check: "확인할 곳 있음", skipped: "모으지 않음", failed: "읽지 못함" } as const;

/** 엑셀 한 칸에 들어가는 글자 수 */
const CELL_LIMIT = 32_767;
const CUT_MARK = " …(길어서 자름)";

type CellInput = CellObject | null;

function text(value: string, more: Partial<CellObject> = {}): CellInput {
  if (!value) return Object.keys(more).length > 0 ? ({ value: "", type: String, ...more } as CellObject) : null;
  const kept = value.length > CELL_LIMIT ? value.slice(0, CELL_LIMIT - CUT_MARK.length) + CUT_MARK : value;
  return { value: kept, type: String, format: "@", alignVertical: "top", indent: 1, wrap: kept.includes("\n"), ...more } as CellObject;
}

const number = (value: number, more: Partial<CellObject> = {}) =>
  ({ value, type: Number, format: "#,##0", alignVertical: "top", ...more }) as CellObject;

/** 제목 줄. numeric에 적은 열은 아래 숫자와 같이 오른쪽에 맞춘다. */
const head = (labels: string[], numeric: number[] = []): SheetRow =>
  labels.map((label, i) => ({ value: label, type: String, ...(numeric.includes(i) ? { align: "right" } : { align: "left", indent: 1 }), ...HEAD }) as CellObject);

function columnLetter(index: number): string {
  let letters = "";
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) letters = String.fromCharCode(65 + ((n - 1) % 26)) + letters;
  return letters;
}

/** '모은 표'와 '원문'은 칸 자리가 같다. 앞의 두 열은 원본 문서와 줄 번호다. */
const LEADING = 2;
export const cellAddress = (row: number, column: number | null) => `${columnLetter(column === null ? 0 : column + LEADING)}${row + 2}`;

export async function buildExcel(result: Collection): Promise<ArrayBuffer> {
  const sheets: Sheet<FileContent>[] = [collectedSheet(result), issueSheet(result), originalSheet(result), documentSheet(result)];
  return writeExcelFile(sheets, { fontFamily: FONT, fontSize: 10 }).toArrayBuffer();
}

function collectedSheet({ columns, rows, issues, documents }: Collection): Sheet<FileContent> {
  const flags = new Map<string, Issue[]>();
  for (const issue of issues)
    for (const place of issue.places) {
      if (place.row === null) continue;
      const key = `${place.row}:${place.column ?? ""}`;
      flags.set(key, [...(flags.get(key) ?? []), issue]);
    }

  const wholeTable = (document: number, table: number) =>
    issues.filter((i) => ["columns", "unit"].includes(i.kind) && i.places.some((p) => p.document === document && p.table === table)).map((i) => i.title);

  const body = rows.map((row, r): SheetRow => {
    const mark = (column: number | "") => (flags.has(`${r}:${column}`) ? { backgroundColor: HIGHLIGHT } : {});
    const reasons = new Set([...columns.keys(), "" as const].flatMap((c) => flags.get(`${r}:${c}`) ?? []).map((i) => i.title));
    return [
      text(documents[row.document]!.label, mark("")),
      number(row.line),
      ...row.values.map((value, c) => (value?.number != null ? number(value.number, mark(c)) : text(shownText(value), mark(c)))),
      text([...reasons, ...wholeTable(row.document, row.table)].join(" / ")),
    ];
  });
  return {
    sheet: SHEETS.collected,
    data: [head(["원본 문서", "줄", ...columns.map((c) => c.label), "확인할 점"], [1, ...columns.flatMap((c, i) => (c.kind === "text" ? [] : [i + LEADING]))]), ...body],
    columns: [{ width: 18 }, { width: 6 }, ...columns.map((c) => ({ width: c.kind === "text" ? 18 : 14 })), { width: 44 }],
    stickyRowsCount: 1,
    orientation: "landscape",
    autoFilter: { from: { row: 1, column: 1 }, to: { row: rows.length + 1, column: columns.length + LEADING + 1 } },
  };
}

/** 위 줄과 합쳐진 금액 칸은 비워야 열을 더했을 때 합계가 맞는다. */
const shownText = (value: Value | null) => (value && !value.covered ? value.text : "");

function issueSheet({ issues, documents, columns, rows }: Collection): Sheet<FileContent> {
  const body = issues.flatMap((issue) =>
    issue.places.map((place): SheetRow => {
      const address = place.row === null ? null : cellAddress(place.row, place.column);
      return [
        number(issue.id + 1),
        text(documents[place.document]!.label),
        place.row === null ? null : number(rows[place.row]!.line),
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
      head(["원본 문서", "줄", ...columns.map((c) => c.label)], [1]),
      ...rows.map((row): SheetRow => [text(documents[row.document]!.label), number(row.line), ...row.values.map((v) => text(v?.text ?? ""))]),
    ],
    columns: [{ width: 18 }, { width: 6 }, ...columns.map(() => ({ width: 18 }))],
    stickyRowsCount: 1,
    orientation: "landscape",
  };
}

function documentSheet({ columns, rows, documents, totals, issues }: Collection): Sheet<FileContent> {
  const last = rows.length + 1;
  const range = (letter: string) => `'${SHEETS.collected}'!$${letter}$2:$${letter}$${last}`;
  const total = (formula: string, value: number, more: Partial<CellObject> = {}) =>
    ({ value, type: Number, formula, format: "#,##0", alignVertical: "top", ...more }) as CellObject;
  // 엑셀에서 틀린 금액을 고치면 합계도 따라 바뀌도록, 우리가 만든 합계만 계산식으로 적는다.
  const usable = rows.length > 0 && totals.every((t) => t.value <= Number.MAX_SAFE_INTEGER && t.value >= Number.MIN_SAFE_INTEGER);

  const body = documents.map((doc, d): SheetRow => {
    const failure = issues.find((i) => (i.kind === "failed" || i.kind === "shape") && i.places[0]?.document === d);
    return [
      text(doc.label),
      text(doc.name),
      text(STATUS[doc.status]),
      number(doc.rows),
      ...totals.map((t) => {
        const sum = rows.reduce((s, row) => (row.document === d ? s + (row.values[t.column]?.number ?? 0) : s), 0);
        // SUMIF는 이름 속 *, ?, = 같은 글자를 조건으로 읽는다. 그런 이름이면 값만 적는다.
        const plain = !usable || /[*?~<>=]/.test(doc.label);
        return plain ? number(sum) : total(`SUMIF(${range("A")},A${d + 2},${range(columnLetter(t.column + LEADING))})`, sum);
      }),
      text(failure ? `${failure.title}. ${failure.detail}` : doc.notes.join("\n"), { wrap: true }),
    ];
  });
  const sumRow: SheetRow = [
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
  return {
    sheet: SHEETS.documents,
    data: [head(["원본 문서", "파일 이름", "결과", "모은 줄", ...totals.map((t) => `${columns[t.column]!.label} 합계`), "맞춘 것 / 읽지 못한 이유"], [3, ...totals.map((_, i) => i + 4)]), ...body, sumRow],
    columns: [{ width: 18 }, { width: 34 }, { width: 16 }, { width: 10 }, ...totals.map(() => ({ width: 16 })), { width: 60 }],
    stickyRowsCount: 1,
    orientation: "landscape",
  };
}
