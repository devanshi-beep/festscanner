import jsQR from 'jsqr';

const MAX_FULL_FRAME_EDGE = 1080;

/**
 * Detects touch/mobile devices so rear camera is preferred on phones while
 * laptops naturally use their built-in or external webcam.
 */
export function isMobileDevice() {
  if (typeof navigator === 'undefined') return false;
  if (navigator.userAgentData?.mobile === true) return true;
  if (/Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent)) {
    return true;
  }
  return typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)')?.matches === true;
}

/**
 * Enumerates available video input devices cleanly across Chrome, Edge, Android, and iOS Safari.
 */
export async function listVideoCameras() {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
    return [];
  }
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices
    .filter((d) => d.kind === 'videoinput')
    .map((d, idx) => ({
      id: d.deviceId,
      label: d.label || `Camera ${idx + 1}`,
      rawLabel: d.label || '',
    }));
}

/**
 * Selects the best default camera ID when device labels are available.
 * Mobile prefers standard rear/environment camera; laptops avoid Windows Hello IR or virtual cameras.
 */
export function pickDefaultCameraId(cameras, mobile = isMobileDevice()) {
  if (!Array.isArray(cameras) || cameras.length === 0) return '';

  if (mobile) {
    const standardRear = cameras.find(
      (c) =>
        /back|rear|environment/i.test(c.rawLabel) &&
        !/ultra[- ]?wide|macro|tele|0\.5x|depth/i.test(c.rawLabel)
    );
    if (standardRear?.id) return standardRear.id;

    const anyRear = cameras.find((c) => /back|rear|environment/i.test(c.rawLabel));
    if (anyRear?.id) return anyRear.id;
    return '';
  }

  const primaryWebcam = cameras.find(
    (c) =>
      c.rawLabel &&
      !/windows hello|infrared|\bir\b|virtual|obs\b|snap camera|droidcam/i.test(c.rawLabel)
  );
  if (primaryWebcam?.id) return primaryWebcam.id;

  // Before permission is granted (empty labels), let browser choose its default webcam
  if (cameras.some((c) => !c.rawLabel)) return '';

  return cameras[0]?.id || '';
}

/**
 * Opens a camera MediaStream with prioritized constraints and progressive fallback so
 * laptops, Android Chrome, and iPhone Safari initialize reliably without OverconstrainedError.
 */
export async function openCameraStream({ deviceId = '', mobile = isMobileDevice() } = {}) {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    throw new Error('NotFoundError: Camera API unavailable in this browser.');
  }

  const candidates = [];
  if (deviceId) {
    candidates.push({
      video: {
        deviceId: { exact: deviceId },
        width: { ideal: 1280 },
        height: { ideal: 720 },
        frameRate: { ideal: 30, max: 30 },
      },
      audio: false,
    });
    candidates.push({
      video: { deviceId: { exact: deviceId } },
      audio: false,
    });
  }

  if (mobile) {
    candidates.push({
      video: {
        facingMode: { ideal: 'environment' },
        width: { ideal: 1280 },
        height: { ideal: 720 },
      },
      audio: false,
    });
  } else {
    candidates.push({
      video: {
        width: { ideal: 1280 },
        height: { ideal: 720 },
      },
      audio: false,
    });
  }

  candidates.push({ video: true, audio: false });

  let stream = null;
  let lastError = null;

  for (const constraints of candidates) {
    try {
      stream = await navigator.mediaDevices.getUserMedia(constraints);
      if (stream) break;
    } catch (err) {
      lastError = err;
      const name = String(err?.name || '');
      if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'NotReadableError') {
        throw err;
      }
    }
  }

  if (!stream) {
    throw lastError || new Error('NotFoundError: Unable to acquire camera stream.');
  }

  const track = stream.getVideoTracks()[0] || null;
  let capabilities = {};
  if (track) {
    try {
      capabilities = typeof track.getCapabilities === 'function' ? track.getCapabilities() : {};
      const advanced = [];
      if (Array.isArray(capabilities.focusMode) && capabilities.focusMode.includes('continuous')) {
        advanced.push({ focusMode: 'continuous' });
      }
      if (
        Array.isArray(capabilities.exposureMode) &&
        capabilities.exposureMode.includes('continuous')
      ) {
        advanced.push({ exposureMode: 'continuous' });
      }
      if (
        Array.isArray(capabilities.whiteBalanceMode) &&
        capabilities.whiteBalanceMode.includes('continuous')
      ) {
        advanced.push({ whiteBalanceMode: 'continuous' });
      }
      if (advanced.length > 0 && typeof track.applyConstraints === 'function') {
        await track.applyConstraints({ advanced }).catch(() => {});
      }
    } catch {
      // Non-fatal on browsers/webcams without advanced ImageCapture controls
    }
  }

  const settings = track && typeof track.getSettings === 'function' ? track.getSettings() : {};
  return {
    stream,
    track,
    settings,
    capabilities,
    torchSupported: Boolean(capabilities?.torch),
  };
}

/**
 * Stops every track on a MediaStream and detaches it from any HTMLVideoElement cleanly.
 */
export function stopCameraStream(stream, videoEl = null) {
  if (stream && typeof stream.getTracks === 'function') {
    for (const track of stream.getTracks()) {
      try {
        track.stop();
      } catch {
        // ignore track stop failure
      }
    }
  }
  if (videoEl) {
    try {
      const attached = videoEl.srcObject;
      if (attached && attached !== stream && typeof attached.getTracks === 'function') {
        for (const track of attached.getTracks()) {
          track.stop();
        }
      }
      videoEl.pause?.();
      videoEl.srcObject = null;
    } catch {
      // ignore video cleanup errors
    }
  }
}

function getNativeBarcodeDetector() {
  if (typeof window === 'undefined' || !('BarcodeDetector' in window)) {
    return null;
  }
  try {
    return new window.BarcodeDetector({ formats: ['qr_code'] });
  } catch {
    return null;
  }
}

/**
 * Contrast-stretches a canvas ImageData buffer in place to rescue washed-out phone screens
 * viewed by laptop webcams or dim indoor event lighting.
 */
function enhanceImageContrast(imageData) {
  const { data } = imageData;
  let minLuma = 255;
  let maxLuma = 0;

  for (let i = 0; i < data.length; i += 4) {
    const luma = (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
    if (luma < minLuma) minLuma = luma;
    if (luma > maxLuma) maxLuma = luma;
  }

  const span = maxLuma - minLuma;
  if (span < 20 || span > 210) return imageData;

  const scale = 255 / span;
  for (let i = 0; i < data.length; i += 4) {
    const luma = (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
    const stretched = Math.max(0, Math.min(255, Math.round((luma - minLuma) * scale)));
    data[i] = stretched;
    data[i + 1] = stretched;
    data[i + 2] = stretched;
  }
  return imageData;
}

/**
 * Decodes a QR code directly from a CanvasRenderingContext2D / HTMLCanvasElement using jsQR.
 * Exported for deterministic unit/engine testing as well as live camera fallback.
 */
export function decodeQrFromCanvas(canvas, { attemptEnhanced = true } = {}) {
  if (!canvas || !canvas.width || !canvas.height) return null;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const direct = jsQR(imgData.data, canvas.width, canvas.height, {
    inversionAttempts: 'attemptBoth',
  });
  if (direct?.data) return direct.data;

  if (attemptEnhanced) {
    enhanceImageContrast(imgData);
    const boosted = jsQR(imgData.data, canvas.width, canvas.height, {
      inversionAttempts: 'attemptBoth',
    });
    if (boosted?.data) return boosted.data;
  }

  return null;
}

/**
 * Runs continuous multi-pass QR detection against an active HTMLVideoElement using:
 * 1) Full-frame native BarcodeDetector (Chrome/Edge hardware-accelerated)
 * 2) Full-frame jsQR (Safari/Firefox/screen-glare fallback)
 * 3) Center ROI native-pixel crop (dense QR tokens & smaller codes)
 * 4) Horizontal mirror & contrast enhancement fallback (for mirrored laptop webcams)
 */
export function startVideoQrDecodeLoop({
  videoEl,
  onDecoded,
  shouldPause = () => false,
  intervalMs = 110,
}) {
  let stopped = false;
  let timerId = null;
  let rafId = null;
  let cycle = 0;

  const detector = getNativeBarcodeDetector();
  const fullCanvas = document.createElement('canvas');
  const fullCtx = fullCanvas.getContext('2d', { willReadFrequently: true });
  const roiCanvas = document.createElement('canvas');
  const roiCtx = roiCanvas.getContext('2d', { willReadFrequently: true });

  const scheduleNext = () => {
    if (stopped) return;
    timerId = setTimeout(() => {
      if (stopped) return;
      rafId = requestAnimationFrame(tick);
    }, intervalMs);
  };

  const decodeSingleFrame = async () => {
    if (!videoEl || videoEl.readyState < 2 || !videoEl.videoWidth || !videoEl.videoHeight) {
      return null;
    }

    // Pass 1: Zero-copy native BarcodeDetector on full-resolution video element
    if (detector) {
      try {
        const results = await detector.detect(videoEl);
        if (stopped) return null;
        if (Array.isArray(results) && results.length > 0) {
          const hit = results.find((r) => typeof r.rawValue === 'string' && r.rawValue.trim());
          if (hit?.rawValue) return hit.rawValue;
        }
      } catch {
        // Some OS/browser drivers throw on transient frames; fall through to jsQR
      }
    }

    const vw = videoEl.videoWidth;
    const vh = videoEl.videoHeight;

    // Pass 2: Full-frame jsQR at sharp pixel scale
    if (fullCtx) {
      const longest = Math.max(vw, vh);
      const scale = longest > MAX_FULL_FRAME_EDGE ? MAX_FULL_FRAME_EDGE / longest : 1;
      const targetW = Math.max(1, Math.round(vw * scale));
      const targetH = Math.max(1, Math.round(vh * scale));

      if (fullCanvas.width !== targetW || fullCanvas.height !== targetH) {
        fullCanvas.width = targetW;
        fullCanvas.height = targetH;
      }
      fullCtx.imageSmoothingEnabled = false;
      fullCtx.drawImage(videoEl, 0, 0, vw, vh, 0, 0, targetW, targetH);

      const fullMatch = decodeQrFromCanvas(fullCanvas, { attemptEnhanced: cycle % 3 === 0 });
      if (fullMatch) return fullMatch;
    }

    // Pass 3: Center ROI crop (70% of shortest side at native sensor pixels — matches reticle)
    if (roiCtx) {
      const roiSize = Math.min(840, Math.max(240, Math.floor(Math.min(vw, vh) * 0.72)));
      const sx = Math.max(0, Math.floor((vw - roiSize) / 2));
      const sy = Math.max(0, Math.floor((vh - roiSize) / 2));
      const sw = Math.min(roiSize, vw - sx);
      const sh = Math.min(roiSize, vh - sy);

      if (roiCanvas.width !== sw || roiCanvas.height !== sh) {
        roiCanvas.width = sw;
        roiCanvas.height = sh;
      }
      roiCtx.imageSmoothingEnabled = false;
      roiCtx.drawImage(videoEl, sx, sy, sw, sh, 0, 0, sw, sh);

      const roiMatch = decodeQrFromCanvas(roiCanvas, { attemptEnhanced: true });
      if (roiMatch) return roiMatch;

      // Pass 4: Horizontal mirror fallback for flipped laptop webcams on alternating frames
      if (cycle % 2 === 1) {
        roiCtx.save();
        roiCtx.translate(sw, 0);
        roiCtx.scale(-1, 1);
        roiCtx.drawImage(videoEl, sx, sy, sw, sh, 0, 0, sw, sh);
        roiCtx.restore();

        const mirrorData = roiCtx.getImageData(0, 0, sw, sh);
        const mirrored = jsQR(mirrorData.data, sw, sh, { inversionAttempts: 'dontInvert' });
        if (mirrored?.data) return mirrored.data;
      }
    }

    return null;
  };

  const tick = async () => {
    if (stopped) return;
    cycle += 1;

    if (!shouldPause()) {
      try {
        const decoded = await decodeSingleFrame();
        if (!stopped && decoded && !shouldPause()) {
          onDecoded(decoded);
        }
      } catch {
        // Keep scanning loop alive cleanly across transient frame read errors
      }
    }

    scheduleNext();
  };

  rafId = requestAnimationFrame(tick);

  return () => {
    stopped = true;
    if (timerId) clearTimeout(timerId);
    if (rafId) cancelAnimationFrame(rafId);
  };
}
