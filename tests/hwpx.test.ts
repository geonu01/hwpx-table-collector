import { strToU8, zipSync } from "fflate";
import { describe, expect, test } from "vitest";
import { HwpxError, LIMITS, readHwpx, type HwpxErrorCode } from "../src/core/hwpx.ts";
import { packHwpx, wrapSection } from "../src/samples/build-hwpx.ts";
import { sampleFiles } from "../src/samples/documents.ts";
import { cellXml, hwpx, inParagraph, run, simpleTable, t, tableOf } from "./helpers.ts";

const read = (bytes: Uint8Array, name = "문서.hwpx") => readHwpx(name, bytes);
const firstCell = (paragraphs: string[]) => read(hwpx(inParagraph(tableOf([cellXml(paragraphs, 0, 0)]))))[0]!.cells[0]!;

function failure(action: () => unknown): HwpxErrorCode {
  try {
    action();
  } catch (error) {
    if (error instanceof HwpxError) return error.code;
    throw error;
  }
  throw new Error("실패해야 하는데 읽혔습니다.");
}

describe("정상 문서", () => {
  test("예시 문서에서 결재란과 신청 표를 따로 읽는다", () => {
    const [first] = sampleFiles();
    const tables = read(first!.bytes, first!.name);
    expect(tables.map((table) => [table.no, table.width, table.height, table.misaligned])).toEqual([
      [1, 4, 2, false],
      [2, 6, 6, false],
    ]);
    expect(tables[1]!.cells.slice(0, 8).map((c) => c.text)).toEqual(["신청번호", "부서", "품명", "수량", "단가", "금액", "A-101", "총무팀"]);
  });

  test("합친 칸은 시작 자리와 크기를 그대로 남긴다", () => {
    const design = sampleFiles().find((f) => f.name.includes("디자인팀"))!;
    const merged = read(design.bytes, design.name)[1]!.cells.find((c) => c.h > 1)!;
    expect(merged).toMatchObject({ x: 1, y: 1, w: 1, h: 3, text: "디자인팀" });
  });

  test("칸 안의 표는 한 번만, 따로 읽는다", () => {
    const inner = tableOf([cellXml([t("안쪽 1")], 0, 0), cellXml([t("안쪽 2")], 1, 0)]);
    const tables = read(hwpx(inParagraph(tableOf([cellXml([t("바깥") + run(inner)], 0, 0)]))));
    expect(tables.map((table) => [table.no, table.inside, table.cells.map((c) => c.text)])).toEqual([
      [1, null, ["바깥"]],
      [2, 1, ["안쪽 1", "안쪽 2"]],
    ]);
  });

  test("구역 번호가 아니라 목차에 적힌 순서로 읽는다", () => {
    const swapped = packHwpx([wrapSection(inParagraph(simpleTable([["가"]]))), wrapSection(inParagraph(simpleTable([["나"]])))], "", {
      "Contents/content.hpf": strToU8(
        '<package><manifest><item id="a" href="Contents/section0.xml"/><item id="b" href="Contents/section1.xml"/></manifest><spine><itemref idref="b"/><itemref idref="a"/></spine></package>',
      ),
    });
    expect(read(swapped).map((table) => table.cells[0]!.text)).toEqual(["나", "가"]);
  });

  test("머리말·메모 속 표는 읽지 않고, 표 앞 문단은 함께 남긴다", () => {
    const header = `<hp:ctrl><hp:header><hp:subList>${inParagraph(simpleTable([["머리말"]]))}</hp:subList></hp:header></hp:ctrl>`;
    const tables = read(hwpx(`${inParagraph(header)}<hp:p>${t("(단위: 천원)")}</hp:p><hp:p/>${inParagraph(simpleTable([["본문"]]))}${inParagraph(simpleTable([["다음 표"]]))}`));
    expect(tables.map((table) => [table.cells[0]!.text, table.lead])).toEqual([
      ["본문", "(단위: 천원)"],
      ["다음 표", ""],
    ]);
  });
});

describe("칸의 글자", () => {
  test("문단마다 줄을 바꾸고 특수 빈칸과 기호를 글자로 옮긴다", () => {
    const cell = firstCell([t("가<hp:lineBreak/>나<hp:tab/>다<hp:nbSpace/>라<hp:fwSpace/>마"), t("a &lt; b &amp;amp; &#44032;")]);
    expect(cell.text).toBe("가\n나 다 라 마\na < b &amp; 가");
  });

  test("누름틀 설정값, 메모, 그림 설명은 섞이지 않는다", () => {
    const field = '<hp:ctrl><hp:fieldBegin type="MEMO"><hp:parameters><hp:stringParam name="Command">MEMO/65535</hp:stringParam></hp:parameters><hp:subList><hp:p><hp:run><hp:t>메모 내용</hp:t></hp:run></hp:p></hp:subList></hp:fieldBegin></hp:ctrl>';
    const cell = firstCell([run(field) + t("보이는 글") + run("<hp:pic><hp:shapeComment>그림입니다.</hp:shapeComment></hp:pic>")]);
    expect(cell).toMatchObject({ text: "보이는 글", hasObject: true });
  });

  test("변경 추적에서 지운 글자는 빼고 표시를 남긴다", () => {
    const cell = firstCell([t('1<hp:deleteBegin Id="1"/>0<hp:tab/><hp:deleteEnd Id="1"/><hp:insertBegin Id="2"/>5<hp:insertEnd Id="2"/>만원')]);
    expect(cell).toMatchObject({ text: "15만원", tracked: true });
  });
});

describe("칸 위치가 어긋난 표", () => {
  test("위치 정보가 없으면 보이는 순서로 읽고 표시를 남긴다", () => {
    const table = read(hwpx(inParagraph(tableOf([cellXml([t("가")], 0, 0, "", ""), cellXml([t("나")], 0, 0, "", "")]))))[0]!;
    expect(table.cells.map((c) => [c.x, c.text])).toEqual([[0, "가"], [1, "나"]]);
    expect(table.misaligned).toBe(true);
  });

  test("칸이 모자란 표도 표시를 남긴다", () => {
    expect(read(hwpx(inParagraph(tableOf([cellXml([t("가")], 0, 0), cellXml([t("나")], 1, 0)], [cellXml([t("다")], 0, 1)]))))[0]!.misaligned).toBe(true);
  });

  test.each([
    ["음수 좌표", cellXml([t("가")], -1, 0)],
    ["너무 넓은 칸", cellXml([t("가")], 0, 0, '<hp:cellSpan colSpan="257" rowSpan="1"/>')],
    ["0칸짜리 칸", cellXml([t("가")], 0, 0, '<hp:cellSpan colSpan="0" rowSpan="1"/>')],
    ["너무 많은 칸", cellXml([t("가")], 0, 0, '<hp:cellSpan colSpan="256" rowSpan="5000"/>')],
  ])("%s는 거절한다", (_, cell) => {
    expect(failure(() => read(hwpx(inParagraph(tableOf([cell])))))).toBe("BAD_TABLE");
  });

  test("합친 칸끼리 겹치면 거절한다", () => {
    const wide = cellXml([t("가")], 0, 0, '<hp:cellSpan colSpan="1" rowSpan="2"/>');
    const over = cellXml([t("나")], 1, 0, "");
    const clash = cellXml([t("다")], 0, 1, '<hp:cellSpan colSpan="2" rowSpan="1"/>');
    const tall = cellXml([t("라")], 2, 0, '<hp:cellSpan colSpan="1" rowSpan="2"/>');
    expect(failure(() => read(hwpx(inParagraph(tableOf([wide, over, tall], [clash])))))).toBe("BAD_TABLE");
  });
});

describe("읽을 수 없는 파일", () => {
  const good = () => hwpx(inParagraph(simpleTable([["가", "나"], ["1", "2"]])));

  test("예전 한글 형식은 이름이 바뀌어 있어도 알아본다", () => {
    const old = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0]);
    expect(failure(() => read(old, "문서.hwp"))).toBe("LEGACY_HWP");
    expect(failure(() => read(old, "문서.hwpx"))).toBe("LEGACY_HWP");
  });

  test.each([
    ["빈 파일", new Uint8Array(0)],
    ["다른 형식", strToU8("%PDF-1.7 ...")],
    ["ZIP 표식만 있는 파일", new Uint8Array([0x50, 0x4b, 3, 4, 1, 2, 3])],
    ["본문이 없는 ZIP", zipSync({ "a.txt": strToU8("a") })],
  ])("%s", (_, bytes) => {
    expect(failure(() => read(bytes))).toBe("NOT_HWPX");
  });

  test("받다가 끊긴 파일은 어디서 끊겨도 정해진 오류로 끝난다", () => {
    const bytes = good();
    for (let length = 0; length < bytes.length - 1; length += 97) {
      try {
        read(bytes.slice(0, length));
      } catch (error) {
        expect(error).toBeInstanceOf(HwpxError);
      }
    }
  });

  test("암호가 걸린 문서", () => {
    const locked = packHwpx([wrapSection("")], "", { "META-INF/manifest.xml": strToU8("<manifest><odf:encryption-data/></manifest>") });
    expect(failure(() => read(locked))).toBe("ENCRYPTED");
  });

  test("표가 없는 문서", () => {
    expect(failure(() => read(hwpx(`<hp:p>${t("글만 있음")}</hp:p>`)))).toBe("NO_TABLE");
  });

  test.each([
    ["닫히지 않은 태그", "<sec><tbl>"],
    ["외부 엔티티", '<!DOCTYPE a [<!ENTITY x SYSTEM "file:///etc/passwd">]><sec><p>&x;</p></sec>'],
  ])("%s", (_, xml) => {
    expect(failure(() => read(packHwpx([xml])))).toBe("BROKEN");
  });

  test("12MB가 넘는 파일", () => {
    const big = new Uint8Array(LIMITS.fileBytes + 1);
    big.set([0x50, 0x4b]);
    expect(failure(() => read(big))).toBe("TOO_LARGE");
  });

  test("작게 압축해 크게 풀리는 파일은 상한에서 멈춘다", () => {
    const bomb = packHwpx(["<a/>"], "", { "Contents/section0.xml": new Uint8Array(LIMITS.unzippedBytes + 1) });
    expect(bomb.length).toBeLessThan(100_000);
    expect(failure(() => read(bomb))).toBe("TOO_LARGE");
  });

  test("풀린 크기를 작게 속인 파일도 멈춘다", () => {
    const bomb = packHwpx(["<a/>"], "", { "Contents/section0.xml": new Uint8Array(LIMITS.unzippedBytes + 1) });
    const view = new DataView(bomb.buffer, bomb.byteOffset, bomb.byteLength);
    let patched = 0;
    for (let i = 0; i < bomb.length - 4; i++) {
      const signature = view.getUint32(i, true);
      const at = signature === 0x04034b50 ? i + 22 : signature === 0x02014b50 ? i + 24 : -1;
      if (at < 0 || view.getUint32(at, true) !== LIMITS.unzippedBytes + 1) continue;
      view.setUint32(at, 10, true);
      patched += 1;
    }
    expect(patched).toBe(2);
    expect(failure(() => read(bomb))).toBe("TOO_LARGE");
  });

  test("그림처럼 쓰지 않는 항목은 커도 풀지 않는다", () => {
    const withPicture = packHwpx([wrapSection(inParagraph(simpleTable([["가"]])))], "", { "BinData/image1.bmp": new Uint8Array(LIMITS.unzippedBytes * 2) });
    expect(read(withPicture)).toHaveLength(1);
  });

  test("항목이 지나치게 많은 파일", () => {
    const many = Object.fromEntries(Array.from({ length: LIMITS.zipEntries + 1 }, (_, i) => [`x${i}`, new Uint8Array(0)]));
    expect(failure(() => read(packHwpx(["<a/>"], "", many)))).toBe("TOO_LARGE");
  });
});
