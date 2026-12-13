import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  CloudDownload,
  Download,
  Flashlight,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  Square,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  XCircle,
} from 'lucide-react';
import { PageShell } from '../components/layout/PageShell';
import { FadeUp, PillButton, SkeletonBlock } from '../components/common/MotionPrimitives';
import { usePreviewSession } from '../app/SessionContext';
import { useToast } from '../app/ToastContext';
import { useSocketEvents } from '../hooks/useEventSocket';
import { apiFetch, apiUrl, getAccessToken, performRefresh } from '../services/api';
import {
  enqueueOfflineScan,
  getOfflineBundle,
  getPersistentDeviceId,
  isOfflineBundleOutdated,
  isTicketAdmittedLocallyOffline,
  listOfflineScanStats,
  markOfflineScansFailed,
  markOfflineScansSynced,
  saveOfflineBundle,
  saveSyncBatchRecord,
} from '../services/offlineDb';
import { verifyTicketOffline } from '../services/offlineCrypto';
import {
  isMobileDevice,
  listVideoCameras,
  openCameraStream,
  pickDefaultCameraId,
  startVideoQrDecodeLoop,
  stopCameraStream,
} from '../services/liveQrScanner';

const BATCH_CHUNK_SIZE = 50;

function formatDetectedSnippet(value) {
  const s = String(value || '').trim();
  if (!s) return '';
  if (s.length <= 28) return s;
  return `${s.slice(0, 14)}…${s.slice(-10)}`;
}

function playFeedbackTone(kind) {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);

    if (kind === 'approved' || kind === 'provisional') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(587.33, now);
      osc.frequency.setValueAtTime(kind === 'provisional' ? 698.46 : 880, now + 0.08);
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      osc.start(now);
      osc.stop(now + 0.23);
    } else {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(240, now);
      osc.frequency.setValueAtTime(170, now + 0.1);
      gain.gain.setValueAtTime(0.1, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
      osc.start(now);
      osc.stop(now + 0.27);
    }
    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 350);
  } catch {
    // Web Audio blocked or unavailable
  }
}

function formatCameraError(err) {
  const msg = String(err?.message || err || '');
  if (msg.includes('NotAllowedError') || msg.toLowerCase().includes('permission')) {
    return 'Camera permission was denied. Enable camera access in browser settings or use manual lookup below.';
  }
  if (msg.includes('NotFoundError') || msg.toLowerCase().includes('requested device not found')) {
    return 'No camera detected on this device. Connect a webcam or use manual ticket lookup.';
  }
  if (msg.includes('NotReadableError')) {
    return 'Camera is currently in use by another application. Close other apps using the camera and retry.';
  }
  if (
    typeof window !== 'undefined' &&
    !window.isSecureContext &&
    window.location.hostname !== 'localhost' &&
    window.location.hostname !== '127.0.0.1'
  ) {
    return 'Camera access requires HTTPS in production. Switch to HTTPS or use manual lookup.';
  }
  return 'Camera unavailable. Check permissions or use manual ticket lookup below.';
}

function resolveVerificationTitle({ approved, resultCode, errorCode, isOffline = false }) {
  if (approved) return 'ENTRY APPROVED';
  if (resultCode === 'provisional') return 'PROVISIONAL OFFLINE ENTRY';
  if (resultCode === 'rejected_duplicate') return 'ALREADY CHECKED IN';
  if (resultCode === 'rejected_wrong_event' || errorCode === 'VOLUNTEER_EVENT_FORBIDDEN') {
    return 'WRONG EVENT';
  }
  if (resultCode === 'rejected_unauthorized_gate' || errorCode === 'VOLUNTEER_GATE_FORBIDDEN') {
    return 'UNAUTHORIZED GATE';
  }
  if (resultCode === 'rejected_revoked' || resultCode === 'rejected_cancelled') {
    return 'TICKET CANCELLED';
  }
  if (resultCode === 'rejected_expired') return 'TICKET EXPIRED';
  if (resultCode === 'rejected_strict_offline') return 'CONNECTION LOST — OFFLINE MODE';
  return isOffline ? 'INVALID TICKET' : 'INVALID TICKET';
}

async function postScanWithAuthRetry(payload, retry = true) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(apiUrl('/api/checkin/scan'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${getAccessToken()}`,
      },
      credentials: 'include',
      signal: controller.signal,
      body: JSON.stringify(payload),
    });

    if (res.status === 401 && retry) {
      const refreshed = await performRefresh();
      if (refreshed) {
        clearTimeout(timeoutId);
        return postScanWithAuthRetry(payload, false);
      }
    }

    return res;
  } finally {
    clearTimeout(timeoutId);
  }
}

export function VolunteerScannerPage() {
  const prefersReduced = useReducedMotion();
  const { user, assignments, activeEventId, selectActiveEventId } = usePreviewSession();
  const { showToast } = useToast();

  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const videoTrackRef = useRef(null);
  const stopDecodeLoopRef = useRef(null);
  const startingCameraRef = useRef(false);
  const unmountedRef = useRef(false);
  const inFlightRef = useRef(false);
  const lastDecodedRef = useRef({ value: '', at: 0 });
  const verifyCodeRef = useRef(null);
  const deviceId = useMemo(() => getPersistentDeviceId(), []);
  const mobileDevice = useMemo(() => isMobileDevice(), []);

  const [managedEvents, setManagedEvents] = useState([]);
  const [loadingEvents, setLoadingEvents] = useState(false);

  const eventOptions = useMemo(() => {
    if (assignments.length > 0) {
      return assignments
        .filter((a) => a.eventId?._id)
        .map((a) => ({
          eventId: a.eventId._id,
          name: a.eventId.name,
          venue: a.eventId.venue,
          assignment: a,
        }));
    }
    return managedEvents.map((ev) => ({
      eventId: ev._id,
      name: ev.name,
      venue: ev.venue,
      assignment: null,
    }));
  }, [assignments, managedEvents]);

  useEffect(() => {
    if (assignments.length === 0 && ['organizer', 'admin'].includes(user?.role)) {
      setLoadingEvents(true);
      apiFetch('/api/events/my')
        .then((d) => setManagedEvents(d.events || []))
        .catch(() => {})
        .finally(() => setLoadingEvents(false));
    }
  }, [assignments.length, user?.role]);

  const currentOption = useMemo(() => {
    if (eventOptions.length === 0) return null;
    return eventOptions.find((o) => o.eventId === activeEventId) || eventOptions[0];
  }, [eventOptions, activeEventId]);

  const eventId = currentOption?.eventId || '';
  const eventName = currentOption?.name || 'No Event Assigned';
  const currentAssignment = currentOption?.assignment || null;
  const canManualLookup = currentAssignment?.permissions?.canManualLookup !== false;
  const canScan = currentAssignment?.permissions?.canScan !== false;
  const canSyncOffline = currentAssignment?.permissions?.canSyncOffline !== false;

  const [gates, setGates] = useState(() => currentAssignment?.assignedGates || []);
  const [selectedGateId, setSelectedGateId] = useState(
    () => currentAssignment?.assignedGates?.[0]?._id || ''
  );
  const [loadingEventData, setLoadingEventData] = useState(false);

  // Offline Preparation & Status State (strictly real IndexedDB + Server data)
  const [offlineBundleMeta, setOfflineBundleMeta] = useState(null);
  const [prepProgress, setPrepProgress] = useState(0);
  const [preparingOffline, setPreparingOffline] = useState(false);
  const [offlineStats, setOfflineStats] = useState({
    all: [],
    pending: [],
    failed: [],
    synced: [],
    conflicts: [],
    unsynced: [],
    lastSyncedAt: null,
  });

  const [installPromptEvent, setInstallPromptEvent] = useState(null);
  const [scannerActive, setScannerActive] = useState(false);
  const [startingCamera, setStartingCamera] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [cameras, setCameras] = useState([]);
  const [selectedCameraId, setSelectedCameraId] = useState('');
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [detectionStatus, setDetectionStatus] = useState('idle'); // 'idle' | 'initializing' | 'scanning' | 'detected' | 'error'
  const [lastDetectedPreview, setLastDetectedPreview] = useState('');
  const [streamResolution, setStreamResolution] = useState('');
  const [soundEnabled, setSoundEnabled] = useState(true);

  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [scanMode, setScanMode] = useState('checkin'); // 'checkin' | 'checkout'
  const [syncing, setSyncing] = useState(false);

  const [manualInput, setManualInput] = useState('');
  const [submittingScan, setSubmittingScan] = useState(false);
  const [resultKey, setResultKey] = useState(0);
  const [scanResult, setScanResult] = useState({
    status: 'idle',
    title: 'Scanner Ready',
    reason: 'Scan an attendee QR code or enter a ticket ID.',
    attendeeName: '—',
    eventName: '',
    gateName: '—',
    ticketCode: '—',
    timestamp: '—',
    previousScan: null,
  });
  const [recentHistory, setRecentHistory] = useState([]);

  useEffect(() => {
    const onBeforeInstall = (e) => {
      e.preventDefault();
      setInstallPromptEvent(e);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    return () => window.removeEventListener('beforeinstallprompt', onBeforeInstall);
  }, []);

  const handleInstallPwa = async () => {
    if (!installPromptEvent) return;
    await installPromptEvent.prompt();
    await installPromptEvent.userChoice;
    setInstallPromptEvent(null);
  };

  const refreshOfflineStats = useCallback(async () => {
    if (!eventId) {
      setOfflineStats({
        all: [],
        pending: [],
        failed: [],
        synced: [],
        conflicts: [],
        unsynced: [],
        lastSyncedAt: null,
      });
      return;
    }
    const stats = await listOfflineScanStats(eventId);
    setOfflineStats(stats);
  }, [eventId]);

  const applyCachedBundleMeta = useCallback(
    (bundle, latestUpdatedAt = null) => {
      if (!bundle) {
        setOfflineBundleMeta(null);
        return;
      }
      setOfflineBundleMeta({
        ticketsCount: bundle.ticketsCount || 0,
        revokedCount: bundle.revokedCount || 0,
        preparedAt: bundle.preparedAt,
        offlinePolicy: bundle.event?.offlinePolicy || 'provisional',
        encryptedAtRest: Boolean(bundle.encryptedAtRest),
        outdated: isOfflineBundleOutdated(bundle, latestUpdatedAt),
      });
    },
    []
  );

  const prepareForOfflineMode = useCallback(
    async (silent = false) => {
      if (!eventId || !canSyncOffline) return;
      if (!isOnline) {
        if (!silent) {
          showToast({
            title: 'Offline',
            description: 'Connect to the internet first to prepare offline mode.',
            tone: 'error',
          });
        }
        return;
      }

      setPreparingOffline(true);
      setPrepProgress(20);
      try {
        setPrepProgress(45);
        const bundleData = await apiFetch(`/api/checkin/offline-bundle/${eventId}`);
        setPrepProgress(80);
        const saved = await saveOfflineBundle(eventId, bundleData);
        setPrepProgress(100);
        applyCachedBundleMeta(saved, bundleData?.event?.updatedAt || null);
        if (!silent) {
          showToast({
            title: 'Device Prepared for Offline Mode',
            description: `${saved.ticketsCount} ticket snapshots & offline verification keys cached${
              saved.encryptedAtRest ? ' (AES-GCM encrypted)' : ''
            }.`,
            tone: 'success',
          });
        }
      } catch (err) {
        if (!silent) {
          showToast({ title: 'Preparation Failed', description: err.message, tone: 'error' });
        }
      } finally {
        setTimeout(() => {
          setPreparingOffline(false);
          setPrepProgress(0);
        }, 450);
      }
    },
    [eventId, canSyncOffline, isOnline, applyCachedBundleMeta, showToast]
  );

  const loadEventData = useCallback(async () => {
    if (!eventId) return;
    setLoadingEventData(true);
    try {
      await refreshOfflineStats();
      const cached = await getOfflineBundle(eventId);
      applyCachedBundleMeta(cached);

      if (cached && cached.gates?.length > 0) {
        const assignedGateIds = (currentAssignment?.assignedGates || []).map((g) =>
          String(g._id || g)
        );
        const permitted =
          assignedGateIds.length > 0
            ? cached.gates.filter((g) => assignedGateIds.includes(String(g._id)))
            : cached.gates;
        setGates(permitted);
        setSelectedGateId((prev) =>
          prev && permitted.some((g) => g._id === prev) ? prev : permitted[0]?._id || ''
        );
      }

      if (!isOnline) {
        setLoadingEventData(false);
        return;
      }

      const [gatesResult, histResult] = await Promise.allSettled([
        apiFetch(`/api/events/${eventId}/gates`),
        apiFetch(`/api/checkin/history?eventId=${eventId}&page=1&limit=8`),
      ]);

      const assignedGateIds = (currentAssignment?.assignedGates || []).map((g) =>
        String(g._id || g)
      );

      if (gatesResult.status === 'fulfilled') {
        const allGates = gatesResult.value.gates || [];
        const permittedGates =
          assignedGateIds.length > 0
            ? allGates.filter((g) => assignedGateIds.includes(String(g._id)))
            : allGates;

        setGates(permittedGates);
        setSelectedGateId((prev) => {
          if (prev && permittedGates.some((g) => g._id === prev)) return prev;
          return permittedGates[0]?._id || '';
        });
      }

      if (histResult.status === 'fulfilled') {
        setRecentHistory(histResult.value.scans || []);
      }

      // Silently prepare once if device has never been prepared for this event
      if (!cached && canSyncOffline) {
        await prepareForOfflineMode(true);
      }
    } catch {
      // Retain offline cache cleanly
    } finally {
      setLoadingEventData(false);
    }
  }, [
    eventId,
    isOnline,
    canSyncOffline,
    currentAssignment,
    refreshOfflineStats,
    applyCachedBundleMeta,
    prepareForOfflineMode,
  ]);

  useEffect(() => {
    loadEventData();
  }, [loadEventData]);

  useEffect(() => {
    if (eventId && activeEventId !== eventId) {
      selectActiveEventId(eventId);
    }
  }, [eventId, activeEventId, selectActiveEventId]);

  useSocketEvents(
    eventId ? { eventId, gateId: selectedGateId || null, deviceId } : null,
    {
      'scan:logged': () => {
        if (isOnline) {
          apiFetch(`/api/checkin/history?eventId=${eventId}&page=1&limit=8`)
            .then((d) => setRecentHistory(d.scans || []))
            .catch(() => {});
        }
      },
    }
  );

  const syncOfflineQueue = useCallback(async () => {
    if (!eventId || !canSyncOffline || syncing) return;
    const { unsynced } = await listOfflineScanStats(eventId);
    if (unsynced.length === 0) return;

    setSyncing(true);
    let totalApproved = 0;
    let totalConflicts = 0;
    let totalRejected = 0;

    try {
      // Controlled batch uploads (50 records per chunk) preserving audit records
      for (let i = 0; i < unsynced.length; i += BATCH_CHUNK_SIZE) {
        const chunk = unsynced.slice(i, i + BATCH_CHUNK_SIZE);
        const submittedIds = chunk.map((r) => r.clientScanId);

        try {
          const data = await apiFetch('/api/checkin/sync', {
            method: 'POST',
            body: {
              eventId,
              deviceId,
              batchId: crypto.randomUUID(),
              records: chunk.map(({ clientScanId, ticketId, qrToken, gateId, scannedAt }) => ({
                clientScanId,
                ...(qrToken ? { qrToken } : {}),
                ...(ticketId ? { ticketId } : {}),
                gateId: gateId || null,
                scannedAt,
              })),
            },
          });

          if (data.batch) {
            await markOfflineScansSynced({ submittedIds, batch: data.batch });
            await saveSyncBatchRecord(data.batch);
            totalApproved += data.batch.summary?.approved || 0;
            totalConflicts += data.batch.summary?.conflicts || 0;
            totalRejected += data.batch.summary?.rejected || 0;
          }
        } catch (chunkErr) {
          await markOfflineScansFailed({
            submittedIds,
            errorMessage: chunkErr.message,
          });
          throw chunkErr;
        }
      }

      await refreshOfflineStats();
      await prepareForOfflineMode(true);
      await loadEventData();

      showToast({
        title:
          totalConflicts > 0
            ? 'Offline Batch Synced With Conflicts'
            : 'Offline Batch Synchronized',
        description: `Approved: ${totalApproved}, Conflicts: ${totalConflicts}, Rejected: ${totalRejected}`,
        tone: totalConflicts > 0 ? 'error' : 'success',
        duration: 5000,
      });
    } catch (err) {
      await refreshOfflineStats();
      showToast({
        title: 'Sync Interrupted — Saved for Retry',
        description: err.message,
        tone: 'error',
      });
    } finally {
      setSyncing(false);
    }
  }, [
    eventId,
    canSyncOffline,
    syncing,
    deviceId,
    refreshOfflineStats,
    prepareForOfflineMode,
    loadEventData,
    showToast,
  ]);

  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      syncOfflineQueue();
    };
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    const onSwMessage = (event) => {
      if (event.data?.type === 'FEST_BACKGROUND_SYNC' && navigator.onLine) {
        syncOfflineQueue();
      }
    };
    navigator.serviceWorker?.addEventListener('message', onSwMessage);

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      navigator.serviceWorker?.removeEventListener('message', onSwMessage);
    };
  }, [syncOfflineQueue]);

  const registerBackgroundSyncIfSupported = async () => {
    try {
      const reg = await navigator.serviceWorker?.ready;
      if (reg && 'sync' in reg) {
        await reg.sync.register('fest-offline-sync');
      }
    } catch {
      // Background Sync API optional; foreground online/retry sync handles all browsers
    }
  };

  const refreshAvailableCameras = useCallback(async () => {
    try {
      const list = await listVideoCameras();
      if (unmountedRef.current) return [];
      setCameras(list);
      setSelectedCameraId((prev) => {
        if (prev && list.some((c) => c.id === prev)) return prev;
        return pickDefaultCameraId(list, mobileDevice);
      });
      return list;
    } catch {
      return [];
    }
  }, [mobileDevice]);

  const stopScanner = useCallback(async () => {
    if (stopDecodeLoopRef.current) {
      try {
        stopDecodeLoopRef.current();
      } catch {
        // ignore loop stop errors
      }
      stopDecodeLoopRef.current = null;
    }

    stopCameraStream(streamRef.current, videoRef.current);
    streamRef.current = null;
    videoTrackRef.current = null;

    setTorchSupported(false);
    setTorchOn(false);
    setStreamResolution('');
    setScannerActive(false);
    setDetectionStatus('idle');
  }, []);

  useEffect(() => {
    unmountedRef.current = false;
    refreshAvailableCameras();

    const mediaDevices = typeof navigator !== 'undefined' ? navigator.mediaDevices : null;
    const onDeviceChange = () => {
      refreshAvailableCameras();
    };
    mediaDevices?.addEventListener?.('devicechange', onDeviceChange);

    return () => {
      unmountedRef.current = true;
      mediaDevices?.removeEventListener?.('devicechange', onDeviceChange);
      stopScanner();
    };
  }, [refreshAvailableCameras, stopScanner]);

  const triggerHapticAndSound = useCallback(
    (status) => {
      if (
        typeof navigator !== 'undefined' &&
        typeof navigator.vibrate === 'function' &&
        (!navigator.userActivation || navigator.userActivation.hasBeenActive)
      ) {
        navigator.vibrate(status === 'approved' ? 45 : [80, 40, 80]);
      }
      if (soundEnabled) {
        playFeedbackTone(status);
      }
    },
    [soundEnabled]
  );

  const selectedGateName =
    gates.find((g) => g._id === selectedGateId)?.name || 'Unspecified Gate';

  const runOfflineCheck = useCallback(
    async ({ value, isQrToken, clientScanId, networkDropped = false }) => {
      const bundle = await getOfflineBundle(eventId);
      const offlineCheck = await verifyTicketOffline({
        rawValue: value,
        eventId,
        bundle,
        gateId: selectedGateId || null,
        localDuplicate: (code) => isTicketAdmittedLocallyOffline(eventId, code),
      });

      const nowIso = new Date().toISOString();
      // Strict Mode never admits offline (does not enqueue provisional admissions)
      if (offlineCheck.result !== 'rejected_strict_offline') {
        await enqueueOfflineScan({
          clientScanId,
          eventId,
          gateId: selectedGateId || null,
          gateName: selectedGateName,
          ...(isQrToken ? { qrToken: value } : {}),
          ticketId: offlineCheck.ticketId,
          attendeeName: offlineCheck.attendeeName,
          verificationResult: offlineCheck.valid ? 'provisional' : offlineCheck.result,
          reason: offlineCheck.reason,
          scannedAt: nowIso,
          syncStatus: 'pending',
        });
        await registerBackgroundSyncIfSupported();
        await refreshOfflineStats();
      }

      const offlineTitle =
        offlineCheck.result === 'rejected_strict_offline' || (networkDropped && !bundle)
          ? 'CONNECTION LOST — OFFLINE MODE'
          : resolveVerificationTitle({
              approved: false,
              resultCode: offlineCheck.result,
              isOffline: true,
            });

      setScanResult({
        status: offlineCheck.valid ? 'provisional' : 'rejected',
        title: offlineTitle,
        reason: networkDropped
          ? `Connection lost — Offline Mode active. ${offlineCheck.reason}`
          : offlineCheck.reason,
        attendeeName: offlineCheck.attendeeName,
        eventName,
        gateName: selectedGateName,
        ticketCode: offlineCheck.ticketId,
        timestamp: new Date(nowIso).toLocaleTimeString(),
        previousScan: null,
      });
      setResultKey((k) => k + 1);
      triggerHapticAndSound(offlineCheck.valid ? 'provisional' : 'rejected');
    },
    [eventId, eventName, selectedGateId, selectedGateName, refreshOfflineStats, triggerHapticAndSound]
  );

  const verifyCode = useCallback(
    async (rawValue) => {
      const value = String(rawValue || '').trim();
      if (!value || !eventId || inFlightRef.current) return;

      inFlightRef.current = true;
      setSubmittingScan(true);
      setLastDetectedPreview(formatDetectedSnippet(value));
      setDetectionStatus((prev) => (prev === 'scanning' ? 'detected' : prev));

      const isQrToken = /^[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}$/.test(value);
      const clientScanId = crypto.randomUUID();

      if (!isOnline) {
        try {
          await runOfflineCheck({ value, isQrToken, clientScanId, networkDropped: false });
        } finally {
          inFlightRef.current = false;
          setSubmittingScan(false);
        }
        return;
      }

      try {
        if (scanMode === 'checkout') {
          const checkoutData = await apiFetch('/api/checkin/checkout', {
            method: 'POST',
            body: {
              eventId,
              gateId: selectedGateId || null,
              ...(isQrToken ? { qrToken: value } : { ticketId: value.toUpperCase() }),
              deviceId,
            },
          });
          setScanResult({
            status: 'approved',
            title: 'CHECK-OUT RECORDED',
            reason: 'Attendee exited — occupancy updated cleanly.',
            attendeeName: checkoutData.attendee?.name || 'Checked-Out Attendee',
            eventName: checkoutData.eventName || eventName,
            gateName: checkoutData.gateName || selectedGateName,
            ticketCode: checkoutData.ticketId || (isQrToken ? 'QR-TOKEN' : value.toUpperCase()),
            timestamp: checkoutData.checkedOutAt
              ? new Date(checkoutData.checkedOutAt).toLocaleTimeString()
              : new Date().toLocaleTimeString(),
            previousScan: null,
          });
          setResultKey((k) => k + 1);
          triggerHapticAndSound('approved');
          loadEventData();
          return;
        }

        const res = await postScanWithAuthRetry({
          eventId,
          gateId: selectedGateId || null,
          ...(isQrToken ? { qrToken: value } : { ticketId: value.toUpperCase() }),
          clientScanId,
          deviceId,
        });

        let json = null;
        try {
          json = await res.json();
        } catch {
          json = null;
        }

        if (!json) {
          throw new Error(`Verification server returned HTTP ${res.status}`);
        }

        const data = json.data || {};
        const approved = Boolean(res.ok && json.success && data.approved);
        const title = resolveVerificationTitle({
          approved,
          resultCode: data.result,
          errorCode: json.code,
        });

        setScanResult({
          status: approved ? 'approved' : 'rejected',
          title,
          reason:
            data.reason ||
            json.error?.message ||
            json.message ||
            (approved ? 'Valid ticket — entry approved' : 'Ticket could not be verified'),
          attendeeName: data.attendee?.name || (approved ? 'Verified Attendee' : 'Not Admitted'),
          eventName: data.eventName || eventName,
          gateName: data.gateName || selectedGateName,
          ticketCode: data.ticketId || (isQrToken ? 'QR-TOKEN' : value.toUpperCase()),
          timestamp: data.scanLog?.scannedAt
            ? new Date(data.scanLog.scannedAt).toLocaleTimeString()
            : new Date().toLocaleTimeString(),
          previousScan: data.previousScan || null,
        });
        setResultKey((k) => k + 1);
        triggerHapticAndSound(approved ? 'approved' : 'rejected');
        loadEventData();
      } catch (err) {
        const isNetworkDrop =
          err?.name === 'AbortError' ||
          err instanceof TypeError ||
          (typeof navigator !== 'undefined' && !navigator.onLine);

        if (isNetworkDrop) {
          setIsOnline(false);
          await runOfflineCheck({ value, isQrToken, clientScanId, networkDropped: true });
        } else {
          setScanResult({
            status: 'network_error',
            title: 'CONNECTION LOST — OFFLINE MODE',
            reason:
              err?.message ||
              'Unable to reach verification server. Switch to Offline Mode or retry.',
            attendeeName: 'Unconfirmed',
            eventName,
            gateName: selectedGateName,
            ticketCode: isQrToken ? 'QR-TOKEN' : value.toUpperCase(),
            timestamp: new Date().toLocaleTimeString(),
            previousScan: null,
          });
          setResultKey((k) => k + 1);
          triggerHapticAndSound('rejected');
        }
      } finally {
        inFlightRef.current = false;
        setSubmittingScan(false);
        setDetectionStatus((prev) => (streamRef.current ? 'scanning' : prev === 'error' ? 'error' : 'idle'));
      }
    },
    [
      eventId,
      eventName,
      selectedGateId,
      selectedGateName,
      isOnline,
      scanMode,
      deviceId,
      runOfflineCheck,
      loadEventData,
      triggerHapticAndSound,
    ]
  );

  useEffect(() => {
    verifyCodeRef.current = verifyCode;
  }, [verifyCode]);

  const toggleTorch = async () => {
    try {
      const track =
        videoTrackRef.current || videoRef.current?.srcObject?.getVideoTracks?.()?.[0];
      if (!track) return;
      const next = !torchOn;
      await track.applyConstraints({ advanced: [{ torch: next }] });
      setTorchOn(next);
    } catch {
      showToast({
        title: 'Torch Unavailable',
        description: 'This camera hardware or browser does not support flashlight control.',
        tone: 'error',
      });
      setTorchSupported(false);
    }
  };

  const startScanner = async (cameraOverrideId = null) => {
    if (!canScan) {
      setCameraError('Scanning permission is disabled for your volunteer account on this event.');
      setDetectionStatus('error');
      return;
    }
    if (startingCameraRef.current) return;

    startingCameraRef.current = true;
    setCameraError('');
    setStartingCamera(true);
    setDetectionStatus('initializing');
    await stopScanner();
    setDetectionStatus('initializing');

    // Give hardware drivers a brief moment to release previous stream on camera switch/restart
    await new Promise((resolve) => setTimeout(resolve, 60));

    try {
      const videoEl = videoRef.current;
      if (!videoEl) {
        throw new Error('Camera preview element is not ready.');
      }

      const targetCameraId =
        typeof cameraOverrideId === 'string' && cameraOverrideId
          ? cameraOverrideId
          : selectedCameraId;

      const { stream, track, settings, torchSupported: hasTorch } = await openCameraStream({
        deviceId: targetCameraId,
        mobile: mobileDevice,
      });

      if (unmountedRef.current) {
        stopCameraStream(stream, videoEl);
        return;
      }

      streamRef.current = stream;
      videoTrackRef.current = track;
      videoEl.srcObject = stream;
      videoEl.setAttribute('playsinline', 'true');
      videoEl.muted = true;

      await videoEl.play();

      // Wait for actual video frame dimensions before starting the decode loop
      await new Promise((resolve) => {
        if (videoEl.readyState >= 2 && videoEl.videoWidth > 0) {
          resolve();
          return;
        }
        let settled = false;
        const done = () => {
          if (settled) return;
          settled = true;
          videoEl.removeEventListener('loadedmetadata', done);
          videoEl.removeEventListener('playing', done);
          resolve();
        };
        videoEl.addEventListener('loadedmetadata', done);
        videoEl.addEventListener('playing', done);
        setTimeout(done, 1500);
      });

      if (unmountedRef.current) {
        stopCameraStream(stream, videoEl);
        return;
      }

      if (videoEl.videoWidth && videoEl.videoHeight) {
        setStreamResolution(`${videoEl.videoWidth}×${videoEl.videoHeight}`);
      } else if (settings?.width && settings?.height) {
        setStreamResolution(`${settings.width}×${settings.height}`);
      }

      setTorchSupported(hasTorch);
      setScannerActive(true);
      setDetectionStatus('scanning');

      // Refresh camera list now that getUserMedia permission has unlocked device labels
      const list = await refreshAvailableCameras();
      if (!unmountedRef.current && settings?.deviceId && list.some((c) => c.id === settings.deviceId)) {
        setSelectedCameraId(settings.deviceId);
      }

      stopDecodeLoopRef.current = startVideoQrDecodeLoop({
        videoEl,
        shouldPause: () => inFlightRef.current || unmountedRef.current,
        onDecoded: (decodedText) => {
          const clean = String(decodedText || '').trim();
          if (!clean) return;
          const now = Date.now();
          if (
            clean === lastDecodedRef.current.value &&
            now - lastDecodedRef.current.at < 2800
          ) {
            return;
          }
          if (inFlightRef.current) return;
          lastDecodedRef.current = { value: clean, at: now };
          verifyCodeRef.current?.(clean);
        },
      });
    } catch (err) {
      await stopScanner();
      setCameraError(formatCameraError(err));
      setDetectionStatus('error');
    } finally {
      startingCameraRef.current = false;
      if (!unmountedRef.current) {
        setStartingCamera(false);
      }
    }
  };

  const handleCameraChange = async (nextId) => {
    setSelectedCameraId(nextId);
    if (scannerActive) {
      await startScanner(nextId);
    }
  };

  const handleManualLookup = (e) => {
    e.preventDefault();
    if (!manualInput.trim() || !canManualLookup) return;
    verifyCode(manualInput);
    setManualInput('');
  };

  const resultTheme =
    scanResult.status === 'approved'
      ? {
          box: 'bg-[#22C55E] text-[#101114]',
          subBox: 'bg-[#101114]/15',
          Icon: CheckCircle2,
          animate: { scale: [0.985, 1], x: 0 },
        }
      : scanResult.status === 'provisional'
        ? {
            box: 'bg-[#FF7043] text-[#101114]',
            subBox: 'bg-[#101114]/15',
            Icon: AlertTriangle,
            animate: { scale: [0.985, 1], x: 0 },
          }
        : scanResult.status === 'network_error'
          ? {
              box: 'bg-[#25282D] border-2 border-[#FF7043] text-[#F4F0E9]',
              subBox: 'bg-[#101114]/60',
              Icon: WifiOff,
              animate: { scale: [0.985, 1], x: 0 },
            }
          : scanResult.status === 'rejected'
            ? {
                box: 'bg-[#EF4444] text-white',
                subBox: 'bg-[#101114]/25',
                Icon: XCircle,
                animate: prefersReduced ? { x: 0 } : { x: [0, -6, 6, -4, 4, 0] },
              }
            : {
                box: 'dark-card text-[#F4F0E9]',
                subBox: 'dark-surface',
                Icon: Camera,
                animate: { x: 0 },
              };

  const ResultIcon = resultTheme.Icon;

  const displayedScans = useMemo(() => {
    const localItems = offlineStats.unsynced.map((p) => ({
      _id: p.clientScanId,
      ticketId: p.ticketId,
      attendeeName: p.attendeeName,
      gateName: p.gateName,
      verificationResult: p.verificationResult,
      reason: p.reason,
      scannedAt: p.scannedAt,
      syncStatus: p.syncStatus,
    }));
    return [...localItems, ...recentHistory].slice(0, 6);
  }, [offlineStats.unsynced, recentHistory]);

  return (
    <PageShell>
      <FadeUp className="mx-auto max-w-5xl space-y-5">
        {/* Top Mobile-First Operational Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl dark-card p-4">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#42BDB0] truncate">
              {selectedGateName} • {user?.name}
            </p>
            {eventOptions.length > 1 ? (
              <select
                aria-label="Select assigned event"
                value={eventId}
                onChange={(e) => {
                  selectActiveEventId(e.target.value);
                  setSelectedGateId('');
                }}
                className="mt-1 max-w-full rounded-xl border border-[#F4F0E9]/10 bg-[#101114] px-3 py-1.5 font-heading text-base font-extrabold text-[#F4F0E9] outline-none sm:text-lg"
              >
                {eventOptions.map((opt) => (
                  <option key={opt.eventId} value={opt.eventId}>
                    {opt.name}
                  </option>
                ))}
              </select>
            ) : (
              <h1 className="font-heading text-xl font-extrabold text-[#F4F0E9] sm:text-2xl truncate">
                {loadingEvents ? 'Loading event...' : eventName}
              </h1>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {installPromptEvent && (
              <button
                type="button"
                onClick={handleInstallPwa}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#42BDB0] px-3.5 py-2 text-xs font-bold text-[#101114]"
              >
                <Download className="h-3.5 w-3.5" />
                Install App
              </button>
            )}

            {gates.length > 0 && (
              <select
                aria-label="Select assigned gate"
                value={selectedGateId}
                onChange={(e) => setSelectedGateId(e.target.value)}
                className="rounded-full border border-[#F4F0E9]/10 bg-[#101114] px-3.5 py-2 text-xs font-bold text-[#F4F0E9] outline-none"
              >
                {gates.map((g) => (
                  <option key={g._id} value={g._id}>
                    {g.name}
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              onClick={() => setSoundEnabled((v) => !v)}
              aria-label={soundEnabled ? 'Mute scan sounds' : 'Unmute scan sounds'}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[#F4F0E9]/10 bg-[#202328] text-[#F4F0E9]"
              title={soundEnabled ? 'Sound On' : 'Sound Muted'}
            >
              {soundEnabled ? (
                <Volume2 className="h-3.5 w-3.5 text-[#42BDB0]" />
              ) : (
                <VolumeX className="h-3.5 w-3.5 text-[#A7A9AE]" />
              )}
            </button>

            {isOnline && (
              <button
                type="button"
                onClick={() => setScanMode((m) => (m === 'checkin' ? 'checkout' : 'checkin'))}
                className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-bold border ${
                  scanMode === 'checkout'
                    ? 'bg-[#42BDB0] border-[#42BDB0] text-[#101114]'
                    : 'bg-[#202328] border-[#F4F0E9]/10 text-[#F4F0E9]'
                }`}
                title="Switch between Entry Check-In and Exit Check-Out"
              >
                {scanMode === 'checkout' ? 'Mode: Check-Out' : 'Mode: Check-In'}
              </button>
            )}

            <button
              type="button"
              onClick={() => setIsOnline((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-bold ${
                isOnline
                  ? 'bg-[#22C55E]/20 text-[#22C55E]'
                  : 'bg-[#FF7043]/20 text-[#FF7043]'
              }`}
              title="Toggle Online / Offline mode"
            >
              {isOnline ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
              {isOnline ? 'Online' : 'Offline'}
            </button>
          </div>
        </div>

        {/* Dedicated Volunteer Offline Preparation & Synchronization Status Panel */}
        {canSyncOffline && (
          <div className="rounded-3xl dark-card p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-bold uppercase ${
                    !offlineBundleMeta
                      ? 'bg-[#EF4444]/15 text-[#EF4444]'
                      : offlineBundleMeta.outdated
                        ? 'bg-[#FF7043]/20 text-[#FF7043]'
                        : 'bg-[#22C55E]/15 text-[#22C55E]'
                  }`}
                >
                  <ShieldAlert className="h-3.5 w-3.5" />
                  {!offlineBundleMeta
                    ? 'Offline Not Prepared'
                    : offlineBundleMeta.outdated
                      ? 'Offline Data Outdated'
                      : 'Offline Ready'}
                </span>

                <span
                  className={`rounded-full px-3 py-1 text-[11px] font-bold uppercase ${
                    offlineBundleMeta?.offlinePolicy === 'strict'
                      ? 'bg-[#EF4444]/15 text-[#EF4444]'
                      : 'bg-[#42BDB0]/15 text-[#42BDB0]'
                  }`}
                >
                  Policy: {offlineBundleMeta?.offlinePolicy === 'strict' ? 'Strict Mode' : 'Provisional Mode'}
                </span>

                {offlineBundleMeta?.preparedAt && (
                  <span className="text-xs text-[#A7A9AE]">
                    Prepared: {new Date(offlineBundleMeta.preparedAt).toLocaleTimeString()} (
                    {offlineBundleMeta.ticketsCount} passes
                    {offlineBundleMeta.encryptedAtRest ? ' • AES-GCM' : ''})
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => prepareForOfflineMode(false)}
                  disabled={!eventId || !isOnline || preparingOffline}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#202328] border border-[#F4F0E9]/10 px-3.5 py-2 text-xs font-bold text-[#F4F0E9] hover:border-[#42BDB0]/50 disabled:opacity-50"
                >
                  <CloudDownload className="h-3.5 w-3.5 text-[#42BDB0]" />
                  {preparingOffline ? `Preparing ${prepProgress}%` : 'Prepare for Offline Mode'}
                </button>

                <button
                  type="button"
                  onClick={syncOfflineQueue}
                  disabled={offlineStats.unsynced.length === 0 || !isOnline || syncing}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#FF7043] px-4 py-2 text-xs font-bold text-[#101114] disabled:opacity-45"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
                  {syncing ? 'Syncing...' : `Retry Sync (${offlineStats.unsynced.length})`}
                </button>
              </div>
            </div>

            {preparingOffline && (
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#101114]">
                <div
                  className="h-full bg-[#42BDB0] transition-all duration-200"
                  style={{ width: `${prepProgress}%` }}
                />
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5 text-xs">
              <div className="rounded-2xl dark-surface px-3 py-2">
                <p className="text-[10px] font-bold uppercase text-[#A7A9AE]">Pending Scans</p>
                <p className="font-heading text-base font-extrabold text-[#FF7043]">
                  {offlineStats.pending.length}
                </p>
              </div>
              <div className="rounded-2xl dark-surface px-3 py-2">
                <p className="text-[10px] font-bold uppercase text-[#A7A9AE]">Synchronized</p>
                <p className="font-heading text-base font-extrabold text-[#22C55E]">
                  {offlineStats.synced.length}
                </p>
              </div>
              <div className="rounded-2xl dark-surface px-3 py-2">
                <p className="text-[10px] font-bold uppercase text-[#A7A9AE]">Failed Syncs</p>
                <p className="font-heading text-base font-extrabold text-[#EF4444]">
                  {offlineStats.failed.length}
                </p>
              </div>
              <div className="rounded-2xl dark-surface px-3 py-2">
                <p className="text-[10px] font-bold uppercase text-[#A7A9AE]">Conflicts</p>
                <p className="font-heading text-base font-extrabold text-[#F4F0E9]">
                  {offlineStats.conflicts.length}
                </p>
              </div>
              <div className="rounded-2xl dark-surface px-3 py-2 col-span-2 sm:col-span-1">
                <p className="text-[10px] font-bold uppercase text-[#A7A9AE]">Last Sync</p>
                <p className="font-semibold text-[#F4F0E9] truncate">
                  {offlineStats.lastSyncedAt
                    ? new Date(offlineStats.lastSyncedAt).toLocaleTimeString()
                    : 'Not synced'}
                </p>
              </div>
            </div>

            {!isOnline && offlineBundleMeta?.offlinePolicy !== 'strict' && (
              <p className="text-[11px] text-[#FF7043]">
                Offline Provisional Mode active: Disconnected gates cannot detect cross-device duplicates until synchronization completes.
              </p>
            )}
          </div>
        )}

        <div className="grid gap-6 lg:grid-cols-12">
          {/* Camera Area — Clean, Responsive Mobile-First, Zero Clutter */}
          <div className="lg:col-span-6 min-w-0 space-y-4">
            <div className="rounded-4xl border border-[#F4F0E9]/10 bg-[#101114] p-4 sm:p-5 shadow-soft">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {scannerActive ? (
                    <>
                      <button
                        type="button"
                        onClick={stopScanner}
                        className="inline-flex items-center gap-1.5 rounded-full bg-[#EF4444] px-4 py-2 text-xs font-bold text-white"
                      >
                        <Square className="h-3.5 w-3.5" />
                        Stop Scanner
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          lastDecodedRef.current = { value: '', at: 0 };
                          startScanner();
                        }}
                        disabled={startingCamera}
                        className="inline-flex items-center gap-1.5 rounded-full bg-[#202328] border border-[#F4F0E9]/10 px-3 py-2 text-xs font-bold text-[#F4F0E9] hover:border-[#42BDB0]"
                      >
                        <RotateCcw className="h-3.5 w-3.5 text-[#42BDB0]" />
                        Restart
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => startScanner()}
                      disabled={!eventId || !canScan || startingCamera}
                      className="inline-flex items-center gap-1.5 rounded-full bg-[#FF7043] px-4 py-2 text-xs font-bold text-[#101114] disabled:opacity-50"
                    >
                      <Play className="h-3.5 w-3.5" />
                      {startingCamera ? 'Starting...' : 'Start Scanner'}
                    </button>
                  )}

                  {torchSupported && scannerActive && (
                    <button
                      type="button"
                      onClick={toggleTorch}
                      aria-label="Toggle camera flashlight"
                      className={`inline-flex items-center gap-1 rounded-full px-3 py-2 text-xs font-bold border ${
                        torchOn
                          ? 'bg-[#FF7043]/20 border-[#FF7043] text-[#FF7043]'
                          : 'bg-[#202328] border-[#F4F0E9]/10 text-[#F4F0E9]'
                      }`}
                    >
                      <Flashlight className="h-3.5 w-3.5" />
                      {torchOn ? 'Torch On' : 'Torch'}
                    </button>
                  )}
                </div>

                <select
                  aria-label="Select camera"
                  value={selectedCameraId}
                  onChange={(e) => handleCameraChange(e.target.value)}
                  className="max-w-[180px] rounded-full border border-[#F4F0E9]/10 bg-[#202328] px-3 py-1.5 text-xs font-semibold text-[#F4F0E9] outline-none"
                >
                  {cameras.length > 0 ? (
                    cameras.map((cam, idx) => (
                      <option key={cam.id} value={cam.id}>
                        {cam.label || `Camera ${idx + 1}`}
                      </option>
                    ))
                  ) : (
                    <option value="">
                      {mobileDevice ? 'Rear Camera (Auto)' : 'Default Webcam (Auto)'}
                    </option>
                  )}
                </select>
              </div>

              <div className="relative mt-4 h-72 sm:h-80 w-full overflow-hidden rounded-3xl bg-[#181A1F] border border-[#F4F0E9]/10">
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  autoPlay
                  className={`h-full w-full object-cover ${scannerActive ? 'opacity-100' : 'opacity-0'}`}
                />

                <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
                  <div className="relative flex h-48 w-48 items-center justify-center">
                    <span
                      className={`absolute left-0 top-0 h-7 w-7 rounded-tl-xl border-l-4 border-t-4 ${
                        scannerActive ? 'border-[#22C55E]' : 'border-[#FF7043]'
                      }`}
                    />
                    <span
                      className={`absolute right-0 top-0 h-7 w-7 rounded-tr-xl border-r-4 border-t-4 ${
                        scannerActive ? 'border-[#22C55E]' : 'border-[#FF7043]'
                      }`}
                    />
                    <span
                      className={`absolute bottom-0 left-0 h-7 w-7 rounded-bl-xl border-b-4 border-l-4 ${
                        scannerActive ? 'border-[#22C55E]' : 'border-[#FF7043]'
                      }`}
                    />
                    <span
                      className={`absolute bottom-0 right-0 h-7 w-7 rounded-br-xl border-b-4 border-r-4 ${
                        scannerActive ? 'border-[#22C55E]' : 'border-[#FF7043]'
                      }`}
                    />

                    {scannerActive && !prefersReduced && (
                      <motion.div
                        animate={{ y: [-76, 76, -76] }}
                        transition={{ duration: 2.0, repeat: Infinity, ease: 'easeInOut' }}
                        className="h-0.5 w-40 rounded-full bg-gradient-to-r from-transparent via-[#22C55E] to-transparent shadow-[0_0_10px_#22C55E]"
                      />
                    )}

                    {!scannerActive && (
                      <div className="text-center px-3">
                        <Camera className="mx-auto h-7 w-7 text-[#A7A9AE]" />
                        <p className="mt-2 text-xs text-[#A7A9AE]">
                          {startingCamera
                            ? 'Initializing camera stream...'
                            : canScan
                              ? 'Tap Start Scanner to activate camera'
                              : 'Camera scanning is disabled for this assignment'}
                        </p>
                      </div>
                    )}
                  </div>
                </div>

                {/* Live QR Detection Status Bar inside scanner frame */}
                <div className="pointer-events-none absolute bottom-2.5 left-2.5 right-2.5 z-10 flex items-center justify-between gap-2 rounded-2xl bg-[#101114]/80 px-3 py-1.5 backdrop-blur-sm border border-[#F4F0E9]/10 text-[11px]">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-[#F4F0E9] truncate">
                    <span
                      className={`h-2 w-2 rounded-full ${
                        detectionStatus === 'detected'
                          ? 'bg-[#FF7043]'
                          : detectionStatus === 'scanning'
                            ? 'bg-[#22C55E] animate-pulse'
                            : detectionStatus === 'initializing'
                              ? 'bg-[#42BDB0] animate-pulse'
                              : detectionStatus === 'error'
                                ? 'bg-[#EF4444]'
                                : 'bg-[#A7A9AE]/60'
                      }`}
                    />
                    {detectionStatus === 'detected'
                      ? 'QR Detected — Verifying...'
                      : detectionStatus === 'scanning'
                        ? `Scanning Live Frames${streamResolution ? ` (${streamResolution})` : ''}`
                        : detectionStatus === 'initializing'
                          ? 'Initializing Camera...'
                          : detectionStatus === 'error'
                            ? 'Camera Unavailable'
                            : 'Camera Idle'}
                  </span>
                  {lastDetectedPreview && (
                    <span className="font-mono text-[10px] text-[#42BDB0] truncate max-w-[160px]">
                      Last: {lastDetectedPreview}
                    </span>
                  )}
                </div>
              </div>

              {cameraError && (
                <p className="mt-2.5 text-xs font-medium text-[#FF7043]">{cameraError}</p>
              )}

              <p className="mt-2 text-[11px] text-[#A7A9AE]">
                Hold the attendee QR code inside the scanning frame (15–30 cm from camera) or enter the ticket code below.
              </p>
            </div>

            {canManualLookup ? (
              <form
                onSubmit={handleManualLookup}
                className="flex w-full min-w-0 items-center gap-2 rounded-3xl dark-card p-2.5"
              >
                <Search className="ml-2 h-4 w-4 shrink-0 text-[#A7A9AE]" />
                <input
                  type="text"
                  value={manualInput}
                  onChange={(e) => setManualInput(e.target.value)}
                  placeholder="Enter Ticket Code or paste QR token..."
                  className="min-w-0 flex-1 bg-transparent px-1.5 py-2 text-sm font-medium text-[#F4F0E9] placeholder:text-[#A7A9AE]/60 outline-none"
                />
                <PillButton
                  type="submit"
                  variant="primary"
                  disabled={submittingScan || !eventId || !manualInput.trim()}
                  className="shrink-0 px-4 py-2 text-xs"
                >
                  {submittingScan ? 'Verifying...' : 'Verify'}
                </PillButton>
              </form>
            ) : (
              <div className="rounded-2xl dark-surface px-4 py-3 text-xs text-[#A7A9AE]">
                Manual ticket ID lookup is restricted by the event organizer. Use QR camera scanning.
              </div>
            )}
          </div>

          {/* Instant High-Contrast Verification Result + Real Scan History */}
          <div className="lg:col-span-6 min-w-0 space-y-5">
            <motion.div
              key={resultKey}
              initial={false}
              animate={resultTheme.animate}
              transition={{ duration: 0.16 }}
              className={`rounded-4xl p-6 shadow-soft ${resultTheme.box}`}
            >
              <div className="flex items-start gap-3.5">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-black/15">
                  <ResultIcon className="h-6 w-6" />
                </div>
                <div className="min-w-0">
                  <span className="text-[11px] font-bold uppercase tracking-wider opacity-80">
                    {scanResult.status === 'provisional'
                      ? 'Offline Provisional Record — Not Globally Confirmed'
                      : 'Verification Result'}
                  </span>
                  <h2 className="font-heading text-2xl font-extrabold">{scanResult.title}</h2>
                  <p className="mt-1 text-sm font-medium opacity-95 break-words">
                    {scanResult.reason}
                  </p>
                </div>
              </div>

              <div className={`mt-5 grid grid-cols-2 gap-3 rounded-2xl p-4 text-xs ${resultTheme.subBox}`}>
                <div className="min-w-0">
                  <p className="opacity-75">Pass / Event</p>
                  <p className="font-bold text-sm truncate">{scanResult.attendeeName}</p>
                  <p className="opacity-85 truncate">{scanResult.eventName || eventName}</p>
                </div>
                <div className="min-w-0">
                  <p className="opacity-75">Gate, Ticket &amp; Time</p>
                  <p className="font-mono font-bold text-sm truncate">{scanResult.ticketCode}</p>
                  <p className="opacity-85 truncate">
                    {scanResult.gateName} • {scanResult.timestamp}
                  </p>
                </div>
              </div>

              {scanResult.previousScan && (
                <div className="mt-3 rounded-2xl bg-black/25 px-4 py-2.5 text-xs">
                  <span className="font-bold uppercase tracking-wider opacity-80">
                    Prior Check-In:{' '}
                  </span>
                  <span>
                    {scanResult.previousScan.gateName || 'Event Gate'} at{' '}
                    {new Date(scanResult.previousScan.checkedInAt).toLocaleString()}
                  </span>
                </div>
              )}
            </motion.div>

            <div className="rounded-3xl dark-card p-5">
              <div className="flex items-center justify-between mb-3">
                <h2 className="font-heading text-lg font-extrabold text-[#F4F0E9]">
                  Recent Scan History
                </h2>
                <Link
                  to="/volunteer/history"
                  className="text-xs font-bold text-[#42BDB0] hover:underline"
                >
                  View All
                </Link>
              </div>

              {loadingEventData && displayedScans.length === 0 ? (
                <div className="space-y-2.5">
                  <SkeletonBlock className="h-14 w-full" />
                  <SkeletonBlock className="h-14 w-full" />
                </div>
              ) : (
                <div className="space-y-2.5">
                  <AnimatePresence initial={false}>
                    {displayedScans.map((item) => {
                      const approved = item.verificationResult === 'approved';
                      const provisional = item.verificationResult === 'provisional';
                      return (
                        <motion.div
                          key={item._id}
                          initial={{ opacity: 0, y: -6 }}
                          animate={{ opacity: 1, y: 0 }}
                          className="flex items-center justify-between gap-3 rounded-2xl dark-surface p-3.5"
                        >
                          <div className="min-w-0">
                            <p className="font-bold text-xs text-[#F4F0E9] truncate">
                              {item.attendeeName ? `${item.attendeeName} · ` : ''}
                              <span className="font-mono text-[#42BDB0]">{item.ticketId}</span>
                            </p>
                            <p className="text-xs text-[#A7A9AE] truncate">
                              {item.gateId?.name || item.gateName || 'Event Gate'} — {item.reason}
                            </p>
                          </div>
                          <div className="shrink-0 text-right">
                            <span
                              className={`inline-block rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                                approved
                                  ? 'bg-[#22C55E]/20 text-[#22C55E]'
                                  : provisional
                                    ? 'bg-[#FF7043]/20 text-[#FF7043]'
                                    : 'bg-[#EF4444]/20 text-[#EF4444]'
                              }`}
                            >
                              {provisional
                                ? `provisional (${item.syncStatus || 'pending'})`
                                : item.verificationResult}
                            </span>
                            <p className="mt-1 text-[10px] text-[#A7A9AE]">
                              {new Date(item.scannedAt).toLocaleTimeString()}
                            </p>
                          </div>
                        </motion.div>
                      );
                    })}
                  </AnimatePresence>
                  {displayedScans.length === 0 && (
                    <p className="text-xs text-[#A7A9AE] py-3">
                      Your scan history will appear here after scanning tickets.
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </FadeUp>
    </PageShell>
  );
}
