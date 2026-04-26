import { useRef, useState, DragEvent } from 'react';
import { Upload, Loader2 } from 'lucide-react';
import { cn } from '../lib/utils';
import { api } from '../lib/api';

interface Props { onUploaded: () => void; }

export function UploadZone({ onUploaded }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const upload = async (file: File) => {
    setUploading(true);
    setError(null);
    try {
      await api.videos.upload(file);
      onUploaded();
    } catch {
      setError('Upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) upload(file);
  };

  return (
    <div
      onDragOver={e => { e.preventDefault(); setDragging(true); }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
      onClick={() => inputRef.current?.click()}
      className={cn(
        'border-2 border-dashed rounded-xl p-8 text-center cursor-pointer transition-colors',
        dragging
          ? 'border-violet-500 bg-violet-500/5'
          : 'border-white/10 hover:border-violet-500/40 hover:bg-white/[0.02]',
      )}
    >
      <input ref={inputRef} type="file" accept="video/*" className="hidden"
        onChange={e => { const f = e.target.files?.[0]; if (f) upload(f); }} />

      {uploading ? (
        <div className="flex flex-col items-center gap-2">
          <Loader2 size={24} className="animate-spin text-violet-400" />
          <p className="text-sm text-gray-400">Uploading…</p>
        </div>
      ) : (
        <div className="flex flex-col items-center gap-2">
          <Upload size={24} className="text-gray-500" />
          <p className="text-sm text-white/70">Drop a video or click to browse</p>
          <p className="text-xs text-gray-500">MP4, MOV, MKV, AVI up to 20 GB</p>
          {error && <p className="text-xs text-red-400 mt-1">{error}</p>}
        </div>
      )}
    </div>
  );
}
