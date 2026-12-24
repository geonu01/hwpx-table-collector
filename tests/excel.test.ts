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

interface XmlCell {
  /** 엑셀 표시 형식. '@'이면 숫자를 입력해도 글자로 저장된다. */
  format: string;
  quoted: boolean;
  isText: boolean;
  formula: string | null;
}

/** 시트 XML에서 칸마다의 서식을 읽는다. 판독 라이브러리는 서식을 알려 주지 않는다. */
function cellsOf(xml: Record<string, string>, sheetIndex: number): Map<string, XmlCell> {
  const styles = xml["xl/styles.xml"]!;
  const custom = new Map([...styles.matchAll(/<numFmt numFmtId="(\d+)" formatCode="([^"]*)"/g)].map((m) => [m[1]!, m[2]!]));
  const builtIn: Record<string, string> = { "0": "General", "3": "#,##0", "49": "@" };
  const formats = [.../<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/.exec(styles)![1]!.matchAll(/<xf ([^>]*?)\/?>/g)].map(([, attributes]) => {
    const id = /numFmtId="(\d+)"/.exec(attributes!)?.[1] ?? "0";
    return { format: custom.get(id) ?? builtIn[id] ?? id, quoted: /quotePrefix="1"/.test(attributes!) };
  });
  const sheet = xml[`xl/worksheets/sheet${sheetIndex + 1}.xml`]!;
  return new Map(
    [...sheet.matchAll(/<c r="([A-Z]+\d+)"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)].map(([, address, attributes, inner = ""]) => {
      const style = Number(/ s="(\d+)"/.exec(attributes!)?.[1] ?? 0);
      return [address!, { ...formats[style]!, isText: / t="(s|inlineStr|str)"/.test(attributes!), formula: /<f(?: [^>]*)?>([^<]*)<\/f>/.exec(inner)?.[1] ?? null }];
    }),
  );
}

/** 엑셀의 SUMIF와 SUM을 흉내 내 계산식이 실제로 무엇을 더하는지 본다. SUMIF는 대소문자를 가리지 않고 '01'과 1을 같게 본다. */
function evaluate(formula: string, sheets: Sheets, here: string): number {
  const at = (sheet: string, address: string) => {
    const [, letters, row] = /^\$?([A-Z]+)\$?(\d+)$/.exec(address)!;
    return sheets[sheet]![Number(row) - 1]?.[[...letters!].reduce((n, l) => n * 26 + l.charCodeAt(0) - 64, 0) - 1] ?? null;
  };
  const range = (text: string) => {
    const [, sheet, column, from, to] = /^'([^']+)'!\$?([A-Z]+)\$?(\d+):\$?[A-Z]+\$?(\d+)$/.exec(text)!;
    return Array.from({ length: Number(to) - Number(from) + 1 }, (_, i) => at(sheet!, `${column}${Number(from) + i}`));
  };
  const sum = (values: unknown[]) => values.reduce<number>((s, v) => (typeof v === "number" ? s + v : s), 0);
  const parts = /^(SUMIF|SUM)\((.*)\)$/.exec(formula)!;
  const list = parts[2]!.split(",");
  if (parts[1] === "SUM") return sum(range(list[0]!));
  const same = (v: unknown) => (v !== null && v !== "" && !Number.isNaN(Number(v)) ? String(Number(v)) : String(v).toLowerCase());
  const wanted = same(at(here, list[1]!));
  const values = range(list[2]!);
  return sum(range(list[0]!).map((v, i) => (same(v) === wanted ? values[i] : null)));
}

const samples = async () => collect(await readFiles(sampleFiles().map((f) => file(f.name, f.bytes))));

describe("내려받은 엑셀을 다시 읽으면", () => {
  test("모은 표의 모든 칸이 화면의 값과 같다", async () => {
    const collection = await samples();
    const { sheets } = await reopen(collection);
    expect(Object.keys(sheets)).toEqual(Object.values(SHEETS));

    const [head, ...body] = sheets[SHEETS.collected]!;
    expect(head).toEqual(["문서 번호", "원본 문서", "줄", ...collection.columns.map((c) => c.label), "확인할 점"]);
    expect(body).toHaveLength(collection.rows.length);
    collection.rows.forEach((row, r) => {
      const expected = row.values.map((v) => v?.number ?? (v?.text || null));
      expect(body[r]!.slice(3, -1)).toEqual(expected);
    });
  });

  test("원문 시트는 문서에 적힌 글자와 같고 자리도 같다", async () => {
    const collection = await samples();
    const { sheets } = await reopen(collection);
    sheets[SHEETS.original]!.slice(1).forEach((line, r) => {
      expect(line.slice(3)).toEqual(collection.rows[r]!.values.map((v) => v?.text || null));
    });
  });

  test("금액 열을 더하면 화면의 합계가 나온다", async () => {
    const collection = await samples();
    const { sheets } = await reopen(collection);
    const at = sheets[SHEETS.collected]![0]!.indexOf("금액");
    const sum = sheets[SHEETS.collected]!.slice(1).reduce((s, row) => s + (typeof row[at] === "number" ? row[at] : 0), 0);
    expect(BigInt(sum)).toBe(collection.totals[0]!.value);
    expect(sheets[SHEETS.documents]!.find((row) => row[1] === "합계")![5]).toBe(sum);
  });

  test("확인할 곳이 빠짐없이 있고 가리키는 칸이 맞다", async () => {
    const collection = await samples();
    const { sheets } = await reopen(collection);
    const lines = sheets[SHEETS.issues]!.slice(1);
    expect(lines).toHaveLength(collection.issues.flatMap((i) => i.places).length);
    const unread = lines.find((l) => l[4] === "금액을 숫자로 읽지 못했습니다")!;
    expect(unread[6]).toBe("I16");
    expect(sheets[SHEETS.collected]![15]![8]).toBe("567,000원(예정)");
  });
});

describe("엑셀에서 고칠 때", () => {
  // 실제 Excel에서 칸에 입력해 본 결과는 공개 전 점검에 따로 남겼다. 여기서는 그 결과를 가르는 서식을 지킨다.
  test("금액·수량 열은 읽지 못한 칸과 빈 칸도 숫자 서식이라, 숫자를 입력하면 숫자로 저장된다", async () => {
    const collection = await samples();
    const { xml } = await reopen(collection);
    const cells = cellsOf(xml, 0);
    collection.rows.forEach((row, r) =>
      collection.columns.forEach((column, c) => {
        const cell = cells.get(cellAddress(r, c));
        if (column.kind === "text") {
          if (row.values[c]?.text) expect(cell).toMatchObject({ format: "@", isText: true });
        } else if (row.values[c]) expect(cell!.format).toMatch(/^#,##0/);
      }),
    );
    expect(cells.get("I16")).toMatchObject({ isText: true, quoted: true });
    expect(cells.get("G15")!.format).toMatch(/^#,##0/); // 비어 있던 수량
  });

  test("문서별 합계는 이름이 비슷한 문서끼리 섞이지 않는다", async () => {
    const names = ["신청서_1", "신청서_01", "신청서_a", "신청서_A", "신청서_*", "신청서_=1"];
    const one = await documentsOf(...names.map((_, i) => ({ rows: [["코드", "내용", "금액"], [`C${i}`, "가", String((i + 1) * 1000)]] })));
    const collection = collect(one.map((d, i) => ({ ...d, name: `${names[i]}.hwpx` })));
    const { sheets, xml } = await reopen(collection);
    const cells = cellsOf(xml, 3);
    names.forEach((_, d) => {
      const address = `F${d + 2}`;
      expect(sheets[SHEETS.documents]![d + 1]![5]).toBe((d + 1) * 1000);
      expect(evaluate(cells.get(address)!.formula!, sheets, SHEETS.documents)).toBe((d + 1) * 1000);
    });
  });

  test("예시 문서의 모든 합계 계산식이 화면의 값과 같다", async () => {
    const collection = await samples();
    const { sheets, xml } = await reopen(collection);
    const formulas = [...cellsOf(xml, 3)].filter(([, c]) => c.formula && /^SUM(IF)?\(/.test(c.formula));
    expect(formulas).toHaveLength(collection.documents.length + 1);
    collection.documents.forEach((_, d) => {
      const sum = collection.rows.reduce((s, row) => (row.document === d ? s + (row.values[5]?.number ?? 0) : s), 0);
      const formula = formulas.find(([address]) => address === `F${d + 2}`)![1].formula!;
      expect(evaluate(formula, sheets, SHEETS.documents)).toBe(sum);
    });
    expect(evaluate(formulas.at(-1)![1].formula!, sheets, SHEETS.documents)).toBe(7_081_000);
  });

  test("합계에 들어가지 않은 글자 칸이 몇 개인지 엑셀에도 적는다", async () => {
    const { sheets } = await reopen(await samples());
    expect(sheets[SHEETS.documents]!.find((row) => row[1] === "숫자가 아니어서 빠진 칸")![5]).toBe(1);
  });
});

describe("계산식처럼 보이는 글자", () => {
  const tricky = ["=1+1", "+cmd", "@SUM(A1)", "-2000", "'작은따옴표", "\u200b=HYPERLINK(\"http://x\")", "0012", "a<b & \"c\"", "_x000D_"];

  test("실행되지 않고 모양도 바뀌지 않는다", async () => {
    const collection = collect(await documentsOf({ rows: [["코드", "내용", "금액"], ...tricky.map((v, i) => [`C${i}`, v, "=9*9"])] }));
    const { sheets, xml } = await reopen(collection);
    for (const sheet of [SHEETS.collected, SHEETS.original]) {
      expect(sheets[sheet]!.slice(1).map((row) => row[4])).toEqual(tricky);
      expect(sheets[sheet]!.slice(1).map((row) => row[5])).toEqual(tricky.map(() => "=9*9"));
    }
    expect(collection.totals[0]).toMatchObject({ value: 0n, unread: tricky.length });

    // 칸을 열었다 닫기만 해도 식으로 바뀌지 않으려면 텍스트 서식이거나 작은따옴표 표시가 있어야 한다.
    for (const [, cell] of [...cellsOf(xml, 0), ...cellsOf(xml, 2)]) if (cell.isText) expect(cell.format === "@" || cell.quoted || cell.format === "General").toBe(true);
    for (let r = 0; r < tricky.length; r++) expect(cellsOf(xml, 0).get(cellAddress(r, 2))).toMatchObject({ quoted: true, isText: true, formula: null });

    // 계산식은 우리가 적은 바로 가기와 합계뿐이다.
    const formulas = Object.values(xml).flatMap((x) => [...x.matchAll(/<f(?: [^>]*)?>([^<]*)<\/f>/g)].map((m) => m[1]));
    expect(formulas.length).toBeGreaterThan(0);
    for (const f of formulas) expect(f).toMatch(/^(HYPERLINK\("#|SUM\(|SUMIF\(|SUMPRODUCT\(ISTEXT\()'모은 표'!/);
    expect(Object.keys(xml).filter((name) => /externalLink|vba|embeddings/i.test(name))).toEqual([]);
  });

  test("음수 금액은 숫자로 남는다", async () => {
    const collection = collect(await documentsOf({ rows: [["코드", "내용", "금액"], ["C1", "정정", "-2,000"], ["C2", "감액", "△50,000"]] }));
    const { sheets } = await reopen(collection);
    expect(sheets[SHEETS.collected]!.slice(1).map((row) => row[5])).toEqual([-2000, -50_000]);
    expect(sheets[SHEETS.original]!.slice(1).map((row) => row[5])).toEqual(["-2,000", "△50,000"]);
  });
});

test("엑셀 한 칸보다 긴 글자는 잘랐다고 적는다", async () => {
  const collection = collect(await documentsOf({ rows: [["코드", "내용", "금액"], ["C1", "가".repeat(40_000), "1"]] }));
  const { sheets } = await reopen(collection);
  const cell = String(sheets[SHEETS.collected]![1]![4]);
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
  expect([cellAddress(0, 0), cellAddress(4, 23), cellAddress(0, 24), cellAddress(9, null)]).toEqual(["D2", "AA6", "AB2", "B11"]);
});
