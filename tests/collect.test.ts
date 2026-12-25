import { beforeAll, describe, expect, test } from "vitest";
import { collect, shortNames, type Collection, type SourceDocument } from "../src/core/collect.ts";
import { readFiles } from "../src/core/read-files.ts";
import { sampleFiles } from "../src/samples/documents.ts";
import { documentsOf, file, hwpx, inParagraph, simpleTable, t } from "./helpers.ts";

const HEAD = ["신청번호", "품명", "금액"];
const kinds = (c: Collection) => c.issues.map((i) => i.kind);
const numbers = (c: Collection, key: string) => c.rows.map((r) => r.values[c.columns.findIndex((x) => x.key === key)]?.number);
const total = (c: Collection) => c.totals.map((t) => t.value);

describe("예시 문서 아홉 개", () => {
  let sources: SourceDocument[];
  let result: Collection;
  beforeAll(async () => {
    sources = await readFiles(sampleFiles().map((f) => file(f.name, f.bytes)));
    result = collect(sources);
  });

  test("서로 다른 양식을 같은 열로 모은다", () => {
    expect(result.columns.map((c) => c.label)).toEqual(["신청번호", "부서", "품명", "수량", "단가", "금액", "비고"]);
    expect(result.documents.map((d) => [d.label, d.status, d.rows])).toEqual([
      ["총무팀", "ok", 4],
      ["영업팀", "check", 3],
      ["디자인팀", "ok", 3],
      ["물류팀", "ok", 3],
      ["고객지원팀", "check", 3],
      ["연구팀", "ok", 3],
      ["생산팀", "check", 3],
      ["매장팀", "check", 3],
      ["시설팀", "failed", 0],
    ]);
  });

  test("합계는 손으로 더한 값과 같다", () => {
    const byHand = [
      480_000, 60_000, 356_000, 310_000, // 총무팀
      105_000, 420_000, 168_000, // 영업팀
      300_000, 480_000, 180_000, // 디자인팀 (만원)
      216_000, 150_000, 550_000, // 물류팀
      336_000, 528_000, // 고객지원팀. '567,000원(예정)'은 빠진다
      640_000, 120_000, 430_000, // 연구팀 (천원)
      370_000, 192_000, 60_000, // 생산팀
      120_000, 420_000, 90_000, // 매장팀
    ];
    expect(result.totals).toEqual([{ column: 5, value: BigInt(byHand.reduce((a, b) => a + b)), unread: 1 }]);
    expect(result.totals[0]!.value).toBe(7_081_000n);
  });

  test("사람이 볼 곳 여섯 군데를 짚는다", () => {
    expect(result.issues.map((i) => [i.kind, i.places.map((p) => result.documents[p.document]!.label)])).toEqual([
      ["empty", ["고객지원팀"]],
      ["number", ["고객지원팀"]],
      ["columns", ["생산팀"]],
      ["total", ["생산팀"]],
      ["failed", ["시설팀"]],
      ["duplicate", ["영업팀", "매장팀"]],
    ]);
  });

  test("짚은 자리가 원본의 그 칸을 가리킨다", () => {
    const place = result.issues.find((i) => i.kind === "number")!.places[0]!;
    const cell = sources[place.document]!.tables.find((t) => t.no === place.table)!.cells.find((c) => c.x === place.x && c.y === place.y);
    expect(cell!.text).toBe("567,000원(예정)");
    expect(result.rows[place.row!]!.values[place.column!]!.text).toBe("567,000원(예정)");
  });

  test("빼 둔 표를 사용자가 넣거나, 들어간 표를 뺄 수 있다", () => {
    const added = collect(sources, { tables: { "0:1": true } });
    expect(added.rows.length).toBeGreaterThanOrEqual(result.rows.length);
    expect(added.columns.map((c) => c.key)).toContain("담당");
    const removed = collect(sources, { tables: { "0:2": false } });
    expect(removed.rows).toHaveLength(21);
  });

  test("금액 열과 겹침 기준을 바꾸면 다시 센다", () => {
    expect(kinds(collect(sources, { duplicateKey: null }))).not.toContain("duplicate");
    expect(collect(sources, { kinds: { 금액: "text" } }).totals).toEqual([]);
  });
});

describe("숫자와 합계", () => {
  test("세로로 합친 금액은 한 번만 더하고 알려 준다", async () => {
    const c = collect(await documentsOf({ rows: [HEAD, ["1", "가", { text: "30,000", h: 2 }], ["2", "나"], ["3", "정정", "-2,000"]] }));
    expect(numbers(c, "금액")).toEqual([30_000, null, -2000]);
    expect(total(c)).toEqual([28_000n]);
    expect(kinds(c)).toEqual(["merged"]);
  });

  test("여러 열에 걸친 금액은 더하지 않는다", async () => {
    const c = collect(await documentsOf({ rows: [["품명", "단가", "금액"], ["가", { text: "별도 협의", w: 2 }], ["나", "100", "200"]] }));
    expect(total(c)).toEqual([200n]);
    expect(kinds(c)).toEqual(["number"]);
  });

  test("단가는 더하지 않고, 금액 열이 여럿이면 따로 더한다", async () => {
    const c = collect(await documentsOf({ rows: [["사업", "단가", "국비 금액", "지방비 금액"], ["가", "10", "100", "20"], ["나", "10", "200", "30"]] }));
    expect(c.totals.map((t) => [c.columns[t.column]!.label, t.value])).toEqual([["국비 금액", 300n], ["지방비 금액", 50n]]);
  });

  test("두 줄 머리글은 이름을 이어 붙인다", async () => {
    const c = collect(
      await documentsOf({
        rows: [
          [{ text: "부서", h: 2 }, { text: "사업비", w: 2 }],
          [{ text: "국비", x: 1 }, { text: "지방비", x: 2 }],
          ["총무", "1,000", "2,000"],
        ],
      }),
    );
    expect(c.columns.map((x) => x.label)).toEqual(["부서", "사업비·국비", "사업비·지방비"]);
    expect(total(c)).toEqual([1000n, 2000n]);
  });

  test("표 위에 적힌 단위를 곱하면 확인할 곳에 남긴다", async () => {
    const c = collect(await documentsOf({ before: "(단위: 천원)", rows: [HEAD, ["1", "가", "150"], ["2", "나", "20,000원"]] }));
    expect(numbers(c, "금액")).toEqual([150_000, 20_000]);
    expect(kinds(c)).toEqual(["unit"]);
  });

  test("글자 열의 머리글에 적힌 단위는 표 전체에 곱한다", async () => {
    const c = collect(await documentsOf({ rows: [["구분\n(단위: 백만원)", "예산"], ["가", "3"], ["나", "20"]] }));
    expect(total(c)).toEqual([23_000_000n]);
    expect(kinds(c)).toEqual(["unit"]);
  });

  test.each(["단위 : 천원", "※ 단위: 천원", "단위 천원", "(금액단위: 천원, 부가세 별도)", "※ 금액 단위는 천원임", "금액은 천원 단위로 적었습니다."])("괄호가 없거나 다른 말이 섞인 '%s'도 지나치지 않는다", async (before) => {
    const c = collect(await documentsOf({ before, rows: [HEAD, ["1", "가", "150"], ["2", "나", "270"]] }));
    expect(total(c)).toEqual([420_000n]);
    expect(kinds(c)).toEqual(["unit"]);
  });

  test("단위와 표 사이에 제목이 끼거나, 단위가 표 안의 제목 줄에 있어도 찾는다", async () => {
    const rows = [HEAD, ["1", "가", "150"], ["2", "나", "270"]];
    const apart = hwpx(`<hp:p>${t("(단위: 천원)")}</hp:p><hp:p>${t("1. 신청 내역")}</hp:p>${inParagraph(simpleTable(rows))}`);
    const inside = hwpx(inParagraph(simpleTable([[{ text: "신청 내역 (단위: 천원)", w: 3 }], ...rows])));
    for (const bytes of [apart, inside]) {
      const c = collect(await readFiles([file("a.hwpx", bytes)]));
      expect([total(c), kinds(c)]).toEqual([[420_000n], ["unit"]]);
    }
  });

  test("'단위'로 시작하는 열 이름을 지우지 않는다", async () => {
    const c = collect(
      await documentsOf(
        { rows: [["품명", "단위(EA)", "수량", "단위가격", "금액"], ["볼트", "EA", "10", "100", "1,000"], ["너트", "EA", "20", "100", "2,000"]] },
        { rows: [["단위가격", "품명", "단위(EA)", "수량", "금액"], ["100", "핀", "EA", "10", "1,000"], ["100", "못", "EA", "25", "2,500"]] },
      ),
    );
    expect(c.columns.map((x) => [x.label, x.kind, x.summed])).toEqual([["품명", "text", false], ["단위(EA)", "text", false], ["수량", "count", false], ["단위가격", "money", false], ["금액", "money", true]]);
    expect([total(c), kinds(c)]).toEqual([[6500n], []]);
  });

  test.each([["단위금액", 3000n], ["단위가격", 3000n]])("금액 열이 '%s' 하나뿐이면 그 열을 더한다", async (name, sum) => {
    expect(total(collect(await documentsOf({ rows: [["단위사업명", name], ["교육", "1,000"], ["홍보", "2,000"]] })))).toEqual([sum]);
  });

  test("머리글 칸에 단위 안내만 적혀 있어도 이름을 잃지 않는다", async () => {
    const c = collect(await documentsOf({ rows: [["품명", "(단위: 천원)"], ["가", "150"], ["나", "270"]] }));
    expect(c.columns.map((x) => x.label)).toEqual(["품명", "(단위: 천원)"]);
  });

  test("원으로 바꿀 수 없는 단위는 곱하지 않고 알린다", async () => {
    const c = collect(await documentsOf({ before: "(단위: 천)", rows: [HEAD, ["1", "가", "150"], ["2", "나", "250"]] }));
    expect(total(c)).toEqual([400n]);
    expect(c.issues.map((i) => i.title)).toEqual(["표에 적힌 단위를 적용하지 못했습니다"]);
  });

  test("'-'는 값이 없다는 뜻으로 보고 알리지 않는다", async () => {
    const c = collect(await documentsOf({ rows: [HEAD, ["1", "가", "-"], ["2", "나", "100"]] }));
    expect(c.issues).toEqual([]);
    expect(c.totals[0]).toMatchObject({ value: 100n, unread: 0 });
  });

  test("합계·소계·빈 줄·안내 줄은 모으지 않는다", async () => {
    const c = collect(
      await documentsOf({
        rows: [
          ["연번", "품명", "금액"],
          ["1", "가", "100"],
          [{ text: "소  계", w: 2 }, { text: "100", x: 2 }],
          ["2", "계산기", "200"],
          ["3", "", ""],
          ["", "", ""],
          [{ text: "※ 부가세 포함", w: 3 }],
          [{ text: "합 계", w: 2 }, { text: "300", x: 2 }],
        ],
      }),
    );
    expect(c.rows.map((r) => r.values.map((v) => v?.text))).toEqual([["1", "가", "100"], ["2", "계산기", "200"]]);
    expect(c.issues).toEqual([]);
    expect(c.documents[0]!.notes).toContain("'소 계', '합 계' 줄은 합계로 보고 뺐습니다. 적힌 값과 줄의 합이 같습니다");
  });

  test("읽지 못한 금액이 있으면 적힌 합계가 틀렸다고 말하지 않는다", async () => {
    const c = collect(await documentsOf({ rows: [HEAD, ["1", "가", "미정"], ["2", "나", "200"], [{ text: "합계", w: 2 }, { text: "500", x: 2 }]] }));
    expect(kinds(c)).toEqual(["number"]);
  });
});

describe("모을 표 고르기", () => {
  const approval = { rows: [["담당", "팀장", "부서장"], ["가나다", "라마바", "사아자"]] };
  /** 문서마다 결재란과 자료 표가 함께 있는 상황 */
  const withApproval = async (tables: Parameters<typeof documentsOf>) => {
    const [stamp] = await documentsOf(approval);
    const docs = await documentsOf(...tables);
    return docs.map((d) => ({ ...d, tables: [stamp!.tables[0]!, { ...d.tables[0]!, no: 2 }] }));
  };

  test("이름까지 적힌 결재란이 모든 문서에 있어도 자료 표를 고른다", async () => {
    const c = collect(
      await withApproval([
        { rows: [HEAD, ["1", "가", "100"], ["2", "나", "100"]] },
        { rows: [[...HEAD, "비고"], ["3", "다", "100", ""], ["4", "라", "100", ""]] },
        { rows: [["품명", "금액"], ["마", "100"], ["바", "100"]] },
      ]),
    );
    expect(c.rows).toHaveLength(6);
    expect(c.columns.map((x) => x.label)).toEqual(["신청번호", "품명", "금액", "비고"]);
  });

  test("한 문서에만 있는 큰 표에 끌려가지 않는다", async () => {
    const big = { rows: [["날짜", "온도", "습도"], ...Array.from({ length: 200 }, (_, i) => [`${i}일`, "20", "40"])] };
    const small = (n: number) => ({ rows: [HEAD, [`${n}`, "가", "100"], [`${n + 1}`, "나", "100"]] });
    const c = collect(await documentsOf(big, small(1), small(3), small(5), small(7)));
    expect(c.rows).toHaveLength(8);
    expect(c.documents[0]!.status).toBe("skipped");
  });

  test("이름 없는 열끼리는 같은 열로 보지 않는다", async () => {
    const c = collect(await documentsOf({ rows: [["", "", ""], ["가", "나", "다"], ["라", "마", "바"]] }, { rows: [["", "", ""], ["1", "2", "3"]] }));
    expect(c.documents.map((d) => d.status)).toEqual(["ok", "skipped"]);
    expect(c.rows).toHaveLength(2);
  });

  test("항목과 값이 좌우로 놓인 양식이면 그렇다고 알린다", async () => {
    const form = (name: string) => ({ rows: [["성명", name, "연락처", "내선 12"], ["소속", "총무팀", "신청일", "1월 4일"], ["사유", { text: "교육 참가", w: 3 }]] });
    for (const docs of [await documentsOf(form("가나다")), await documentsOf(form("가나다"), form("라마바"), { rows: [HEAD, ["1", "가", "100"], ["2", "나", "250"]] })]) {
      const c = collect(docs);
      const forms = c.issues.filter((i) => i.title === "항목과 값이 좌우로 놓인 양식입니다");
      expect(forms).toHaveLength(docs.length === 1 ? 1 : 2);
      expect(c.issues.filter((i) => i.kind === "columns")).toEqual([]);
      expect(c.documents[0]!.status).toBe("skipped");
    }
  });

  test("보도자료 앞머리의 담당 부서 표를 기준 표로 삼지 않는다", async () => {
    const [contact, items] = await documentsOf(
      { rows: [["담당 부서", "가상국", "책임자", "과장", "내선 1"], ["", "가상과", "담당자", "주무관", "내선 2"]] },
      { rows: [HEAD, ["1", "가", "100"]] },
    );
    const c = collect([{ name: "보도자료.hwpx", failure: null, tables: [contact!.tables[0]!, { ...items!.tables[0]!, no: 2 }] }]);
    expect(c.documents[0]!.tables.map((x) => x.included)).toEqual([false, true]);
  });

  test("항목 이름이 열 제목인 명단은 그대로 모은다", async () => {
    const c = collect(await documentsOf({ rows: [["성명", "소속", "연락처"], ["가나다", "총무팀", "내선 1"], ["라마바", "영업팀", "내선 2"], ["사아자", "부서", "내선 3"]] }));
    expect(c.rows).toHaveLength(3);
    expect(c.issues).toEqual([]);
  });

  test("머리글만 있는 표는 자료가 없다고 알린다", async () => {
    const c = collect(await documentsOf({ rows: [HEAD] }));
    expect(c.issues.map((i) => i.title)).toEqual(["표에 자료가 적힌 줄이 없습니다"]);
  });

  test("사용자가 직접 뺀 표는 모양이 다르다고 알리지 않는다", async () => {
    const docs = await documentsOf({ rows: [HEAD, ["1", "가", "100"]] }, { rows: [HEAD, ["2", "나", "100"]] });
    const c = collect(docs, { tables: { "0:1": false } });
    expect(c.documents[0]).toMatchObject({ status: "skipped", notes: ["고르지 않아 모으지 않았습니다"] });
    expect(c.issues).toEqual([]);
  });
});

describe("합계가 여러 번 나오는 표", () => {
  test("둘째 칸에 적힌 소계도 자료로 세지 않는다", async () => {
    const c = collect(
      await documentsOf({
        rows: [
          ["부서", "품명", "금액"],
          [{ text: "총무", h: 3 }, "가", "100"],
          [{ text: "나", x: 1 }, "200"],
          [{ text: "소계", x: 1 }, "300"],
          ["영업", "다", "400"],
          [{ text: "합계", w: 2 }, { text: "700", x: 2 }],
        ],
      }),
    );
    expect(total(c)).toEqual([700n]);
    expect(c.issues).toEqual([]);
  });

  test("합계가 맨 위에 있거나 묶음마다 있어도 맞는 합계로 본다", async () => {
    const top = await documentsOf({ rows: [["부서", "품명", "금액"], ["계", "", "300"], ["총무", "가", "100"], ["영업", "나", "200"]] });
    const each = await documentsOf({ rows: [["부서", "품명", "금액"], ["총무", "가", "100"], ["계", "", "100"], ["영업", "나", "200"], ["계", "", "200"], ["합계", "", "300"]] });
    for (const docs of [top, each]) {
      const c = collect(docs);
      expect(total(c)).toEqual([300n]);
      expect(c.issues).toEqual([]);
    }
  });

  test("쪽이 바뀌며 되풀이된 머리글은 자료로 세지 않는다", async () => {
    const c = collect(await documentsOf({ rows: [HEAD, ["1", "가", "100"], HEAD, ["2", "나", "200"]] }));
    expect(c.rows).toHaveLength(2);
    expect(c.issues).toEqual([]);
  });
});

describe("겹치는 줄", () => {
  test("번호 열이 없으면 줄 전체가 같을 때만 알린다", async () => {
    const rows = [["품명", "규격", "금액"], ["가", "대", "100"], ["나", "소", "200"]];
    const c = collect(await documentsOf({ rows }, { rows: [rows[0]!, ["가", "대", "100"], ["나", "대", "200"]] }));
    expect(c.duplicateKey).toBeNull();
    expect(c.issues.map((i) => [i.kind, i.places.map((p) => p.row)])).toEqual([["duplicate", [0, 2]]]);
  });

  test("한 문서에서 번호 하나에 여러 줄이 달린 것은 겹침이 아니다", async () => {
    const c = collect(
      await documentsOf({ rows: [HEAD, [{ text: "N-1", h: 2 }, "가", "100"], [{ text: "나", x: 1 }, "250"], ["N-2", "다", "300"], ["N-2", "라", "400"]] }),
    );
    expect(c.issues).toEqual([]);
  });

  test("한 문서 안에서도 내용까지 같은 줄은 알린다", async () => {
    const c = collect(await documentsOf({ rows: [HEAD, ["N-1", "가", "100"], ["N-1", "나", "200"], ["N-1", "가", "100"]] }));
    expect(c.issues.map((i) => [i.title, i.places.map((p) => p.row)])).toEqual([["신청번호 N-1이 2번 나옵니다", [0, 2]]]);
  });

  test("다른 문서에 같은 번호가 있으면 문서마다 한 곳씩 짚는다", async () => {
    const c = collect(await documentsOf({ rows: [HEAD, [{ text: "N-1", h: 2 }, "가", "100"], [{ text: "나", x: 1 }, "200"]] }, { rows: [HEAD, ["N-1", "가", "100"]] }));
    expect(c.issues.map((i) => [i.title, i.places.map((p) => p.row)])).toEqual([["신청번호 N-1이 2개 문서에 있습니다", [0, 2]]]);
  });

  test("문서마다 1부터 매긴 '번호'는 겹침으로 보지 않는다", async () => {
    const c = collect(await documentsOf({ rows: [["번호", "품명", "금액"], ["1", "가", "100"]] }, { rows: [["번호", "품명", "금액"], ["1", "나", "200"]] }));
    expect(c.issues).toEqual([]);
  });
});

describe("파일 다루기", () => {
  test("깨진 파일이 섞여도 나머지를 끝까지 읽는다", async () => {
    const good = sampleFiles()[0]!;
    const docs = await readFiles([
      file("깨짐.hwpx", new Uint8Array([0x50, 0x4b, 3, 4, 9, 9])),
      { name: "못 읽음.hwpx", size: 1, arrayBuffer: () => Promise.reject(new Error("읽기 실패")) },
      { name: "큼.hwpx", size: 1e9, arrayBuffer: () => Promise.reject(new Error("부르면 안 됨")) },
      file("좋음.hwpx", good.bytes),
      file("좋음.hwpx", good.bytes),
    ]);
    expect(docs.map((d) => [d.name, d.failure !== null, d.tables.length])).toEqual([
      ["깨짐.hwpx", true, 0],
      ["못 읽음.hwpx", true, 0],
      ["큼.hwpx", true, 0],
      ["좋음.hwpx", false, 2],
      ["좋음 (2).hwpx", false, 2],
    ]);
    const c = collect(docs);
    expect(c.rows).toHaveLength(8);
    expect(kinds(c).filter((k) => k === "failed")).toHaveLength(3);
  });

  test("모두 실패해도 멈추지 않는다", async () => {
    const c = collect(await readFiles([file("a.hwp", new Uint8Array([1]))]));
    expect(c).toMatchObject({ rows: [], columns: [], totals: [] });
    expect(kinds(c)).toEqual(["failed"]);
  });

  test("모양이 전혀 다른 문서는 모으지 않고 알린다", async () => {
    const rows = [HEAD, ["1", "가", "100"], ["2", "나", "100"]];
    const c = collect(await documentsOf({ rows }, { rows: [HEAD, ["3", "다", "100"]] }, { rows: [["성별", "나이"], ["여", "20"]] }));
    expect(c.documents[2]).toMatchObject({ status: "skipped", rows: 0 });
    expect(kinds(c)).toEqual(["shape"]);
  });

  test("파일 이름에서 겹치는 앞뒤를 뺀다", () => {
    expect(shortNames(["신청서_총무팀_최종.hwpx", "신청서_영업팀_최종.hwpx"])).toEqual(["총무팀", "영업팀"]);
    expect(shortNames(["가.hwpx", "나.hwp"])).toEqual(["가", "나"]);
    expect(shortNames(["신청서.hwpx", "신청서_2.hwpx"])).toEqual(["신청서", "신청서_2"]);
    expect(shortNames(["하나.hwpx"])).toEqual(["하나"]);
  });
});
