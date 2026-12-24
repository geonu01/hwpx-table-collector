import { tableId, type Collection, type DocumentReport } from "../core/collect.ts";
import { CheckIcon, CrossIcon, SkipIcon } from "./icons.tsx";

interface Props {
  collection: Collection;
  selected: number | null;
  onSelect: (document: number | null) => void;
  onToggleTable: (id: string, on: boolean) => void;
}

const STATUS: Record<DocumentReport["status"], string> = {
  ok: "모음, 찾은 문제 없음",
  check: "모음, 확인할 곳 있음",
  skipped: "모으지 않음",
  failed: "읽지 못함",
};

function StatusIcon({ status }: { status: DocumentReport["status"] }) {
  return (
    <span className={`status status-${status}`} title={STATUS[status]}>
      {status === "ok" && <CheckIcon />}
      {status === "check" && <span className="status-mark" />}
      {status === "skipped" && <SkipIcon />}
      {status === "failed" && <CrossIcon />}
      <span className="visually-hidden">{STATUS[status]}</span>
    </span>
  );
}

export function DocumentList({ collection, selected, onSelect, onToggleTable }: Props) {
  const { documents, rows } = collection;
  return (
    <section className="panel documents" aria-labelledby="documents-title">
      <h2 id="documents-title" className="panel-title">
        문서 <span className="count">{documents.length}</span>
      </h2>
      <ul className="document-list">
        <li>
          <button type="button" className="document-row" aria-pressed={selected === null} onClick={() => onSelect(null)}>
            <span className="status" />
            <span className="document-name">모두 보기</span>
            <span className="count">{rows.length}줄</span>
          </button>
        </li>
        {documents.map((doc, d) => (
          <li key={d}>
            <button type="button" className="document-row" aria-pressed={selected === d} onClick={() => onSelect(selected === d ? null : d)} title={doc.name}>
              <StatusIcon status={doc.status} />
              <span className="document-name">{doc.label}</span>
              <span className="count">{doc.rows > 0 ? `${doc.rows}줄` : "-"}</span>
            </button>
            {selected === d && (
              <div className="document-detail">
                <p className="file-name">{doc.name}</p>
                {doc.notes.length > 0 && (
                  <>
                    <h3>자동으로 처리한 것</h3>
                    <ul className="notes">
                      {doc.notes.map((note) => (
                        <li key={note}>{note}</li>
                      ))}
                    </ul>
                  </>
                )}
                {doc.tables.length > 0 && (
                  <fieldset>
                    <legend>모을 표</legend>
                    {doc.tables.map((table) => (
                      <label key={table.no} className="table-choice">
                        <input type="checkbox" checked={table.included} onChange={(event) => onToggleTable(tableId(d, table.no), event.target.checked)} />
                        <span>
                          표 {table.no}
                          <span className="table-columns">{table.columns.join(", ")}</span>
                        </span>
                      </label>
                    ))}
                  </fieldset>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
