// Pre-requests Camera & Microphone permissions on app launch only when not already granted,
// checking both Permissions API and mediaDevices.enumerateDevices() labels to avoid redundant prompts.

const LOCAL_PROBED_KEY = 'playvear_media_perms_probed_v1';
const SESSION_PROMPTED_KEY = 'playvear_media_perms_session_v1';

let startupInitStarted = false;
let gestureFallbackBound = false;
let activeRequestPromise: Promise<boolean> | null = null;

async function queryPermissionState(name: 'camera' | 'microphone'): Promise<PermissionState | 'unsupported'> {
  try {
    if (!navigator.permissions || typeof navigator.permissions.query !== 'function') {
      return 'unsupported';
    }
    const status = await navigator.permissions.query({ name: name as PermissionName });
    return status.state;
  } catch {
    return 'unsupported';
  }
}

async function getDeviceLabelGrants(): Promise<{ camGranted: boolean; micGranted: boolean }> {
  try {
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.enumerateDevices !== 'function') {
      return { camGranted: false, micGranted: false };
    }
    const devices = await navigator.mediaDevices.enumerateDevices();
    const camGranted = devices.some((d) => d.kind === 'videoinput' && Boolean(d.label && d.label.trim()));
    const micGranted = devices.some((d) => d.kind === 'audioinput' && Boolean(d.label && d.label.trim()));
    return { camGranted, micGranted };
  } catch {
    return { camGranted: false, micGranted: false };
  }
}

function readStorageFlag(storage: Storage | undefined, key: string): boolean {
  try {
    return storage?.getItem(key) === '1';
  } catch {
    return false;
  }
}

function writeStorageFlag(storage: Storage | undefined, key: string): void {
  try {
    storage?.setItem(key, '1');
  } catch {}
}

function stopMediaStream(stream: MediaStream | null | undefined): void {
  if (!stream) return;
  try {
    stream.getTracks().forEach((track) => {
      try {
        track.stop();
      } catch {}
    });
  } catch {}
}

interface ProbeResult {
  ok: boolean;
  errorName?: string;
}

async function probeMedia(constraints: MediaStreamConstraints): Promise<ProbeResult> {
  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
    return { ok: false, errorName: 'Unsupported' };
  }
  let stream: MediaStream | null = null;
  try {
    stream = await navigator.mediaDevices.getUserMedia(constraints);
    return { ok: true };
  } catch (err: any) {
    return { ok: false, errorName: err?.name || 'Error' };
  } finally {
    stopMediaStream(stream);
  }
}

async function requestCameraAndMicNow(fromUserGesture = false): Promise<boolean> {
  if (activeRequestPromise) {
    return activeRequestPromise;
  }

  activeRequestPromise = (async (): Promise<boolean> => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      return false;
    }

    const [[camState, micState], labelGrants] = await Promise.all([
      Promise.all([queryPermissionState('camera'), queryPermissionState('microphone')]),
      getDeviceLabelGrants(),
    ]);

    const camAlreadyGranted = camState === 'granted' || labelGrants.camGranted;
    const micAlreadyGranted = micState === 'granted' || labelGrants.micGranted;

    if (camAlreadyGranted && micAlreadyGranted) {
      writeStorageFlag(window.localStorage, LOCAL_PROBED_KEY);
      return false;
    }

    // If the browser does not support Permissions API for camera/mic and we already probed once,
    // do not keep triggering getUserMedia on every reload.
    const bothUnsupportedAndUnlabeled =
      camState === 'unsupported' &&
      micState === 'unsupported' &&
      !camAlreadyGranted &&
      !micAlreadyGranted;

    if (bothUnsupportedAndUnlabeled && readStorageFlag(window.localStorage, LOCAL_PROBED_KEY)) {
      return false;
    }

    // Avoid prompting more than once per session if user already saw/dismissed a prompt
    if (!fromUserGesture && readStorageFlag(window.sessionStorage, SESSION_PROMPTED_KEY)) {
      return false;
    }

    const camNeedsPrompt = !camAlreadyGranted && (camState === 'prompt' || camState === 'unsupported');
    const micNeedsPrompt = !micAlreadyGranted && (micState === 'prompt' || micState === 'unsupported');

    if (!camNeedsPrompt && !micNeedsPrompt) {
      return false;
    }

    let result: ProbeResult = { ok: false };
    if (camNeedsPrompt && micNeedsPrompt) {
      result = await probeMedia({ video: true, audio: true });
      if (!result.ok && result.errorName !== 'NotAllowedError') {
        const micRes = await probeMedia({ audio: true });
        const camRes = await probeMedia({ video: true });
        result = { ok: micRes.ok || camRes.ok, errorName: micRes.errorName || camRes.errorName };
      }
    } else if (camNeedsPrompt) {
      result = await probeMedia({ video: true });
    } else if (micNeedsPrompt) {
      result = await probeMedia({ audio: true });
    }

    if (result.ok) {
      writeStorageFlag(window.localStorage, LOCAL_PROBED_KEY);
      writeStorageFlag(window.sessionStorage, SESSION_PROMPTED_KEY);
      return false;
    }

    if (camState === 'unsupported' && micState === 'unsupported') {
      writeStorageFlag(window.localStorage, LOCAL_PROBED_KEY);
    }

    if (fromUserGesture) {
      writeStorageFlag(window.sessionStorage, SESSION_PROMPTED_KEY);
      return false;
    }

    // Only wait for a single first-gesture fallback if the browser silently blocked the non-gesture
    // call while permissions are still in 'prompt' state (common on Safari / mobile browsers).
    const [afterCam, afterMic] = await Promise.all([
      queryPermissionState('camera'),
      queryPermissionState('microphone'),
    ]);

    if (afterCam === 'denied' && afterMic === 'denied') {
      writeStorageFlag(window.sessionStorage, SESSION_PROMPTED_KEY);
      return false;
    }

    return afterCam === 'prompt' || afterMic === 'prompt';
  })().finally(() => {
    activeRequestPromise = null;
  });

  return activeRequestPromise;
}

function bindFirstInteractionFallback(): void {
  if (gestureFallbackBound || typeof window === 'undefined') return;
  gestureFallbackBound = true;

  const events: Array<keyof WindowEventMap> = ['pointerdown', 'touchstart', 'keydown'];

  const cleanup = () => {
    events.forEach((evt) => {
      window.removeEventListener(evt, onFirstGesture, true);
    });
  };

  const onFirstGesture = () => {
    cleanup();
    void requestCameraAndMicNow(true);
  };

  events.forEach((evt) => {
    window.addEventListener(evt, onFirstGesture, { capture: true, passive: true, once: true });
  });
}

export function initStartupMediaPermissions(): void {
  if (startupInitStarted || typeof window === 'undefined') return;
  startupInitStarted = true;

  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
    return;
  }

  void requestCameraAndMicNow(false).then((needsGestureFallback) => {
    if (needsGestureFallback) {
      bindFirstInteractionFallback();
    }
  });
}
