import React from 'react';
import { DollarSign, Zap } from 'lucide-react';
import { SUPPORTED_MODELS } from '../data/presets';

interface PricingCalculatorProps {
  selectedDuration: number;
  selectedResolution?: string;
  selectedModel: string;
}

export const PricingCalculator: React.FC<PricingCalculatorProps> = ({
  selectedDuration,
  selectedResolution = '720p',
  selectedModel,
}) => {
  const currentModel = SUPPORTED_MODELS.find((m) => m.id === selectedModel) || SUPPORTED_MODELS[0];
  
  // Rate per second based on standard 720p resolution
  const ratePerSec = currentModel.costPerSec768p;
  
  const totalCostUsd = ratePerSec * selectedDuration;

  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-6 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-4">
        <div>
          <h3 className="text-base font-semibold text-white flex items-center gap-2">
            <DollarSign className="h-5 w-5 text-emerald-400" />
            <span>Pricing & Cost Estimator</span>
          </h3>
          <p className="text-xs text-slate-400 mt-1">
            Estimated generation cost based on official per-second billing:
          </p>
        </div>

        {/* Highlight cost box */}
        <div className="flex items-baseline gap-2 bg-emerald-950/40 border border-emerald-500/30 px-4 py-2 rounded-xl text-emerald-300">
          <span className="text-2xl font-bold font-mono">${totalCostUsd.toFixed(2)}</span>
          <span className="text-[11px] text-slate-400">/ {selectedDuration}s @ {selectedResolution}</span>
        </div>
      </div>

      {/* Model Comparison Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-slate-800 text-slate-400 font-semibold">
              <th className="pb-3 pr-4">Model Name</th>
              <th className="pb-3 px-4">Cost / Second</th>
              <th className="pb-3 px-4">{selectedDuration}s Total Cost</th>
              <th className="pb-3 pl-4">Key Capabilities</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/60 font-mono">
            {SUPPORTED_MODELS.map((model) => {
              const rate = model.costPerSec768p;
              const costUsd = rate * selectedDuration;
              const isSelected = model.id === selectedModel;

              return (
                <tr
                  key={model.id}
                  className={`transition-colors ${
                    isSelected ? 'bg-indigo-950/30 text-white font-medium' : 'text-slate-300 hover:bg-slate-800/40'
                  }`}
                >
                  <td className="py-3.5 pr-4 font-sans">
                    <div className="font-semibold text-white flex items-center gap-2">
                      <span>{model.name}</span>
                      {isSelected && (
                        <span className="px-1.5 py-0.5 rounded text-[10px] bg-indigo-500 text-white uppercase font-sans">
                          Active
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-400 font-sans mt-0.5">{model.badge}</div>
                  </td>
                  <td className="py-3.5 px-4 tabular-nums">${rate.toFixed(3)}/s</td>
                  <td className="py-3.5 px-4 text-emerald-400 font-semibold tabular-nums">
                    ${costUsd.toFixed(2)}
                  </td>
                  <td className="py-3.5 pl-4 text-slate-400 font-sans text-[11px] max-w-xs">
                    {model.description}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Helpful notes */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 text-xs text-slate-400">
        <div className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-950/40 border border-slate-800">
          <Zap className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
          <div>
            <span className="font-semibold text-slate-200 block mb-0.5">Why PlayVear AI is Cost-Effective</span>
            PlayVear charges just $0.02 per second, delivering high-fidelity talking avatars with reliable facial consistency.
          </div>
        </div>

        <div className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-950/40 border border-slate-800">
          <div>
            <span className="font-semibold text-slate-200 block mb-0.5">No Hidden Subscription Fees</span>
            Pay-as-you-go architecture: you only pay for the exact seconds of video generated.
          </div>
        </div>
      </div>
    </div>
  );
};
