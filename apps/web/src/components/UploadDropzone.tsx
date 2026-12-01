import { useRef } from "react";

export function UploadDropzone({ onFile }: { onFile: (f: File) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <div
      className="border-2 border-dashed border-line-strong rounded p-8 text-center cursor-pointer hover:border-line-emphasis"
      onClick={() => ref.current?.click()}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        const f = e.dataTransfer.files[0];
        if (f) onFile(f);
      }}
    >
      <input
        ref={ref}
        type="file"
        accept=".xlsx,.xls"
        className="hidden"
        onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])}
      />
      <p className="text-label-alt">명세서 엑셀(.xlsx · .xls)을 드래그하거나 클릭해서 업로드</p>
    </div>
  );
}
