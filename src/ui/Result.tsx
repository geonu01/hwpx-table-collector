import { useMemo, useState } from "react";
import { collect, sumLabel, type Choices, type IssueKind, type SourceDocument } from "../core/collect.ts";
import type { Role } from "../core/total-rows.ts";
import { formatNumber, formatWon } from "../core/values.ts";
import { excelInWorker } from "../worker/client.ts";
import { CollectedTable } from "./CollectedTable.tsx";
import { DocumentList } from "./DocumentList.tsx";
import { saveFile, today } from "./format.ts";
import { DownloadIcon } from "./icons.tsx";
import { IssueList } from "./IssueList.tsx";

interface Props {
  documents: SourceDocument[];
  sample: boolean;
  onPick: () => void;
  onStartOver: () => void;
}

type Pane = "issues" | "table" | "documents";

export function Result({ documents: sources, sample, onPick, onStartOver }: Props) {
  const [choices, setChoices] = useState<Choices>({});
  const collection = useMemo(() => collect(sources, choices), [sources, choices]);
  const { documents, rows, issues, totals, columns } = collection;

  const open = issues.filter((i) => !i.settled);

  const [selected, setSelected] = useState<number | null>(0);
  const [onlyDocument, setOnlyDocument] = useState<number | null>(null);
  // 좁은 화면에서는 한 번에 하나만 보여 준다. 넓은 화면에서는 셋 다 보인다.
  const [pane, setPane] = useState<Pane>(open.length > 0 ? "issues" : "table");
  const [saving, setSaving] = useState<"idle" | "busy" | "done" | "failed">("idle");

  const read = documents.filter((d) => d.rows > 0).length;
  const unread = documents.length - read;
  const linesOf = (kind: IssueKind) => open.filter((i) => i.kind === kind).flatMap((i) => i.places).length;
  const undecided = linesOf("total-row");
  const uncovered = linesOf("uncovered");
  // 금액 열이 여럿이면 이름에 '금액'이나 '합계'가 든 열을 앞세운다.
  const main = totals.find((t) => /금액|합계|총액/.test(columns[t.column]!.key)) ?? totals.at(-1);

  function selectIssue(id: number) {
    setSelected(id);
    if (onlyDocument !== null && !issues[id]?.places.some((p) => p.document === onlyDocument)) setOnlyDocument(null);
  }

  function change(next: Choices) {
    setChoices({ ...choices, ...next });
    setSelected(null);
    setSaving("idle");
  }

  /** 합계인지 애매한 줄을 사용자가 정한다. 다시 센 뒤에도 같은 줄을 펼쳐 둔다. */
  function decide(rowIds: string[], role: Role) {
    const next: Choices = { ...choices, rows: { ...choices.rows, ...Object.fromEntries(rowIds.map((id) => [id, role])) } };
    setChoices(next);
    setSaving("idle");
    const at = collect(sources, next).issues.findIndex((i) => i.decision?.rows.includes(rowIds[0]!));
    setSelected(at < 0 ? null : at);
  }

  async function download() {
    setSaving("busy");
    try {
      saveFile(await excelInWorker(collection), `모은표_${today()}.xlsx`);
      setSaving("done");
    } catch {
      setSaving("failed");
    }
  }

  return (
    <div className="result" data-pane={pane}>
      <section className="summary" aria-labelledby="result-title">
        <div className="summary-text">
          <h1 id="result-title" tabIndex={-1}>
            {rows.length > 0 ? `문서 ${read}개에서 ${formatNumber(rows.length)}줄을 모았습니다` : "모을 표를 찾지 못했습니다"}
          </h1>
          <p>
            {sample && "지어낸 예시 문서입니다. "}
            {unread > 0 ? `${unread}개는 모으지 못했습니다. 이유는 '확인할 곳'에 있습니다.` : "쓰기 전에 줄 수와 합계를 원본과 견줘 보세요."}
            {rows.length > 0 && totals.length === 0 && " 금액으로 본 열이 없어 합계를 내지 않았습니다. '열 설정'에서 고를 수 있습니다."}
          </p>
        </div>
        {main && (
          <dl className="figure">
            <dt>{sumLabel(columns[main.column]!.label)}</dt>
            <dd>{formatWon(main.value)}</dd>
            {main.unread > 0 && <dd className="figure-note">읽지 못한 {main.unread}칸은 뺀 값</dd>}
            {undecided > 0 && <dd className="figure-note">합계인지 확인할 줄 {undecided}개</dd>}
            {uncovered > 0 && <dd className="figure-note">적힌 합계에 없는 줄 {uncovered}개를 더한 값</dd>}
          </dl>
        )}
        <div className="summary-actions">
          <button type="button" className="button" onClick={sample ? onPick : onStartOver}>
            {sample ? "내 파일로 하기" : "새로 시작"}
          </button>
          <button type="button" className="button button-primary" onClick={download} disabled={saving === "busy" || rows.length === 0}>
            <DownloadIcon />
            엑셀로 받기
          </button>
          <p className="visually-hidden" role="status">
            {saving === "busy" && "엑셀 파일을 만들고 있습니다"}
            {saving === "done" && "엑셀 파일을 내려받았습니다"}
          </p>
          {saving === "failed" && (
            <p className="error" role="alert">
              엑셀 파일을 만들지 못했습니다. 다시 눌러 주세요.
            </p>
          )}
        </div>
      </section>

      <div className="pane-switch" role="group" aria-label="보기">
        {(
          [
            ["issues", `확인할 곳 ${open.length}`],
            ["table", `모은 표 ${formatNumber(rows.length)}`],
            ["documents", `문서 ${documents.length}`],
          ] as const
        ).map(([name, label]) => (
          <button key={name} type="button" aria-pressed={pane === name} onClick={() => setPane(name)}>
            {label}
          </button>
        ))}
      </div>

      <DocumentList
        collection={collection}
        selected={onlyDocument}
        onSelect={setOnlyDocument}
        onToggleTable={(id, on) => change({ tables: { ...choices.tables, [id]: on } })}
      />
      <CollectedTable
        collection={collection}
        sources={sources}
        selectedIssue={selected}
        onlyDocument={onlyDocument}
        onSelectIssue={(id) => {
          selectIssue(id);
          setPane("issues");
        }}
        onChange={change}
        choices={choices}
      />
      <IssueList collection={collection} sources={sources} selected={selected} onSelect={selectIssue} onDecide={decide} />
    </div>
  );
}
