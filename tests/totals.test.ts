// 합계 줄을 자료로 더하면 총액이 부풀고, 자료를 합계로 빼면 총액이 줄어든다.
// 어느 쪽이든 조용히 일어나면 안 된다. 확실하면 처리하고, 아니면 반드시 확인할 곳에 올라와야 한다.
import { describe, expect, test } from "vitest";
import { collect, type Choices, type Collection } from "../src/core/collect.ts";
import type { CellSpec } from "../src/samples/build-hwpx.ts";
import { tableFromSpec } from "../src/samples/preview.ts";
import { documentsOf } from "./helpers.ts";

type Rows = (string | CellSpec)[][];
const run = async (rows: Rows, choices?: Choices, before = "") => collect(await documentsOf({ rows, before }), choices);
const total = (c: Collection) => Number(c.totals.at(-1)!.value);
const open = (c: Collection) => c.issues.filter((i) => !i.settled);
/** 합계인지 물어본 줄의 [원본 줄 번호, 지금 처리] */
const asked = (c: Collection) => open(c).flatMap((i) => (i.decision ? i.places.map((p) => [p.y, i.decision!.role]) : []));

const HEAD = ["품명", "수량", "금액"];
const two: Rows = [HEAD, ["책상", "2", "1,000,000"], ["의자", "4", "500,000"]];

describe("합계를 뜻하는 이름", () => {
  test.each([
    "합계", "합계금액", "합계(원)", "합계:", "총액", "합 계 (VAT 포함)", "계(A+B)", "Total", "총 합계", "총계", "합계액", "총금액", "【합계】", "(합계)",
    "* 합계 *", "소계", "누계", "합계 금액(부가세 별도)", "GRAND TOTAL", "Sub-total", "sum", "총 2건", "합계 2건", "전체 합계", "가구 소계", "합\n계", "계 :",
  ])("'%s' 줄은 더하지 않는다", async (name) => {
    for (const label of [[{ text: name, w: 2 }, { text: "1,500,000", x: 2 }], [name, "", "1,500,000"], [name, "6", "1,500,000"]]) {
      const c = await run([...two, label]);
      expect(total(c)).toBe(1_500_000);
      expect(c.rows).toHaveLength(2);
      expect(open(c)).toEqual([]);
    }
  });

  test("이름이 금액 바로 왼쪽의 수량 칸에 있어도 알아챈다", async () => {
    const c = await run([...two, ["", "합계", "1,500,000"]]);
    expect([total(c), c.rows.length, open(c).length]).toEqual([1_500_000, 2, 0]);
  });

  test("적힌 합계가 틀리면 빼고 알린다", async () => {
    const c = await run([...two, [{ text: "합계금액", w: 2 }, { text: "1,600,000", x: 2 }]]);
    expect(total(c)).toBe(1_500_000);
    expect(open(c).map((i) => i.kind)).toEqual(["total"]);
  });

  test("묶음마다 적힌 소계가 틀려도 알린다", async () => {
    const c = await run([["부서", "품명", "금액"], ["총무", "가", "100"], ["총무", "나", "200"], ["총무", "소계", "350"], ["영업", "다", "400"], ["영업", "라", "500"], ["영업", "소계", "900"]]);
    expect(total(c)).toBe(1200);
    expect(open(c).map((i) => [i.kind, i.places[0]!.y])).toEqual([["total", 3]]);
  });
});

describe("처음 보는 이름", () => {
  test.each(["전체", "결제하실 금액", "이번 달 사용분", "총 비용", "순공사비", "Amount due"])("'%s'이라도 앞줄들의 합이면 빼고 물어본다", async (name) => {
    for (const label of [[{ text: name, w: 2 }, { text: "1,500,000", x: 2 }], [name, "", "1,500,000"], [name, "6", "1,500,000"]]) {
      const c = await run([...two, label]);
      expect(total(c)).toBe(1_500_000);
      expect(asked(c)).toEqual([[3, "total"]]);
    }
  });

  test("이름이 아예 없이 금액만 적힌 줄", async () => {
    const c = await run([...two, ["", "", "1,500,000"]]);
    expect(total(c)).toBe(1_500_000);
    expect(asked(c)).toEqual([[3, "total"]]);
  });

  test("자료가 한 줄뿐일 때", async () => {
    const c = await run([HEAD, ["책상", "2", "1,000,000"], [{ text: "전체", w: 2 }, { text: "1,000,000", x: 2 }]]);
    expect(total(c)).toBe(1_000_000);
    expect(asked(c)).toEqual([[2, "total"]]);
  });

  test("맨 위에 있을 때", async () => {
    const c = await run([HEAD, ["전체", "", "1,500,000"], ...two.slice(1)]);
    expect(total(c)).toBe(1_500_000);
    expect(asked(c)).toEqual([[1, "total"]]);
  });

  test("계산이 틀렸거나 읽지 못한 값이 섞여 맞춰 볼 수 없어도 조용히 더하지 않는다", async () => {
    const wrong = await run([...two, [{ text: "결제하실 금액", w: 2 }, { text: "1,600,000", x: 2 }]]);
    expect(asked(wrong)).toEqual([[3, "total"]]);
    const unread = await run([HEAD, ["책상", "2", "1,000,000"], ["의자", "4", "미정"], [{ text: "결제하실 금액", w: 2 }, { text: "1,500,000", x: 2 }]]);
    expect(asked(unread)).toEqual([[3, "total"]]);
    const plain = await run([...two, ["결제하실 금액", "", "1,600,000"]]);
    expect(asked(plain)).toEqual([[3, "data"]]);
  });

  test("묶음마다 있을 때: 아래 줄을 묶은 제목 줄", async () => {
    const budget: Rows = [["구분", "예산"], ["인건비", "3,000"], ["급여", "2,000"], ["수당", "1,000"], ["운영비", "900"], ["임차료", "500"], ["통신비", "400"]];
    const c = await run(budget);
    expect(total(c)).toBe(3900);
    expect(asked(c)).toEqual([[1, "total"], [4, "total"]]);
    // 이름이 합계가 아닌 줄을 뺀 것이므로, 적힌 합계와 맞아도 알리기는 한다.
    const stated = await run([...budget, ["합계", "3,900"]]);
    expect([total(stated), asked(stated)]).toEqual([3900, [[1, "total"], [4, "total"]]]);
  });

  test("묶음마다 있을 때: 위 줄을 묶은 줄과 전체를 묶은 줄", async () => {
    const c = await run([["구분", "예산"], ["급여", "2,000"], ["수당", "1,000"], ["인건비", "3,000"], ["임차료", "500"], ["통신비", "400"], ["운영비", "900"], ["올해 예산", "3,900"]]);
    expect(total(c)).toBe(3900);
    expect(asked(c)).toEqual([[3, "total"], [6, "total"], [7, "total"]]);
  });

  test("한 줄짜리 묶음의 소계도 앞에 다른 소계가 있었으면 물어본다", async () => {
    const c = await run([["부서", "품명", "금액"], ["총무", "가", "4,440"], ["", "", "4,440"], ["영업", "나", "4,810"], ["영업", "모아서", "4,810"]]);
    expect(asked(c)).toEqual([[2, "total"], [4, "data"]]);
  });

  test("견적서처럼 공급가액, 부가세, 합계가 이어질 때", async () => {
    const wide = (text: string, amount: string) => [{ text, w: 2 }, { text: amount, x: 2 }];
    const c = await run([...two, wide("공급가액", "1,500,000"), wide("부가세", "150,000"), wide("합계금액", "1,650,000")]);
    expect(total(c)).toBe(1_650_000);
    expect(c.rows.map((r) => r.values[0]!.text)).toEqual(["책상", "의자", "부가세"]);
    expect(open(c)).toEqual([]);
  });
});

describe("적힌 합계와 총액이 다르면 알린다", () => {
  const notes = (c: Collection) => c.documents[0]!.notes.join("\n");

  test("합계 뒤에 자료를 더한 표: 넣어 두고, 합계에 없는 줄이라고 알린다", async () => {
    for (const extra of ["900,000", "980,000", "50,000"]) {
      const c = await run([HEAD, ["책상", "2", "700,000"], ["의자", "1", "280,000"], ["합계", "", "980,000"], ["배송 설치비", "1", extra]]);
      expect(total(c)).toBe(980_000 + Number(extra.replaceAll(",", "")));
      expect(open(c).map((i) => [i.kind, i.places.map((p) => p.y)])).toEqual([["uncovered", [4]]]);
      expect(notes(c)).not.toMatch(/배송 설치비/);
    }
  });

  test("합계 뒤의 줄이 앞줄과 수량, 금액까지 같아도 자료로 둔다", async () => {
    const c = await run([HEAD, ["현수막", "3", "36,000"], ["합계금액", "", "36,000"], ["배너", "3", "36,000"]]);
    expect([total(c), open(c).map((i) => i.kind)]).toEqual([72_000, ["uncovered"]]);
  });

  test("줄을 더하고 합계를 안 고친 표: 자료를 빼지 않고, 적힌 합계가 다르다고 알린다", async () => {
    const c = await run([["항목", "금액"], ["강사비", "300,000"], ["교재", "200,000"], ["다과", "500,000"], ["합계", "500,000"]]);
    expect([total(c), c.rows.length]).toEqual([1_000_000, 3]);
    expect(open(c).map((i) => i.kind)).toContain("total");
    expect(notes(c)).not.toMatch(/줄의 합이 같습니다/);
    // 수량까지 우연히 맞아도 마찬가지다.
    expect(total(await run([HEAD, ["가", "1", "100"], ["나", "2", "200"], ["다", "3", "300"], ["합계", "3", "300"]]))).toBe(600);
  });

  test("뒤에 붙은 줄까지 더한 합계가 또 있으면 알릴 것이 없다", async () => {
    const c = await run([["항목", "금액"], ["강사비", "300,000"], ["교재", "200,000"], ["합계", "500,000"], ["부가세", "50,000"], ["총계", "550,000"]]);
    expect([total(c), open(c).length]).toEqual([550_000, 0]);
  });

  test("합계에 없는 줄을 사용자가 정하면 더 묻지 않는다", async () => {
    const rows: Rows = [HEAD, ["책상", "2", "700,000"], ["의자", "1", "280,000"], ["합계", "", "980,000"], ["배송", "1", "900,000"]];
    const key = (await run(rows)).issues[0]!.decision!.rows[0]!;
    const kept = await run(rows, { rows: { [key]: "data" } });
    expect([total(kept), open(kept).length]).toEqual([1_880_000, 0]);
    const removed = await run(rows, { rows: { [key]: "total" } });
    expect([total(removed), open(removed).length]).toEqual([980_000, 0]);
  });

  test("금액 칸이 비고 칸과 합쳐져 있어도 금액으로 읽어 견준다", async () => {
    const rows = (sum: string): Rows => [["품명", "금액", "비고"], ["책상", { text: "1,000,000", w: 2 }], ["의자", "500,000", "교체"], ["합계", { text: sum, w: 2 }]];
    const right = await run(rows("1,500,000"));
    expect([total(right), open(right).length]).toEqual([1_500_000, 0]);
    expect(open(await run(rows("1,600,000"))).map((i) => i.kind)).toEqual(["total"]);
  });

  test("금액에 읽지 못한 칸이 있으면 수량이 맞아도 같다고 적지 않는다", async () => {
    const c = await run([HEAD, ["책상", "2", "미정"], ["의자", "3", "500,000"], ["합계", "5", "1,500,000"]]);
    expect(notes(c)).not.toMatch(/줄의 합이 같습니다/);
  });

  test("표를 가로지르는 줄에 적힌 금액도 말없이 지나치지 않는다", async () => {
    const across = (text: string) => run([...two, [{ text, w: 3 }]]);
    expect(open(await across("합계금액: 1,500,000원"))).toEqual([]);
    expect(open(await across("합계금액: 1,650,000원 (VAT 포함)")).map((i) => i.kind)).toEqual(["total"]);
    expect(open(await across("배송비 3,000원 별도")).map((i) => i.kind)).toEqual(["content"]);
    expect(open(await across("※ 2027. 1. 4.까지 납품"))).toEqual([]);
  });

  test("누계가 줄의 합과 다르면 알린다", async () => {
    const wrong = await run([["월", "금액"], ["1월", "1,000"], ["2월", "2,000"], ["누계", "9,000"]]);
    expect([total(wrong), open(wrong).map((i) => i.kind)]).toEqual([3000, ["total"]]);
    const right = await run([["월", "금액"], ["1월", "1,000"], ["2월", "2,000"], ["누계", "3,000"]]);
    expect([total(right), open(right).length]).toEqual([3000, 0]);
  });
});

describe("'강남 합계'처럼 다른 말이 붙은 합계 이름", () => {
  test("합으로 확인되면 빼고, 아니면 넣어 두고 묻는다", async () => {
    const pay: Rows = [["항목", "금액"], ["급여총액", "3,000,000"], ["4대보험", "미정"], ["퇴직금", "500,000"]];
    const c = await run(pay);
    expect([total(c), asked(c)]).toEqual([3_500_000, [[1, "data"]]]);
    const group = await run([["지점", "금액"], ["강남 가", "60"], ["강남 나", "40"], ["강남 합계", "100"], ["서초 다", "250"], ["서초 합계", "250"], ["합계", "350"]]);
    expect([total(group), group.rows.length, open(group).length]).toEqual([350, 3, 0]);
  });

  test("묶음 합계만 있는 표는 그 줄들이 자료다", async () => {
    const parts: Rows = [["지점", "금액"], ["강남 합계", "100"], ["서초 합계", "200"], ["송파 합계", "300"]];
    const c = await run(parts);
    expect([total(c), c.rows.length]).toEqual([600, 3]);
    // 같은 사정의 줄은 한 번에 묻는다.
    expect(open(c)).toHaveLength(1);
    expect(asked(c)).toEqual([[1, "data"], [2, "data"], [3, "data"]]);
    const stated = await run([...parts, ["합계", "600"]]);
    expect([total(stated), stated.rows.length, open(stated).length]).toEqual([600, 3, 0]);
  });
});

describe("품목이 한 줄뿐일 때", () => {
  test.each(["견적금액", "총 견적가", "계약금액", "여기까지"])("금액이 같은 끝줄 '%s'을 묻는다", async (name) => {
    const c = await run([["항목", "금액"], ["강사비", "300,000"], [name, "300,000"]]);
    expect(asked(c).map(([y]) => y)).toEqual([2]);
    const priced = await run([["품명", "수량", "단가", "금액"], ["책상", "2", "500,000", "1,000,000"], [name, "2", "500,000", "1,000,000"]]);
    expect(asked(priced).map(([y]) => y)).toEqual([2]);
  });
});

describe("진짜 자료를 합계로 빼지 않는다", () => {
  test("이름에 합계와 비슷한 글자가 들어간 물건", async () => {
    const goods = ["총계정원장", "벽시계", "온도계", "소계량컵", "Total 엔진오일", "합계기록지", "계산기", "계량기", "총무팀 간식", "Summer 티셔츠"];
    const c = await run([HEAD, ...goods.map((g, i) => [g, "1", String(1000 + i * 37)])]);
    expect(c.rows).toHaveLength(goods.length);
    expect(open(c)).toEqual([]);
  });

  test("구분이나 비고가 '계'인데 품명이 있는 줄은 넣어 두고 물어본다", async () => {
    const c = await run([["구분", "품명", "금액", "비고"], ["계", "저울", "300", ""], ["소계", "눈금자", "50", ""], ["", "모종", "70", "계"]]);
    expect(c.rows).toHaveLength(3);
    expect(total(c)).toBe(420);
    expect(asked(c)).toEqual([[1, "data"], [2, "data"], [3, "data"]]);
  });

  test("우연히 앞줄들의 합과 같은 보통 줄은 넣어 두고 물어본다", async () => {
    const c = await run([HEAD, ["가", "5", "100"], ["나", "7", "200"], ["다", "1", "300"]]);
    expect(total(c)).toBe(600);
    expect(asked(c)).toEqual([[3, "data"]]);
  });

  test("적힌 합계로 확인되면 묻지 않는다", async () => {
    const c = await run([HEAD, ["가", "5", "100"], ["나", "7", "200"], ["다", "1", "300"], ["합계", "13", "600"]]);
    expect([total(c), open(c).length]).toEqual([600, 0]);
  });

  test("수량×단가가 금액과 맞으면 그 자체로 한 건이다", async () => {
    const c = await run([["품명", "수량", "단가", "금액"], ["가", "1", "100", "100"], ["나", "2", "100", "200"], ["다", "3", "100", "300"]]);
    expect([total(c), open(c).length]).toEqual([600, 0]);
  });

  test("같은 금액이 되풀이되거나 0원인 줄", async () => {
    const c = await run([HEAD, ["가", "1", "100"], ["나", "1", "100"], ["다", "1", "0"], ["라", "2", "150"]]);
    expect([total(c), open(c).length]).toEqual([350, 0]);
  });

  test("배송비처럼 칸을 합쳐 쓴 작은 금액은 넣어 두고 물어본다", async () => {
    const c = await run([...two, [{ text: "배송비", w: 2 }, { text: "3,000", x: 2 }]]);
    expect(total(c)).toBe(1_503_000);
    expect(asked(c)).toEqual([[3, "data"]]);
  });
});

describe("금액 열을 알아보기", () => {
  test.each(["신청 금액(부가세 포함)", "금액 (VAT별도)", "지원금", "참가비", "공급가", "수강료", "소요예산(안)", "지출", "합계"])("'%s' 열도 더한다", async (name) => {
    const c = await run([["품명", name], ["책상", "1,000,000"], ["의자", "500,000"], ["합계", "1,500,000"]]);
    expect([total(c), c.rows.length, open(c).length]).toEqual([1_500_000, 2, 0]);
  });

  test("이름이 같은 금액 열이 두 개면 둘 다 더한다", async () => {
    const c = await run([["품명", "금액", "금액"], ["책상", "700,000", "300,000"], ["의자", "300,000", "250,000"], ["합계", "1,000,000", "550,000"]]);
    expect(c.totals.map((t) => t.value)).toEqual([1_000_000n, 550_000n]);
    expect(open(c)).toEqual([]);
  });

  test("이름이 낯설어도 '원'이 적혀 있으면 금액으로 본다", async () => {
    const c = await run([["품명", "소요"], ["책상", "100만원"], ["의자", "500,000원"]]);
    expect(total(c)).toBe(1_500_000);
  });

  test("단가는 괄호 설명이 붙어도 더하지 않는다. 수량 없이 가격만 있으면 더한다", async () => {
    const priced = await run([["품명", "수량", "단가(VAT별도)", "금액"], ["책상", "2", "500,000", "1,000,000"], ["의자", "1", "500,000", "500,000"]]);
    expect(priced.totals.map((t) => t.value)).toEqual([1_500_000n]);
    expect(total(await run([["품명", "가격"], ["책상", "1,000,000"], ["의자", "500,000"]]))).toBe(1_500_000);
  });

  test("금액이 아닌 숫자는 금액으로 보지 않는다", async () => {
    const c = await run([["부서", "연도", "남", "여", "합계", "장비", "지급"], ["총무", "2027", "1,000", "200", "1,200", "노트북", "완료"], ["영업", "2027", "100", "200", "300", "모니터", "완료"]]);
    expect(c.columns.filter((x) => x.kind !== "text")).toEqual([]);
    expect(open(c)).toEqual([]);
  });
});

describe("사용자가 정하기", () => {
  const rows: Rows = [...two, [{ text: "전체", w: 2 }, { text: "1,500,000", x: 2 }]];

  test("물어본 줄을 반대로 바꾸면 다시 세고, 정한 것으로 남긴다", async () => {
    const before = await run(rows);
    const key = before.issues[0]!.decision!.rows;
    const c = await run(rows, { rows: Object.fromEntries(key.map((k) => [k, "data" as const])) });
    expect(total(c)).toBe(3_000_000);
    expect(open(c)).toEqual([]);
    expect(c.issues[0]).toMatchObject({ settled: true, decision: { role: "data" } });
    expect(c.documents[0]!.status).toBe("ok");
  });
});

describe("빠진 줄을 숨기지 않는다", () => {
  test("뺀 줄이 무엇인지 문서마다 적는다", async () => {
    const c = await run([...two, ["합계금액", "", "1,500,000"], [{ text: "※ 부가세 별도", w: 3 }]]);
    expect(c.documents[0]!.notes.join("\n")).toMatch(/'합계금액'/);
    expect(c.documents[0]!.notes.join("\n")).toMatch(/'※ 부가세 별도'/);
  });

  test("모은 줄이 하나도 없으면 정상으로 두지 않는다", async () => {
    const c = await run([["구분", "금액"], ["합계", "300"], ["소계", "300"]]);
    expect(c.rows).toHaveLength(0);
    expect(c.documents[0]!.status).not.toBe("ok");
    expect(open(c).length).toBeGreaterThan(0);
  });
});

// 경우를 하나씩 막는 것으로는 부족해서, 표를 무작위로 만들어 언제나 지켜져야 할 규칙을 본다.
// 씨앗을 고정해 언제 돌려도 같은 표가 나온다.
const KINDS = ["합계 줄 없음", "아는 이름", "모르는 이름", "틀린 합계", "맨 위 합계", "합계 뒤에 자료 추가", "줄을 더하고 합계를 안 고침"] as const;

test.each(KINDS)("무작위 표에서도 규칙을 지킨다: %s", (kind) => {
  let seed = 20261225;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const pick = <T,>(list: readonly T[]) => list[Math.floor(random() * list.length)]!;
  const between = (low: number, high: number) => low + Math.floor(random() * (high - low + 1));
  const heads = [["품명", "수량", "금액"], ["품명", "금액"], ["구분", "품명", "금액"], ["신청번호", "부서", "품명", "수량", "단가", "금액"]];
  const known = ["합계", "합계금액", "총액", "계", "Total", "총 3건"];
  const unknown = ["전체", "결제하실 금액", "이번 달 지출", "견적금액", "", "여기까지"];

  for (let t = 0; t < 1500; t++) {
    const head = pick(heads);
    const step = pick([100, 1000, 5000, 137]);
    const items = Array.from({ length: between(2, 8) }, (_, i) => {
      const [count, price] = [between(1, 5), between(1, 12) * step];
      const amount = head.includes("단가") ? count * price : price;
      const cells: Record<string, string> = { 품명: pick(["책상", "의자", "온도계", "총계정원장"]), 수량: `${count}`, 단가: `${price}`, 금액: `${amount}`, 구분: pick(["사무", "전산"]), 신청번호: `N-${i}`, 부서: "총무팀" };
      return { amount, line: head.map((h) => cells[h]!) };
    });
    const sumOf = (list: typeof items) => list.reduce((sum, item) => sum + item.amount, 0);
    const truth = sumOf(items);
    const late = kind === "합계 뒤에 자료 추가" || kind === "줄을 더하고 합계를 안 고침";
    const written = kind === "틀린 합계" ? truth + pick([-1, 1]) * step : late ? sumOf(items.slice(0, -1)) : truth;
    const label = kind === "모르는 이름" || (kind === "맨 위 합계" && random() < 0.5) ? pick(unknown) : pick(known);
    const line = random() < 0.5 && head.length > 2 ? [{ text: label, w: head.length - 1 }, { text: `${written}`, x: head.length - 1 }] : head.map((_, i) => (i === 0 ? label : i === head.length - 1 ? `${written}` : ""));
    const body = items.map((item) => item.line);
    const rows: Rows = [head, ...(kind === "합계 줄 없음" ? body : kind === "맨 위 합계" ? [line, ...body] : kind === "합계 뒤에 자료 추가" ? [...body.slice(0, -1), line, body.at(-1)!] : [...body, line])];
    const totalAt = kind === "합계 줄 없음" ? -1 : rows.indexOf(line);

    const c = collect([{ name: "무작위.hwpx", tables: [tableFromSpec({ rows, widths: head.map(() => 1) }, 1)], failure: null }]);
    const shown = JSON.stringify(rows);
    const isKnown = known.includes(label);
    const isAsked = (y: number) => open(c).some((i) => i.decision && i.places.some((p) => p.y === y));
    const left = rows.map((_, y) => y).filter((y) => y > 0 && !c.rows.some((r) => r.y === y));

    // 1. 합계 이름이 없는 줄을 뺄 때는 반드시 묻는다.
    for (const y of left) if (y !== totalAt || !isKnown) expect(isAsked(y), `${y}번째 줄을 말없이 뺌 ${shown}`).toBe(true);
    // 2. '같습니다'는 실제로 견줘서 같은 줄에만 적는다.
    const same = c.documents[0]!.notes.filter((n) => n.includes("줄의 합이 같습니다"));
    if (same.length > 0) {
      expect(isKnown && kind !== "틀린 합계" && kind !== "줄을 더하고 합계를 안 고침", shown).toBe(true);
      for (const item of items) expect(same.join(), shown).not.toContain(`'${item.line[0]}'`);
    }
    // 3. 총액이 적힌 합계와 다르면 반드시 알린다.
    if (totalAt > 0 && isKnown && total(c) !== written) expect(open(c).some((i) => ["total", "uncovered"].includes(i.kind)), `적힌 합계와 다른데 말이 없음 ${shown}`).toBe(true);
    // 4. 총액이 실제와 다르면 그 표에 물어본 것이 있다.
    if (total(c) !== truth) expect(open(c).some((i) => i.decision), `총액 ${total(c)} 실제 ${truth} ${shown}`).toBe(true);
  }
}, 60_000);
