// 표에 적힌 글자를 숫자로 읽는다. 뜻이 하나로 정해지는 모양만 받고, 나머지는 사람에게 넘긴다.

const SCALE_WON = {
  원: 1n,
  천원: 1_000n,
  만원: 10_000n,
  십만원: 100_000n,
  백만원: 1_000_000n,
  천만원: 10_000_000n,
  억원: 100_000_000n,
  십억원: 1_000_000_000n,
};
export type Unit = keyof typeof SCALE_WON;

/** 엑셀은 숫자를 15자리까지만 정확히 담는다. */
const MAX = 999_999_999_999_999n;

const NUMBER = String.raw`(\d{1,3}(?:,\d{3})+|\d+)`;
const MONEY = new RegExp(String.raw`^(?:금\s*)?([-−△]?)\s*[₩￦]?\s*${NUMBER}\s*(백만|천|만|억)?\s*(원정?)?$`);
const COUNT = new RegExp(String.raw`^([-−△]?)\s*${NUMBER}\s*(?:개교|개소|개사|개|건|명|인|회|곳|부|권|대|매|장|식)?$`);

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
  return toNumber(sign, digits!, SCALE_WON[own]);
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

const UNIT_WORD = String.raw`(?<![가-힣\d,])(십만|백만|천만|십억|천|만|억)?\s*원(?![가-힣])`;
/** '(천원)'처럼 괄호 안에 단위만 적은 글 */
const BARE_NOTE = new RegExp(String.raw`[(（[]\s*${UNIT_WORD}\s*[)）\]]`);
const SCALED_WON = String.raw`(?:십만|백만|천만|십억|천|만|억)\s*원`;
/**
 * '(단위: 천원)', '단위 : 천원', '단위 천원', '(금액단위 천원, 명)'.
 * 쌍점이 있거나 바로 뒤에 금액 단위가 올 때만 안내로 본다. '단위가격', '단위(EA)', '단위사업명'은 열 이름이다.
 */
const UNIT_NOTES = [
  /[(（[]?\s*(?<![가-힣])(?:금액\s*)?단위\s*[:：]\s*([^)）\]\n]{1,24})[)）\]]?/,
  new RegExp(String.raw`[(（[]\s*(?:금액\s*)?단위\s*(${SCALED_WON}[^)）\]\n]{0,16})[)）\]]`),
  new RegExp(String.raw`(?<![가-힣])(?:금액\s*)?단위\s*(${SCALED_WON})(?![가-힣])`),
];
const unitNote = (text: string) => UNIT_NOTES.map((pattern) => pattern.exec(text)).find((match) => match) ?? null;

/** 글에 적힌 금액 단위. 서로 다른 단위가 함께 적혀 있으면 정할 수 없다. */
export function findUnit(text: string): Unit | null {
  const bare = BARE_NOTE.exec(text);
  if (bare) return `${bare[1] ?? ""}원` as Unit;
  const note = unitNote(text)?.[1];
  if (!note) return null;
  const units = new Set([...note.matchAll(new RegExp(UNIT_WORD, "g"))].map((m) => `${m[1] ?? ""}원` as Unit));
  return units.size === 1 ? [...units][0]! : null;
}

const UNIT_SENTENCES = [
  new RegExp(String.raw`단위[는가]\s*(${SCALED_WON})`),
  new RegExp(String.raw`(?<![가-힣\d,])(${SCALED_WON})\s*단위(?!\s*(?:에서|로|미만|이하)?\s*(?:절사|버림|올림|반올림|미만|이하))`),
];

/** 표 밖이나 표를 가로지르는 안내 글에서는 '단위는 천원임', '천원 단위로 적음' 같은 문장도 읽는다. 열 제목에는 쓰지 않는다. */
export function findUnitInNote(text: string): Unit | null {
  const sentence = UNIT_SENTENCES.map((pattern) => pattern.exec(text)?.[1]).find(Boolean);
  return findUnit(text) ?? (sentence ? (sentence.replace(/\s/g, "") as Unit) : null);
}

/** '단위: 천', '(단위: 천원, 만원)', '(단위: 달러)'처럼 금액의 크기를 바꾸지만 원으로 바꿀 수 없는 단위 안내 */
export function findUnknownUnit(text: string): string | null {
  const note = unitNote(text);
  if (!note || findUnit(text)) return null;
  return /[십백천만억]|달러|불|엔|위안|유로|usd|[$€¥]/i.test(note[1]!) ? note[0].trim() : null;
}

export function removeUnit(text: string): string {
  const rest = text.replace(BARE_NOTE, "");
  const note = unitNote(rest);
  // 괄호 없이 적힌 '금액 단위: 천원'에서 금액은 열 이름이다.
  return note ? rest.replace(note[0].replace(/^\s*금액\s*/, ""), "") : rest;
}

export const formatNumber = (value: number | bigint) => value.toLocaleString("ko-KR");
export const formatWon = (value: number | bigint) => `${formatNumber(value)}원`;
