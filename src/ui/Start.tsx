import { useState } from "react";
import { MAX_FILES } from "../core/read-files.ts";
import { samplesInWorker } from "../worker/client.ts";
import { Desk } from "./Desk.tsx";
import { saveFile } from "./format.ts";

interface Props {
  progress: { done: number; total: number } | null;
  error?: string;
  onSample: () => void;
  onPick: () => void;
}

export function Start({ progress, error, onSample, onPick }: Props) {
  const [saving, setSaving] = useState(false);

  async function downloadSamples() {
    setSaving(true);
    try {
      saveFile(await samplesInWorker(), "예시-비품신청서.zip");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="start">
      <div className="start-text">
        <h1>
          한글 문서마다 흩어진 표를 <span className="nowrap">엑셀 한 장으로</span>
        </h1>
        <p className="lead">
          문서를 하나씩 열어 복사해 붙이는 대신 한 번에 넣으세요. 같은 열끼리 모으고, 빈 칸이나 잘못 적힌 금액처럼 사람이 봐야 할 곳을 짚어 줍니다.
        </p>

        {progress ? (
          <div className="progress" role="status">
            <p>
              문서 {progress.total}개 중 {progress.done}개를 읽었습니다
            </p>
            <progress max={progress.total} value={progress.done} aria-label="문서 읽기" />
          </div>
        ) : (
          <div className="actions">
            <button type="button" className="button button-primary button-large" onClick={onSample}>
              예시 문서로 해 보기
            </button>
            <button type="button" className="button button-large" onClick={onPick}>
              내 파일 고르기
            </button>
          </div>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <p className="hint">HWPX 파일을 이 화면에 끌어다 놓아도 됩니다. 한 번에 {MAX_FILES}개까지 읽습니다. 예전 .hwp 파일은 한글에서 HWPX로 저장한 뒤 넣어 주세요.</p>

        <dl className="scope">
          <div>
            <dt>자동으로 맞추는 것</dt>
            <dd>열 순서, 머리글 띄어쓰기, 합친 칸, 만원·천원 단위</dd>
          </div>
          <div>
            <dt>사람에게 묻는 것</dt>
            <dd>빈 칸, 읽을 수 없는 금액, 겹치는 줄, 틀리거나 애매한 합계</dd>
          </div>
          <div>
            <dt>하지 않는 것</dt>
            <dd>빈 값 채우기, 예전 형식(.hwp)이나 스캔 그림 읽기</dd>
          </div>
        </dl>
        <button type="button" className="text-button" onClick={downloadSamples} disabled={saving}>
          예시 문서를 파일로 받기 (zip)
        </button>
      </div>
      <Desk />
    </div>
  );
}
