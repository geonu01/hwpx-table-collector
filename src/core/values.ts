// 표에 적힌 글자를 숫자로 읽는다. 뜻이 하나로 정해지는 모양만 받고, 나머지는 사람에게 넘긴다.

export type Unit = "원" | "천원" | "만원" | "백만원" | "억원";

const UNIT_WON: Record<Unit, bigint> = {
  원: 1n,
  천원: 1_000n,
  만원: 10_000n,
  백만원: 1_000_000n,
  억원: 100_000_000n,
};

/** 엑셀은 숫자를 15자리까지만 정확히 담는다. */
const MAX = 999_999_999_999_999n;

const NUMBER = String.raw`(\d{1,3}(?:,\d{3})+|\d+)`;
const MONEY = new RegExp(String.raw`^(?:금\s*)?([-−△]?)\s*[₩￦]?\s*${NUMBER}\s*(백만|천|만|억)?\s*(원정?)?$`);
const COUNT = new RegExp(String.raw`^([-−△]?)\s*${NUMBER}$`);

/** '-'만 적힌 칸은 표에서 흔히 '없음'이라는 뜻이다. */
export const isDash = (text: string) => /^[-−–—]+$/.test(text);

/**
 * 금액을 원으로 읽는다. 값에 단위가 없으면 머리글에 적힌 단위를 쓴다.
 * 받는 모양: 1200, 1,200원, 3만원, 15만 원, 1,250천원, -2,000, △2,000, 금 5,000원정
 * 받지 않는 모양: 1,20,000원, 1.5만원, 1만 2천원, 약 3만원, (2,000)
 */
export function parseWon(text: string, unit: Unit = "원"): number | null {
  const match = MONEY.exec(text.trim());
  if (!match) return null;
  const [, sign, digits, scale, won] = match;
  const own = scale ? (`${scale}원` as Unit) : won ? "원" : unit;
  return toNumber(sign, digits!, UNIT_WON[own]);
}

export function parseCount(text: string): number | null {
  const match = COUNT.exec(text.trim());
  return match ? toNumber(match[1], match[2]!, 1n) : null;
}

function toNumber(sign: string | undefined, digits: string, scale: bigint): number | null {
  const value = BigInt(digits.replaceAll(",", "")) * scale;
  if (value > MAX) return null;
  return Number(sign ? -value : value);
}

/** 괄호 안에 단위만 적은 글: '(천원)', '(단위: 만원)', '[단위 : 원]' */
const UNIT_NOTE = /[(（[]\s*(?:단위\s*[:：]?\s*)?(원|천원|만원|백만원|억원)\s*[)）\]]/;

export function findUnit(text: string): Unit | null {
  return (UNIT_NOTE.exec(text)?.[1] as Unit | undefined) ?? null;
}

/** '(단위: 천)', '(단위: 원, 명)'처럼 원으로 바꿀 수 없는 단위 안내 */
export function findUnknownUnit(text: string): string | null {
  return findUnit(text) ? null : (/[(（[]\s*단위\s*[:：]?[^)）\]]{1,20}[)）\]]/.exec(text)?.[0] ?? null);
}

export const removeUnit = (text: string) => text.replace(UNIT_NOTE, "");

export const formatNumber = (value: number | bigint) => value.toLocaleString("ko-KR");
export const formatWon = (value: number | bigint) => `${formatNumber(value)}원`;
