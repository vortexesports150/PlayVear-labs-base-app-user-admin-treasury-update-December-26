import { useEffect, useRef } from 'react';

interface BackHandlerEntry {
  id: number;
  priority: number;
  seq: number;
  onClose: () => void;
}

let nextId = 1;
let nextSeq = 1;
const backHandlerStack: BackHandlerEntry[] = [];

/**
 * Registers an open overlay (modal, popup, settings panel, dropdown) on the
 * global LIFO back-button stack and returns an unregister function.
 */
export function registerBackHandler(
  onClose: () => void,
  priority = 20
): () => void {
  const id = nextId++;
  const seq = nextSeq++;
  const entry: BackHandlerEntry = { id, priority, seq, onClose };
  backHandlerStack.push(entry);

  return () => {
    const idx = backHandlerStack.findIndex((e) => e.id === id);
    if (idx !== -1) {
      backHandlerStack.splice(idx, 1);
    }
  };
}

/**
 * Invokes the highest-priority (and most recently opened) open overlay's close callback.
 * Returns true if an overlay was present to handle the back button, false otherwise.
 */
export function handleBackStackPop(): boolean {
  if (backHandlerStack.length === 0) return false;

  let bestIdx = 0;
  for (let i = 1; i < backHandlerStack.length; i++) {
    const cur = backHandlerStack[i];
    const best = backHandlerStack[bestIdx];
    if (
      cur.priority > best.priority ||
      (cur.priority === best.priority && cur.seq > best.seq)
    ) {
      bestIdx = i;
    }
  }

  const target = backHandlerStack[bestIdx];
  if (target) {
    try {
      target.onClose();
    } catch (err) {
      console.warn('[BackHandler] Failed to close active overlay:', err);
    }
    return true;
  }
  return false;
}

export function hasOpenBackHandler(): boolean {
  return backHandlerStack.length > 0;
}

/**
 * Hook for any modal, settings drawer, confirmation popup, preview overlay,
 * or dropdown menu to intercept mobile/browser hardware back button presses.
 *
 * Priority tiers:
 * - 10: Inline collapsible settings panels
 * - 20: Standard full modals (History, AccessPass, VoiceClone, AdminPanel, Video/Character modals, SettingsModal)
 * - 25: Nested modals over another modal (CreditsModal over AccessPass, Biometric modal over Character/Reference modal)
 * - 30: Menus & dropdowns (Header 3-dots menu, Voice/Category dropdowns, Animation dropdown)
 * - 40: Inner confirmation, tag, word-edit, delete-confirm & media-preview popups
 */
export function useBackButton(
  isOpen: boolean,
  onClose: () => void,
  priority = 20
): void {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen) return;
    return registerBackHandler(() => {
      onCloseRef.current();
    }, priority);
  }, [isOpen, priority]);
}
