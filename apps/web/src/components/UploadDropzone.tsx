import { useEffect, useRef, useState } from "react";

const ACCEPT = ".xlsx,.xls";

type PickProps = {
  onFile: (f: File) => void;
  /** 업로드 진행 중 — 새 파일을 받지 않는다. */
  uploading?: boolean;
};

function FileInput({ inputRef, onFile, uploading, label }: PickProps & {
  inputRef: React.RefObject<HTMLInputElement>;
  label?: string;
}) {
  return (
    <input
      ref={inputRef}
      type="file"
      accept={ACCEPT}
      className="hidden"
      aria-label={label}
      disabled={uploading}
      onChange={(e) => {
        const file = e.target.files?.[0];
        if (file && !uploading) onFile(file);
        e.target.value = ""; // 같은 파일을 다시 골라도 change가 뜨게
      }}
    />
  );
}

/** 거래가 하나도 없을 때 목록 자리에 보여주는 큰 업로드 상자. */
export function UploadDropzone({ onFile, uploading = false }: PickProps) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <div
      aria-disabled={uploading}
      className={`border-2 border-dashed border-line-strong rounded p-8 text-center ${
        uploading ? "opacity-60 cursor-progress" : "cursor-pointer hover:border-line-emphasis"
      }`}
      onClick={() => !uploading && ref.current?.click()}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        e.stopPropagation(); // 화면 전체 드롭(PageFileDrop)과 두 번 처리되지 않게
        const file = e.dataTransfer.files[0];
        if (file && !uploading) onFile(file);
      }}
    >
      <FileInput inputRef={ref} onFile={onFile} uploading={uploading} />
      <p className="text-label-neutral">아직 거래가 없습니다.</p>
      <p className="mt-1 text-sm text-label-alt">
        명세서 엑셀(.xlsx · .xls)을 드래그하거나 클릭해서 업로드
      </p>
    </div>
  );
}

/** 업로드 진행 표시 — 파일 이름과 진행 막대. */
export function UploadProgress({ progress = null, fileName, className = "" }: {
  /** 파일 전송 진행률(0~1). null이면 서버가 처리 중(진행률을 알 수 없음) → 움직이는 막대. */
  progress?: number | null;
  /** 올리는 중인 파일 이름. */
  fileName?: string | null;
  className?: string;
}) {
  // 전송이 끝났으면(100%) 남은 시간은 서버 처리 — 꽉 찬 막대 대신 움직이는 막대로 바꾼다.
  const transferring = progress !== null && progress < 1;
  const percent = transferring ? Math.round(progress * 100) : null;
  return (
    <div className={className}>
      <div className="flex justify-between gap-3 text-xs text-label-alt mb-1">
        <span className="min-w-0 truncate">{fileName ?? "명세서"}</span>
        <span className="whitespace-nowrap">
          {percent !== null ? `올리는 중 ${percent}%` : "거래 분석 중…"}
        </span>
      </div>
      <div
        role="progressbar"
        aria-label="업로드 진행"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent ?? undefined}
        aria-valuetext={percent !== null ? `올리는 중 ${percent}%` : "거래 분석 중"}
        className="h-1.5 w-full rounded-full bg-surface-hover overflow-hidden"
      >
        {percent !== null ? (
          <div
            className="h-full rounded-full bg-primary transition-[width] duration-200"
            style={{ width: `${percent}%` }}
          />
        ) : (
          <div className="h-full w-1/3 rounded-full bg-primary animate-indeterminate" />
        )}
      </div>
    </div>
  );
}

function hasFiles(e: DragEvent): boolean {
  return Array.from(e.dataTransfer?.types ?? []).includes("Files");
}

/** 제목 줄의 업로드 자리. 누르면 파일 선택 창이 열리고, 파일을 끌어다 놓아도 된다는 것을
 *  점선 테두리와 안내 문구로 보여준다. 파일을 화면으로 끌고 들어오면 강조되고,
 *  이 상자가 아니라 화면 어디에 놓아도 업로드한다. */
export function UploadTarget({ onFile, uploading = false }: PickProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false); // 파일을 화면 위로 끌고 있다
  const [over, setOver] = useState(false); // 그 파일이 이 상자 위에 있다
  // 최신 props를 리스너에서 읽는다 — 리스너를 매 렌더마다 다시 달지 않기 위해.
  const latest = useRef({ onFile, uploading });
  latest.current = { onFile, uploading };

  useEffect(() => {
    let depth = 0; // 자식 요소를 드나들 때마다 enter/leave가 오므로 깊이로 센다
    function onEnter(e: DragEvent) {
      if (!hasFiles(e)) return;
      depth += 1;
      setDragging(true);
    }
    function onOver(e: DragEvent) {
      if (hasFiles(e)) e.preventDefault(); // 기본 동작(브라우저가 파일을 열어버림) 막기
    }
    function onLeave(e: DragEvent) {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDragging(false);
    }
    function onDrop(e: DragEvent) {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setDragging(false);
      setOver(false);
      const file = e.dataTransfer?.files[0];
      if (file && !latest.current.uploading) latest.current.onFile(file);
    }
    window.addEventListener("dragenter", onEnter);
    window.addEventListener("dragover", onOver);
    window.addEventListener("dragleave", onLeave);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragenter", onEnter);
      window.removeEventListener("dragover", onOver);
      window.removeEventListener("dragleave", onLeave);
      window.removeEventListener("drop", onDrop);
    };
  }, []);

  const active = dragging && !uploading;
  const tone = !active
    ? "border-line-strong text-label hover:border-line-emphasis hover:text-label-strong"
    : over
      ? "border-primary bg-primary text-label-strong"
      : "border-primary text-primary-label";
  const hint = uploading
    ? "끝나면 다시 올릴 수 있어요"
    : active ? "여기에 놓으세요" : "파일을 여기로 끌어다 놓기";

  return (
    <>
      <button
        type="button"
        aria-label={uploading ? "업로드 중…" : "명세서 업로드"}
        aria-busy={uploading || undefined}
        disabled={uploading}
        data-drop-state={active ? (over ? "over" : "ready") : "idle"}
        onClick={() => inputRef.current?.click()}
        // 놓기(drop)는 window 리스너가 처리한다 — 여기서는 "상자 위에 있다"는 표시만.
        onDragEnter={() => setOver(true)}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
        }}
        className={`inline-flex items-center gap-2 rounded border border-dashed px-3 py-1.5 text-sm transition-colors disabled:opacity-60 ${tone}`}
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="h-4 w-4 shrink-0"
        >
          <path d="M10 13V4M6.5 7.5L10 4l3.5 3.5M4 13v2.5h12V13" />
        </svg>
        <span className="font-medium whitespace-nowrap">
          {uploading ? "업로드 중…" : "명세서 업로드"}
        </span>
        {/* 끌어다 놓기가 없는 좁은 화면(휴대폰)에서는 안내를 숨긴다. */}
        <span
          className={`hidden sm:inline text-xs whitespace-nowrap ${
            active && over ? "text-label-strong" : active ? "text-primary-label" : "text-label-alt"
          }`}
        >
          {hint}
        </span>
      </button>
      <FileInput inputRef={inputRef} onFile={onFile} uploading={uploading} label="명세서 파일" />
    </>
  );
}
