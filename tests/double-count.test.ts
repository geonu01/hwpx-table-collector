// 같은 돈을 말없이 두 번 더하지 않는지 본다. 더하기로 한 줄이나 표가 다른 줄이나 표의 합과 같으면,
// 확인할 곳(issues)에서 묻거나 총액 옆(hints)에서 알려야 한다. 줄의 이름이나 모양으로 예외를 두지 않는다.
import { describe, expect, test } from "vitest";
import { collect, tableId, type Choices, type Collection, type SourceDocument } from "../src/core/collect.ts";
import type { CellSpec } from "../src/samples/build-hwpx.ts";
import { tableFromSpec } from "../src/samples/preview.ts";

type Rows = (string | CellSpec)[][];
const documentOf = (...tables: Rows[]): SourceDocument => ({ name: "문서.hwpx", failure: null, tables: tables.map((rows, i) => tableFromSpec({ rows, widths: rows[0]!.map(() => 1) }, i + 1)) });
const run = (tables: Rows[], choices?: Choices) => collect([documentOf(...tables)], choices);
const totals = (c: Collection) => c.totals.map((t) => Number(t.value));
const open = (c: Collection) => c.issues.filter((i) => !i.settled);
const isTold = (c: Collection) => c.hints.length > 0 || open(c).some((i) => i.decision || i.kind === "total");
const w = (n: number) => `${n}`;

const QUOTE: Rows = [
  ["품명", "수량", "단가", "금액"],
  ["사무가구", "1식", "2,000,000", "2,000,000"],
  ["책상", "2", "700,000", "1,400,000"],
  ["의자", "2", "300,000", "600,000"],
  ["전산장비", "1식", "1,500,000", "1,500,000"],
  ["모니터", "3", "400,000", "1,200,000"],
  ["케이블", "3", "100,000", "300,000"],
];
const SUMMARY: Rows = [["구분", "예산액"], ["인건비", "3,000,000"], ["운영비", "2,000,000"], ["합계", "5,000,000"]];
const DETAIL: Rows = [["구분", "예산액"], ["급여", "2,500,000"], ["수당", "500,000"], ["임차료", "1,200,000"], ["통신비", "800,000"], ["합계", "5,000,000"]];
const FUNDS: Rows = [["사업", "사업비", "국비", "지방비"], ["도로 정비", "7,000,000", "4,200,000", "2,800,000"], ["1공구", "3,000,000", "1,800,000", "1,200,000"], ["2공구", "4,000,000", "2,400,000", "1,600,000"], ["공원 조성", "3,000,000", "1,800,000", "1,200,000"]];

describe("한 표 안에서", () => {
  test("묶음 제목에 '1식'과 단가가 있어도 표 전체가 묶음으로 나뉘면 제목을 빼고 묻는다", () => {
    for (const rows of [QUOTE, [...QUOTE, ["합계", "", "", "3,500,000"]]]) {
      const c = run([rows]);
      expect(totals(c)).toEqual([3_500_000]);
      expect(open(c).flatMap((i) => i.places.map((p) => p.y))).toEqual([1, 4]);
    }
  });

  test("일부 줄만 묶은 표는 금액 열끼리 비율이 같아도 총액 옆에서 알리고, 그 자리에서 뺄 수 있다", () => {
    const c = run([FUNDS]);
    expect([totals(c)[0], open(c).length]).toEqual([17_000_000, 0]);
    expect(c.hints.map((h) => [h.kind, h.places.map((p) => p.y)])).toEqual([["repeat", [1]]]);
    expect(c.hints[0]!.title).toBe("'도로 정비' 줄이 바로 아래 2줄의 합과 같습니다");
    expect(c.documents[0]!.status).toBe("ok");

    const [key] = c.hints[0]!.decision!.rows;
    const removed = run([FUNDS], { rows: { [key!]: "total" } });
    expect([totals(removed), removed.hints]).toEqual([[10_000_000, 6_000_000, 4_000_000], []]);
    const kept = run([FUNDS], { rows: { [key!]: "data" } });
    expect([totals(kept)[0], kept.hints]).toEqual([17_000_000, []]);
  });
});

describe("한 문서의 표 사이에서", () => {
  const [PAY, RUN] = [DETAIL.slice(0, 3), [DETAIL[0]!, ...DETAIL.slice(3, 5)]];

  test("총괄표의 줄마다 세부표에서 이어진 줄의 합과 같으면 총괄표를 빼고 묻는다", () => {
    const wide: Rows = [["구분", "산출근거", "예산액"], ...DETAIL.slice(1).map(([name, amount]): string[] => [name as string, "가", amount as string])];
    for (const tables of [[SUMMARY, DETAIL], [DETAIL, SUMMARY], [SUMMARY, wide], [SUMMARY, PAY, RUN]]) {
      const c = run(tables);
      expect(totals(c)).toEqual([5_000_000]);
      expect(c.rows).toHaveLength(4);
      expect(open(c).map((i) => [i.kind, i.decision!.role])).toEqual([["repeated-table", "total"]]);
    }
  });

  test("총괄표에만 있던 열은 총괄표와 함께 빠진다", () => {
    const c = run([[["구분", "예산액", "담당"], ["인건비", "3,000,000", "가"], ["운영비", "2,000,000", "나"]], DETAIL]);
    expect([c.columns.map((x) => x.label), totals(c), open(c).map((i) => i.kind)]).toEqual([["구분", "예산액"], [5_000_000], ["repeated-table"]]);
  });

  test("총괄표를 다시 넣거나 뺀 것을 되돌릴 수 있고, 정한 것은 더 묻지 않는다", () => {
    const [issue] = open(run([SUMMARY, DETAIL]));
    expect([issue!.title, issue!.decision!.tables]).toEqual(["표 1을 총괄표로 보고 뺐습니다", [1]]);
    const both = run([SUMMARY, DETAIL], { tables: { [tableId(0, 1)]: true } });
    expect([totals(both), open(both), both.hints]).toEqual([[10_000_000], [], []]);
    expect(both.issues.map((i) => [i.settled, i.decision!.role])).toEqual([[true, "data"]]);
    const out = run([SUMMARY, DETAIL], { tables: { [tableId(0, 1)]: false } });
    expect([totals(out), open(out)]).toEqual([[5_000_000], []]);
    expect(out.issues.map((i) => [i.settled, i.decision!.role])).toEqual([[true, "total"]]);
  });

  test("사용자가 세부표를 빼면 총괄표까지 빼지 않는다", () => {
    const c = run([SUMMARY, DETAIL], { tables: { [tableId(0, 2)]: false } });
    expect([totals(c), c.rows.length, open(c).length]).toEqual([[5_000_000], 2, 0]);
  });

  test("같은 돈을 다르게 나눈 두 표는 넣어 두고 묻는다", () => {
    const funds: Rows = [["구분", "예산액"], ["보조금", "4,100,000"], ["자부담", "900,000"]];
    const c = run([DETAIL, funds]);
    expect(totals(c)).toEqual([10_000_000]);
    expect(open(c).map((i) => [i.title, i.decision!.role])).toEqual([["표 1, 표 2의 합이 같습니다", "data"]]);
    expect(open(c)[0]!.places.map((p) => p.table)).toEqual([1, 2]);
  });

  test("합이 같은 표가 셋이면 하나만 남기도록 한 번에 묻는다", () => {
    const kit = (name: string): Rows => [["품명", "금액"], [`${name} 책상`, "200,000"], [`${name} 의자`, "130,000"]];
    const c = run([kit("가"), kit("나"), kit("다")]);
    expect(open(c).map((i) => i.decision!.tables)).toEqual([[1, 2]]);
    const one = run([kit("가"), kit("나"), kit("다")], { tables: { [tableId(0, 1)]: false, [tableId(0, 2)]: false } });
    expect([totals(one), open(one).length]).toEqual([[330_000], 0]);
  });

  test("세부표가 일부 항목에만 있으면 총괄표의 그 줄을 짚는다", () => {
    const summary: Rows = [...SUMMARY.slice(0, 3), ["예비비", "700,000"]];
    const one = run([summary, PAY]);
    expect([totals(one), open(one).length, one.hints.map((h) => h.title)]).toEqual([[8_700_000], 0, ["'인건비' 줄이 표 2의 합과 같습니다"]]);
    // 두 항목이 저마다 다른 표와 맞으면 우연으로 보기 어렵다.
    const two = run([summary, PAY, RUN]);
    expect(open(two).map((i) => [i.title, i.places.slice(0, 2).map((p) => p.y)])).toEqual([["'인건비', '운영비' 줄의 내역이 표 2, 표 3에 또 있는 것 같습니다", [1, 2]]]);
    const removed = run([summary, PAY, RUN], { rows: Object.fromEntries(open(two)[0]!.decision!.rows.map((id) => [id, "total" as const])) });
    expect([totals(removed), open(removed).length, removed.hints.length]).toEqual([[5_700_000], 0, 0]);
  });

  test("총괄표나 세부표에만 있는 항목이 있어 합이 달라도 총괄 줄을 짚는다", () => {
    const summary = SUMMARY.slice(0, 3);
    const detail: Rows = [["구분", "예산액"], ["급여", "2,300,000"], ["수당", "700,000"], ["임차료", "1,250,000"], ["통신비", "750,000"]];
    const inSummary = run([[...summary, ["예비비", "500,000"]], detail]);
    const inDetail = run([summary, [...detail, ["홍보비", "900,000"]]]);
    const oneTable = run([[...summary, ...detail.slice(1)]]);
    for (const c of [inSummary, inDetail, oneTable]) {
      expect(open(c).map((i) => [i.kind, i.places.filter((p) => p.y !== null).map((p) => p.y)])).toEqual([["repeat", [1, 2]]]);
      const rows = Object.fromEntries(open(c)[0]!.decision!.rows.map((id) => [id, "data" as const]));
      expect(open(run([[...summary, ...detail.slice(1)]], { rows }))).toEqual([]);
    }
  });

  test("합이 다른 표끼리는 아무 말도 하지 않는다", () => {
    const c = run([DETAIL, [["구분", "예산액"], ["홍보비", "310,000"], ["교육비", "470,000"], ["합계", "780,000"]]]);
    expect([totals(c), c.issues, c.hints]).toEqual([[5_780_000], [], []]);
  });
});

describe("알리는 말", () => {
  test("맞는 합계가 적혀 있으면 우연히 같은 금액을 알리지 않는다", () => {
    const rows: Rows = [["품명", "규격", "금액"], ["책상", "가", "300"], ["의자", "나", "100"], ["선반", "다", "200"], ["화분", "라", "50"], ["조명", "마", "70"], ["멀티탭", "바", "70"]];
    expect(run([rows]).hints.map((h) => h.kind)).toEqual(["repeat", "twins"]);
    expect(run([[...rows, ["합계", "", "790"]]]).hints).toEqual([]);
    expect(run([[...rows, [{ text: "합계금액: 790원", w: 3 }]]]).hints).toEqual([]);
  });

  test("금액이 같은 줄이 이어지면 한 표에 한 번만 알린다", () => {
    const fees: Rows = [["이름", "참가비"], ...Array.from({ length: 40 }, (_, i) => [`사람 ${i}`, "20,000"])];
    const c = run([fees]);
    expect(c.hints.map((h) => [h.kind, h.title, h.places.length])).toEqual([["twins", "'사람 0', '사람 1', '사람 2' 등 40줄의 금액이 같습니다", 1]]);
    const kept = run([fees], { rows: { [c.hints[0]!.decision!.rows[0]!]: "data" } });
    expect(kept.hints).toEqual([]);
  });

  test("알림의 번호는 확인할 곳에 이어지고, 받은 엑셀에도 적힌다", async () => {
    const { buildExcel, SHEETS } = await import("../src/core/excel.ts");
    const { default: readExcelFile } = await import("read-excel-file/node");
    const c = run([[...FUNDS, ["", "50,000", "30,000", "20,000"]]]);
    expect([...c.issues, ...c.hints].map((i) => i.id)).toEqual([...c.issues, ...c.hints].map((_, i) => i));
    const sheets = await readExcelFile(Buffer.from(await buildExcel(c)));
    const lines = sheets.find((s) => s.sheet === SHEETS.issues)!.data.map((row) => row.join(" "));
    expect(lines.some((line) => line.includes("'도로 정비' 줄이 바로 아래 2줄의 합과 같습니다"))).toBe(true);
  });
});

// 모양을 하나씩 막는 것으로는 네 번이나 부족했다. 묶음과 총괄표를 무작위로 섞어, 총액이 틀렸는데 말이 없는 표가 없는지 본다.
const HEADS = { 견적: ["품명", "수량", "단가", "금액"], 예산: ["구분", "예산액"], 재원: ["사업", "사업비", "국비", "지방비"], 집행: ["구분", "예산액", "집행액"], 인원: ["구분", "인원", "1인당 금액", "금액"] };
type Kind = keyof typeof HEADS;
interface Item { amount: number; spent: number; count: number }

function generator(seed: number) {
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const between = (low: number, high: number) => low + Math.floor(random() * (high - low + 1));
  const item = (): Item => {
    const count = between(1, 5);
    const amount = count * between(1, 60) * 10_000;
    return { amount, count, spent: Math.round((amount * random()) / 1000) * 1000 };
  };
  const line = (kind: Kind, name: string, { amount, count, spent }: Item): string[] =>
    ({ 견적: [name, `${count}`, w(amount / count), w(amount)], 예산: [name, w(amount)], 재원: [name, w(amount), w(amount * 0.6), w(amount * 0.4)], 집행: [name, w(amount), w(spent)], 인원: [name, `${count}`, w(Math.round(amount / count)), w(amount)] })[kind];
  const sum = (items: Item[], count = 1): Item => ({ amount: items.reduce((s, i) => s + i.amount, 0), spent: items.reduce((s, i) => s + i.spent, 0), count });
  /** 묶음과 묶이지 않은 줄이 섞인 표. 제목은 위나 아래에 있고 두 겹일 수도 있다. */
  const grouped = (kind: Kind, isAbove: boolean, loose: number, depth: number) => {
    const rows: string[][] = [];
    const items: Item[] = [];
    const add = (into: Item[]) => {
      into.push(item());
      rows.push(line(kind, `세부 ${rows.length}`, into.at(-1)!));
    };
    const group = (level: number): Item[] => {
      const at = rows.length;
      const inside: Item[] = [];
      for (let i = between(1, 4); i > 0; i--) level > 1 ? inside.push(...group(level - 1)) : add(inside);
      rows.splice(isAbove ? at : rows.length, 0, line(kind, `묶음 ${rows.length}`, sum(inside, kind === "인원" ? 7 : 1)));
      return inside;
    };
    for (let g = between(1, 4); g > 0; g--) {
      items.push(...group(depth));
      while (random() < loose) add(items);
    }
    return { rows, items };
  };
  return { random, between, item, line, sum, grouped };
}

const mainOf = (c: Collection) => Number(c.totals.find((t) => /^(금액|예산액|사업비)$/.test(c.columns[t.column]!.key))!.value);

test.each(Object.keys(HEADS) as Kind[])("무작위로 섞은 묶음 표에서 같은 돈을 말없이 두 번 더하지 않는다: %s", (kind) => {
  const { random, between, line, sum, grouped } = generator(kind.charCodeAt(0));
  for (let t = 0; t < 800; t++) {
    const { rows, items } = grouped(kind, random() < 0.5, random() < 0.5 ? 0.5 : 0, between(1, 2));
    const truth = sum(items);
    const c = run([[HEADS[kind], ...rows, ...(random() < 0.3 ? [["합계", ...line(kind, "", truth).slice(1)]] : [])]]);
    if (mainOf(c) !== truth.amount) expect(isTold(c), `${mainOf(c)} 실제 ${truth.amount} ${JSON.stringify(rows)}`).toBe(true);
  }
}, 60_000);

test.each(["견적", "예산", "재원", "집행"] as Kind[])("총괄표와 세부표가 섞인 문서에서 같은 돈을 말없이 두 번 더하지 않는다: %s", (kind) => {
  const { random, between, item, line, sum } = generator(kind.charCodeAt(0) + 7);
  let wrong = 0;
  for (let t = 0; t < 800; t++) {
    const parts = Array.from({ length: between(2, 3) }, () => Array.from({ length: between(2, 4) }, item));
    const table = (name: string, items: Item[]): Rows => [HEADS[kind], ...items.map((i, n) => line(kind, `${name} ${n}`, i)), ...(random() < 0.5 ? [["합계", ...line(kind, "", sum(items)).slice(1)]] : [])];
    const summary = table("항목", parts.map((p) => sum(p)));
    // 세부표가 한 개이거나, 항목마다 있거나, 일부 항목에만 있다.
    const details = [[table("세부", parts.flat())], parts.map((p) => table("세부", p)), parts.slice(1).map((p) => table("세부", p))][between(0, 2)]!;
    const truth = sum(parts.flat()).amount;
    const c = run(random() < 0.5 ? [summary, ...details] : [...details, summary]);
    if (mainOf(c) === truth) continue;
    wrong += 1;
    expect(isTold(c), `${mainOf(c)} 실제 ${truth}`).toBe(true);
  }
  // 세부표가 일부 항목에만 있는 문서만 답을 기다린다.
  expect(wrong).toBeLessThan(800 * 0.4);
}, 60_000);
