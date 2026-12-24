import { useEffect, useRef } from "react";
import type { Collection, Issue, Place, SourceDocument } from "../core/collect.ts";
import { issueNumber, placeLabel } from "./format.ts";
import { NextIcon, PreviousIcon } from "./icons.tsx";
import { SourceTableView } from "./SourceTableView.tsx";

interface Props {
  collection: Collection;
  sources: SourceDocument[];
  selected: number | null;
  onSelect: (id: number) => void;
}

export function IssueList({ collection, sources, selected, onSelect }: Props) {
  const { issues } = collection;
  const list = useRef<HTMLOListElement>(null);

  useEffect(() => {
    const button = list.current?.querySelector<HTMLElement>('[aria-expanded="true"]');
    button?.parentElement?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  const move = (step: number) => onSelect(selected === null ? 0 : (selected + step + issues.length) % issues.length);

  return (
    <section className="panel issues" aria-labelledby="issues-title">
      <div className="panel-head">
        <h2 id="issues-title" className="panel-title">
          확인할 곳 <span className="count">{issues.length}</span>
        </h2>
        {issues.length > 1 && (
          <div className="stepper">
            <button type="button" className="icon-button" onClick={() => move(-1)} aria-label="이전 확인할 곳">
              <PreviousIcon />
            </button>
            <button type="button" className="icon-button" onClick={() => move(1)} aria-label="다음 확인할 곳">
              <NextIcon />
            </button>
          </div>
        )}
      </div>
      {issues.length === 0 ? (
        <p className="empty">사람이 다시 볼 곳을 찾지 못했습니다. 엑셀로 받아 그대로 쓰면 됩니다.</p>
      ) : (
        <ol ref={list} className="issue-list">
          {issues.map((issue) => (
            <li key={issue.id} className="issue" data-open={issue.id === selected}>
              <button type="button" className="issue-head" aria-expanded={issue.id === selected} onClick={() => onSelect(issue.id)}>
                <span className="issue-number">{issueNumber(issue)}</span>
                <span className="issue-title">{issue.title}</span>
                <span className="issue-place">{issue.places.map((p) => placeLabel(collection, p)).join(", ")}</span>
              </button>
              {issue.id === selected && (
                <div className="issue-body">
                  <p>{issue.detail}</p>
                  {issue.places.map((place, i) => (
                    <SourceFigure key={i} issue={issue} place={place} collection={collection} sources={sources} />
                  ))}
                </div>
              )}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function SourceFigure({ issue, place, collection, sources }: { issue: Issue; place: Place; collection: Collection; sources: SourceDocument[] }) {
  const table = sources[place.document]!.tables.find((t) => t.no === place.table);
  if (!table) return null;
  const { name, tables } = collection.documents[place.document]!;
  const report = tables.find((t) => t.no === place.table)!;
  return (
    <figure className="source">
      <div className="source-paper" tabIndex={0} role="group" aria-label={`원본 ${name}`}>
        <SourceTableView
          table={table}
          headerRows={report.headerRows}
          around={place.y}
          marks={place.y === null ? [] : [{ y: place.y, x: place.x, number: issueNumber(issue) }]}
          caption={`${name}의 표 ${table.no}`}
        />
      </div>
      <figcaption>원본 · {name}</figcaption>
    </figure>
  );
}
