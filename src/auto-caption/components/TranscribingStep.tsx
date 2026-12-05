import React from 'react';
import { ChatGPTDotMatrix } from './ChatGPTDotMatrix';

interface TranscribingStepProps {
  progress: number;
}

export const TranscribingStep: React.FC<TranscribingStepProps> = ({ progress }) => {
  return (
    <div className="w-full flex items-center justify-center py-6">
      <ChatGPTDotMatrix
        progress={progress}
        label="Processing video..."
      />
    </div>
  );
};
