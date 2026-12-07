// Requests Camera & Microphone permissions on app launch when not already granted,
// retries on subsequent app launches if not yet granted, and stops prompting once granted.

const LOCAL_CAM_GRANTED_KEY = 'playvear_cam_granted_v2';
const LOCAL_MIC_GRANTED_KEY = 'playvear_mic_granted_v2';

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

async function inspectMediaDevices(): Promise<{
  camGranted: boolean;
  micGranted: boolean;
  hasVideoHardware: boolean;
  hasAudioHardware: boolean;
}> {
  try {
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.enumerateDevices !== 'function') {
      return { camGranted: false, micGranted: false, hasVideoHardware: true, hasAudioHardware: true };
    }
    const devices = await navigator.mediaDevices.enumerateDevices();
    if (!devices || devices.length === 0) {
      return { camGranted: false, micGranted: false, hasVideoHardware: true, hasAudioHardware: true };
    }
    const videoInputs = devices.filter((d) => d.kind === 'videoinput');
    const audioInputs = devices.filter((d) => d.kind === 'audioinput');
    const camGranted = videoInputs.some((d) => Boolean(d.label && d.label.trim()));
    const micGranted = audioInputs.some((d) => Boolean(d.label && d.label.trim()));
    return {
      camGranted,
      micGranted,
      hasVideoHardware: videoInputs.length > 0,
      hasAudioHardware: audioInputs.length > 0,
    };
  } catch {
    return { camGranted: false, micGranted: false, hasVideoHardware: true, hasAudioHardware: true };
  }
}

function readStorageFlag(storage: Storage | undefined, key: string): boolean {
  try {
    return storage?.getItem(key) === '1';
  } catch {
    return false;
  }
}

function writeStorageFlag(storage: Storage | undefined, key: string, value: boolean): void {
  try {
    if (!storage) return;
    if (value) {
      storage.setItem(key, '1');
    } else {
      storage.removeItem(key);
    }
  } catch {}
}

export function markMediaPermissionsGranted(grants: { cam?: boolean; mic?: boolean }): void {
  if (typeof window === 'undefined') return;
  if (grants.cam) {
    writeStorageFlag(window.localStorage, LOCAL_CAM_GRANTED_KEY, true);
  }
  if (grants.mic) {
    writeStorageFlag(window.localStorage, LOCAL_MIC_GRANTED_KEY, true);
  }
}

export function clearMediaPermissionGrant(target: 'cam' | 'mic' | 'both'): void {
  if (typeof window === 'undefined') return;
  if (target === 'cam' || target === 'both') {
    writeStorageFlag(window.localStorage, LOCAL_CAM_GRANTED_KEY, false);
  }
  if (target === 'mic' || target === 'both') {
    writeStorageFlag(window.localStorage, LOCAL_MIC_GRANTED_KEY, false);
  }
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
  gotVideo: boolean;
  gotAudio: boolean;
  errorName?: string;
}

async function probeMedia(constraints: MediaStreamConstraints): Promise<ProbeResult> {
  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
    return { ok: false, gotVideo: false, gotAudio: false, errorName: 'Unsupported' };
  }
  let stream: MediaStream | null = null;
  try {
    stream = await navigator.mediaDevices.getUserMedia(constraints);
    const gotVideo = stream.getVideoTracks().length > 0;
    const gotAudio = stream.getAudioTracks().length > 0;
    markMediaPermissionsGranted({ cam: gotVideo, mic: gotAudio });
    return { ok: true, gotVideo, gotAudio };
  } catch (err: any) {
    return { ok: false, gotVideo: false, gotAudio: false, errorName: err?.name || 'Error' };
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

    const [[camState, micState], deviceInfo] = await Promise.all([
      Promise.all([queryPermissionState('camera'), queryPermissionState('microphone')]),
      inspectMediaDevices(),
    ]);

    // Sync persisted grant flags with actual Permissions API when supported
    if (camState === 'granted' || deviceInfo.camGranted) {
      writeStorageFlag(window.localStorage, LOCAL_CAM_GRANTED_KEY, true);
    } else if (camState === 'prompt' || camState === 'denied') {
      writeStorageFlag(window.localStorage, LOCAL_CAM_GRANTED_KEY, false);
    }

    if (micState === 'granted' || deviceInfo.micGranted) {
      writeStorageFlag(window.localStorage, LOCAL_MIC_GRANTED_KEY, true);
    } else if (micState === 'prompt' || micState === 'denied') {
      writeStorageFlag(window.localStorage, LOCAL_MIC_GRANTED_KEY, false);
    }

    const camAlreadyGranted =
      camState === 'granted' ||
      deviceInfo.camGranted ||
      (camState === 'unsupported' && readStorageFlag(window.localStorage, LOCAL_CAM_GRANTED_KEY));

    const micAlreadyGranted =
      micState === 'granted' ||
      deviceInfo.micGranted ||
      (micState === 'unsupported' && readStorageFlag(window.localStorage, LOCAL_MIC_GRANTED_KEY));

    const camDone = camAlreadyGranted || !deviceInfo.hasVideoHardware || camState === 'denied';
    const micDone = micAlreadyGranted || !deviceInfo.hasAudioHardware || micState === 'denied';

    // Already granted (or explicitly blocked in browser settings) -> do not prompt on launch
    if (camDone && micDone) {
      return false;
    }

    const camNeedsPrompt = !camAlreadyGranted && deviceInfo.hasVideoHardware && camState !== 'denied';
    const micNeedsPrompt = !micAlreadyGranted && deviceInfo.hasAudioHardware && micState !== 'denied';

    if (!camNeedsPrompt && !micNeedsPrompt) {
      return false;
    }

    const startedAt = Date.now();
    let result: ProbeResult = { ok: false, gotVideo: false, gotAudio: false };

    if (camNeedsPrompt && micNeedsPrompt) {
      result = await probeMedia({ video: true, audio: true });
      // If combined request failed due to hardware/constraint issue (e.g. PC has mic but no webcam), probe separately
      if (!result.ok && result.errorName !== 'NotAllowedError' && result.errorName !== 'PermissionDeniedError') {
        const micRes = await probeMedia({ audio: true });
        const camRes = await probeMedia({ video: true });
        result = {
          ok: micRes.ok || camRes.ok,
          gotVideo: camRes.gotVideo,
          gotAudio: micRes.gotAudio,
          errorName: micRes.errorName || camRes.errorName,
        };
      }
    } else if (camNeedsPrompt) {
      result = await probeMedia({ video: true });
    } else if (micNeedsPrompt) {
      result = await probeMedia({ audio: true });
    }

    if (result.ok) {
      return false;
    }

    if (fromUserGesture) {
      return false;
    }

    const elapsedMs = Date.now() - startedAt;
    const [afterCam, afterMic] = await Promise.all([
      queryPermissionState('camera'),
      queryPermissionState('microphone'),
    ]);

    if (afterCam === 'denied' && afterMic === 'denied') {
      return false;
    }

    // If the browser rejected almost instantaneously (< 350ms) without showing a prompt
    // (common on Safari / iOS / Mobile browsers requiring a real user click),
    // wait for a single genuine tap/click activation to show the prompt.
    const stillPromptable =
      afterCam === 'prompt' ||
      afterCam === 'unsupported' ||
      afterMic === 'prompt' ||
      afterMic === 'unsupported';

    return elapsedMs < 350 && stillPromptable;
  })().finally(() => {
    activeRequestPromise = null;
  });

  return activeRequestPromise;
}

function bindFirstInteractionFallback(): void {
  if (gestureFallbackBound || typeof window === 'undefined') return;
  gestureFallbackBound = true;

  // Use click / touchend / keydown (true user activation events in Safari, iOS, and Chrome)
  const events: Array<keyof WindowEventMap> = ['click', 'touchend', 'keydown'];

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
