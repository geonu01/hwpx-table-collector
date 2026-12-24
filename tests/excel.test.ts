import { strFromU8, unzipSync } from "fflate";
import readExcelFile from "read-excel-file/universal-single-thread";
import { describe, expect, test } from "vitest";
import { collect, type Collection } from "../src/core/collect.ts";
import { buildExcel, cellAddress, SHEETS } from "../src/core/excel.ts";
import { readFiles } from "../src/core/read-files.ts";
import { sampleFiles } from "../src/samples/documents.ts";
import { documentsOf, file } from "./helpers.ts";

type Sheets = Record<string, (string | number | boolean | Date | null)[][]>;

/** 만든 라이브러리와 다른 판독기로 다시 읽는다. */
async function reopen(collection: Collection): Promise<{ sheets: Sheets; xml: Record<string, string> }> {
  const bytes = await buildExcel(collection);
  const sheets = await readExcelFile(bytes, { trim: false });
  const files = unzipSync(new Uint8Array(bytes));
  return {
    sheets: Object.fromEntries(sheets.map((s) => [s.sheet, s.data])) as Sheets,
    xml: Object.fromEntries(Object.entries(files).map(([name, data]) => [name, strFromU8(data)])),
  };
}

const samples = async () => collect(await readFiles(sampleFiles().map((f) => file(f.name, f.bytes))));

describe("내려받은 엑셀을 다시 읽으면", () => {
  test("모은 표의 모든 칸이 화면의 값과 같다", async () => {
    const collection = await samples();
    const { sheets } = await reopen(collection);
    expect(Object.keys(sheets)).toEqual(Object.values(SHEETS));

    const [head, ...body] = sheets[SHEETS.collected]!;
    expect(head).toEqual(["원본 문서", "줄", ...collection.columns.map((c) => c.label), "확인할 점"]);
    expect(body).toHaveLength(collection.rows.length);
    collection.rows.forEach((row, r) => {
      const expected = row.values.map((v) => v?.number ?? (v?.text || null));
      expect(body[r]!.slice(2, -1)).toEqual(expected);
    });
  });

  test("원문 시트는 문서에 적힌 글자와 같고 자리도 같다", async () => {
    const collection = await samples();
    const { sheets } = await reopen(collection);
    sheets[SHEETS.original]!.slice(1).forEach((line, r) => {
      expect(line.slice(2)).toEqual(collection.rows[r]!.values.map((v) => v?.text || null));
    });
  });

  test("금액 열을 더하면 화면의 합계가 나온다", async () => {
    const collection = await samples();
    const { sheets } = await reopen(collection);
    const at = sheets[SHEETS.collected]![0]!.indexOf("금액");
    const sum = sheets[SHEETS.collected]!.slice(1).reduce((s, row) => s + (typeof row[at] === "number" ? row[at] : 0), 0);
    expect(BigInt(sum)).toBe(collection.totals[0]!.value);
    expect(sheets[SHEETS.documents]!.at(-1)![4]).toBe(sum);
  });

  test("확인할 곳이 빠짐없이 있고 가리키는 칸이 맞다", async () => {
    const collection = await samples();
    const { sheets } = await reopen(collection);
    const lines = sheets[SHEETS.issues]!.slice(1);
    expect(lines).toHaveLength(collection.issues.flatMap((i) => i.places).length);
    const unread = lines.find((l) => l[4] === "금액을 숫자로 읽지 못했습니다")!;
    expect(unread[6]).toBe("H16");
    expect(sheets[SHEETS.collected]![15]![7]).toBe("567,000원(예정)");
  });
});

describe("계산식처럼 보이는 글자", () => {
  const tricky = ["=1+1", "+cmd", "@SUM(A1)", "-2000", "'작은따옴표", "\u200b=HYPERLINK(\"http://x\")", "0012", "a<b & \"c\"", "_x000D_"];

  test("실행되지 않고 모양도 바뀌지 않는다", async () => {
    const collection = collect(await documentsOf({ rows: [["코드", "내용", "금액"], ...tricky.map((v, i) => [`C${i}`, v, "=9*9"])] }));
    const { sheets, xml } = await reopen(collection);
    for (const sheet of [SHEETS.collected, SHEETS.original]) {
      expect(sheets[sheet]!.slice(1).map((row) => row[3])).toEqual(tricky);
      expect(sheets[sheet]!.slice(1).map((row) => row[4])).toEqual(tricky.map(() => "=9*9"));
    }
    expect(collection.totals[0]).toMatchObject({ value: 0n, unread: tricky.length });

    // 계산식은 우리가 적은 바로 가기와 합계뿐이다.
    const formulas = Object.values(xml).flatMap((x) => [...x.matchAll(/<f(?: [^>]*)?>([^<]*)<\/f>/g)].map((m) => m[1]));
    expect(formulas.length).toBeGreaterThan(0);
    for (const f of formulas) expect(f).toMatch(/^(HYPERLINK\("#|SUM\(|SUMIF\()'모은 표'!/);
    expect(Object.keys(xml).filter((name) => /externalLink|vba|embeddings/i.test(name))).toEqual([]);
  });

  test("음수 금액은 숫자로 남는다", async () => {
    const collection = collect(await documentsOf({ rows: [["코드", "내용", "금액"], ["C1", "정정", "-2,000"], ["C2", "감액", "△50,000"]] }));
    const { sheets } = await reopen(collection);
    expect(sheets[SHEETS.collected]!.slice(1).map((row) => row[4])).toEqual([-2000, -50_000]);
    expect(sheets[SHEETS.original]!.slice(1).map((row) => row[4])).toEqual(["-2,000", "△50,000"]);
  });
});

test("엑셀 한 칸보다 긴 글자는 잘랐다고 적는다", async () => {
  const collection = collect(await documentsOf({ rows: [["코드", "내용", "금액"], ["C1", "가".repeat(40_000), "1"]] }));
  const { sheets } = await reopen(collection);
  const cell = String(sheets[SHEETS.collected]![1]![3]);
  expect(cell).toHaveLength(32_767);
  expect(cell).toMatch(/길어서 자름\)$/);
});

test("모은 줄이 없어도 이유를 담은 엑셀이 나온다", async () => {
  const collection = collect(await readFiles([file("a.hwp", new Uint8Array([1]))]));
  const { sheets } = await reopen(collection);
  expect(sheets[SHEETS.collected]).toHaveLength(1);
  expect(sheets[SHEETS.documents]![1]).toContain("읽지 못함");
});

test("칸 주소는 Z를 넘어도 맞다", () => {
  expect([cellAddress(0, 0), cellAddress(4, 23), cellAddress(0, 24), cellAddress(9, null)]).toEqual(["C2", "Z6", "AA2", "A11"]);
});
