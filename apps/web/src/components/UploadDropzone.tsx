import { useRef } from "react";

type Props = {
  onFile: (f: File) => void;
  /** 업로드 진행 중 — 로딩바를 보여주고 새 파일을 받지 않는다. */
  uploading?: boolean;
  /** 파일 전송 진행률(0~1). null이면 서버가 처리 중(진행률을 알 수 없음) → 움직이는 막대. */
  progress?: number | null;
  /** 올리는 중인 파일 이름. */
  fileName?: string | null;
};

export function UploadDropzone({ onFile, uploading = false, progress = null, fileName }: Props) {
  const ref = useRef<HTMLInputElement>(null);
  // 전송이 끝났으면(100%) 남은 시간은 서버 처리 — 꽉 찬 막대 대신 움직이는 막대로 바꾼다.
  const transferring = progress !== null && progress < 1;
  const percent = transferring ? Math.round(progress * 100) : null;

  function pick(file: File | undefined) {
    if (file && !uploading) onFile(file);
  }

  return (
    <div>
      <div
        aria-disabled={uploading}
        className={`border-2 border-dashed border-line-strong rounded p-8 text-center ${
          uploading ? "opacity-60 cursor-progress" : "cursor-pointer hover:border-line-emphasis"
        }`}
        onClick={() => !uploading && ref.current?.click()}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          pick(e.dataTransfer.files[0]);
        }}
      >
        <input
          ref={ref}
          type="file"
          accept=".xlsx,.xls"
          className="hidden"
          disabled={uploading}
          onChange={(e) => {
            pick(e.target.files?.[0]);
            e.target.value = ""; // 같은 파일을 다시 골라도 change가 뜨게
          }}
        />
        <p className="text-label-alt">명세서 엑셀(.xlsx · .xls)을 드래그하거나 클릭해서 업로드</p>
      </div>

      {uploading && (
        <div className="mt-3">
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
      )}
    </div>
  );
}
