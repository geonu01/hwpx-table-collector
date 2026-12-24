// 첫 화면의 장면: 책상 위에 겹쳐 둔 신청서와, 그것을 모은 표.
import { formatNumber } from "../core/values.ts";
import { SAMPLE_DOCUMENTS } from "../samples/documents.ts";
import { previewCollection, previewDocuments } from "../samples/preview.ts";
import { Mark } from "./Mark.tsx";
import { SourceTableView, type SourceMark } from "./SourceTableView.tsx";

const { rows, columns, documents, issues } = previewCollection;
const documentNamed = (label: string) => documents.findIndex((d) => d.label === label);
const SUPPORT = documentNamed("고객지원팀");

/** 그림에서는 고객지원팀 문서의 두 곳만 1, 2번으로 표시한다. */
const shownIssues = issues.filter((i) => i.places[0]!.document === SUPPORT && i.places[0]!.row !== null);
const numberAt = (row: number, column: number) => {
  const at = shownIssues.findIndex((i) => i.places[0]!.row === row && i.places[0]!.column === column);
  return at < 0 ? undefined : at + 1;
};

function Paper({ label, className }: { label: string; className: string }) {
  const index = documentNamed(label);
  const { blocks } = SAMPLE_DOCUMENTS[index]!;
  const marks: SourceMark[] = index === SUPPORT ? shownIssues.map((i, n) => ({ y: i.places[0]!.y!, x: i.places[0]!.x, number: n + 1 })) : [];
  let tables = 0;
  return (
    <div className={`paper ${className}`}>
      {blocks.map((block, i) => {
        if ("table" in block) {
          const no = tables++;
          return (
            <div key={i} className={block.table.align === "right" ? "paper-approval" : undefined}>
              <SourceTableView table={previewDocuments[index]!.tables[no]!} headerRows={1} marks={no === 1 ? marks : []} caption="" />
            </div>
          );
        }
        return block.p ? (
          <p key={i} className={block.style ? `paper-${block.style}` : undefined}>
            {block.p}
          </p>
        ) : null;
      })}
    </div>
  );
}

export function Desk() {
  const from = rows.findIndex((r) => r.document === documentNamed("물류팀"));
  const shown = rows.slice(from, from + 9);
  const keys = ["품명", "수량", "금액"].map((k) => columns.findIndex((c) => c.key === k));
  const total = previewCollection.totals[0]!;
  return (
    <div className="desk" role="img" aria-label="부서마다 양식이 조금씩 다른 신청서 석 장이 모여 엑셀 표 한 개가 됩니다. 빈 수량과 '예정'이라고 적힌 금액에 형광펜 표시와 번호가 붙어 있습니다.">
      <div className="desk-inner" aria-hidden="true">
        <Paper label="디자인팀" className="paper-back" />
        <Paper label="물류팀" className="paper-middle" />
        <Paper label="고객지원팀" className="paper-front" />
        <div className="sheet">
          <div className="sheet-title">모은 표.xlsx</div>
          <table>
            <thead>
              <tr>
                <th>원본 문서</th>
                {keys.map((c) => (
                  <th key={c} className={columns[c]!.kind === "text" ? undefined : "numeric"}>
                    {columns[c]!.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map((row, i) => (
                <tr key={i}>
                  <td className="muted">{documents[row.document]!.label}</td>
                  {keys.map((c) => {
                    const value = row.values[c];
                    const number = numberAt(from + i, c);
                    const text = value?.number != null ? formatNumber(value.number) : (value?.text ?? "");
                    return (
                      <td key={c} className={columns[c]!.kind === "text" ? undefined : "numeric"}>
                        {number ? <Mark number={number}>{text}</Mark> : text}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={keys.length}>문서 {documents.length}개, {rows.length}줄 합계</td>
                <td className="numeric">{formatNumber(total.value)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    </div>
  );
}
