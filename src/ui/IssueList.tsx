import { useEffect, useRef } from "react";
import type { Collection, Issue, Place, SourceDocument } from "../core/collect.ts";
import { issueNumber, placeLabel } from "./format.ts";
import type { Role } from "../core/total-rows.ts";
import { CheckIcon, NextIcon, PreviousIcon } from "./icons.tsx";
import { SourceTableView } from "./SourceTableView.tsx";

interface Props {
  collection: Collection;
  sources: SourceDocument[];
  selected: number | null;
  onSelect: (id: number) => void;
  onDecide: (issue: Issue, role: Role) => void;
}

/** 줄을 뺄 때 단추에 적을 말. 합계인지 물은 것이 아니면 합계로 본다고 적지 않는다. */
const REMOVE: Partial<Record<Issue["kind"], string>> = { uncovered: "빼기", twins: "앞줄 빼기", row: "이 줄 빼기" };

/** 단추에 적을 말. 표를 통째로 물을 때는 어느 표를 더하고 빼는지 적는다. */
function choicesOf({ kind, decision, places }: Issue, { documents }: Collection): [Role, string][] {
  if (!decision?.tables) return [["data", "자료로 넣기"], ["total", REMOVE[kind] ?? "합계로 보고 빼기"]];
  const names = decision.tables.map((no) => `표 ${no}`).join(", ");
  // 함께 견준 표 가운데 뺀 것이 있으면, 이 표를 더해도 모두 더하는 것이 아니다.
  const isAll = places.every(({ document, table }) => decision.tables!.includes(table!) || documents[document]!.tables.some((t) => t.no === table && t.included));
  return [["data", isAll ? "모두 더하기" : `${names} 더하기`], ["total", `${names} 빼기`]];
}

export function IssueList({ collection, sources, selected, onSelect, onDecide }: Props) {
  const { issues, hints } = collection;
  const count = issues.length + hints.length;
  const list = useRef<HTMLElement>(null);

  useEffect(() => {
    const button = list.current?.querySelector<HTMLElement>('[aria-expanded="true"]');
    button?.parentElement?.scrollIntoView({ block: "nearest" });
    // 원본이 여러 개 붙어 패널보다 긴 카드는 위 줄만으로는 제목이 가려진다.
    button?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  const move = (step: number) => onSelect(selected === null ? 0 : (selected + step + count) % count);

  return (
    <section ref={list} className="panel issues" aria-labelledby="issues-title">
      <div className="panel-head">
        <h2 id="issues-title" className="panel-title">
          확인할 곳 <span className="count">{issues.filter((i) => !i.settled).length}</span>
        </h2>
        {count > 1 && (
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
        <p className="empty">
          {hints.length > 0
            ? "꼭 확인할 곳은 찾지 못했습니다. 아래는 총액에 영향을 주니 보고 정해 주세요."
            : "정해 둔 규칙으로 찾은 곳은 없습니다. 규칙에 없는 잘못은 찾지 못하니, 쓰기 전에 줄 수와 합계를 원본과 견줘 보세요."}
        </p>
      ) : (
        <ol className="issue-list">{issues.map(item)}</ol>
      )}
      {hints.length > 0 && (
        <>
          <h2 className="issue-group">총액에서 볼 곳</h2>
          <ol className="issue-list" data-quiet="true">
            {hints.map(item)}
          </ol>
        </>
      )}
    </section>
  );

  function item(issue: Issue) {
    const { id, title, detail, places, decision, settled } = issue;
    return (
      <li key={id} className="issue" data-open={id === selected} data-settled={settled}>
        <button type="button" className="issue-head" aria-expanded={id === selected} onClick={() => onSelect(id)}>
          {settled ? (
            <span className="issue-settled">
              <CheckIcon />
            </span>
          ) : (
            <span className="issue-number">{issueNumber(issue)}</span>
          )}
          <span className="issue-title">{title}</span>
          <span className="issue-place">{places.map((p) => placeLabel(collection, p)).join(", ")}</span>
        </button>
        {id === selected && (
          <div className="issue-body">
            <p>{detail}</p>
            {decision && (
              <div className="decision" role="group" aria-label={decision.tables ? "이 표를 어떻게 할까요" : decision.rows.length > 1 ? "이 줄들을 어떻게 할까요" : "이 줄을 어떻게 할까요"}>
                {choicesOf(issue, collection).map(([role, label]) => (
                  <button key={role} type="button" aria-pressed={decision.role === role} onClick={() => onDecide(issue, role)}>
                    {label}
                  </button>
                ))}
              </div>
            )}
            {places.map((place, i) => (
              <SourceFigure key={i} issue={issue} place={place} collection={collection} sources={sources} />
            ))}
          </div>
        )}
      </li>
    );
  }
}

function SourceFigure({ issue, place, collection, sources }: { issue: Issue; place: Place; collection: Collection; sources: SourceDocument[] }) {
  const table = sources[place.document]!.tables.find((t) => t.no === place.table);
  if (!table) return null;
  const { name, tables } = collection.documents[place.document]!;
  const report = tables.find((t) => t.no === place.table)!;
  // 한 문서의 표끼리 견줄 때는 어느 표인지 적는다.
  const isAmongTables = new Set(issue.places.filter((p) => p.document === place.document).map((p) => p.table)).size > 1;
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
      <figcaption>
        원본 · {name}
        {isAmongTables && ` · 표 ${table.no}`}
      </figcaption>
    </figure>
  );
}
