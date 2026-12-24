import { useEffect, useRef, useState, type DragEvent } from "react";
import type { SourceDocument } from "../core/collect.ts";
import { MAX_FILES } from "../core/read-files.ts";
import { sampleFiles } from "../samples/documents.ts";
import { readInWorker } from "../worker/client.ts";
import { Logo } from "./icons.tsx";
import { PROFILE_URL, SOURCE_URL } from "./links.ts";
import { PrivacyNote } from "./PrivacyNote.tsx";
import { Result } from "./Result.tsx";
import { Start } from "./Start.tsx";

type State =
  | { name: "start"; error?: string }
  | { name: "reading"; done: number; total: number }
  | { name: "result"; documents: SourceDocument[]; sample: boolean; run: number };

let runs = 0;

export function App() {
  const [state, setState] = useState<State>({ name: "start" });
  const [dragging, setDragging] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const reading = state.name === "reading";

  async function read(files: File[], sample = false) {
    if (reading || files.length === 0) return;
    if (files.length > MAX_FILES) {
      setState({ name: "start", error: `한 번에 ${MAX_FILES}개까지 읽습니다. 고른 파일은 ${files.length}개입니다.` });
      return;
    }
    setState({ name: "reading", done: 0, total: files.length });
    try {
      const documents = await readInWorker(files, (done) => setState({ name: "reading", done, total: files.length }));
      setState({ name: "result", documents, sample, run: ++runs });
    } catch {
      setState({ name: "start", error: "파일을 처리하다가 멈췄습니다. 파일 수를 줄여 다시 시도해 주세요." });
    }
  }

  const readSamples = () => read(sampleFiles().map((f) => new File([f.bytes.slice()], f.name)), true);
  const pickFiles = () => picker.current?.click();
  const startOver = () => setState({ name: "start" });

  useEffect(() => {
    // 새 화면의 맨 위에서 시작하게 한다. 화면 낭독기는 결과 제목부터 읽는다.
    if (state.name === "result") document.getElementById("result-title")?.focus({ preventScroll: true });
    if (state.name !== "reading") window.scrollTo(0, 0);
  }, [state.name]);

  const dragProps = {
    onDragOver(event: DragEvent) {
      if (!event.dataTransfer.types.includes("Files")) return;
      event.preventDefault();
      setDragging(true);
    },
    onDragLeave(event: DragEvent) {
      if (event.currentTarget === event.target || !event.relatedTarget) setDragging(false);
    },
    onDrop(event: DragEvent) {
      event.preventDefault();
      setDragging(false);
      void read([...event.dataTransfer.files]);
    },
  };

  return (
    <div className={`app app-${state.name === "result" ? "result" : "start"}`} {...dragProps}>
      <header className="topbar">
        <button type="button" className="brand" onClick={startOver} aria-label="한글 표 모으기, 처음 화면으로">
          <Logo />
          <span>한글 표 모으기</span>
        </button>
        <PrivacyNote />
        <a className="quiet-link" href={SOURCE_URL}>
          소스 코드
        </a>
        <a className="button button-small contact" href={PROFILE_URL}>
          작업 문의
        </a>
      </header>

      <main>
        {state.name === "result" ? (
          <Result key={state.run} documents={state.documents} sample={state.sample} onPick={pickFiles} onStartOver={startOver} />
        ) : (
          <Start
            progress={state.name === "reading" ? state : null}
            error={state.name === "start" ? state.error : undefined}
            onSample={readSamples}
            onPick={pickFiles}
          />
        )}
      </main>

      <footer className="footer">
        <p>개인 프로젝트이며 AI 도구를 활용해 만들었습니다. 예시 문서는 모두 지어낸 자료입니다.</p>
        <p>
          <a href="./licenses.txt">오픈소스 라이선스</a>
        </p>
      </footer>

      <input
        ref={picker}
        className="visually-hidden"
        type="file"
        multiple
        accept=".hwpx,.hwp"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => {
          void read([...(event.target.files ?? [])]);
          event.target.value = "";
        }}
      />
      {dragging && !reading && (
        <div className="drop-cover" aria-hidden="true">
          <p>여기에 놓으면 표를 모읍니다</p>
        </div>
      )}
    </div>
  );
}
