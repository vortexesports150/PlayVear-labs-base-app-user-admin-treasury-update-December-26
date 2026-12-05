import React, { useState, useRef, useEffect } from 'react';
import { Play, Pause, Volume2, VolumeX } from 'lucide-react';
import { downloadSrtFile } from '../utils/subtitleGenerator';
import { generatePlayVearFileName } from '../utils/fileNameHelper';

interface AudioPlayerProps {
  audioUrl: string;
  fallbackDataUri?: string;
  audioBase64?: string;
  initialDuration?: number;
  audioFormat?: 'mp3' | 'wav';
  characterId: string;
  scriptText?: string;
  onDownloadRaw: () => void;
}

export const AudioPlayer: React.FC<AudioPlayerProps> = ({
  audioUrl,
  fallbackDataUri,
  audioBase64,
  initialDuration,
  audioFormat = 'mp3',
  characterId,
  scriptText = '',
  onDownloadRaw,
}) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const playPromiseRef = useRef<Promise<void> | null>(null);

  // Web Audio API fallback state if HTMLAudioElement fails to play in sandboxed iframe/browser
  const webAudioCtxRef = useRef<AudioContext | null>(null);
  const webAudioBufferRef = useRef<AudioBuffer | null>(null);
  const webAudioSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const webAudioGainRef = useRef<GainNode | null>(null);
  const webAudioTimerRef = useRef<number | null>(null);
  const webAudioStartAtRef = useRef<number>(0);
  const webAudioOffsetRef = useRef<number>(0);
  const usingWebAudioRef = useRef<boolean>(false);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(initialDuration && initialDuration > 0 ? initialDuration : 0);
  const [isMuted, setIsMuted] = useState(false);
  const [hasError, setHasError] = useState(false);

  const primarySrc = fallbackDataUri || audioUrl;

  const stopWebAudio = (resetOffset: boolean = false) => {
    if (webAudioTimerRef.current !== null) {
      window.clearInterval(webAudioTimerRef.current);
      webAudioTimerRef.current = null;
    }
    if (webAudioSourceRef.current) {
      try {
        webAudioSourceRef.current.onended = null;
        webAudioSourceRef.current.stop();
        webAudioSourceRef.current.disconnect();
      } catch {
        // Ignore
      }
      webAudioSourceRef.current = null;
    }
    if (webAudioGainRef.current) {
      try {
        webAudioGainRef.current.disconnect();
      } catch {
        // Ignore
      }
      webAudioGainRef.current = null;
    }
    if (resetOffset) {
      webAudioOffsetRef.current = 0;
    }
  };

  const getAudioArrayBuffer = async (): Promise<ArrayBuffer> => {
    if (audioBase64) {
      const bin = atob(audioBase64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) {
        bytes[i] = bin.charCodeAt(i);
      }
      return bytes.buffer;
    }
    const resp = await fetch(primarySrc);
    return await resp.arrayBuffer();
  };

  // Reset playback state cleanly on audio change
  useEffect(() => {
    stopWebAudio(true);
    webAudioBufferRef.current = null;
    usingWebAudioRef.current = false;

    const audio = audioRef.current;
    if (audio) {
      if (playPromiseRef.current) {
        playPromiseRef.current
          .then(() => {
            audioRef.current?.pause();
          })
          .catch(() => {});
      } else {
        try {
          audio.pause();
        } catch {
          // Ignore
        }
      }
    }
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(initialDuration && initialDuration > 0 ? initialDuration : 0);
    setHasError(false);

    return () => {
      stopWebAudio(true);
    };
  }, [primarySrc, initialDuration]);

  const startWebAudioAt = async (offsetSec: number) => {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) throw new Error('AudioContext unsupported');

    if (!webAudioCtxRef.current || webAudioCtxRef.current.state === 'closed') {
      webAudioCtxRef.current = new AudioCtx();
    }
    const ctx = webAudioCtxRef.current;
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    if (!webAudioBufferRef.current) {
      const arrBuf = await getAudioArrayBuffer();
      webAudioBufferRef.current = await ctx.decodeAudioData(arrBuf.slice(0));
    }

    const decoded = webAudioBufferRef.current;
    if (!decoded || decoded.duration <= 0) {
      throw new Error('Decoded audio buffer is empty');
    }

    usingWebAudioRef.current = true;
    setDuration(decoded.duration);
    setHasError(false);

    stopWebAudio(false);

    const safeOffset = Math.max(0, Math.min(offsetSec, Math.max(0, decoded.duration - 0.02)));
    const source = ctx.createBufferSource();
    source.buffer = decoded;
    const gain = ctx.createGain();
    gain.gain.value = isMuted ? 0 : 1;
    source.connect(gain);
    gain.connect(ctx.destination);

    webAudioSourceRef.current = source;
    webAudioGainRef.current = gain;
    webAudioOffsetRef.current = safeOffset;
    webAudioStartAtRef.current = ctx.currentTime - safeOffset;

    source.onended = () => {
      if (webAudioSourceRef.current === source) {
        stopWebAudio(true);
        setIsPlaying(false);
        setCurrentTime(0);
      }
    };

    source.start(0, safeOffset);
    setIsPlaying(true);

    webAudioTimerRef.current = window.setInterval(() => {
      if (!webAudioCtxRef.current || !webAudioBufferRef.current) return;
      const elapsed = webAudioCtxRef.current.currentTime - webAudioStartAtRef.current;
      setCurrentTime(Math.min(webAudioBufferRef.current.duration, Math.max(0, elapsed)));
    }, 100);
  };

  const togglePlay = async () => {
    const audio = audioRef.current;
    setHasError(false);

    if (isPlaying) {
      if (usingWebAudioRef.current && webAudioCtxRef.current) {
        const elapsed = webAudioCtxRef.current.currentTime - webAudioStartAtRef.current;
        webAudioOffsetRef.current = Math.max(0, elapsed);
        stopWebAudio(false);
      } else if (audio && !audio.paused) {
        try {
          audio.pause();
        } catch (err) {
          console.warn('Pause error:', err);
        }
      }
      setIsPlaying(false);
      return;
    }

    // If Web Audio fallback is active, play directly via Web Audio API
    if (usingWebAudioRef.current) {
      try {
        await startWebAudioAt(webAudioOffsetRef.current);
      } catch (err) {
        console.error('Web Audio playback error:', err);
        setHasError(true);
        setIsPlaying(false);
      }
      return;
    }

    // If audioBase64 is present and <audio> has an error or failed to find a source, jump straight to Web Audio API
    const audioHasSourceIssue =
      !audio || Boolean(audio.error) || audio.networkState === HTMLMediaElement.NETWORK_NO_SOURCE;

    if (!audioHasSourceIssue && audio) {
      try {
        const promise = audio.play();
        playPromiseRef.current = promise;
        await promise;
        setIsPlaying(true);
        return;
      } catch (err: any) {
        console.warn('Primary <audio> play failed, switching to Web Audio API fallback:', err);
      } finally {
        playPromiseRef.current = null;
      }
    }

    // Fallback: decode and play directly in memory via Web Audio API
    try {
      await startWebAudioAt(currentTime || 0);
    } catch (fallbackErr) {
      console.error('Audio playback error on all engines:', fallbackErr);
      setHasError(true);
      setIsPlaying(false);
    }
  };

  const handleAudioError = (e: React.SyntheticEvent<HTMLAudioElement, Event>) => {
    const target = e.currentTarget;
    if (!primarySrc || !target.currentSrc) {
      return;
    }
    if (target.error && target.error.code !== 0) {
      console.warn('Voice playback notice:', target.error.message || target.error.code);
      if (audioUrl && target.src !== audioUrl) {
        target.src = audioUrl;
        return;
      }
      // Pre-decode duration via Web Audio API so user can still play seamlessly
      startWebAudioPrepareDuration();
    }
  };

  const startWebAudioPrepareDuration = async () => {
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) {
        setHasError(true);
        return;
      }
      if (!webAudioCtxRef.current || webAudioCtxRef.current.state === 'closed') {
        webAudioCtxRef.current = new AudioCtx();
      }
      const arrBuf = await getAudioArrayBuffer();
      const decoded = await webAudioCtxRef.current.decodeAudioData(arrBuf.slice(0));
      webAudioBufferRef.current = decoded;
      usingWebAudioRef.current = true;
      setDuration(decoded.duration || 0);
      setHasError(false);
    } catch {
      setHasError(true);
      setIsPlaying(false);
    }
  };

  const handleTimeUpdate = () => {
    if (!usingWebAudioRef.current && audioRef.current) {
      setCurrentTime(audioRef.current.currentTime);
    }
  };

  const handleLoadedMetadata = () => {
    if (audioRef.current) {
      const d = audioRef.current.duration;
      if (Number.isFinite(d) && d > 0) {
        setDuration(d);
      }
      setHasError(false);
    }
  };

  const handleEnded = () => {
    setIsPlaying(false);
    setCurrentTime(0);
  };

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const time = parseFloat(e.target.value);
    setCurrentTime(time);
    if (usingWebAudioRef.current) {
      webAudioOffsetRef.current = time;
      if (isPlaying) {
        startWebAudioAt(time).catch(() => setIsPlaying(false));
      }
    } else if (audioRef.current) {
      audioRef.current.currentTime = time;
    }
  };

  const toggleMute = () => {
    const nextMuted = !isMuted;
    if (audioRef.current) {
      audioRef.current.muted = nextMuted;
    }
    if (webAudioGainRef.current) {
      webAudioGainRef.current.gain.value = nextMuted ? 0 : 1;
    }
    setIsMuted(nextMuted);
  };

  const formatTime = (seconds: number) => {
    if (isNaN(seconds) || !Number.isFinite(seconds) || seconds < 0) return '0:00';
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
  };

  const handleDownloadSubtitle = () => {
    const safeDuration = duration || (audioRef.current?.duration ?? 0);
    const fileName = generatePlayVearFileName(scriptText, 'srt');
    downloadSrtFile(scriptText, safeDuration, fileName);
  };

  return (
    <div id="audio-player-layout" className="w-full flex flex-col items-center gap-3">
      {/* Primary Voice Audio Element */}
      <audio
        key={primarySrc}
        ref={audioRef}
        src={primarySrc}
        onTimeUpdate={handleTimeUpdate}
        onLoadedMetadata={handleLoadedMetadata}
        onCanPlay={() => setHasError(false)}
        onPlay={() => setIsPlaying(true)}
        onPause={() => {
          if (!usingWebAudioRef.current) setIsPlaying(false);
        }}
        onEnded={handleEnded}
        onError={handleAudioError}
        preload="auto"
      />

      {/* Main Voice Player Bar */}
      <div
        id="voice-play-layout"
        className="w-full bg-gradient-to-r from-[#090e19]/95 via-[#0c1424]/95 to-[#160c22]/95 text-stone-100 rounded-2xl p-4 sm:p-5 border border-cyan-500/40 shadow-[0_0_30px_rgba(0,243,255,0.12)] flex items-center gap-3 sm:gap-4 backdrop-blur-xl"
      >
        {/* Play/Pause Button - 20% Neon Magenta Accent */}
        <button
          id="audio-play-toggle-btn"
          type="button"
          onClick={togglePlay}
          aria-label={isPlaying ? 'Pause' : 'Play'}
          className="w-12 h-12 flex-shrink-0 rounded-full bg-gradient-to-r from-fuchsia-500 to-fuchsia-600 hover:from-fuchsia-400 hover:to-fuchsia-500 active:from-fuchsia-700 active:to-fuchsia-800 text-white flex items-center justify-center transition-all active:scale-95 cursor-pointer shadow-[0_0_20px_rgba(255,0,234,0.6)] hover:shadow-[0_0_28px_rgba(255,0,234,0.85)] border border-fuchsia-300"
        >
          {isPlaying ? (
            <Pause className="w-5 h-5 fill-current" />
          ) : (
            <Play className="w-5 h-5 fill-current ml-0.5" />
          )}
        </button>

        <div className="flex-1 flex flex-col gap-1.5">
          <input
            id="audio-progress-bar"
            type="range"
            min={0}
            max={duration || 100}
            value={currentTime}
            onChange={handleSeek}
            className="w-full h-1.5 bg-[#060a12] border border-cyan-950/60 rounded-lg appearance-none cursor-pointer accent-[#00f3ff]"
          />
          <div className="flex justify-between text-xs text-cyan-300 font-mono">
            <span>{formatTime(currentTime)}</span>
            <span>{formatTime(duration)}</span>
          </div>
        </div>

        <button
          id="audio-mute-toggle-btn"
          type="button"
          onClick={toggleMute}
          aria-label="Toggle mute"
          className="p-2 text-cyan-400 hover:text-cyan-200 transition-colors cursor-pointer"
        >
          {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
        </button>
      </div>

      {hasError && (
        <p className="text-[11px] text-amber-300 text-center">
          Audio playback failed in browser. Please click Play again or download the file.
        </p>
      )}

      {/* Minimalist Text-Only Action Links */}
      <div className="flex items-center justify-center gap-4 sm:gap-6 text-xs select-none pt-0.5">
        <button
          id="download-mp3-button"
          type="button"
          onClick={onDownloadRaw}
          className="text-cyan-300 hover:text-white hover:drop-shadow-[0_0_8px_#00f3ff] hover:underline cursor-pointer transition-colors p-0 bg-transparent border-0 font-bold"
        >
          Download {audioFormat === 'wav' ? 'WAV' : 'MP3'}
        </button>

        <span className="text-fuchsia-500/60 font-bold">|</span>

        <button
          id="download-subtitle-button"
          type="button"
          onClick={handleDownloadSubtitle}
          className="text-cyan-300 hover:text-white hover:drop-shadow-[0_0_8px_#00f3ff] hover:underline cursor-pointer transition-colors p-0 bg-transparent border-0 font-bold"
          title="Download auto-timed Subtitle (.srt)"
        >
          Subtitle (.SRT)
        </button>
      </div>
    </div>
  );
};
