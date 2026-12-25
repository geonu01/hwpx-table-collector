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

describe("여러 겹으로 묶인 예산표", () => {
  const cell = (text: string, x: number, w = 1) => ({ text, x, w });
  /** 회계 > 프로그램 > 세부사업. 위의 두 줄은 이름 칸을 합쳐 쓴다. */
  const details: [string, number, number][] = [["인건비", 5300, 5100], ["기본경비", 800, 950], ["교육", 1400, 1200], ["상담", 700, 650]];
  const sum = (at: 1 | 2) => details.reduce((s, d) => s + d[at], 0);
  const budget: Rows = [
    ["회계", "프로그램", "세부사업", "예산액", "전년도 예산액"],
    [cell("일반회계", 0, 3), cell(`${sum(1)}`, 3), cell(`${sum(2)}`, 4)],
    [cell("", 0), cell("권익 보호", 1, 2), cell(`${sum(1)}`, 3), cell(`${sum(2)}`, 4)],
    ...details.map(([name, now, before]) => ["", "", name, `${now}`, `${before}`]),
  ];

  test("상위 합계가 두 겹이어도 세부 줄만 더하고 묻는다", async () => {
    const c = await run(budget);
    expect(c.totals.map((t) => Number(t.value))).toEqual([sum(1), sum(2)]);
    expect(asked(c)).toEqual([[1, "total"], [2, "total"]]);
    expect(open(c).filter((i) => i.kind === "total-row")).toHaveLength(1);
  });

  test("세 겹이거나, 아래에서 위로 묶었거나, 총계가 있어도 같다", async () => {
    const line = (name: string, amount: number) => [name, `${amount}`];
    const items = [["가", 1300], ["나", 2100], ["다", 700], ["라", 900], ["마", 400]] as const;
    const [first, second] = [3400, 2000];
    const down: Rows = [["구분", "예산"], line("회계", 5400), line("분야", 5400), line("부문 1", first), line("가", 1300), line("나", 2100), line("부문 2", second), line("다", 700), line("라", 900), line("마", 400)];
    const up: Rows = [["구분", "예산"], line("가", 1300), line("나", 2100), line("부문 1", first), line("다", 700), line("라", 900), line("마", 400), line("부문 2", second), line("분야", 5400), line("회계", 5400)];
    for (const rows of [down, up])
      for (const stated of [[], [["총 계", "5,400"]]]) {
        const c = await run([...rows, ...stated]);
        expect(total(c)).toBe(5400);
        expect(c.rows.map((r) => r.values[0]!.text)).toEqual(items.map(([name]) => name));
        expect(asked(c)).toHaveLength(4);
      }
  });

  test("총액이 적힌 총계의 두 배인데 같다고 적지 않는다", async () => {
    const c = await run([["구분", "단위사업", "예산"], ["전략목표", "", "4,480"], ["프로그램목표", "", "4,480"], ["", "상담 운영", "1,980"], ["", "교육", "1,300"], ["", "조사", "1,200"], ["총 계", "", "4,480"]]);
    expect(total(c)).toBe(4480);
    expect(asked(c)).toEqual([[1, "total"], [2, "total"]]);
  });

  test("묶음마다 세부 줄이 하나뿐이면 넣어 두고 묻는다", async () => {
    const head = ["사업", "회계", "올해 예산", "내년 예산"];
    const one = await run([head, ["(1) 교육 확산", "일반", "1,796", "1,390"], ["교육 알리기", "일반", "1,796", "1,390"]]);
    expect(asked(one)).toEqual([[1, "data"]]);
    const many = await run([["사업", "회계", "예산"], ["교육", "일반", "1,796"], ["교육 알리기", "일반", "1,796"], ["상담", "일반", "2,648"], ["상담 운영", "일반", "2,648"]]);
    expect(asked(many)).toEqual([[1, "data"], [3, "data"]]);
  });

  test("세부 줄이 하나뿐인 묶음이 섞여도, 바깥 합계가 맞으면 세부 줄만 더하고 묻는다", async () => {
    const c = await run([["구분", "예산"], ["회계", "14,800"], ["교육", "7,900"], ["강사", "4,500"], ["교재", "3,400"], ["상담", "2,500"], ["상담 운영", "2,500"], ["조사", "4,400"], ["면접", "1,900"], ["설문", "2,500"]]);
    expect(total(c)).toBe(14_800);
    expect(asked(c).map(([y]) => y)).toEqual([1, 2, 5, 7]);
    const chain = await run([["구분", "내용", "올해 예산", "내년 예산"], ...["회계", "분야", "사업"].map((name) => [name, "운영", "5,600", "4,000"])]);
    expect(asked(chain)).toEqual([[1, "data"], [2, "data"]]);
    const blank = await run([["구분", "예산"], ["회계", "3,000"], ["교육", "3,000"], ["강사", "1,100"], ["교재", "1,900"], ["예비비", "0"]]);
    expect([total(blank), asked(blank).map(([y]) => y)]).toEqual([3000, [1, 2]]);
  });

  test("우연히 합이 맞은 줄이 있어도, 표 전체를 나누는 묶음을 먼저 본다", async () => {
    // 임차료 1,900,000은 그 아래 세 줄(600,000 + 650,000 + 650,000)의 합과도 같다.
    const rows: Rows = [["구분", "예산액"], ["인건비", "2,500,000"], ["임차료", "1,900,000"], ["교재비", "600,000"], ["운영비", "650,000"], ["통신비", "650,000"], ["사업비", "5,100,000"], ["인쇄비", "2,450,000"], ["수당", "2,100,000"], ["교통비", "550,000"]];
    for (const stated of [[], [["합계", "8,250,000"]]]) {
      const c = await run([...rows, ...stated]);
      expect(total(c)).toBe(8_250_000);
      expect(asked(c)).toEqual([[1, "total"], [4, "total"], [6, "total"]]);
    }
  });

  test("한 줄짜리 묶음뿐이어도 적힌 합계가 세부 줄의 합과 같으면 제목을 뺀다", async () => {
    const c = await run([["구분", "예산"], ["교육", "1,650"], ["강사", "1,650"], ["홍보", "250"], ["현수막", "250"], ["합계", "1,900"]]);
    expect([total(c), asked(c)]).toEqual([1900, [[1, "total"], [3, "total"]]]);
  });

  test("적힌 합계가 한 줄만 빠진 합과 같으면, 묶음처럼 보여도 자료를 빼지 않는다", async () => {
    const c = await run([["품명", "금액"], ["책상", "12,000"], ["의자", "12,000"], ["선반", "8,000"], ["컵", "2,000"], ["조명", "10,000"], ["합계", "34,000"]]);
    expect(total(c)).toBe(44_000);
    expect(open(c).length).toBeGreaterThan(0);
  });

  test("값이 같은 줄이 나란해도 묶음으로 볼 까닭이 없으면 묻지 않는다", async () => {
    const taxed = await run([["품명", "규격", "공급가액", "세액", "합계 금액"], ["책상", "소형", "50,000", "5,000", "55,000"], ["의자", "대형", "50,000", "5,000", "55,000"]]);
    const people = await run([["이름", "소속", "기본급", "수당"], ...["가", "나", "다", "라"].map((name) => [name, "총무", "2,000,000", "300,000"])]);
    const single = await run([["이름", "소속", "참가비"], ["가", "총무", "20,000"], ["나", "총무", "20,000"]]);
    for (const c of [taxed, people, single]) expect(asked(c)).toEqual([]);
  });

  test("일부 줄의 합과만 같은 합계에는 같다고 적지 않는다", async () => {
    const c = await run([HEAD, ["책상", "2", "700,000"], ["의자", "1", "280,000"], ["합계", "", "980,000"], ["배송 설치비", "1", "900,000"]]);
    expect(c.documents[0]!.notes.join()).not.toMatch(/줄의 합이 같습니다/);
    expect(c.documents[0]!.notes.join()).toMatch(/일부 줄/);
  });
});

describe("숫자가 섞인 줄", () => {
  test("비율 열의 소수점은 다른 내용으로 보지 않는다", async () => {
    const c = await run([["구분", "사업", "예산", "비율"], ["가", "교육", "300", "30.0"], ["나", "상담", "127", "12.7"], ["소계(A)", "", "427", "42.7"], ["다", "조사", "573", "57.3%"], ["소계(B)", "", "573", "57.3%"], ["합계", "", "1,000", "100.0"]]);
    expect([total(c), c.rows.length, open(c).length]).toEqual([1000, 3, 0]);
  });

  test("금액도 수량도 없는 글자 표에서는 합계인지 묻지 않는다", async () => {
    const c = await run([["과제", "내용", "담당"], ["1", "조사", "가팀"], [{ text: "* 순서는 가나다순", w: 2 }, { text: "", x: 2 }], ["", "", "나팀"]]);
    expect(open(c).filter((i) => i.kind === "total-row")).toEqual([]);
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

/** 두세 겹으로 묶인 표. 묶는 줄이 위에 있기도, 아래에 있기도 하고 총계가 따로 있기도 하다. */
test.each([[2, 2], [3, 2], [3, 1]])("무작위로 만든 %i겹 합계(묶음마다 %i줄부터)에서 총액이 말없이 틀리지 않는다", (depth, least) => {
  let seed = 4242 + depth;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const between = (low: number, high: number) => low + Math.floor(random() * (high - low + 1));
  for (let t = 0; t < 1500; t++) {
    const isDown = random() < 0.5;
    let count = 0;
    const heads = new Set<number>();
    const lines: [string, number][] = [];
    const build = (level: number): number => {
      const isLeaf = level === depth;
      if (isLeaf) {
        const amount = between(1, 60) * 100;
        lines.push([`세부 ${++count}`, amount]);
        return amount;
      }
      const at = lines.length;
      if (isDown) lines.push([`묶음 ${level}-${++count}`, 0]);
      const children = level === depth - 1 ? between(least, 5) : between(1, 3);
      let sum = 0;
      for (let i = 0; i < children; i++) sum += build(level + 1);
      if (isDown) lines[at]![1] = sum;
      else lines.push([`묶음 ${level}-${++count}`, sum]);
      heads.add(isDown ? at : lines.length - 1);
      return sum;
    };
    const truth = build(0);
    // 모든 줄의 금액이 같으면 값이 같은 자료와 구별할 수 없어 묻지 않고 총액 옆에서 알린다. double-count.test.ts가 본다.
    if (lines.every(([, amount]) => amount === truth)) continue;
    const rows: Rows = [["구분", "예산"], ...lines.map(([name, amount]) => [name, `${amount}`])];
    if (random() < 0.5) rows.push(["총 계", `${truth}`]);
    const c = collect([{ name: "무작위.hwpx", tables: [tableFromSpec({ rows, widths: [1, 1] }, 1)], failure: null }]);
    if (total(c) !== truth) expect(open(c).some((i) => i.decision), `${total(c)} 실제 ${truth} ${JSON.stringify(rows)}`).toBe(true);
    if (c.documents[0]!.notes.join().includes("줄의 합이 같습니다")) expect(total(c)).toBe(truth);
  }
}, 60_000);

/** '인건비, 운영비, 사업비'처럼 묶음만 있고 전체를 묶는 줄은 없는 표. 세부 줄이 하나뿐인 묶음이 자주 섞인다. */
test.each(["위", "아래"])("제목이 %s에 있는 무작위 묶음 표에서 총액이 말없이 틀리지 않는다", (side) => {
  let seed = 9090;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const between = (low: number, high: number) => low + Math.floor(random() * (high - low + 1));
  let wrong = 0;
  for (let t = 0; t < 1500; t++) {
    const groups = Array.from({ length: between(2, 4) }, () => Array.from({ length: between(1, 4) }, () => between(1, 60) * 50_000));
    const truth = groups.flat().reduce((a, b) => a + b, 0);
    if (new Set(groups.flat()).size === 1) continue;
    const rows: Rows = [["구분", "예산액"]];
    groups.forEach((items, g) => {
      const head = [`묶음 ${g}`, `${items.reduce((a, b) => a + b, 0)}`];
      const details = items.map((v, i) => [`세부 ${g}-${i}`, `${v}`]);
      rows.push(...(side === "위" ? [head, ...details] : [...details, head]));
    });
    if (random() < 0.5) rows.push(["합계", `${truth}`]);
    const c = collect([{ name: "무작위.hwpx", tables: [tableFromSpec({ rows, widths: [1, 1] }, 1)], failure: null }]);
    if (total(c) === truth) continue;
    wrong += 1;
    expect(open(c).some((i) => i.decision), `${total(c)} 실제 ${truth} ${JSON.stringify(rows)}`).toBe(true);
  }
  // 묻더라도 기본값이 자주 틀리면 쓸모가 없다. 고치기 전에는 절반이 넘었다.
  expect(wrong).toBeLessThan(1500 * 0.05);
}, 60_000);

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
