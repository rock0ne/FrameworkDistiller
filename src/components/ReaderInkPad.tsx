import React, { useEffect, useRef, useState } from 'react';
import { Eraser, PenTool, Trash2 } from 'lucide-react';

interface ReaderInkPadProps {
  value?: string;
  onChange: (dataUrl: string | undefined) => void;
}

const INK_COLOR = '#1d2733';
const PAD_HEIGHT = 210;

export const ReaderInkPad: React.FC<ReaderInkPadProps> = ({ value, onChange }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawnRef = useRef<boolean>(Boolean(value));
  const lastRef = useRef<{ x: number; y: number } | null>(null);
  const [tool, setTool] = useState<'pen' | 'eraser'>('pen');

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const width = Math.max(260, Math.round(canvas.clientWidth * dpr));
    const height = Math.round(PAD_HEIGHT * dpr);
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, width, height);

    if (value) {
      const img = new Image();
      img.onload = () => {
        ctx.drawImage(img, 0, 0, width, height);
      };
      img.src = value;
      drawnRef.current = true;
    } else {
      drawnRef.current = false;
    }
    // Only initialize on mount or explicit external reset
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement> | PointerEvent) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / Math.max(1, rect.width)) * canvas.width,
      y: ((e.clientY - rect.top) / Math.max(1, rect.height)) * canvas.height,
    };
  };

  const drawStroke = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx || !lastRef.current) return;

    const dpr = window.devicePixelRatio || 1;
    // Supports physical stylus eraser end (buttons & 32) OR UI eraser toggle
    const erasing = tool === 'eraser' || (e.buttons & 32) !== 0;
    ctx.globalCompositeOperation = erasing ? 'destination-out' : 'source-over';
    ctx.strokeStyle = INK_COLOR;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth =
      (erasing
        ? 18
        : e.pointerType === 'pen'
          ? 1.1 + 3.4 * (e.pressure || 0.5)
          : 2.4) * dpr;

    const nativeEvent = e.nativeEvent as PointerEvent & {
      getCoalescedEvents?: () => PointerEvent[];
    };
    const events =
      typeof nativeEvent.getCoalescedEvents === 'function'
        ? nativeEvent.getCoalescedEvents()
        : [];
    const points = events.length > 0 ? events.map(toCanvasPoint) : [toCanvasPoint(e)];

    for (const p of points) {
      ctx.beginPath();
      ctx.moveTo(lastRef.current.x, lastRef.current.y);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
      lastRef.current = p;
    }
    drawnRef.current = true;
  };

  const endStroke = () => {
    if (!lastRef.current) return;
    lastRef.current = null;
    const canvas = canvasRef.current;
    if (!canvas) return;
    onChange(drawnRef.current ? canvas.toDataURL('image/png') : undefined);
  };

  const handleClear = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (canvas && ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    drawnRef.current = false;
    onChange(undefined);
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700">
          <button
            type="button"
            onClick={() => setTool('pen')}
            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
              tool === 'pen'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <PenTool className="w-3 h-3" />
            Pen
          </button>
          <button
            type="button"
            onClick={() => setTool('eraser')}
            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
              tool === 'eraser'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Eraser className="w-3 h-3" />
            Eraser
          </button>
        </div>
        <button
          type="button"
          onClick={handleClear}
          className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-red-600 dark:text-slate-400 dark:hover:text-red-400"
        >
          <Trash2 className="w-3 h-3" />
          Clear Sketch
        </button>
      </div>

      {/* Archival warm paper canvas works cleanly in both light & dark themes */}
      <div className="rounded-lg border border-slate-300 dark:border-slate-700 bg-[#FAF8F2] overflow-hidden touch-none">
        <canvas
          ref={canvasRef}
          style={{ height: `${PAD_HEIGHT}px`, width: '100%' }}
          aria-label="Handwriting and diagram sketch pad"
          className="block cursor-crosshair"
          onPointerDown={(e) => {
            e.preventDefault();
            lastRef.current = toCanvasPoint(e);
            try {
              canvasRef.current?.setPointerCapture(e.pointerId);
            } catch {
              // ignore pointer capture issues
            }
            drawStroke(e);
          }}
          onPointerMove={(e) => {
            if (lastRef.current) drawStroke(e);
          }}
          onPointerUp={endStroke}
          onPointerCancel={endStroke}
        />
      </div>
      <p className="text-[11px] text-slate-500 dark:text-slate-400">
        Draw diagrams or handwritten notes with stylus, touch, or mouse. Pressure &amp; pen eraser supported.
      </p>
    </div>
  );
};
