import {
  ExplainerSavedSlotAsset,
  MotionExplainerPlan,
  MotionExplainerScene,
  MotionExplainerSlot,
  WordItem,
} from '../types';

export interface PreservedExplainerSlotHint {
  label: string;
  customWord?: string;
  sceneTitle?: string;
  revealAtSec: number;
  sceneStart: number;
  sceneEnd: number;
  isLargePhoto?: boolean;
  anchorWords?: string[];
}

const STOP_WORDS = new Set([
  'the',
  'a',
  'an',
  'is',
  'are',
  'was',
  'were',
  'in',
  'on',
  'at',
  'of',
  'to',
  'for',
  'and',
  'or',
  'with',
  'by',
  'from',
  'that',
  'this',
  'it',
  'আর',
  'ও',
  'এবং',
  'বা',
  'কিন্তু',
  'যে',
  'যদি',
  'হয়',
  'হয়',
  'হয়ে',
  'হয়ে',
  'করে',
  'থেকে',
  'নিয়ে',
  'নিয়ে',
  'জন্য',
  'এই',
  'ওই',
  'সেই',
  'একটি',
  'একটা',
  'তার',
  'আমার',
  'তোমার',
  'আপনার',
  'আমাদের',
]);

export function normalizeExplainerToken(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[.,!?|।,:;'"`~()[\]{}<>/\\+*=_-]+/g, '')
    .trim();
}

export function tokenizeExplainerPhrase(text?: string): string[] {
  if (!text) return [];
  const rawTokens = String(text)
    .split(/[\s,।|/;:+()[\]{}"'!?-]+/)
    .map(normalizeExplainerToken)
    .filter((t) => t.length >= 2);
  const meaningful = rawTokens.filter((t) => !STOP_WORDS.has(t));
  const base = meaningful.length > 0 ? meaningful : rawTokens;
  return Array.from(new Set(base));
}

function tokenPairScore(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const shorter = a.length <= b.length ? a : b;
  const longer = a.length <= b.length ? b : a;
  if (shorter.length >= 2 && longer.startsWith(shorter) && shorter.length / longer.length >= 0.55) {
    return 0.82;
  }
  if (shorter.length >= 3 && longer.includes(shorter) && shorter.length / longer.length >= 0.6) {
    return 0.72;
  }
  return 0;
}

export function computeTokenSetSimilarity(aTokens: string[], bTokens: string[]): number {
  if (aTokens.length === 0 || bTokens.length === 0) return 0;
  let totalMatch = 0;
  for (const a of aTokens) {
    let best = 0;
    for (const b of bTokens) {
      const s = tokenPairScore(a, b);
      if (s > best) best = s;
      if (best === 1) break;
    }
    totalMatch += best;
  }
  const denom = Math.max(1, Math.min(aTokens.length, bTokens.length) * 0.65 + Math.max(aTokens.length, bTokens.length) * 0.35);
  return Math.min(1, totalMatch / denom);
}

export interface SlotTimingContext {
  revealAtSec: number;
  sceneStart: number;
  sceneEnd: number;
  anchorWordIds: string[];
  anchorWordTexts: string[];
  sceneWordTexts: string[];
}

export function extractSlotTimingContext(
  scene: MotionExplainerScene,
  slotIdx: number,
  words: WordItem[]
): SlotTimingContext {
  const sceneStart = Number(scene.start) || 0;
  const sceneEnd = Math.max(sceneStart + 0.5, Number(scene.end) || sceneStart + 2);
  const slots = Array.isArray(scene.slots) ? scene.slots : [];
  const slot = slots[slotIdx];
  const revealAtSec = Number(slot?.revealAtSec ?? sceneStart);

  const sortedReveals = slots
    .map((s) => Number(s?.revealAtSec ?? sceneStart))
    .sort((a, b) => a - b);
  const nextReveal = sortedReveals.find((t) => t > revealAtSec + 0.15) ?? sceneEnd;

  const winStart = Math.max(sceneStart - 0.5, revealAtSec - 0.9);
  const winEnd = Math.max(revealAtSec + 0.9, Math.min(sceneEnd + 0.4, nextReveal + 0.2));

  let anchorWords = words.filter((w) => w.end >= winStart && w.start <= winEnd);
  if (anchorWords.length === 0 && words.length > 0) {
    let bestWord: WordItem | null = null;
    let bestDist = Infinity;
    for (const w of words) {
      const mid = (w.start + w.end) * 0.5;
      const dist = Math.abs(mid - revealAtSec);
      if (dist < bestDist) {
        bestDist = dist;
        bestWord = w;
      }
    }
    if (bestWord && bestDist <= 2.2) {
      anchorWords = [bestWord];
    }
  }

  const sceneWords = words.filter(
    (w) => w.end >= sceneStart - 0.35 && w.start <= sceneEnd + 0.35
  );

  return {
    revealAtSec,
    sceneStart,
    sceneEnd,
    anchorWordIds: anchorWords.map((w) => w.id).filter(Boolean),
    anchorWordTexts: Array.from(
      new Set(anchorWords.map((w) => normalizeExplainerToken(w.word)).filter((t) => t.length >= 2))
    ),
    sceneWordTexts: Array.from(
      new Set(sceneWords.map((w) => normalizeExplainerToken(w.word)).filter((t) => t.length >= 2))
    ),
  };
}

function buildSlotSearchText(slot: MotionExplainerSlot): string {
  return [slot.customWord, slot.label, slot.sublabel, slot.customPngHint]
    .filter(Boolean)
    .join(' ');
}

function buildAssetSearchText(asset: ExplainerSavedSlotAsset): string {
  return [asset.customWord, asset.slotLabel, asset.slotSublabel, asset.customPngHint]
    .filter(Boolean)
    .join(' ');
}

function isSameSlotAnchor(
  asset: ExplainerSavedSlotAsset,
  scene: MotionExplainerScene,
  slot: MotionExplainerSlot,
  ctx: SlotTimingContext
): boolean {
  const sameTime = Math.abs(asset.revealAtSec - ctx.revealAtSec) <= 0.65;
  const assetWordSet = new Set(asset.anchorWordIds);
  const sharedWordIds = ctx.anchorWordIds.filter((id) => assetWordSet.has(id)).length;
  const labelSim = computeTokenSetSimilarity(
    tokenizeExplainerPhrase(buildAssetSearchText(asset)),
    tokenizeExplainerPhrase(buildSlotSearchText(slot))
  );
  if (sameTime && (sharedWordIds > 0 || labelSim >= 0.45)) return true;
  if (
    Math.abs(asset.sceneStart - ctx.sceneStart) <= 0.6 &&
    Math.abs(asset.sceneEnd - ctx.sceneEnd) <= 0.6 &&
    labelSim >= 0.65
  ) {
    return true;
  }
  return false;
}

export function upsertExplainerSavedAsset(
  existingAssets: ExplainerSavedSlotAsset[] | undefined,
  params: {
    scene: MotionExplainerScene;
    slotIdx: number;
    words: WordItem[];
    customImageDataUrl?: string;
    customImageWidth?: number;
    customImageHeight?: number;
    swappedIconId?: string;
    recommendedMediaSize?: 'icon' | 'large';
  }
): ExplainerSavedSlotAsset[] {
  const list = Array.isArray(existingAssets) ? [...existingAssets] : [];
  const slot = params.scene.slots?.[params.slotIdx];
  if (!slot) return list;

  const ctx = extractSlotTimingContext(params.scene, params.slotIdx, params.words);
  const nextEntry: ExplainerSavedSlotAsset = {
    id: `asset_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    ...(params.customImageDataUrl ? { customImageDataUrl: params.customImageDataUrl } : {}),
    ...(params.customImageWidth ? { customImageWidth: params.customImageWidth } : {}),
    ...(params.customImageHeight ? { customImageHeight: params.customImageHeight } : {}),
    ...(params.swappedIconId ? { swappedIconId: params.swappedIconId } : {}),
    recommendedMediaSize:
      params.recommendedMediaSize ||
      slot.recommendedMediaSize ||
      (params.scene.template === 'image_showcase' ? 'large' : 'icon'),
    slotLabel: slot.label || '',
    slotSublabel: slot.sublabel,
    customWord: slot.customWord,
    customPngHint: slot.customPngHint,
    sceneTitle: params.scene.title,
    revealAtSec: ctx.revealAtSec,
    sceneStart: ctx.sceneStart,
    sceneEnd: ctx.sceneEnd,
    anchorWordIds: ctx.anchorWordIds,
    anchorWordTexts: ctx.anchorWordTexts,
    sceneWordTexts: ctx.sceneWordTexts,
    updatedAt: Date.now(),
  };

  const matchIdx = list.findIndex((a) => isSameSlotAnchor(a, params.scene, slot, ctx));
  if (matchIdx >= 0) {
    nextEntry.id = list[matchIdx].id;
    list[matchIdx] = nextEntry;
  } else {
    list.push(nextEntry);
  }
  return list;
}

export function removeExplainerSavedAssetForSlot(
  existingAssets: ExplainerSavedSlotAsset[] | undefined,
  scene: MotionExplainerScene,
  slotIdx: number,
  words: WordItem[]
): ExplainerSavedSlotAsset[] {
  const list = Array.isArray(existingAssets) ? [...existingAssets] : [];
  const slot = scene.slots?.[slotIdx];
  if (!slot || list.length === 0) return list;
  const ctx = extractSlotTimingContext(scene, slotIdx, words);
  return list.filter((a) => !isSameSlotAnchor(a, scene, slot, ctx));
}

export function harvestAssetsFromPlan(
  existingAssets: ExplainerSavedSlotAsset[] | undefined,
  plan: MotionExplainerPlan | null | undefined,
  words: WordItem[]
): ExplainerSavedSlotAsset[] {
  let acc = Array.isArray(existingAssets) ? [...existingAssets] : [];
  if (!plan || !Array.isArray(plan.scenes)) return acc;

  for (const scene of plan.scenes) {
    if (!Array.isArray(scene.slots)) continue;
    scene.slots.forEach((slot, slIdx) => {
      if (slot.customImageDataUrl) {
        acc = upsertExplainerSavedAsset(acc, {
          scene,
          slotIdx: slIdx,
          words,
          customImageDataUrl: slot.customImageDataUrl,
          customImageWidth: slot.customImageWidth,
          customImageHeight: slot.customImageHeight,
          recommendedMediaSize:
            slot.recommendedMediaSize ||
            (scene.template === 'image_showcase' ? 'large' : 'icon'),
        });
      }
    });
  }
  return acc;
}

function computeOverlapDuration(aStart: number, aEnd: number, bStart: number, bEnd: number): number {
  const start = Math.max(aStart, bStart);
  const end = Math.min(aEnd, bEnd);
  return Math.max(0, end - start);
}

export function reapplySavedAssetsToExplainerPlan(
  plan: MotionExplainerPlan | null | undefined,
  savedAssets: ExplainerSavedSlotAsset[] | undefined,
  words: WordItem[]
): MotionExplainerPlan | null | undefined {
  if (!plan || !Array.isArray(plan.scenes) || !savedAssets || savedAssets.length === 0) {
    return plan;
  }

  const usableAssets = savedAssets.filter(
    (a) => Boolean(a.customImageDataUrl || a.swappedIconId)
  );
  if (usableAssets.length === 0) return plan;

  interface CandidateSlot {
    key: string;
    sceneIdx: number;
    slotIdx: number;
    scene: MotionExplainerScene;
    slot: MotionExplainerSlot;
    ctx: SlotTimingContext;
    slotTokens: string[];
    titleTokens: string[];
    wordIdSet: Set<string>;
  }

  const candidates: CandidateSlot[] = [];
  plan.scenes.forEach((scene, sceneIdx) => {
    if (!Array.isArray(scene.slots)) return;
    const isKinetic = scene.sceneKind === 'kinetic_caption';
    const titleTokens = tokenizeExplainerPhrase(scene.title);
    scene.slots.forEach((slot, slotIdx) => {
      // Never auto-attach custom photos onto text-only kinetic caption beats unless no explainer scenes match
      if (isKinetic) return;
      const ctx = extractSlotTimingContext(scene, slotIdx, words);
      candidates.push({
        key: `${sceneIdx}:${slotIdx}`,
        sceneIdx,
        slotIdx,
        scene,
        slot,
        ctx,
        slotTokens: tokenizeExplainerPhrase(buildSlotSearchText(slot)),
        titleTokens,
        wordIdSet: new Set(ctx.anchorWordIds),
      });
    });
  });

  if (candidates.length === 0) return plan;

  interface MatchPair {
    assetIdx: number;
    candIdx: number;
    score: number;
  }

  const pairs: MatchPair[] = [];

  usableAssets.forEach((asset, assetIdx) => {
    const assetSlotTokens = tokenizeExplainerPhrase(buildAssetSearchText(asset));
    const assetTitleTokens = tokenizeExplainerPhrase(asset.sceneTitle);
    const assetDur = Math.max(0.5, asset.sceneEnd - asset.sceneStart);

    candidates.forEach((cand, candIdx) => {
      // 1. Exact transcript wordId overlap around revealAtSec
      let wordIdOverlap = 0;
      if (asset.anchorWordIds.length > 0 && cand.ctx.anchorWordIds.length > 0) {
        let shared = 0;
        for (const wid of asset.anchorWordIds) {
          if (cand.wordIdSet.has(wid)) shared++;
        }
        const union = new Set([...asset.anchorWordIds, ...cand.ctx.anchorWordIds]).size;
        wordIdOverlap = union > 0 ? shared / Math.min(asset.anchorWordIds.length, cand.ctx.anchorWordIds.length) : 0;
        wordIdOverlap = Math.min(1, wordIdOverlap);
      }

      // 2. Spoken anchor words similarity
      const anchorWordTextSim = computeTokenSetSimilarity(
        asset.anchorWordTexts,
        cand.ctx.anchorWordTexts
      );

      // 3. Slot meaning/label/customWord similarity
      const slotLabelSim = computeTokenSetSimilarity(assetSlotTokens, cand.slotTokens);

      // 4. Line/scene meaning context similarity
      const sceneWordsSim = computeTokenSetSimilarity(
        asset.sceneWordTexts,
        cand.ctx.sceneWordTexts
      );
      const titleSim = computeTokenSetSimilarity(assetTitleTokens, cand.titleTokens);
      const lineContextSim = Math.max(sceneWordsSim, titleSim);

      // 5. Scene timestamp overlap & revealAtSec closeness
      const candDur = Math.max(0.5, cand.ctx.sceneEnd - cand.ctx.sceneStart);
      const overlapDur = computeOverlapDuration(
        asset.sceneStart,
        asset.sceneEnd,
        cand.ctx.sceneStart,
        cand.ctx.sceneEnd
      );
      const timeOverlap = overlapDur / Math.max(0.5, Math.min(assetDur, candDur));
      const revealDist = Math.abs(asset.revealAtSec - cand.ctx.revealAtSec);
      const revealProx = Math.max(0, 1 - revealDist / 4.5);

      const isSingleSlotSameWindow =
        cand.scene.slots.length === 1 && timeOverlap >= 0.45;

      // Strict eligibility gate so an icon never attaches to an unrelated line
      const sameTimeLineMatch =
        (wordIdOverlap >= 0.25 && (timeOverlap >= 0.15 || revealDist <= 3.0)) ||
        (timeOverlap >= 0.3 &&
          (slotLabelSim >= 0.22 ||
            lineContextSim >= 0.32 ||
            revealDist <= 2.2 ||
            isSingleSlotSameWindow)) ||
        (revealDist <= 2.2 &&
          (slotLabelSim >= 0.22 || anchorWordTextSim >= 0.3 || lineContextSim >= 0.35));

      const strongConceptMatch =
        slotLabelSim >= 0.62 &&
        (timeOverlap > 0 || revealDist <= 6.5 || lineContextSim >= 0.3);

      if (!sameTimeLineMatch && !strongConceptMatch) return;

      let score =
        wordIdOverlap * 42 +
        slotLabelSim * 40 +
        anchorWordTextSim * 22 +
        lineContextSim * 20 +
        timeOverlap * 16 +
        revealProx * 18 +
        (isSingleSlotSameWindow ? 14 : 0);

      if (revealDist > 6.0 && timeOverlap === 0 && wordIdOverlap === 0 && slotLabelSim < 0.7) {
        score -= 25;
      }

      if (score >= 22) {
        pairs.push({ assetIdx, candIdx, score });
      }
    });
  });

  if (pairs.length === 0) return plan;

  pairs.sort((a, b) => b.score - a.score);

  const usedAssets = new Set<number>();
  const usedCands = new Set<number>();
  const slotAssignments = new Map<string, ExplainerSavedSlotAsset>();

  for (const p of pairs) {
    if (usedAssets.has(p.assetIdx) || usedCands.has(p.candIdx)) continue;
    usedAssets.add(p.assetIdx);
    usedCands.add(p.candIdx);
    const cand = candidates[p.candIdx];
    slotAssignments.set(cand.key, usableAssets[p.assetIdx]);
  }

  if (slotAssignments.size === 0) return plan;

  const nextScenes = plan.scenes.map((scene, sceneIdx) => {
    if (!Array.isArray(scene.slots)) return scene;
    let sceneTouched = false;
    let restoredLarge = false;
    const nextSlots = scene.slots.map((slot, slotIdx) => {
      const matched = slotAssignments.get(`${sceneIdx}:${slotIdx}`);
      if (!matched) return slot;
      sceneTouched = true;
      if (matched.customImageDataUrl) {
        const nextMediaSize =
          scene.template === 'image_showcase'
            ? 'large'
            : matched.recommendedMediaSize || slot.recommendedMediaSize;
        if (nextMediaSize === 'large') restoredLarge = true;
        return {
          ...slot,
          customImageDataUrl: matched.customImageDataUrl,
          ...(matched.customImageWidth ? { customImageWidth: matched.customImageWidth } : {}),
          ...(matched.customImageHeight ? { customImageHeight: matched.customImageHeight } : {}),
          needsCustomPng: true,
          recommendedMediaSize: nextMediaSize,
        };
      }
      if (matched.swappedIconId) {
        return {
          ...slot,
          iconId: matched.swappedIconId,
        };
      }
      return slot;
    });
    if (!sceneTouched) return scene;
    const nextTemplate =
      restoredLarge && !scene.template && nextSlots.length === 1
        ? 'image_showcase'
        : scene.template;
    const nextShotMode =
      restoredLarge && scene.shotMode === 'presenter_closeup'
        ? 'presenter_pip'
        : scene.shotMode;
    return {
      ...scene,
      template: nextTemplate,
      shotMode: nextShotMode,
      slots: nextSlots,
    };
  });

  return {
    ...plan,
    scenes: nextScenes,
  };
}

export function buildPreservedSlotHints(
  savedAssets: ExplainerSavedSlotAsset[] | undefined
): PreservedExplainerSlotHint[] {
  if (!Array.isArray(savedAssets) || savedAssets.length === 0) return [];
  return savedAssets
    .filter((a) => Boolean(a.customImageDataUrl || a.swappedIconId))
    .slice(0, 15)
    .map((a) => ({
      label: a.slotLabel,
      ...(a.customWord ? { customWord: a.customWord } : {}),
      ...(a.sceneTitle ? { sceneTitle: a.sceneTitle } : {}),
      revealAtSec: Number(a.revealAtSec.toFixed(2)),
      sceneStart: Number(a.sceneStart.toFixed(2)),
      sceneEnd: Number(a.sceneEnd.toFixed(2)),
      ...(a.recommendedMediaSize === 'large' ? { isLargePhoto: true } : {}),
      ...(a.anchorWordTexts.length > 0
        ? { anchorWords: a.anchorWordTexts.slice(0, 5) }
        : {}),
    }));
}
