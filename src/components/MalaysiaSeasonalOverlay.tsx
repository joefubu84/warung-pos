import React, { useEffect, useRef, useState, useCallback, memo } from 'react';
import { Volume2, VolumeX, Music } from 'lucide-react';
import type { MalaysiaSeasonTheme, NoteStep } from '@/lib/malaysia-seasons';

const MUTE_STORAGE_KEY = 'warung_seasonal_music_muted';

interface ParticleSpec {
  id: number;
  char: string;
  leftPercent: number;
  durationSec: number;
  delaySec: number;
  sizePx: number;
  driftPx: number;
  opacity: number;
}

function buildParticles(chars: string[]): ParticleSpec[] {
  const count = 18;
  return Array.from({ length: count }, (_, i) => ({
    id: i,
    char: chars[i % chars.length] || '✨',
    leftPercent: Math.round(((i * 37 + 11) % 94) + 3),
    durationSec: 8 + (i % 6) * 2.2,
    delaySec: -((i * 1.7) % 12),
    sizePx: 14 + (i % 4) * 4,
    driftPx: (i % 2 === 0 ? 1 : -1) * (18 + (i % 3) * 14),
    opacity: 0.45 + (i % 3) * 0.15,
  }));
}

export const SeasonalGreetingBanner = memo(({ season }: { season: MalaysiaSeasonTheme }) => {
  return (
    <div
      className={`inline-flex items-center gap-2 py-1.5 px-4 rounded-full border shadow-xs text-xs font-bold ${season.bannerBgClass} ${season.bannerTextClass} ${season.bannerBorderClass}`}
    >
      <span className="text-sm leading-none">{season.icon}</span>
      <span>{season.greeting}</span>
    </div>
  );
});

export const MalaysiaSeasonalOverlay = memo(({ season }: { season: MalaysiaSeasonTheme }) => {
  const [isMuted, setIsMuted] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return localStorage.getItem(MUTE_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [isPlaying, setIsPlaying] = useState(false);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const timerRef = useRef<number | null>(null);
  const stepIndexRef = useRef(0);
  const isPlayingRef = useRef(false);

  const particles = React.useMemo(() => buildParticles(season.particles), [season.particles]);

  const stopMusic = useCallback(() => {
    isPlayingRef.current = false;
    setIsPlaying(false);
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (audioCtxRef.current && audioCtxRef.current.state === 'running') {
      audioCtxRef.current.suspend().catch(() => {});
    }
  }, []);

  const scheduleNextNote = useCallback((melody: NoteStep[]) => {
    if (!isPlayingRef.current) return;
    const ctx = audioCtxRef.current;
    if (!ctx || ctx.state !== 'running') return;

    const step = melody[stepIndexRef.current % melody.length];
    stepIndexRef.current = (stepIndexRef.current + 1) % melody.length;

    if (step && step.freq > 0) {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      // Warm music-box / celesta tone
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(step.freq, now);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.065, now + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + Math.max(0.18, step.dur * 0.95));

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + step.dur + 0.05);
    }

    const waitMs = Math.max(120, Math.round((step?.dur || 0.35) * 1000));
    timerRef.current = window.setTimeout(() => scheduleNextNote(melody), waitMs);
  }, []);

  const startMusic = useCallback(async () => {
    if (typeof window === 'undefined') return;
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      if (!audioCtxRef.current) {
        audioCtxRef.current = new AudioCtx();
      }
      if (audioCtxRef.current.state === 'suspended') {
        await audioCtxRef.current.resume();
      }
      if (audioCtxRef.current.state !== 'running') return;

      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      isPlayingRef.current = true;
      setIsPlaying(true);
      scheduleNextNote(season.melody);
    } catch {
      // Browser autoplay blocked until user interacts
    }
  }, [season.melody, scheduleNextNote]);

  // Auto-start gently on first user gesture if user hasn't muted it
  useEffect(() => {
    if (isMuted) {
      stopMusic();
      return;
    }

    const handleFirstGesture = () => {
      if (!isPlayingRef.current) {
        startMusic();
      }
    };

    window.addEventListener('pointerdown', handleFirstGesture, { once: true });
    window.addEventListener('keydown', handleFirstGesture, { once: true });

    return () => {
      window.removeEventListener('pointerdown', handleFirstGesture);
      window.removeEventListener('keydown', handleFirstGesture);
    };
  }, [isMuted, startMusic, stopMusic]);

  // Cleanup AudioContext on unmount
  useEffect(() => {
    return () => {
      stopMusic();
      if (audioCtxRef.current) {
        audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
      }
    };
  }, [stopMusic]);

  const handleToggleMusic = () => {
    if (isPlaying && !isMuted) {
      setIsMuted(true);
      try {
        localStorage.setItem(MUTE_STORAGE_KEY, 'true');
      } catch {}
      stopMusic();
    } else {
      setIsMuted(false);
      try {
        localStorage.setItem(MUTE_STORAGE_KEY, 'false');
      } catch {}
      startMusic();
    }
  };

  return (
    <>
      <style>{`
        @keyframes warungSeasonalFall {
          0% {
            transform: translate3d(0, -10vh, 0) rotate(0deg);
            opacity: 0;
          }
          10% {
            opacity: var(--p-opacity, 0.6);
          }
          90% {
            opacity: var(--p-opacity, 0.6);
          }
          100% {
            transform: translate3d(var(--p-drift, 24px), 105vh, 0) rotate(360deg);
            opacity: 0;
          }
        }
        .warung-seasonal-particle {
          position: fixed;
          top: -8vh;
          pointer-events: none;
          user-select: none;
          will-change: transform, opacity;
          animation-name: warungSeasonalFall;
          animation-timing-function: linear;
          animation-iteration-count: infinite;
        }
        @media (prefers-reduced-motion: reduce) {
          .warung-seasonal-particle {
            display: none !important;
          }
        }
      `}</style>

      {/* Non-blocking festive particle animation layer */}
      <div aria-hidden="true" className="fixed inset-0 overflow-hidden pointer-events-none z-30">
        {particles.map((p) => (
          <span
            key={p.id}
            className="warung-seasonal-particle"
            style={
              {
                left: `${p.leftPercent}%`,
                fontSize: `${p.sizePx}px`,
                animationDuration: `${p.durationSec}s`,
                animationDelay: `${p.delaySec}s`,
                '--p-drift': `${p.driftPx}px`,
                '--p-opacity': p.opacity,
              } as React.CSSProperties
            }
          >
            {p.char}
          </span>
        ))}
      </div>

      {/* Floating Manual Music Mute / Play Control */}
      <div className="fixed bottom-4 right-4 z-50">
        <button
          type="button"
          onClick={handleToggleMusic}
          aria-label={isPlaying && !isMuted ? `Senyapkan ${season.melodyName}` : `Mainkan ${season.melodyName}`}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-full border shadow-lg text-xs font-bold transition-all active:scale-95 cursor-pointer ${
            isPlaying && !isMuted
              ? season.pillBgClass
              : 'bg-white/95 hover:bg-slate-50 text-slate-700 border-slate-300 backdrop-blur-md'
          }`}
        >
          <span>{season.icon}</span>
          {isPlaying && !isMuted ? (
            <>
              <Volume2 className="w-4 h-4 animate-pulse" />
              <span>{season.melodyName}</span>
              <span className="text-[10px] opacity-85 border-l border-white/30 pl-2">Senyapkan</span>
            </>
          ) : (
            <>
              <VolumeX className="w-4 h-4 text-slate-500" />
              <span>{season.melodyName}</span>
              <span className="text-[10px] text-orange-600 border-l border-slate-200 pl-2 flex items-center gap-1">
                <Music className="w-3 h-3" /> Mainkan
              </span>
            </>
          )}
        </button>
      </div>
    </>
  );
});
