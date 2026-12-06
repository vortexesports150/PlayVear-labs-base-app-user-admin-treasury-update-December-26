import React from 'react';
import { ChatGPTDotMatrix } from './ChatGPTDotMatrix';

interface RenderingStepProps {
  progress: number;
  stage?: string;
  stageMessage?: string;
  queuePosition?: number;
}

export const RenderingStep: React.FC<RenderingStepProps> = ({
  progress,
  stage = 'rendering',
  stageMessage = 'Rendering video...',
  queuePosition = 0,
}) => {
  return (
    <div className="w-full flex flex-col items-center justify-center py-6 animate-in fade-in duration-300">
      {queuePosition > 0 && (
        <div className="mb-3 inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-300 text-xs font-medium shadow-sm animate-pulse">
          <span className="w-2 h-2 rounded-full bg-amber-400 animate-ping" />
          <span>In Queue: Position #{queuePosition} (1-by-1 safe render)</span>
        </div>
      )}
      <ChatGPTDotMatrix
        progress={progress}
        label={stageMessage}
      />
    </div>
  );
};

