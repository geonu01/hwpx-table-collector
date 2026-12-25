// 사용자가 답한 뒤에도 총액이 말없이 바뀌지 않는지 본다. 답하지 않은 줄과 표는 다른 답 때문에 들어오거나 빠지지 않고,
// 아직 답하지 않은 물음은 다른 답 때문에 사라지지 않아야 한다.
import { describe, expect, test } from "vitest";
import { collect, rowId, tableId, type Choices, type Collection, type Issue, type SourceDocument } from "../src/core/collect.ts";
import { tableFromSpec } from "../src/samples/preview.ts";

type Rows = string[][];
const documentOf = (...tables: Rows[]): SourceDocument => ({ name: "문서.hwpx", failure: null, tables: tables.map((rows, i) => tableFromSpec({ rows, widths: rows[0]!.map(() => 1) }, i + 1)) });
const total = (c: Collection) => Number(c.totals[0]?.value ?? 0n);
const open = (c: Collection) => c.issues.filter((i) => !i.settled);
const told = (c: Collection) => [...open(c), ...c.hints];
const notes = (c: Collection) => c.documents.flatMap((d) => d.notes).join("\n");
const included = (c: Collection) => c.documents.flatMap((d, i) => d.tables.filter((t) => t.included).map((t) => tableId(i, t.no)));
/** 화면에서 단추를 누른 것과 같은 답 */
const answer = ({ rows = {}, tables = {} }: Choices, { places, decision }: Issue, role: "data" | "total"): Choices => ({
  rows: { ...rows, ...Object.fromEntries(decision!.rows.map((id) => [id, role])) },
  tables: { ...tables, ...Object.fromEntries((decision!.tables ?? []).map((no) => [tableId(places[0]!.document, no), role === "data"])) },
});
const off = (...tables: number[]): Choices => ({ tables: Object.fromEntries(tables.map((no) => [tableId(0, no), false])) });
const without = (...rows: [number, number][]): Choices => ({ rows: Object.fromEntries(rows.map(([table, y]) => [rowId(0, table, y), "total" as const])) });

const BUDGET = ["구분", "예산액"];
const SUMMARY: Rows = [["품명", "수량", "단가", "금액"], ["사무용품", "1식", "500,000", "500,000"], ["가구", "1식", "800,000", "800,000"]];
const DETAIL: Rows = [
  ["품명", "수량", "단가", "금액"],
  ["펜", "10", "10,000", "100,000"],
  ["펜", "10", "10,000", "100,000"],
  ["종이", "10", "30,000", "300,000"],
  ["책상", "2", "250,000", "500,000"],
  ["의자", "3", "100,000", "300,000"],
];

describe("줄을 빼거나 다시 넣어도", () => {
  const document = [documentOf(SUMMARY, DETAIL)];

  test("빼 둔 총괄표는 돌아오지 않고, 총액은 그 줄의 금액만큼만 준다", () => {
    const before = collect(document);
    const twins = before.hints.find((i) => i.kind === "twins")!;
    expect(total(before)).toBe(1_300_000);
    const removed = answer({}, twins, "total");
    const after = collect(document, removed);
    expect([total(after), included(after)]).toEqual([1_200_000, ["0:2"]]);
    expect(open(after).map((i) => [i.title, i.decision!.role])).toEqual([["표 1을 총괄표로 보고 뺐습니다", "total"]]);
    // 표 2에서 뺀 줄이 있으므로 지금 더한 값도 함께 적는다.
    expect(open(after)[0]!.detail).toContain("지금은 표 2에서 1,200,000원을 더했습니다");
    expect(total(collect(document, answer(removed, twins, "data")))).toBe(1_300_000);
  });

  test("답하지 않은 소계는 자료로 바뀌지 않는다", () => {
    const rows = [["품명", "금액"], ["펜", "100"], ["펜", "100"], ["종이", "300"], ["강남 합계", "500"], ["책상", "700"], ["의자", "150"]];
    const before = collect([documentOf(rows)]);
    const after = collect([documentOf(rows)], without([1, 1]));
    expect([total(before), total(after)]).toEqual([1350, 1250]);
    expect(open(after).map((i) => i.title)).toEqual(["적힌 소계가 줄의 합과 다릅니다"]);
  });
});

describe("표를 빼거나 다시 넣어도", () => {
  const summary = [BUDGET, ["인건비", "3,000,000"], ["운영비", "2,000,000"]];
  const pay = [BUDGET, ["급여", "2,300,000"], ["수당", "700,000"]];
  const run = [BUDGET, ["임차료", "1,250,000"], ["통신비", "750,000"]];

  test("세부표 하나를 빼면 총액은 그 표만큼만 줄고, 총괄표는 빠져 있다고 알린다", () => {
    const c = collect([documentOf(summary, pay, run)], off(3));
    expect([total(c), included(c)]).toEqual([3_000_000, ["0:2"]]);
    expect(open(c).map((i) => i.title)).toEqual(["표 1을 총괄표로 보고 뺐습니다"]);
    expect(open(c)[0]!.detail).toContain("지금은 표 2에서 3,000,000원을 더했습니다. 표 3은 직접 뺐습니다");
    expect(open(c)[0]!.detail).not.toContain("만 더했습니다");
    expect(total(collect([documentOf(summary, pay, run)], { tables: { "0:3": true } }))).toBe(5_000_000);
  });

  test("세부표를 모두 빼면 총괄표를 대신 더하고 총액 옆에서 알린다", () => {
    const cases: [Rows[], number[]][] = [[[summary, [...pay, ...run.slice(1)]], [2]], [[summary, pay, run], [2, 3]]];
    for (const [tables, gone] of cases) {
      const c = collect([documentOf(...tables)], off(...gone));
      expect([total(c), included(c), open(c)]).toEqual([5_000_000, ["0:1"], []]);
      expect(c.hints.map((h) => [h.kind, h.decision!.tables, h.decision!.role])).toEqual([["instead", [1], "data"]]);
      expect(c.hints[0]!.title).toBe(`${gone.map((no) => `표 ${no}`).join(", ")}${gone.length > 1 ? "을" : "를"} 빼서 총괄표인 표 1을 대신 더했습니다`);
      expect([...told(c).map((i) => i.detail), notes(c)].join()).not.toMatch(/만 더했습니다|보고 뺐습니다/);
      const none = collect([documentOf(...tables)], answer(off(...gone), c.hints[0]!, "total"));
      expect([total(none), none.rows.length]).toEqual([0, 0]);
    }
  });

  test("같은 돈을 적은 다른 표가 남아 있으면 총괄표를 대신 넣지 않는다", () => {
    const funds = [BUDGET, ["보조금", "4,100,000"], ["자부담", "900,000"]];
    const tables = [summary, [...pay, ...run.slice(1)], funds];
    expect(total(collect([documentOf(...tables)]))).toBe(10_000_000);
    const c = collect([documentOf(...tables)], off(2));
    expect([total(c), included(c)]).toEqual([5_000_000, ["0:3"]]);
  });

  test("총괄표가 두 겹이어도 하나씩만 대신 들어오고, 무엇을 더했는지 바르게 적는다", () => {
    const detail = [BUDGET, ["급여", "2,000,000"], ["상여", "300,000"], ["수당", "700,000"], ["임차료", "1,250,000"], ["통신비", "400,000"], ["수도료", "350,000"]];
    const tables = [summary, [BUDGET, ["봉급", "2,300,000"], ["수당", "700,000"], ["임차료", "1,250,000"], ["공과금", "750,000"]], detail];
    const first = collect([documentOf(...tables)]);
    expect([total(first), included(first)]).toEqual([5_000_000, ["0:3"]]);
    for (const issue of open(first)) expect(issue.detail).toContain("세부 내역인 표 3만 더했습니다");
    const c = collect([documentOf(...tables)], off(3));
    expect([total(c), included(c)]).toEqual([5_000_000, ["0:2"]]);
    expect(included(collect([documentOf(...tables)], off(2, 3)))).toEqual(["0:1"]);
  });

  test("다른 표의 열이 금액인지는 달라지지 않는다", () => {
    // '지원금'은 이름만으로는 금액인지 알 수 없어 적힌 숫자를 함께 본다. 표가 하나 빠지면 볼 숫자가 줄어든다.
    const one = [["이름", "지원금"], ["김가", "300,000"]];
    const two = [["이름", "지원금"], ["이나", "450,000"]];
    expect(total(collect([documentOf(one, two)]))).toBe(750_000);
    expect(total(collect([documentOf(one, two)], off(2)))).toBe(300_000);
    // '가격'은 수량이나 금액 열이 따로 있으면 단가로 본다.
    const price = [["품명", "가격"], ["펜", "1,000"], ["종이", "2,000"]];
    const priced = [["품명", "가격", "수량", "금액"], ["책상", "5,000", "2", "10,000"], ["의자", "3,000", "1", "3,000"]];
    const labels = (c: Collection) => c.totals.map((t) => c.columns[t.column]!.label);
    expect(labels(collect([documentOf(price, priced)]))).toEqual(["금액"]);
    expect(labels(collect([documentOf(price, priced)], off(2)))).toEqual([]);
  });

  test("새로 넣은 표가 이미 더한 표의 세부 내역이면 어느 것도 말없이 빼지 않고 묻는다", () => {
    const wide = [["항목명", "비고", "예산액"], ["급여", "", "2,300,000"], ["수당", "", "700,000"], ["임차료", "", "1,250,000"], ["통신비", "", "750,000"]];
    const base = [["구분", "부서", "기간", "예산액"], ["인건비", "총무", "1년", "3,000,000"], ["운영비", "총무", "1년", "2,000,000"]];
    const before = collect([documentOf(base, wide)]);
    expect([total(before), included(before)]).toEqual([5_000_000, ["0:1"]]);
    const c = collect([documentOf(base, wide)], { tables: { "0:2": true } });
    expect(total(c)).toBe(10_000_000);
    expect(open(c).filter((i) => i.kind === "repeated-table").map((i) => [i.title, i.decision!.role])).toEqual([["표 1, 표 2의 합이 같습니다", "data"]]);
  });
});

describe("아직 답하지 않은 물음은 다른 답 때문에 사라지지 않는다", () => {
  test("묶음 제목의 세부 줄을 하나 빼도 제목을 계속 알린다", () => {
    const rows = [BUDGET, ["홍보", "170"], ["운영", "500"], ["펜", "100"], ["펜", "100"], ["종이", "300"], ["교육", "90"]];
    const before = collect([documentOf(rows)]);
    expect(before.hints.map((h) => h.kind)).toEqual(["repeat", "twins"]);
    const c = collect([documentOf(rows)], answer({}, before.hints[1]!, "total"));
    expect(total(before) - total(c)).toBe(100);
    expect(c.hints.map((h) => h.title)).toEqual(["'운영' 줄이 바로 아래 3줄의 합과 같았습니다"]);
    expect(collect([documentOf(rows)], without([1, 2], [1, 3])).hints).toEqual([]);
  });

  test("합이 같다고 물은 표에서 줄을 하나 빼도 계속 묻는다", () => {
    const detail = [BUDGET, ["급여", "200"], ["급여", "200"], ["임차료", "350"]];
    const funds = [BUDGET, ["보조금", "610"], ["자부담", "140"]];
    const c = collect([documentOf(detail, funds)], without([1, 1]));
    expect(total(c)).toBe(1300);
    expect(open(c).map((i) => [i.title, i.decision!.tables])).toEqual([["표 1, 표 2의 합이 같았습니다", [2]]]);
  });

  test("세부 내역이 따로 있는 총괄 줄도 계속 묻는다", () => {
    const summary = [BUDGET, ["인건비", "500"], ["운영비", "900"], ["예비비", "70"]];
    const tables = [summary, [BUDGET, ["급여", "200"], ["급여", "200"], ["수당", "100"]], [BUDGET, ["임차료", "650"], ["통신비", "250"]]];
    const c = collect([documentOf(...tables)], without([2, 1]));
    expect(open(c).map((i) => i.decision!.rows)).toEqual([[rowId(0, 1, 1), rowId(0, 1, 2)]]);
    // 세부표 하나를 끄면 그 항목은 한 번만 더해지므로 나머지 항목만 묻는다.
    const one = collect([documentOf(...tables)], { ...without([2, 1]), ...off(3) });
    expect(told(one).filter((i) => i.kind === "repeat").map((i) => i.decision!.rows)).toEqual([[rowId(0, 1, 1)]]);
  });

  test("적힌 합계에 없는 줄도 계속 묻는다", () => {
    const rows = [["품명", "금액"], ["책상", "700"], ["의자", "280"], ["합계", "980"], ["배송", "900"]];
    const c = collect([documentOf(rows)], without([1, 1]));
    expect(open(c).map((i) => i.kind).sort()).toEqual(["total", "uncovered"]);
    expect(open(c).find((i) => i.kind === "uncovered")!.detail).toContain("모은 줄의 합은 1,180원입니다");
  });
});

// 사람이 고른 보기로는 순서와 모양을 다 볼 수 없다. 총괄표와 세부표, 묶음, 두 번 적은 줄을 무작위로 섞고 답도 무작위로 한다.
describe("무작위로 답해도", () => {
  interface Line { name: string; amount: number; details?: number[] }
  let seed = 20261225;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const between = (low: number, high: number) => low + Math.floor(random() * (high - low + 1));
  const pick = <T>(list: T[]) => list[between(0, list.length - 1)]!;

  /** 총괄표와 세부표가 있는 문서. 세부 줄에는 두 번 적힌 줄이, 항목 앞에는 제목 줄이, 표 끝에는 합계가 있을 수 있다. */
  function makeDocument(): { tables: Line[][]; source: SourceDocument } {
    const amount = () => pick([between(1, 9) * 100_000, between(1, 40) * 10_000, between(1, 300) * 1000]);
    const items = Array.from({ length: between(2, 4) }, (_, n) => {
      const amounts = Array.from({ length: between(1, 4) }, amount);
      if (amounts.length > 1 && random() < 0.4) amounts[1] = amounts[0]!;
      return { name: `항목${n}`, amounts, sum: amounts.reduce((s, v) => s + v, 0) };
    });
    const [hasSum, hasHeads] = [random() < 0.3, random() < 0.3];
    const close = (lines: Line[], all: number) => (hasSum ? [...lines, { name: "합계", amount: all }] : lines);
    const all = items.reduce((s, i) => s + i.sum, 0);
    const linesOf = (item: (typeof items)[number]): Line[] => [...(hasHeads ? [{ name: item.name, amount: item.sum }] : []), ...item.amounts.map((v, n) => ({ name: `${item.name} 세부${n}`, amount: v }))];
    const extra = random() < 0.2 ? [{ name: "예비비", amount: amount() }] : [];
    const summary = close([...items.map((i) => ({ name: i.name, amount: i.sum })), ...extra], all + (extra[0]?.amount ?? 0));
    const details = random() < 0.5 ? [close(items.flatMap(linesOf), all)] : items.map((i) => close(linesOf(i), i.sum));
    const tables = [...(random() < 0.85 ? [summary] : []), ...details];
    if (random() < 0.2) tables.reverse();
    return { tables, source: documentOf(...tables.map((lines) => [BUDGET, ...lines.map((l) => [l.name, l.amount.toLocaleString("en-US")])])) };
  }

  test("답한 줄과 표만큼만 총액이 바뀌고, 순서를 바꾸거나 되돌려도 같다", async () => {
    const { buildExcel, SHEETS } = await import("../src/core/excel.ts");
    const { default: readExcelFile } = await import("read-excel-file/node");
    let swapped = 0;
    for (let t = 0; t < 300; t++) {
      const documents = Array.from({ length: random() < 0.2 ? 2 : 1 }, makeDocument);
      const sources = documents.map((d) => d.source);
      const amountOf = (id: string) => {
        const [d, no, y] = id.split(":").map(Number) as [number, number, number];
        return documents[d]!.tables[no - 1]![y - 1]!.amount;
      };
      const idsIn = (c: Collection) => new Set(c.rows.map((r) => rowId(r.document, r.table, r.y)));
      const tableOf = (id: string) => id.split(":").slice(0, 2).join(":");
      const everyTable = documents.flatMap((d, i) => d.tables.map((_, n) => tableId(i, n + 1)));
      const first = collect(sources);
      /** 처음에 자료로 본 줄. 빼 둔 총괄표의 줄까지 알려면 표를 모두 넣어 본다. */
      const data = idsIn(collect(sources, { tables: Object.fromEntries(everyTable.map((id) => [id, true])) }));

      let choices: Choices = {};
      let now = first;
      const log: string[] = [];
      for (let step = 0; step < 4; step++) {
        const questions = [...now.issues, ...now.hints].filter((i) => i.decision);
        if (questions.length > 0 && random() < 0.75) {
          const question = pick(questions);
          const role = pick(["data", "total"] as const);
          choices = answer(choices, question, role);
          log.push(`${question.title} → ${role}`);
        } else {
          const id = pick(everyTable);
          choices = { ...choices, tables: { ...choices.tables, [id]: !included(now).includes(id) } };
          log.push(`${id} ${choices.tables![id] ? "켜기" : "끄기"}`);
        }
        now = collect(sources, choices);
        const shown = () => JSON.stringify({ log, documents: documents.map((d) => d.tables.map((l) => l.map((x) => `${x.name} ${x.amount}`))), told: told(now).map((i) => i.title) });

        const tables = new Set(included(now));
        for (const id of everyTable) {
          const isOn = choices.tables?.[id] ?? included(first).includes(id);
          if (tables.has(id) === isOn) continue;
          // 답하지 않은 표가 들어오는 것은 세부표를 모두 뺐을 때의 총괄표뿐이고, 그때는 반드시 알린다.
          swapped += 1;
          expect(now.hints.some((h) => h.kind === "instead" && h.decision!.tables!.some((no) => tableId(h.places[0]!.document, no) === id)), shown()).toBe(true);
          expect(tables.has(id) && choices.tables?.[id] === undefined, shown()).toBe(true);
        }
        const expected = [...new Set([...data, ...Object.keys(choices.rows ?? {})])].filter((id) => tables.has(tableOf(id)) && (choices.rows?.[id] ?? "data") === "data");
        expect([...idsIn(now)].sort(), shown()).toEqual(expected.sort());
        expect(total(now), shown()).toBe(expected.reduce((s, id) => s + amountOf(id), 0));

        // 빠져 있는 총괄표와, 세부 내역만 더했다는 말은 지금도 사실이어야 한다.
        for (const issue of told(now)) {
          const [, only] = /세부 내역인 ((?:표 \d+(?:, )?)+)만 더했습니다/.exec(issue.detail) ?? [];
          for (const no of only?.match(/\d+/g) ?? []) expect(tables.has(tableId(issue.places[0]!.document, Number(no))), shown()).toBe(true);
          for (const no of issue.decision?.tables ?? []) expect(tables.has(tableId(issue.places[0]!.document, no)), shown()).toBe(issue.decision!.role === "data");
          const own = new Set(issue.decision?.rows ?? []);
          for (const id of own) expect(idsIn(now).has(id), shown()).toBe(issue.decision!.role === "data");
        }

        if (t % 15 === 0 && step === 3 && now.rows.length > 0) {
          const sheets = await readExcelFile(Buffer.from(await buildExcel(now)));
          const sheet = (name: string) => sheets.find((s) => s.sheet === name)!.data;
          const collected = sheet(SHEETS.collected);
          const at = collected[0]!.indexOf("예산액");
          expect(collected.slice(1).reduce((s, row) => s + Number(row[at] ?? 0), 0)).toBe(total(now));
          const report = sheet(SHEETS.documents);
          expect(report.slice(1, sources.length + 1).reduce((s, row) => s + Number(row[5]), 0)).toBe(total(now));
          expect(report[sources.length + 1]![5]).toBe(total(now));
          report.slice(1, sources.length + 1).forEach((row, d) => expect(row.at(-1) ?? "").toBe(now.documents[d]!.notes.join("\n")));
          expect(sheet(SHEETS.issues).length - 1).toBe(told(now).flatMap((i) => i.places).length);
        }
      }
      // 답을 모두 되돌리면 처음과 같다. 답한 순서는 결과에 남지 않는다.
      const restored = Object.fromEntries(Object.keys(choices.rows ?? {}).map((id) => [id, data.has(id) ? ("data" as const) : ("total" as const)]));
      const tables = Object.fromEntries(Object.keys(choices.tables ?? {}).map((id) => [id, included(first).includes(id)]));
      expect(total(collect(sources, { rows: restored, tables })), log.join(" / ")).toBe(total(first));
    }
    expect(swapped).toBeGreaterThan(10);
  }, 60_000);
});
