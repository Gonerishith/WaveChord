import React, { useEffect, useRef } from 'react';
import { audioEngine } from '../lib/audioEngine';

interface AudioVisualizerProps {
  isPlaying: boolean;
  accentRgb: [number, number, number];
  height?: number;
  barCount?: number;
  className?: string;
}

export const AudioVisualizer: React.FC<AudioVisualizerProps> = ({
  isPlaying,
  accentRgb,
  height = 56,
  barCount = 40,
  className = '',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const smoothed = new Float32Array(barCount);
    let phase = 0;

    const render = () => {
      const dpr = window.devicePixelRatio || 1;
      const rect = canvas.getBoundingClientRect();
      if (canvas.width !== Math.floor(rect.width * dpr) || canvas.height !== Math.floor(height * dpr)) {
        canvas.width = Math.floor(rect.width * dpr);
        canvas.height = Math.floor(height * dpr);
      }

      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const freqData = audioEngine.getFrequencyData();
      const [r, g, b] = accentRgb;
      const gap = 3 * dpr;
      const totalWidth = canvas.width;
      const barWidth = Math.max(2 * dpr, (totalWidth - gap * (barCount - 1)) / barCount);

      phase += 0.04;

      for (let i = 0; i < barCount; i++) {
        let target = 0.08;
        if (isPlaying && freqData && freqData.length > 0) {
          const binIdx = Math.min(freqData.length - 1, Math.floor((i / barCount) * (freqData.length * 0.72)));
          target = Math.max(0.08, freqData[binIdx] / 255);
        } else if (isPlaying) {
          // Gentle low-amplitude ambient meter when remote stream disables CORS analyser
          target = 0.14 + Math.abs(Math.sin(phase + i * 0.35)) * 0.28;
        }
        smoothed[i] = smoothed[i] * 0.78 + target * 0.22;
        const barH = Math.max(3 * dpr, smoothed[i] * canvas.height * 0.92);
        const x = i * (barWidth + gap);
        const y = canvas.height - barH;

        const alpha = 0.35 + smoothed[i] * 0.65;
        ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(2)})`;
        ctx.beginPath();
        ctx.roundRect(x, y, barWidth, barH, barWidth / 2);
        ctx.fill();
      }

      rafRef.current = window.requestAnimationFrame(render);
    };

    rafRef.current = window.requestAnimationFrame(render);
    return () => {
      if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
    };
  }, [isPlaying, accentRgb, height, barCount]);

  return (
    <canvas
      ref={canvasRef}
      style={{ height }}
      className={`w-full block ${className}`}
      aria-label="Audio spectrum visualizer"
    />
  );
};
