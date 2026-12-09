import React, { useState, useEffect, useCallback } from 'react';
import { X, Clock, FolderOpen, Trash2, ArrowRight, Loader2 } from 'lucide-react';
import {
  RecentProjectMeta,
  LoadedRecentProject,
  getRecentProjectsMeta,
  loadRecentProjectById,
  deleteRecentProject,
  clearRecentProjects,
  RECENT_PROJECTS_UPDATED_EVENT,
} from '../../services/recentProjectsStorage';
import { useBackButton } from '../../utils/backHandler';

interface RecentProjectsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenProject: (project: LoadedRecentProject) => void;
  userId?: string | null;
}

export const RecentProjectsModal: React.FC<RecentProjectsModalProps> = ({
  isOpen,
  onClose,
  onOpenProject,
  userId,
}) => {
  const [projects, setProjects] = useState<RecentProjectMeta[]>([]);
  const [loadingProjectId, setLoadingProjectId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useBackButton(isOpen, onClose, 35);

  const refreshList = useCallback(() => {
    setProjects(getRecentProjectsMeta(userId));
  }, [userId]);

  useEffect(() => {
    if (!isOpen) return;
    setLoadError(null);
    setLoadingProjectId(null);
    refreshList();
    window.addEventListener(RECENT_PROJECTS_UPDATED_EVENT, refreshList);
    return () => {
      window.removeEventListener(RECENT_PROJECTS_UPDATED_EVENT, refreshList);
    };
  }, [isOpen, refreshList]);

  if (!isOpen) return null;

  const handleOpen = async (meta: RecentProjectMeta) => {
    if (loadingProjectId) return;
    setLoadError(null);
    setLoadingProjectId(meta.id);
    try {
      const loaded = await loadRecentProjectById(meta.id, userId);
      if (!loaded) {
        setLoadError('Saved project data was cleared by browser storage.');
        await deleteRecentProject(meta.id, userId);
        refreshList();
        return;
      }
      onOpenProject(loaded);
      onClose();
    } catch {
      setLoadError('Could not restore this project. Please try again.');
    } finally {
      setLoadingProjectId(null);
    }
  };

  const handleDeleteOne = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    await deleteRecentProject(id, userId);
    refreshList();
  };

  const handleClear = async () => {
    await clearRecentProjects(userId);
    setProjects([]);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl bg-[#0d131f] border border-slate-800 p-5 sm:p-6 shadow-2xl relative"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="absolute top-4 right-4 text-slate-400 hover:text-white p-1.5 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="flex items-center gap-3 mb-4 pr-8">
          <div className="w-10 h-10 rounded-xl bg-[#00f5d4]/10 border border-[#00f5d4]/30 flex items-center justify-center text-[#00f5d4] shrink-0">
            <Clock className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-bold text-white flex items-center gap-2">
              <span>Recent Projects</span>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700">
                Max 3
              </span>
            </h3>
          </div>
        </div>

        {loadError && (
          <div className="mb-3 px-3 py-2 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
            {loadError}
          </div>
        )}

        {projects.length === 0 ? (
          <div className="py-10 px-4 text-center border border-dashed border-slate-800 rounded-xl bg-slate-900/40">
            <FolderOpen className="w-10 h-10 text-slate-600 mx-auto mb-3" />
            <p className="text-sm font-medium text-slate-300">No Recent Projects Yet</p>
            <p className="text-xs text-slate-500 max-w-xs mx-auto mt-1">
              Upload a video in Step 3 (Caption &amp; Overlay). Your last 3 edits will auto-save here automatically.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5 my-4 max-h-[360px] overflow-y-auto pr-1">
            {projects.map((proj) => {
              const dateStr = new Date(proj.updatedAt).toLocaleString([], {
                month: 'short',
                day: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
              });
              const isLoading = loadingProjectId === proj.id;
              const stepLabel = proj.step === 'select_style' ? 'Format & Style' : 'Review Text';

              return (
                <div
                  key={proj.id}
                  onClick={() => void handleOpen(proj)}
                  className="group p-3.5 rounded-xl border border-slate-800 bg-slate-900/70 hover:bg-slate-800/80 hover:border-[#00f5d4]/50 transition-all cursor-pointer flex items-center justify-between gap-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-xs font-bold text-white truncate group-hover:text-[#00f5d4] transition-colors">
                        {proj.title || proj.videoFilename || 'Untitled Project'}
                      </span>
                      {proj.hasMotion && (
                        <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] bg-[#00f5d4]/10 text-[#00f5d4] font-medium shrink-0">
                          Motion
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-400 font-mono">
                      <span>{dateStr}</span>
                      <span>·</span>
                      <span>{proj.wordsCount} words</span>
                      {typeof proj.videoDuration === 'number' && proj.videoDuration > 0 && (
                        <>
                          <span>·</span>
                          <span>{Math.round(proj.videoDuration)}s</span>
                        </>
                      )}
                      <span>·</span>
                      <span className="text-cyan-300 font-semibold">{stepLabel}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={(e) => void handleDeleteOne(e, proj.id)}
                      title="Remove project"
                      aria-label="Remove project"
                      className="w-8 h-8 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-rose-950/40 flex items-center justify-center transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                    <div className="w-8 h-8 rounded-lg bg-slate-800 group-hover:bg-[#00f5d4] group-hover:text-slate-950 text-slate-300 flex items-center justify-center transition-colors">
                      {isLoading ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <ArrowRight className="w-4 h-4" />
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div className="flex items-center justify-between pt-3 border-t border-slate-800 text-xs">
          {projects.length > 0 ? (
            <button
              type="button"
              onClick={() => void handleClear()}
              className="inline-flex items-center gap-1.5 text-rose-400 hover:text-rose-300 transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear All</span>
            </button>
          ) : (
            <span className="text-slate-500 text-[11px]">Max 3 projects stored locally</span>
          )}

          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 font-semibold rounded-xl bg-slate-800 hover:bg-slate-700 text-white transition-colors cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
