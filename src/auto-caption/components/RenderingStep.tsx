import React from 'react';
import { ChatGPTDotMatrix } from './ChatGPTDotMatrix';

interface RenderingStepProps {
  progress: number;
}

export const RenderingStep: React.FC<RenderingStepProps> = ({ progress }) => {
  return (
    <div className="w-full flex items-center justify-center py-6">
      <ChatGPTDotMatrix
        progress={progress}
        label="Rendering video..."
      />
    </div>
  );
};
