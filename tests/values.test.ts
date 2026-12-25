import { describe, expect, test } from "vitest";
import { findUnit, findUnitInNote, findUnknownUnit, parseCount, parseWon, removeUnit } from "../src/core/values.ts";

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

test("안내 글은 문장으로 적힌 단위도 읽고, 절사 안내는 단위로 보지 않는다", () => {
  const notes: [string, string | null][] = [
    ["※ 금액 단위는 천원임", "천원"], ["단위는 백만원입니다", "백만원"], ["금액은 천원 단위로 적었습니다", "천원"], ["(단위: 천원)", "천원"],
    ["천원 단위 절사", null], ["만원 단위에서 반올림", null], ["단위사업별 3천원 지급", null], ["단위 사업 예산 지원", null],
  ];
  for (const [text, unit] of notes) expect([text, findUnitInNote(text)]).toEqual([text, unit]);
});

test.each(["단위", "단위(EA)", "단위가격", "단위 가격", "단위금액", "단위수량", "단위사업명", "(단위사업)", "단위원", "단위당 원가"])("'%s'는 단위 안내가 아니라 이름이다", (name) => {
  expect([removeUnit(name), findUnit(name), findUnknownUnit(name)]).toEqual([name, null, null]);
});

test("수량은 숫자와, 세는 말이 하나 붙은 것만 읽는다", () => {
  expect(["3", "1,200", "-4", "3개", "16건", "12 명", "228개교"].map(parseCount)).toEqual([3, 1200, -4, 3, 16, 12, 228]);
  expect(["두 개", "", "3~5명", "228개교(신규 13)", "3박 4일", "1.5개", "약 3개"].map(parseCount)).toEqual(Array(7).fill(null));
});

test("단위 안내를 찾고 이름에서 떼어 낸다", () => {
  const units: [string, string | null][] = [
    ["(단위: 천원)", "천원"], ["금액(만원)", "만원"], ["[단위 : 원]", "원"], ["단위 : 천원", "천원"], ["단위:천 원", "천원"], ["단위 천원", "천원"], ["※ 단위: 백만원", "백만원"],
    ["(금액단위: 천원)", "천원"], ["(단위: 천원, 명)", "천원"], ["(단위 : 십억원)", "십억원"], ["신청 내역 (단위: 만원)", "만원"],
    ["금액", null], ["단위", null], ["(단위: 개)", null], ["(단위: 천원, 만원)", null], ["단위 사업별 예산 지원", null], ["사업단위 원가", null], ["단위당 1,000원", null], ["(원본)", null],
  ];
  for (const [text, unit] of units) expect([text, findUnit(text)]).toEqual([text, unit]);
  expect(["단위: 천", "(단위: 천원, 만원)", "단위 : 달러", "(단위: 개)", "단위: 천원", "단위 사업"].map(findUnknownUnit)).toEqual(["단위: 천", "(단위: 천원, 만원)", "단위 : 달러", null, null, null]);
  expect(["금액(단위:천원)", "단가(천원)", "금액 단위: 천원", "수량(단위: EA)"].map((t) => removeUnit(t).trim())).toEqual(["금액", "단가", "금액", "수량"]);
});
