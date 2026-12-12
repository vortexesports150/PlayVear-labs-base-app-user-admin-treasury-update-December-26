import React, { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useBackButton } from '../utils/backHandler';
import {
  HistoryVoiceItem,
  HistoryVideoItem,
  downloadVoiceMP3,
  downloadVideoMP4,
  formatHistoryDateInEnglish,
  extractFirstThreeWordsTitle,
} from '../services/historyStorage';
import { downloadSrtFile, generateSrtContent } from '../utils/subtitleGenerator';
import { generatePlayVearFileName } from '../utils/fileNameHelper';
import {
  X,
  Play,
  Pause,
  Download,
  Trash2,
  HardDrive,
  Clock,
  RotateCcw,
  Check,
  FileText,
  Volume2,
  Search,
  AlertTriangle,
  Film,
  Video as VideoIcon,
  Maximize2,
  Copy,
  Sparkles,
} from 'lucide-react';
import { PlayvearIcon } from './PlayvearIcon';

interface HistoryModalProps {
  isOpen: boolean;
  onClose: () => void;
  historyItems: HistoryVoiceItem[];
  onDeleteItem: (id: string) => void;
  onClearAll: () => void;
  onSelectScript?: (script: string) => void;
  onSelectVoiceToMotionGraphics?: (item: HistoryVoiceItem) => void;
  videoHistoryItems?: HistoryVideoItem[];
  onDeleteVideoItem?: (id: string) => void;
  onClearAllVideos?: () => void;
  defaultTab?: 'voice' | 'video';
}

export const HistoryModal: React.FC<HistoryModalProps> = ({
  isOpen,
  onClose,
  historyItems = [],
  onDeleteItem,
  onClearAll,
  onSelectScript,
  onSelectVoiceToMotionGraphics,
  videoHistoryItems = [],
  onDeleteVideoItem,
  onClearAllVideos,
  defaultTab = 'voice',
}) => {
  const [activeTab, setActiveTab] = useState<'voice' | 'video'>(defaultTab);

  // Voice player states
  const [playingVoiceId, setPlayingVoiceId] = useState<string | null>(null);
  const [voiceCurrentTime, setVoiceCurrentTime] = useState(0);
  const [voiceDuration, setVoiceDuration] = useState(0);

  // Video player states
  const [playingVideoId, setPlayingVideoId] = useState<string | null>(null);
  const [activeVideoSrc, setActiveVideoSrc] = useState<string | null>(null);
  const [previewVideoItem, setPreviewVideoItem] = useState<HistoryVideoItem | null>(null);

  const [showClearConfirmModal, setShowClearConfirmModal] = useState(false);
  const [activeTagModalItem, setActiveTagModalItem] = useState<HistoryVideoItem | null>(null);
  const [copiedTagField, setCopiedTagField] = useState<string | null>(null);

  useBackButton(isOpen && showClearConfirmModal, () => setShowClearConfirmModal(false), 40);
  useBackButton(isOpen && Boolean(activeTagModalItem), () => setActiveTagModalItem(null), 40);
  useBackButton(isOpen && Boolean(previewVideoItem), () => setPreviewVideoItem(null), 40);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copiedSrtId, setCopiedSrtId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  const handleCopySrtPath = (item: HistoryVoiceItem) => {
    const path = item.srtPath || `playvear://srt/${item.id}`;
    const dur = item.duration || Math.max(2, Math.round(item.script.length / 13));
    const srt = item.srtContent || generateSrtContent(item.script, dur);

    try {
      localStorage.setItem(`playvear_srt_${item.id}`, srt);
      localStorage.setItem('playvear_copied_srt_path', path);
      localStorage.setItem('playvear_copied_srt_content', srt);
      localStorage.setItem('playvear_copied_srt_script', item.script);
      localStorage.setItem('playvear_copied_srt_duration', String(dur));
    } catch {}

    navigator.clipboard.writeText(path).catch(() => {});
    setCopiedSrtId(item.id);
    setTimeout(() => setCopiedSrtId(null), 2500);
  };

  const handleDownloadItemSrt = (item: HistoryVoiceItem) => {
    const dur = item.duration || Math.max(2, Math.round(item.script.length / 13));
    const fileName = generatePlayVearFileName(item.script, 'srt', item.createdAt);
    downloadSrtFile(item.script, dur, fileName, item.srtContent);
  };

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const activeAudioUrlRef = useRef<string | null>(null);
  const audioPlayPromiseRef = useRef<Promise<void> | null>(null);
  const activeVideoBlobUrlRef = useRef<string | null>(null);

  // Keep active tab in sync with defaultTab when opening
  useEffect(() => {
    if (isOpen) {
      if (defaultTab) setActiveTab(defaultTab);
    }
  }, [isOpen, defaultTab]);

  // Stop media and cleanup on close
  useEffect(() => {
    if (!isOpen) {
      if (audioRef.current) {
        if (audioPlayPromiseRef.current) {
          audioPlayPromiseRef.current
            .then(() => {
              if (audioRef.current) audioRef.current.pause();
            })
            .catch(() => {});
        } else {
          try {
            audioRef.current.pause();
          } catch {}
        }
      }
      setPlayingVoiceId(null);
      setPlayingVideoId(null);
      setPreviewVideoItem(null);
      setShowClearConfirmModal(false);
      setSearchQuery('');
    }
  }, [isOpen]);

  // Clean up ObjectURLs on unmount
  useEffect(() => {
    return () => {
      if (activeAudioUrlRef.current) {
        URL.revokeObjectURL(activeAudioUrlRef.current);
      }
      if (activeVideoBlobUrlRef.current) {
        URL.revokeObjectURL(activeVideoBlobUrlRef.current);
      }
      if (audioRef.current) {
        try {
          audioRef.current.pause();
        } catch {}
      }
    };
  }, []);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Listen to Escape key or custom back event to close modal / clear confirm
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (activeTagModalItem) {
          setActiveTagModalItem(null);
        } else if (previewVideoItem) {
          setPreviewVideoItem(null);
        } else if (showClearConfirmModal) {
          setShowClearConfirmModal(false);
        } else if (isOpen) {
          onCloseRef.current();
        }
      }
    };

    const handleCloseConfirmEvent = () => {
      setShowClearConfirmModal(false);
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('close-clear-confirm-modal', handleCloseConfirmEvent);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('close-clear-confirm-modal', handleCloseConfirmEvent);
    };
  }, [isOpen, showClearConfirmModal, previewVideoItem, activeTagModalItem]);

  if (!isOpen) return null;

  // ------------------- VOICE PLAYBACK -------------------
  const handleVoicePlayToggle = (item: HistoryVoiceItem) => {
    if (playingVoiceId === item.id) {
      if (audioRef.current) {
        if (audioRef.current.paused) {
          const promise = audioRef.current.play();
          audioPlayPromiseRef.current = promise;
          promise.catch((err) => {
            if (err?.name !== 'AbortError' && !err?.message?.includes('interrupted')) {
              console.error(err);
            }
          });
        } else {
          if (audioPlayPromiseRef.current) {
            audioPlayPromiseRef.current
              .then(() => {
                if (audioRef.current) audioRef.current.pause();
              })
              .catch(() => {});
          } else {
            try {
              audioRef.current.pause();
            } catch {}
          }
          setPlayingVoiceId(null);
        }
      }
      return;
    }

    // Clean up previous audio blob url
    if (activeAudioUrlRef.current) {
      URL.revokeObjectURL(activeAudioUrlRef.current);
      activeAudioUrlRef.current = null;
    }

    try {
      const byteCharacters = atob(item.audioBase64);
      const byteArray = new Uint8Array(byteCharacters.length);
      for (let i = 0; i < byteCharacters.length; i++) {
        byteArray[i] = byteCharacters.charCodeAt(i);
      }
      const isMp3 =
        byteArray.length > 3 &&
        ((byteArray[0] === 0x49 && byteArray[1] === 0x44 && byteArray[2] === 0x33) ||
          (byteArray[0] === 0xff && (byteArray[1] & 0xe0) === 0xe0));
      const isWav =
        byteArray.length > 12 &&
        byteArray[0] === 0x52 &&
        byteArray[1] === 0x49 &&
        byteArray[2] === 0x46 &&
        byteArray[3] === 0x46;
      const resolvedMime = isMp3
        ? 'audio/mpeg'
        : isWav
        ? 'audio/wav'
        : item.mimeType || 'audio/mpeg';
      const dataUri = `data:${resolvedMime};base64,${item.audioBase64}`;

      if (!audioRef.current) {
        audioRef.current = new Audio();
      }

      if (!audioRef.current.paused) {
        if (audioPlayPromiseRef.current) {
          audioPlayPromiseRef.current
            .then(() => {
              if (audioRef.current) audioRef.current.pause();
            })
            .catch(() => {});
        } else {
          try {
            audioRef.current.pause();
          } catch {}
        }
      }

      audioRef.current.src = dataUri;
      audioRef.current.currentTime = 0;
      audioRef.current.ontimeupdate = () => {
        if (audioRef.current) {
          setVoiceCurrentTime(audioRef.current.currentTime);
          setVoiceDuration(audioRef.current.duration || 0);
        }
      };
      audioRef.current.onended = () => {
        setPlayingVoiceId(null);
        setVoiceCurrentTime(0);
      };

      const promise = audioRef.current.play();
      audioPlayPromiseRef.current = promise;
      promise.catch(async (err) => {
        console.warn('History <audio> play fallback to AudioContext:', err);
        try {
          const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
          if (!AudioCtx) return;
          const ctx = new AudioCtx();
          if (ctx.state === 'suspended') await ctx.resume();
          const decoded = await ctx.decodeAudioData(byteArray.buffer.slice(0));
          const src = ctx.createBufferSource();
          src.buffer = decoded;
          src.connect(ctx.destination);
          setVoiceDuration(decoded.duration || 0);
          src.onended = () => {
            setPlayingVoiceId(null);
            setVoiceCurrentTime(0);
            ctx.close().catch(() => {});
          };
          src.start(0);
        } catch (fbErr) {
          console.error('Failed to play audio from history:', fbErr);
          setPlayingVoiceId(null);
        }
      });
      setPlayingVoiceId(item.id);
    } catch (err) {
      console.error('Failed to play audio from history:', err);
    }
  };

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = parseFloat(e.target.value);
    if (audioRef.current) {
      audioRef.current.currentTime = val;
      setVoiceCurrentTime(val);
    }
  };

  const formatTime = (secs: number) => {
    if (isNaN(secs) || secs < 0) return '0:00';
    const m = Math.floor(secs / 60);
    const s = Math.floor(secs % 60);
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  const handleCopyScript = (id: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1800);
  };

  // ------------------- VIDEO PLAYBACK -------------------
  const handleOpenVideoPreview = (item: HistoryVideoItem) => {
    // Stop any playing audio
    if (audioRef.current && !audioRef.current.paused) {
      audioRef.current.pause();
      setPlayingVoiceId(null);
    }

    if (activeVideoBlobUrlRef.current) {
      URL.revokeObjectURL(activeVideoBlobUrlRef.current);
      activeVideoBlobUrlRef.current = null;
    }

    let resolvedSrc = item.videoUrl;
    if (item.videoBlob) {
      resolvedSrc = URL.createObjectURL(item.videoBlob);
      activeVideoBlobUrlRef.current = resolvedSrc;
    }

    setActiveVideoSrc(resolvedSrc);
    setPreviewVideoItem(item);
    setPlayingVideoId(item.id);
  };

  const handleCloseVideoPreview = () => {
    if (activeVideoBlobUrlRef.current) {
      URL.revokeObjectURL(activeVideoBlobUrlRef.current);
      activeVideoBlobUrlRef.current = null;
    }
    setActiveVideoSrc(null);
    setPreviewVideoItem(null);
    setPlayingVideoId(null);
  };

  const getCharacterBadgeStyle = (charId: string) => {
    switch (charId) {
      case 'news_anchor':
        return 'bg-red-950/80 border-red-500/50 text-red-300';
      case 'reviewer':
        return 'bg-cyan-950/70 border-cyan-500/40 text-cyan-300';
      case 'caster':
        return 'bg-emerald-950/70 border-emerald-500/40 text-emerald-300';
      case 'bounty':
        return 'bg-amber-950/70 border-amber-500/40 text-amber-300';
      case 'mystery_teller':
        return 'bg-teal-950/70 border-teal-500/40 text-teal-300';
      case 'nature_poet':
        return 'bg-lime-950/70 border-lime-500/40 text-lime-300';
      case 'horror_thriller':
        return 'bg-purple-950/80 border-purple-500/50 text-purple-300';
      default:
        return 'bg-stone-800 border-stone-600 text-stone-300';
    }
  };

  // Filtered lists
  const filteredVoiceItems = searchQuery.trim()
    ? historyItems.filter(
        (item) =>
          (item.title && item.title.toLowerCase().includes(searchQuery.toLowerCase())) ||
          item.script.toLowerCase().includes(searchQuery.toLowerCase()) ||
          item.characterName.toLowerCase().includes(searchQuery.toLowerCase())
      )
    : historyItems;

  const filteredVideoItems = searchQuery.trim()
    ? videoHistoryItems.filter(
        (item) =>
          item.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
          (item.prompt && item.prompt.toLowerCase().includes(searchQuery.toLowerCase()))
      )
    : videoHistoryItems;

  const currentCount = activeTab === 'voice' ? historyItems.length : videoHistoryItems.length;

  const modalElement = (
    <div
      id="history-modal-backdrop"
      style={{ zIndex: 99999 }}
      className="fixed inset-0 bg-black/95 backdrop-blur-2xl flex flex-col justify-between overflow-hidden animate-in fade-in duration-200"
    >
      {/* FULLSCREEN MODAL CONTAINER */}
      <div
        id="history-modal-content"
        className="w-full h-full max-w-6xl mx-auto flex flex-col bg-[#0b0e14] border-x border-stone-800/80 text-stone-100 shadow-2xl overflow-hidden relative"
      >
        {/* Fullscreen Header Bar */}
        <div className="flex-shrink-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-4 border-b border-stone-800/90 bg-[#10141d]/95 backdrop-blur-md">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-cyan-500/20 to-fuchsia-500/20 border border-cyan-500/40 flex items-center justify-center text-cyan-400 shadow-[0_0_15px_rgba(6,182,212,0.25)]">
              {activeTab === 'voice' ? <Volume2 className="w-5 h-5" /> : <Film className="w-5 h-5 text-fuchsia-400" />}
            </div>
            <div>
              <div className="flex items-center gap-2.5">
                <h2 className="text-lg sm:text-xl font-bold text-stone-100 tracking-tight">
                  {activeTab === 'voice' ? 'Voice History' : 'Video History'}
                </h2>
                <span className="text-xs font-bold bg-cyan-950 text-cyan-300 px-2.5 py-0.5 rounded-full border border-cyan-500/30 font-mono">
                  {currentCount} {activeTab === 'voice' ? (currentCount === 1 ? 'Voice' : 'Voices') : (currentCount === 1 ? 'Video' : 'Videos')}
                </span>
              </div>
              <div className="flex items-center gap-1.5 text-xs text-stone-400 mt-0.5">
                <HardDrive className="w-3.5 h-3.5 text-cyan-400" />
                <span>Saved locally in device storage (Offline Cache)</span>
              </div>
            </div>
          </div>

          {/* Search bar & Controls */}
          <div className="flex items-center gap-3">
            {currentCount > 0 && (
              <div className="relative flex-1 sm:w-60">
                <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={activeTab === 'voice' ? 'Search voice script...' : 'Search video title...'}
                  className="w-full bg-[#161c28] text-xs text-stone-200 placeholder-stone-500 pl-9 pr-3 py-2 rounded-xl border border-stone-800 focus:border-cyan-400 focus:outline-none focus:ring-1 focus:ring-cyan-400/40 transition-all"
                />
              </div>
            )}

            {/* Clear All Option */}
            {currentCount > 0 && (
              <button
                id="clear-all-text-btn"
                type="button"
                onClick={() => setShowClearConfirmModal(true)}
                className="text-[11px] font-normal text-stone-400 hover:text-rose-400 hover:underline cursor-pointer transition-colors p-0 bg-transparent border-0 shrink-0"
              >
                Clear all
              </button>
            )}

            {/* Fullscreen Close Button */}
            <button
              id="close-history-modal-btn"
              type="button"
              onClick={onClose}
              aria-label="Close modal"
              className="p-2 text-stone-400 hover:text-white bg-[#161c28] hover:bg-stone-800 border border-stone-800 rounded-xl transition-all cursor-pointer shadow-sm hover:border-stone-700"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Tab Switcher: Voice History vs Video History */}
        <div className="flex items-center px-5 pt-3 pb-1 border-b border-stone-800/60 bg-[#0e121a]">
          <div className="flex items-center gap-2 p-1 bg-[#141a26] border border-stone-800 rounded-xl">
            <button
              type="button"
              onClick={() => {
                setActiveTab('voice');
                setSearchQuery('');
              }}
              className={`flex items-center gap-2 px-4 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                activeTab === 'voice'
                  ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 shadow-[0_0_12px_rgba(6,182,212,0.25)]'
                  : 'text-stone-400 hover:text-stone-200 border border-transparent'
              }`}
            >
              <Volume2 className="w-3.5 h-3.5" />
              <span>Voice History ({historyItems.length})</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveTab('video');
                setSearchQuery('');
              }}
              className={`flex items-center gap-2 px-4 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                activeTab === 'video'
                  ? 'bg-fuchsia-500/20 text-fuchsia-300 border border-fuchsia-500/40 shadow-[0_0_12px_rgba(217,70,239,0.25)]'
                  : 'text-stone-400 hover:text-stone-200 border border-transparent'
              }`}
            >
              <Film className="w-3.5 h-3.5" />
              <span>Video History ({videoHistoryItems.length})</span>
            </button>
          </div>
        </div>

        {/* Fullscreen Body / History List Grid */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4 custom-scrollbar">
          {/* ===================== TAB 1: VOICE HISTORY ===================== */}
          {activeTab === 'voice' && (
            <>
              {historyItems.length === 0 ? (
                <div className="h-full min-h-[350px] flex flex-col items-center justify-center text-center p-6">
                  <div className="w-12 h-12 rounded-xl bg-[#141a24] border border-stone-800 flex items-center justify-center text-stone-500 mb-3">
                    <Volume2 className="w-6 h-6 text-cyan-500/60" />
                  </div>
                  <h3 className="text-sm font-bold text-stone-200 mb-1">
                    No Voice History Yet
                  </h3>
                  <p className="text-xs text-stone-400 max-w-sm leading-relaxed">
                    Generated audio from Step 1 will appear here in a clean list for quick download.
                  </p>
                </div>
              ) : filteredVoiceItems.length === 0 ? (
                <div className="py-12 text-center text-stone-400 text-xs">
                  No matching voice history found.
                </div>
              ) : (
                <div className="flex flex-col space-y-2 max-w-3xl mx-auto w-full">
                  {filteredVoiceItems.map((item) => {
                    const approxBytes = item.audioBase64 ? Math.floor((item.audioBase64.length * 3) / 4) : 0;
                    const sizeMb = approxBytes > 0
                      ? `${(approxBytes / (1024 * 1024)).toFixed(2)} MB`
                      : `~${(((item.script || '').length * 0.002) || 0.2).toFixed(1)} MB`;
                    const hasTimestampSrt = Boolean(
                      item.hasExactSrt || (Array.isArray(item.wordTimestamps) && item.wordTimestamps.length > 0)
                    );
                    const scriptWords = String(item.script || '')
                      .replace(/\s+/g, ' ')
                      .trim()
                      .split(' ')
                      .filter(Boolean);
                    const shortVoiceTitle =
                      scriptWords.length === 0
                        ? 'Untitled Voice'
                        : scriptWords.length > 3
                        ? `${scriptWords.slice(0, 3).join(' ')}...`
                        : scriptWords.join(' ');

                    return (
                      <div
                        key={item.id}
                        id={`history-item-${item.id}`}
                        className="px-3.5 py-2.5 rounded-xl border border-stone-800/80 bg-[#10141d] hover:border-stone-700 hover:bg-[#131823] transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-4 text-xs"
                      >
                        {/* Top/Left: First 3 words Voice Name + Copy Icon, then Size, SRT & Time/Date last */}
                        <div className="flex flex-col gap-1.5 w-full sm:w-auto sm:min-w-0 sm:flex-1">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span
                              className="text-xs font-semibold text-stone-100 truncate leading-snug"
                              title={shortVoiceTitle}
                            >
                              {shortVoiceTitle}
                            </span>
                            {item.script && (
                              <button
                                type="button"
                                onClick={() => handleCopyScript(item.id, item.script)}
                                title={copiedId === item.id ? 'Copied script' : 'Copy full script'}
                                aria-label="Copy script"
                                className="p-1 rounded-md text-stone-400 hover:text-cyan-300 hover:bg-cyan-950/50 border border-transparent hover:border-cyan-500/30 transition-colors cursor-pointer shrink-0"
                              >
                                {copiedId === item.id ? (
                                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5" />
                                )}
                              </button>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-2 font-mono text-stone-400">
                            <span className="text-cyan-300/90 bg-cyan-950/60 px-1.5 py-0.5 rounded border border-cyan-500/30 text-[10px] shrink-0">
                              {sizeMb}
                            </span>
                            {hasTimestampSrt && (
                              <button
                                type="button"
                                onClick={() => handleDownloadItemSrt(item)}
                                title="Download timestamped SRT"
                                className="text-emerald-300 bg-emerald-950/60 hover:bg-emerald-900/70 px-1.5 py-0.5 rounded border border-emerald-500/35 text-[10px] font-semibold shrink-0 transition-colors cursor-pointer"
                              >
                                SRT
                              </button>
                            )}
                            <span className="text-stone-600">•</span>
                            <span className="flex items-center gap-1 text-[10px] text-stone-400 shrink-0">
                              <Clock className="w-3 h-3 text-cyan-400/80" />
                              {formatHistoryDateInEnglish(item.createdAt, item.formattedDate)}
                            </span>
                          </div>
                        </div>

                        {/* Bottom/Right: Motion Graphics, Download & Delete */}
                        <div className="flex items-center justify-end gap-2 shrink-0 w-full sm:w-auto pt-1.5 sm:pt-0 border-t border-stone-800/60 sm:border-t-0">
                          {onSelectVoiceToMotionGraphics && item.audioBase64 && (
                            <button
                              type="button"
                              onClick={() => onSelectVoiceToMotionGraphics(item)}
                              className="px-2.5 py-1 bg-gradient-to-r from-cyan-950/90 to-teal-950/90 hover:from-cyan-900 hover:to-teal-900 active:scale-95 text-cyan-200 border border-cyan-500/45 font-semibold text-[11px] rounded-lg transition-all flex items-center gap-1 shadow-[0_0_10px_rgba(6,182,212,0.18)] cursor-pointer whitespace-nowrap"
                              title="Create Motion Graphics video directly in Step 3"
                            >
                              <Sparkles className="w-3 h-3 text-cyan-300" />
                              <span>Motion Graphics</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => downloadVoiceMP3(item)}
                            className="px-3 py-1 bg-cyan-500 hover:bg-cyan-400 active:scale-95 text-stone-950 font-bold text-[11px] rounded-lg transition-all flex items-center gap-1 shadow-[0_0_10px_rgba(6,182,212,0.25)] cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>Download</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteItem(item.id)}
                            className="p-1 text-stone-500 hover:text-rose-400 hover:bg-rose-950/40 rounded-lg transition-colors cursor-pointer"
                            title="Delete"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}

          {/* ===================== TAB 2: VIDEO HISTORY ===================== */}
          {activeTab === 'video' && (
            <>
              {videoHistoryItems.length === 0 ? (
                <div className="h-full min-h-[350px] flex flex-col items-center justify-center text-center p-6">
                  <div className="w-12 h-12 rounded-xl bg-[#141a24] border border-stone-800 flex items-center justify-center text-stone-500 mb-3">
                    <Film className="w-6 h-6 text-fuchsia-500/60" />
                  </div>
                  <h3 className="text-sm font-bold text-stone-200 mb-1">
                    No Video History Yet
                  </h3>
                  <p className="text-xs text-stone-400 max-w-sm leading-relaxed">
                    Generated videos from Step 2 will appear here in a clean list for quick download.
                  </p>
                </div>
              ) : filteredVideoItems.length === 0 ? (
                <div className="py-12 text-center text-stone-400 text-xs">
                  No matching video history found.
                </div>
              ) : (
                <div className="flex flex-col space-y-2 max-w-3xl mx-auto w-full">
                  {filteredVideoItems.map((item) => {
                    const sizeMb = item.videoBlob && item.videoBlob.size
                      ? `${(item.videoBlob.size / (1024 * 1024)).toFixed(1)} MB`
                      : `~${((item.duration || 10) * (item.resolution === '2k' ? 0.85 : item.resolution === '1080p' ? 0.55 : 0.3)).toFixed(1)} MB`;
                    const rawPrompt = (item.prompt || '').trim();
                    const isGenericPrompt =
                      !rawPrompt ||
                      /^ai presenter video$/i.test(rawPrompt) ||
                      /^character replacement video$/i.test(rawPrompt);
                    const cleanedTitle = (item.title || '')
                      .replace(/^(?:Auto Caption|Character Replace)\s*:\s*/i, '')
                      .trim();
                    const shortVideoTitle = extractFirstThreeWordsTitle(
                      isGenericPrompt ? cleanedTitle : rawPrompt,
                      cleanedTitle || 'Untitled Video'
                    );

                    return (
                      <div
                        key={item.id}
                        id={`history-video-${item.id}`}
                        className="px-3.5 py-2.5 rounded-xl border border-stone-800/80 bg-[#10141d] hover:border-stone-700 hover:bg-[#131823] transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 text-xs"
                      >
                        {/* Top/Left: First 3 caption words in small font FIRST, then Time/Date & Size */}
                        <div className="flex flex-col gap-1 w-full sm:w-auto sm:min-w-0 sm:flex-1">
                          <span
                            className="text-[10px] sm:text-[11px] font-medium text-stone-200 truncate leading-snug"
                            title={shortVideoTitle}
                          >
                            {shortVideoTitle}
                          </span>
                          <div className="flex flex-wrap items-center gap-2 font-mono text-stone-400">
                            <span className="flex items-center gap-1 text-[10px] text-stone-300 shrink-0">
                              <Clock className="w-3 h-3 text-cyan-400" />
                              {formatHistoryDateInEnglish(item.createdAt, item.formattedDate)}
                            </span>
                            <span className="text-stone-600">•</span>
                            <span className="text-cyan-300/90 bg-cyan-950/60 px-1.5 py-0.5 rounded border border-cyan-500/30 text-[10px] shrink-0">
                              {item.resolution || '768p'} ({item.duration || 12}s) · {sizeMb}
                            </span>
                          </div>
                        </div>

                        {/* Bottom/Right: Download, Tags & Delete */}
                        <div className="flex items-center justify-end gap-2 shrink-0 w-full sm:w-auto pt-1.5 sm:pt-0 border-t border-stone-800/60 sm:border-t-0">
                          {item.metadata && (
                            <button
                              type="button"
                              onClick={() => setActiveTagModalItem(item)}
                              className="px-2.5 py-1 bg-cyan-950/70 hover:bg-cyan-900/80 text-[#00f3ff] border border-cyan-500/40 rounded-lg text-[10px] font-bold transition-all cursor-pointer inline-flex items-center gap-1"
                              title="View AI YouTube Title, Tags & Hashtags"
                            >
                              <span>Tags</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => downloadVideoMP4(item)}
                            className="px-3 py-1 bg-cyan-500 hover:bg-cyan-400 active:scale-95 text-stone-950 font-bold text-[11px] rounded-lg transition-all flex items-center gap-1 shadow-[0_0_10px_rgba(6,182,212,0.25)] cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>Download</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteVideoItem?.(item.id)}
                            className="p-1 text-stone-500 hover:text-rose-400 hover:bg-rose-950/40 rounded-lg transition-colors cursor-pointer"
                            title="Delete"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>

        {/* Fullscreen Footer */}
        <div className="flex-shrink-0 px-6 py-3.5 border-t border-stone-800/90 bg-[#10141d]/95 backdrop-blur-md flex items-center justify-between text-xs text-stone-400">
          <div className="flex items-center gap-2">
            <PlayvearIcon className="w-4 h-4" />
            <span>
              {activeTab === 'voice'
                ? `Total Stored Voices: ${historyItems.length}`
                : `Total Stored Videos: ${videoHistoryItems.length}`}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 bg-stone-800 hover:bg-stone-700 active:scale-95 text-stone-100 font-semibold rounded-xl transition-all cursor-pointer border border-stone-700"
          >
            Close
          </button>
        </div>

        {/* DEDICATED CONFIRMATION MODAL FOR CLEAR ALL */}
        {showClearConfirmModal && (
          <div
            id="clear-all-confirmation-modal"
            className="absolute inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-150"
          >
            <div className="w-full max-w-sm bg-[#131722] border border-rose-500/40 rounded-2xl p-6 shadow-2xl flex flex-col items-center text-center gap-4 animate-in zoom-in-95 duration-150">
              <div className="w-12 h-12 rounded-full bg-rose-950/80 border border-rose-500/50 flex items-center justify-center text-rose-400 shadow-[0_0_15px_rgba(244,63,94,0.3)]">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-base font-bold text-stone-100 mb-1">
                  {activeTab === 'voice' ? 'Clear all voice history?' : 'Clear all video history?'}
                </h3>
                <p className="text-xs text-stone-400 leading-relaxed">
                  This will permanently delete all {currentCount} saved {activeTab === 'voice' ? 'audio' : 'video'} records from your device's local storage. This action cannot be undone.
                </p>
              </div>

              <div className="flex items-center gap-2.5 w-full pt-2">
                <button
                  type="button"
                  onClick={() => setShowClearConfirmModal(false)}
                  className="flex-1 py-2 text-xs font-semibold text-stone-300 hover:text-stone-100 bg-stone-800 hover:bg-stone-700 rounded-xl transition-colors cursor-pointer border border-stone-700"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (activeTab === 'voice') {
                      onClearAll();
                    } else if (onClearAllVideos) {
                      onClearAllVideos();
                    }
                    setShowClearConfirmModal(false);
                  }}
                  className="flex-1 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-500 active:scale-95 rounded-xl transition-all cursor-pointer shadow-lg shadow-rose-900/30"
                >
                  Yes, Clear All
                </button>
              </div>
            </div>
          </div>
        )}

        {/* DEDICATED TAGS MODAL FOR VIDEO AI SOCIAL KIT */}
        {activeTagModalItem && activeTagModalItem.metadata && (
          <div
            id="video-tags-popup-modal"
            className="absolute inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-150"
            onClick={() => setActiveTagModalItem(null)}
          >
            <div
              className="w-full max-w-lg bg-[#0e1320] border border-cyan-500/40 rounded-2xl p-5 shadow-2xl flex flex-col gap-4 animate-in zoom-in-95 duration-150"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                <div className="flex items-center gap-2 text-cyan-300 font-bold text-sm">
                  <span>AI Social Media Kit</span>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTagModalItem(null)}
                  className="p-1 rounded-lg text-slate-400 hover:text-white bg-slate-800/60 hover:bg-slate-700 transition-colors cursor-pointer"
                  title="Close"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* YouTube Title */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] text-slate-400 font-semibold">
                  <span>YouTube Video Title (Bangla)</span>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(activeTagModalItem.metadata!.title);
                      setCopiedTagField('title');
                      setTimeout(() => setCopiedTagField(null), 2000);
                    }}
                    className="text-[#00f3ff] hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    {copiedTagField === 'title' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedTagField === 'title' ? 'Copied!' : 'Copy'}</span>
                  </button>
                </div>
                <div className="p-2.5 rounded-lg bg-black/50 border border-slate-800 text-xs text-white font-medium leading-relaxed">
                  {activeTagModalItem.metadata.title}
                </div>
              </div>

              {/* YouTube Tags */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] text-slate-400 font-semibold">
                  <span>YouTube Tags (Comma separated)</span>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(activeTagModalItem.metadata!.tags);
                      setCopiedTagField('tags');
                      setTimeout(() => setCopiedTagField(null), 2000);
                    }}
                    className="text-[#00f3ff] hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    {copiedTagField === 'tags' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedTagField === 'tags' ? 'Copied!' : 'Copy'}</span>
                  </button>
                </div>
                <div className="p-2.5 rounded-lg bg-black/50 border border-slate-800 text-xs text-slate-300 font-mono leading-relaxed select-all">
                  {activeTagModalItem.metadata.tags}
                </div>
              </div>

              {/* TikTok & FB Hashtags */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] text-slate-400 font-semibold">
                  <span>TikTok &amp; FB Hashtags</span>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(activeTagModalItem.metadata!.hashtags);
                      setCopiedTagField('hashtags');
                      setTimeout(() => setCopiedTagField(null), 2000);
                    }}
                    className="text-[#00f3ff] hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    {copiedTagField === 'hashtags' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedTagField === 'hashtags' ? 'Copied!' : 'Copy'}</span>
                  </button>
                </div>
                <div className="p-2.5 rounded-lg bg-black/50 border border-slate-800 text-xs text-cyan-200 font-mono leading-relaxed select-all">
                  {activeTagModalItem.metadata.hashtags}
                </div>
              </div>

              <div className="pt-1 flex justify-end">
                <button
                  type="button"
                  onClick={() => setActiveTagModalItem(null)}
                  className="px-4 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold cursor-pointer transition-colors"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );

  if (typeof document !== 'undefined') {
    return createPortal(modalElement, document.body);
  }

  return modalElement;
};
