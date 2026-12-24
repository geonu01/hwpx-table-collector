// 첫 화면의 그림도 예시 문서와 같은 자료, 같은 코드로 만든다. 그려 둔 그림이 아니라 실제 결과다.
import { collect, type SourceDocument } from "../core/collect.ts";
import type { SourceTable } from "../core/hwpx.ts";
import type { TableSpec } from "./build-hwpx.ts";
import { SAMPLE_DOCUMENTS } from "./documents.ts";

export function tableFromSpec({ rows, widths, headerRows = 1 }: TableSpec, no: number): SourceTable {
  const cells = rows.flatMap((row, y) => {
    let next = 0;
    return row.map((input) => {
      const { text, x = next, w = 1, h = 1 } = typeof input === "string" ? { text: input } : input;
      next = x + w;
      return { x, y, w, h, text, heading: y < headerRows, hasObject: false, tracked: false };
    });
  });
  return { no, inside: null, width: widths.length, height: rows.length, cells, columnWidths: widths, lead: "", misaligned: false };
}

export const previewDocuments: SourceDocument[] = SAMPLE_DOCUMENTS.map(({ name, blocks }) => ({
  name,
  failure: null,
  tables: blocks.flatMap((b) => ("table" in b ? [b.table] : [])).map((spec, i) => tableFromSpec(spec, i + 1)),
}));

export const previewCollection = collect(previewDocuments);
