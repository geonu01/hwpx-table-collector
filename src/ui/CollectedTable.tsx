import { useEffect, useMemo, useRef, useState } from "react";
import type { Choices, Collection, ColumnKind, Issue, SourceDocument, Value } from "../core/collect.ts";
import { formatNumber } from "../core/values.ts";
import { issueNumber, originalNote } from "./format.ts";
import { ColumnsIcon } from "./icons.tsx";
import { Mark } from "./Mark.tsx";
import { SourceTableView } from "./SourceTableView.tsx";

interface Props {
  collection: Collection;
  sources: SourceDocument[];
  selectedIssue: number | null;
  onlyDocument: number | null;
  onSelectIssue: (id: number) => void;
  choices: Choices;
  onChange: (next: Choices) => void;
}

/** 한 번에 그리는 줄 수. 엑셀에는 항상 전부 들어간다. */
const PAGE = 300;

export function CollectedTable({ collection, sources, selectedIssue, onlyDocument, onSelectIssue, choices, onChange }: Props) {
  const { rows, columns, documents, issues, hints, totals } = collection;
  const [onlyFlagged, setOnlyFlagged] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  const [settings, setSettings] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);

  const flags = useMemo(() => {
    const map = new Map<string, Issue>();
    for (const issue of issues.filter((i) => !i.settled)) for (const p of issue.places) if (p.row !== null && !map.has(`${p.row}:${p.column}`)) map.set(`${p.row}:${p.column}`, issue);
    return map;
  }, [issues]);
  const flaggedRows = useMemo(() => new Set(issues.filter((i) => !i.settled).flatMap((i) => i.places.map((p) => p.row)).filter((r) => r !== null)), [issues]);

  const selectedPlaces = [...issues, ...hints][selectedIssue ?? -1]?.places ?? [];
  const selectedRow = selectedPlaces.find((p) => p.row !== null)?.row ?? null;
  const visible = rows.map((row, r) => ({ row, r })).filter(({ row, r }) => (onlyDocument === null || row.document === onlyDocument) && (!onlyFlagged || flaggedRows.has(r)));
  const shown = visible.slice(0, limit);
  const sum = (column: number) => visible.reduce((s, { row }) => s + BigInt(row.values[column]?.number ?? 0), 0n);

  // 목록에서 고른 곳이 표에서도 보이게 한다. 아직 그리지 않은 줄이면 거기까지 늘린다.
  useEffect(() => {
    if (selectedRow === null) return;
    const at = visible.findIndex(({ r }) => r === selectedRow);
    if (at >= limit) setLimit(at + PAGE);
    const box = scroller.current;
    const target = box?.querySelector<HTMLElement>(`[data-row="${selectedRow}"]`);
    if (!box || !target) return;
    const top = target.offsetTop - box.clientHeight / 2;
    if (target.offsetTop < box.scrollTop + 80 || target.offsetTop > box.scrollTop + box.clientHeight - 100) box.scrollTo({ top });
  }, [selectedRow, limit]);

  function content(value: Value | null, r: number, c: number) {
    if (!value) {
      const missing = columns[c]!.expected && issues.find((i) => i.kind === "columns" && i.places[0]!.document === rows[r]!.document && i.places[0]!.table === rows[r]!.table);
      return missing ? (
        <button type="button" className="mark-button" aria-current={missing.id === selectedIssue} onClick={() => onSelectIssue(missing.id)}>
          <span className="mark">
            <span className="muted">열 없음</span>
            <span className="mark-number">{issueNumber(missing)}</span>
          </span>
        </button>
      ) : null;
    }
    const issue = flags.get(`${r}:${c}`);
    const note = originalNote(value);
    const text = value.covered ? "" : value.number !== null ? formatNumber(value.number) : value.text;
    if (issue)
      return (
        <button type="button" className="mark-button" aria-current={issue.id === selectedIssue} onClick={() => onSelectIssue(issue.id)}>
          <Mark number={issueNumber(issue)}>{text || <span className="visually-hidden">빈 칸</span>}</Mark>
          <span className="visually-hidden">, {issue.title}</span>
        </button>
      );
    if (value.covered) return <span className="muted">위와 같은 칸</span>;
    return (
      <>
        {note && <span className="written">{note}</span>}
        {text}
      </>
    );
  }

  return (
    <section className="panel collected" aria-labelledby="table-title">
      <div className="panel-head">
        <h2 id="table-title" className="panel-title">
          모은 표
          {onlyDocument !== null && <span className="count">{documents[onlyDocument]!.label}</span>}
        </h2>
        <div className="table-tools">
          <label className="toggle">
            <input type="checkbox" checked={onlyFlagged} onChange={(event) => setOnlyFlagged(event.target.checked)} />
            확인할 줄만
          </label>
          <button type="button" className="button button-small" aria-expanded={settings} aria-controls="column-settings" onClick={() => setSettings(!settings)}>
            <ColumnsIcon />
            열 설정
          </button>
        </div>
      </div>
      {settings && <ColumnSettings collection={collection} choices={choices} onChange={onChange} />}

      {rows.length === 0 ? (
        <p className="empty">왼쪽 문서 목록에서 문서를 고르면 모을 표를 직접 정할 수 있습니다.</p>
      ) : (
        <div ref={scroller} className="table-scroll" tabIndex={0} role="region" aria-label="모은 표, 화살표 키로 움직입니다">
          <table className="data">
            <thead>
              <tr>
                <th scope="col">원본 문서</th>
                {columns.map((c) => (
                  <th key={c.key} scope="col" className={c.kind === "text" ? undefined : "numeric"}>
                    {c.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map(({ row, r }, i) => {
                const wholeRow = flags.get(`${r}:null`);
                return (
                  <tr key={r} data-row={r} data-selected={selectedPlaces.some((p) => p.row === r)} style={{ "--i": Math.min(i, 30) } as React.CSSProperties}>
                    <th scope="row">
                      {wholeRow ? (
                        <button type="button" className="mark-button" aria-current={wholeRow.id === selectedIssue} onClick={() => onSelectIssue(wholeRow.id)}>
                          <Mark number={issueNumber(wholeRow)}>{documents[row.document]!.label}</Mark>
                        </button>
                      ) : (
                        documents[row.document]!.label
                      )}
                      <span className="line-number">{row.line}</span>
                    </th>
                    {row.values.map((value, c) => (
                      <td key={c} className={columns[c]!.kind !== "text" ? "numeric" : (value?.text.length ?? 0) <= 12 ? "short" : undefined}>
                        {content(value, r, c)}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
            {totals.length > 0 && !onlyFlagged && visible.length > 0 && (
              <tfoot>
                <tr>
                  <th scope="row">합계</th>
                  {columns.map((c, i) => (
                    <td key={c.key} className="numeric">
                      {c.summed && formatNumber(sum(i))}
                    </td>
                  ))}
                </tr>
              </tfoot>
            )}
          </table>
          {visible.length > shown.length && (
            <button type="button" className="button more" onClick={() => setLimit(limit + PAGE)}>
              {formatNumber(visible.length - shown.length)}줄 더 있음, 이어서 보기
            </button>
          )}
          {visible.length === 0 && <p className="empty">해당하는 줄이 없습니다.</p>}
          {onlyDocument !== null && <Original collection={collection} source={sources[onlyDocument]!} document={onlyDocument} />}
        </div>
      )}
    </section>
  );
}

/** 문서 하나를 골랐을 때 원본 표를 바로 아래에 두어 견줘 볼 수 있게 한다. */
function Original({ collection, source, document }: { collection: Collection; source: SourceDocument; document: number }) {
  const { tables, name } = collection.documents[document]!;
  const used = source.tables.filter((t) => tables.find((r) => r.no === t.no)?.included);
  if (used.length === 0) return null;
  const marks = collection.issues.flatMap((issue) =>
    issue.places.filter((p) => p.document === document && p.y !== null).map((p) => ({ table: p.table, y: p.y!, x: p.x, number: issueNumber(issue) })),
  );
  return (
    <div className="original">
      <h3>원본에 적힌 모습</h3>
      {used.map((table) => (
        <div key={table.no} className="source-paper">
          <SourceTableView table={table} headerRows={tables.find((r) => r.no === table.no)!.headerRows} marks={marks.filter((m) => m.table === table.no)} caption={`${name}의 표 ${table.no}`} />
        </div>
      ))}
    </div>
  );
}

const KINDS: [ColumnKind, string][] = [
  ["text", "글자"],
  ["money", "금액"],
  ["count", "수량"],
];

function ColumnSettings({ collection, choices, onChange }: Pick<Props, "collection" | "choices" | "onChange">) {
  const { columns, duplicateKey } = collection;
  return (
    <div id="column-settings" className="settings">
      <p>열 이름을 보고 고른 기준입니다. 다르면 바꾸세요. 바로 다시 셉니다.</p>
      <div className="settings-grid">
        {columns.map((column) => (
          <label key={column.key}>
            {column.label}
            <select value={column.kind} onChange={(event) => onChange({ kinds: { ...choices.kinds, [column.key]: event.target.value as ColumnKind } })}>
              {KINDS.map(([kind, label]) => (
                <option key={kind} value={kind}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        ))}
        <label>
          겹침을 볼 열
          <select value={duplicateKey ?? ""} onChange={(event) => onChange({ duplicateKey: event.target.value || null })}>
            <option value="">줄 전체</option>
            {columns.map((c) => (
              <option key={c.key} value={c.key}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
      </div>
    </div>
  );
}
