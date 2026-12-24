import { describe, expect, test } from "vitest";
import { findUnit, findUnknownUnit, parseCount, parseWon, removeUnit } from "../src/core/values.ts";

describe("금액 읽기", () => {
  test.each([
    ["1200", 1200],
    ["1,200원", 1200],
    ["0", 0],
    ["3만원", 30_000],
    ["15만 원", 150_000],
    ["1,250천원", 1_250_000],
    ["2백만원", 2_000_000],
    ["1억원", 100_000_000],
    ["-2,000", -2000],
    ["−2,000", -2000],
    ["△50,000", -50_000],
    ["₩ 9,900", 9900],
    ["금 5,000원정", 5000],
    ["999,999,999,999,999", 999_999_999_999_999],
  ])("%s", (text, won) => expect(parseWon(text)).toBe(won));

  test.each(["", "미정", "1,20,000원", "1.5만원", "1만 2천원", "약 3만원", "(2,000)", "=1+1", "30만원(예정)", "12 000", "▲5,000", "1,000,000,000,000,000"])(
    "뜻이 하나로 정해지지 않으면 읽지 않는다: %s",
    (text) => expect(parseWon(text)).toBeNull(),
  );

  test("머리글의 단위는 값에 단위가 없을 때만 곱한다", () => {
    expect(parseWon("640", "천원")).toBe(640_000);
    expect(parseWon("640원", "천원")).toBe(640);
    expect(parseWon("64만원", "천원")).toBe(640_000);
  });
});

test("수량은 숫자만 적힌 것만 읽는다", () => {
  expect(["3", "1,200", "-4", "3개", "두 개", ""].map(parseCount)).toEqual([3, 1200, -4, null, null, null]);
});

test("단위 안내를 찾고 이름에서 떼어 낸다", () => {
  const units: [string, string | null][] = [
    ["(단위: 천원)", "천원"], ["금액(만원)", "만원"], ["[단위 : 원]", "원"], ["단위 : 천원", "천원"], ["단위:천 원", "천원"], ["단위 천원", "천원"], ["※ 단위: 백만원", "백만원"],
    ["(금액단위: 천원)", "천원"], ["(단위: 천원, 명)", "천원"], ["(단위 : 십억원)", "십억원"], ["신청 내역 (단위: 만원)", "만원"],
    ["금액", null], ["단위", null], ["(단위: 개)", null], ["(단위: 천원, 만원)", null], ["단위 사업별 예산 지원", null], ["사업단위 원가", null], ["단위당 1,000원", null], ["(원본)", null],
  ];
  for (const [text, unit] of units) expect([text, findUnit(text)]).toEqual([text, unit]);
  expect(["단위: 천", "(단위: 천원, 만원)", "단위 : 달러", "(단위: 개)", "단위: 천원", "단위 사업"].map(findUnknownUnit)).toEqual(["단위: 천", "(단위: 천원, 만원)", "단위 : 달러", null, null, null]);
  expect(removeUnit("금액(단위:천원)")).toBe("금액");
});
