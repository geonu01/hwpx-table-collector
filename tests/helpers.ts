import type { SourceDocument } from "../src/core/collect.ts";
import { readFiles } from "../src/core/read-files.ts";
import { packHwpx, tableXml, wrapSection, type TableSpec } from "../src/samples/build-hwpx.ts";

/** 태그를 직접 적어 한글이 만드는 여러 모양의 칸을 흉내 낸다. */
export const cellXml = (paragraphs: string[], x: number, y: number, span = "", address = `<hp:cellAddr colAddr="${x}" rowAddr="${y}"/>`) =>
  `<hp:tc><hp:subList>${paragraphs.map((p) => `<hp:p>${p}</hp:p>`).join("")}</hp:subList>${address}${span || '<hp:cellSpan colSpan="1" rowSpan="1"/>'}</hp:tc>`;
export const run = (inner: string) => `<hp:run>${inner}</hp:run>`;
export const t = (text: string) => run(`<hp:t>${text}</hp:t>`);
export const tableOf = (...rows: string[][]) => `<hp:tbl>${rows.map((cells) => `<hp:tr>${cells.join("")}</hp:tr>`).join("")}</hp:tbl>`;
export const inParagraph = (inner: string) => `<hp:p>${run(inner)}</hp:p>`;

export const hwpx = (...bodies: string[]) => packHwpx(bodies.map(wrapSection));

type Rows = TableSpec["rows"];
export const simpleTable = (rows: Rows) => tableXml({ rows, widths: Array(Math.max(...rows.map((r) => r.length))).fill(1) });

export const file = (name: string, bytes: Uint8Array) => ({ name, size: bytes.length, arrayBuffer: async () => bytes.slice().buffer });

/** 표 하나짜리 문서 여러 개를 실제 파일로 만들었다가 다시 읽는다. before는 표 앞 문단이다. */
export function documentsOf(...tables: { rows: Rows; before?: string }[]): Promise<SourceDocument[]> {
  return readFiles(
    tables.map(({ rows, before = "" }, i) => file(`문서${i + 1}.hwpx`, hwpx(`<hp:p>${t(before)}</hp:p>${inParagraph(simpleTable(rows))}`))),
  );
}
