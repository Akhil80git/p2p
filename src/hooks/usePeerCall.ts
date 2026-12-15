import type Peer from 'peerjs';
import type { MediaConnection } from 'peerjs';
import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  ActiveCallSession,
  CallMode,
  CallRecord,
  ChatThread,
  UserProfile,
} from '../types';
import {
  CALL_ICE_SERVERS,
  callTonePlayer,
  loadCallHistory,
  optimizeOpusSdp,
  saveCallHistory,
} from '../utils/callAudio';
import { defaultPeerLabel, isSelfChat } from '../utils/chatStorage';
import {
  pushCallSignalToGun,
  subscribeCallSignalsFromGun,
  type GunCallSignal,
} from '../utils/gunRelay';
import {
  closeCallSystemNotification,
  sendRemoteWebPush,
  showIncomingCallSystemNotification,
  showMissedCallSystemNotification,
} from '../utils/notifications';
import { peerIdToUsername } from '../utils/userDirectory';
import type { CallWirePacket } from './usePeerChat';

interface UsePeerCallOptions {
  ownPeerId: string;
  displayName: string;
  currentUser: UserProfile | null;
  threads: Record<string, ChatThread>;
  isGuestLocked: boolean;
  connectToPeer: (peerId: string, peerName?: string, peerUsername?: string) => void;
  getPeer: () => Peer | null;
  sendCallPacket: (peerId: string, packet: CallWirePacket) => boolean;
  setCallHandlers: (
    handlers: {
      onCallPacket: (peerId: string, packet: CallWirePacket) => void;
      onIncomingMediaCall: (mediaCall: MediaConnection) => void;
    } | null
  ) => void;
}

const HD_AUDIO_CONSTRAINTS: MediaTrackConstraints = {
  echoCancellation: { ideal: true },
  noiseSuppression: { ideal: true },
  autoGainControl: { ideal: true },
  channelCount: { ideal: 1 },
  sampleRate: { ideal: 48000 },
};

function createCallId(): string {
  return `call_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function usePeerCall({
  ownPeerId,
  displayName,
  currentUser,
  threads,
  isGuestLocked,
  connectToPeer,
  getPeer,
  sendCallPacket,
  setCallHandlers,
}: UsePeerCallOptions) {
  const ownerUsername = currentUser?.username ?? null;

  const [activeCall, setActiveCall] = useState<ActiveCallSession | null>(null);
  const [callMinimized, setCallMinimized] = useState(false);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [muted, setMuted] = useState(false);
  const [videoOff, setVideoOff] = useState(false);
  const [speakerOn, setSpeakerOn] = useState(true);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [callError, setCallError] = useState<string | null>(null);
  const [historyState, setHistoryState] = useState<{
    owner: string;
    items: CallRecord[];
  }>(() => ({
    owner: ownerUsername ?? '__local__',
    items: loadCallHistory(ownerUsername),
  }));

  const callHistory = historyState.items;

  const activeCallRef = useRef<ActiveCallSession | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const mediaConnRef = useRef<MediaConnection | null>(null);
  const bufferedMediaCallRef = useRef<MediaConnection | null>(null);
  const rtcPcRef = useRef<RTCPeerConnection | null>(null);
  const pendingRemoteCandidatesRef = useRef<RTCIceCandidateInit[]>([]);
  const pendingRemoteOfferRef = useRef<{
    callId: string;
    peerId: string;
    peerUsername?: string;
    mode: CallMode;
    sdp: RTCSessionDescriptionInit;
    seq: number;
  } | null>(null);
  const processedSignalsRef = useRef<Set<string>>(new Set());
  const iceSeqRef = useRef(0);
  const offerSeqRef = useRef(0);
  const answerSeqRef = useRef(0);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);
  const outgoingTimeoutRef = useRef<number | null>(null);
  const outgoingRetryTimerRef = useRef<number | null>(null);
  const offerRetryTimerRef = useRef<number | null>(null);
  const reconnectGraceTimerRef = useRef<number | null>(null);
  const mediaCloseGraceTimerRef = useRef<number | null>(null);
  const endedCallIdsRef = useRef<Set<string>>(new Set());
  const pendingAutoAnswerIdRef = useRef<string | null>(null);
  const facingModeRef = useRef<'user' | 'environment'>(facingMode);
  const mutedRef = useRef(muted);
  const videoOffRef = useRef(videoOff);
  const threadsRef = useRef(threads);
  const currentUserRef = useRef(currentUser);
  const displayNameRef = useRef(displayName);
  const ownPeerIdRef = useRef(ownPeerId);

  activeCallRef.current = activeCall;
  facingModeRef.current = facingMode;
  mutedRef.current = muted;
  videoOffRef.current = videoOff;
  threadsRef.current = threads;
  currentUserRef.current = currentUser;
  displayNameRef.current = currentUser?.displayName || displayName;
  ownPeerIdRef.current = ownPeerId;

  // Reload call history cleanly when account changes
  useEffect(() => {
    const targetOwner = ownerUsername ?? '__local__';
    setHistoryState((prev) => {
      if (prev.owner === targetOwner) return prev;
      return {
        owner: targetOwner,
        items: loadCallHistory(ownerUsername),
      };
    });
  }, [ownerUsername]);

  const appendCallRecord = useCallback(
    (record: CallRecord) => {
      setHistoryState((prev) => {
        const deduped = prev.items.filter((item) => item.id !== record.id);
        const next = [record, ...deduped].slice(0, 50);
        saveCallHistory(next, ownerUsername);
        return { owner: prev.owner, items: next };
      });
    },
    [ownerUsername]
  );

  const clearCallHistory = useCallback(() => {
    setHistoryState((prev) => {
      saveCallHistory([], ownerUsername);
      return { owner: prev.owner, items: [] };
    });
  }, [ownerUsername]);

  const showTempError = useCallback((msg: string) => {
    setCallError(msg);
    window.setTimeout(() => {
      setCallError((cur) => (cur === msg ? null : cur));
    }, 4500);
  }, []);

  const releaseWakeLock = useCallback(() => {
    const wl = wakeLockRef.current;
    wakeLockRef.current = null;
    if (wl) {
      void wl.release().catch(() => {});
    }
  }, []);

  const requestWakeLock = useCallback(async () => {
    if (typeof navigator === 'undefined' || !('wakeLock' in navigator)) return;
    if (wakeLockRef.current && !wakeLockRef.current.released) return;
    try {
      const sentinel = await navigator.wakeLock.request('screen');
      wakeLockRef.current = sentinel;
      sentinel.addEventListener('release', () => {
        if (wakeLockRef.current === sentinel) {
          wakeLockRef.current = null;
        }
      });
    } catch {
      // WakeLock may be unavailable in background or unsupported browsers
    }
  }, []);

  // Keep WakeLock active throughout live calls and re-acquire when returning to foreground
  useEffect(() => {
    if (!activeCall) {
      releaseWakeLock();
      return;
    }
    void requestWakeLock();
    const onVis = () => {
      if (document.visibilityState === 'visible' && activeCallRef.current) {
        void requestWakeLock();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [activeCall, releaseWakeLock, requestWakeLock]);

  const clearTimers = useCallback(() => {
    if (outgoingTimeoutRef.current !== null) {
      window.clearTimeout(outgoingTimeoutRef.current);
      outgoingTimeoutRef.current = null;
    }
    if (outgoingRetryTimerRef.current !== null) {
      window.clearTimeout(outgoingRetryTimerRef.current);
      outgoingRetryTimerRef.current = null;
    }
    if (offerRetryTimerRef.current !== null) {
      window.clearTimeout(offerRetryTimerRef.current);
      offerRetryTimerRef.current = null;
    }
    if (reconnectGraceTimerRef.current !== null) {
      window.clearTimeout(reconnectGraceTimerRef.current);
      reconnectGraceTimerRef.current = null;
    }
    if (mediaCloseGraceTimerRef.current !== null) {
      window.clearTimeout(mediaCloseGraceTimerRef.current);
      mediaCloseGraceTimerRef.current = null;
    }
  }, []);

  const stopMediaStreams = useCallback(() => {
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // Ignore stop errors
        }
      });
      localStreamRef.current = null;
    }
    if (remoteStreamRef.current) {
      remoteStreamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // Ignore stop errors
        }
      });
      remoteStreamRef.current = null;
    }
    setLocalStream(null);
    setRemoteStream(null);
  }, []);

  const cleanupMediaConnections = useCallback(() => {
    const pc = rtcPcRef.current;
    rtcPcRef.current = null;
    if (pc) {
      try {
        pc.ontrack = null;
        pc.onicecandidate = null;
        pc.oniceconnectionstatechange = null;
        pc.onconnectionstatechange = null;
        pc.close();
      } catch {
        // Ignore RTCPeerConnection close error
      }
    }
    pendingRemoteCandidatesRef.current = [];
    pendingRemoteOfferRef.current = null;
    iceSeqRef.current = 0;
    offerSeqRef.current = 0;
    answerSeqRef.current = 0;

    const mc = mediaConnRef.current;
    mediaConnRef.current = null;
    if (mc) {
      try {
        mc.removeAllListeners();
        mc.close();
      } catch {
        // Ignore close error
      }
    }
    const buffered = bufferedMediaCallRef.current;
    bufferedMediaCallRef.current = null;
    if (buffered) {
      try {
        buffered.removeAllListeners();
        buffered.close();
      } catch {
        // Ignore close error
      }
    }
  }, []);

  const resolvePeerMeta = useCallback(
    (peerId: string, fallbackName?: string, fallbackUsername?: string) => {
      const thread = threadsRef.current[peerId];
      const peerUsername =
        thread?.peerUsername || fallbackUsername || peerIdToUsername(peerId) || undefined;
      const peerName =
        thread?.peerName ||
        fallbackName?.trim() ||
        (peerUsername ? `@${peerUsername}` : defaultPeerLabel(peerId));
      return { peerName, peerUsername };
    },
    []
  );

  const sendSignalDual = useCallback(
    (
      peerId: string,
      peerUsername: string | undefined,
      packet: CallWirePacket,
      gunType?: GunCallSignal['type'],
      mode: CallMode = 'audio',
      payload?: string,
      seq?: number
    ) => {
      sendCallPacket(peerId, packet);
      const user = currentUserRef.current;
      const targetUser = peerUsername || peerIdToUsername(peerId);
      if (user && targetUser && gunType && 'callId' in packet) {
        void pushCallSignalToGun({
          callId: packet.callId,
          type: gunType,
          mode,
          fromUsername: user.username,
          fromDisplayName: user.displayName,
          fromPeerId: ownPeerIdRef.current,
          toUsername: targetUser,
          toPeerId: peerId,
          ts: Date.now(),
          payload,
          seq,
        });
      }
    },
    [sendCallPacket]
  );

  const finalizeCallEnd = useCallback(
    (
      callId: string,
      status: CallRecord['status'],
      notifyRemote: boolean,
      declineReason?: 'declined' | 'busy'
    ) => {
      const session = activeCallRef.current;
      if (!session || session.callId !== callId) return;

      endedCallIdsRef.current.add(callId);
      callTonePlayer.stop();
      clearTimers();
      void closeCallSystemNotification(callId);

      if (notifyRemote) {
        if (declineReason) {
          sendSignalDual(
            session.peerId,
            session.peerUsername,
            { type: 'call-decline', callId, reason: declineReason },
            'decline',
            session.mode
          );
        } else {
          sendSignalDual(
            session.peerId,
            session.peerUsername,
            { type: 'call-hangup', callId },
            'hangup',
            session.mode
          );
          if (!session.connectedAt && session.direction === 'outgoing') {
            const senderUser = currentUserRef.current?.username;
            if (session.peerUsername && senderUser) {
              void sendRemoteWebPush({
                toUsername: session.peerUsername,
                fromUsername: senderUser,
                title: displayNameRef.current.trim() || 'P2PChat User',
                body: session.mode === 'video' ? 'Missed video call' : 'Missed audio call',
                peerId: ownPeerIdRef.current,
                kind: 'call-end',
                callId,
                callMode: session.mode,
              });
            }
          }
        }
      }

      const durationSec = session.connectedAt
        ? Math.max(1, Math.round((Date.now() - session.connectedAt) / 1000))
        : undefined;

      appendCallRecord({
        id: callId,
        peerId: session.peerId,
        peerName: session.peerName,
        peerUsername: session.peerUsername,
        mode: session.mode,
        direction: session.direction,
        status: session.connectedAt ? 'answered' : status,
        startedAt: session.startedAt,
        durationSec,
      });

      cleanupMediaConnections();
      stopMediaStreams();
      releaseWakeLock();
      setActiveCall(null);
      setCallMinimized(false);
      setMuted(false);
      setVideoOff(false);
      setSpeakerOn(true);
    },
    [
      appendCallRecord,
      cleanupMediaConnections,
      clearTimers,
      releaseWakeLock,
      sendSignalDual,
      stopMediaStreams,
    ]
  );

  const captureLocalMedia = useCallback(async (mode: CallMode): Promise<MediaStream | null> => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      showTempError('Microphone/camera access requires HTTPS or a supported browser.');
      return null;
    }

    if (mode === 'video') {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: HD_AUDIO_CONSTRAINTS,
          video: {
            facingMode: facingModeRef.current,
            width: { ideal: 1280, max: 1920 },
            height: { ideal: 720, max: 1080 },
            frameRate: { ideal: 30, max: 30 },
          },
        });
        setVideoOff(false);
        return stream;
      } catch {
        // Retry relaxed video constraints first, then audio-only fallback
        try {
          const stream = await navigator.mediaDevices.getUserMedia({
            audio: HD_AUDIO_CONSTRAINTS,
            video: { facingMode: facingModeRef.current },
          });
          setVideoOff(false);
          return stream;
        } catch {
          try {
            const audioOnly = await navigator.mediaDevices.getUserMedia({
              audio: HD_AUDIO_CONSTRAINTS,
              video: false,
            });
            setVideoOff(true);
            showTempError('Camera unavailable — continuing in HD Audio.');
            return audioOnly;
          } catch {
            showTempError('Allow microphone permission to make calls.');
            return null;
          }
        }
      }
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: HD_AUDIO_CONSTRAINTS,
        video: false,
      });
      setVideoOff(true);
      return stream;
    } catch {
      try {
        const fallbackAudio = await navigator.mediaDevices.getUserMedia({
          audio: true,
          video: false,
        });
        setVideoOff(true);
        return fallbackAudio;
      } catch {
        showTempError('Allow microphone permission to make audio calls.');
        return null;
      }
    }
  }, [showTempError]);

  const markCallConnected = useCallback((callId: string) => {
    if (reconnectGraceTimerRef.current !== null) {
      window.clearTimeout(reconnectGraceTimerRef.current);
      reconnectGraceTimerRef.current = null;
    }
    if (mediaCloseGraceTimerRef.current !== null) {
      window.clearTimeout(mediaCloseGraceTimerRef.current);
      mediaCloseGraceTimerRef.current = null;
    }
    if (outgoingTimeoutRef.current !== null) {
      window.clearTimeout(outgoingTimeoutRef.current);
      outgoingTimeoutRef.current = null;
    }
    if (offerRetryTimerRef.current !== null) {
      window.clearTimeout(offerRetryTimerRef.current);
      offerRetryTimerRef.current = null;
    }
    callTonePlayer.stop();
    setActiveCall((prev) => {
      if (!prev || prev.callId !== callId) return prev;
      return {
        ...prev,
        phase: 'connected',
        connectedAt: prev.connectedAt ?? Date.now(),
        statusText: undefined,
      };
    });
  }, []);

  const syncRemoteTracksFromPc = useCallback(
    (pc: RTCPeerConnection, callId: string, extraTrack?: MediaStreamTrack) => {
      if (activeCallRef.current?.callId !== callId) return;
      const tracks: MediaStreamTrack[] = [];
      const seenIds = new Set<string>();
      for (const receiver of pc.getReceivers()) {
        if (receiver.track && receiver.track.readyState !== 'ended' && !seenIds.has(receiver.track.id)) {
          seenIds.add(receiver.track.id);
          tracks.push(receiver.track);
        }
      }
      if (extraTrack && extraTrack.readyState !== 'ended' && !seenIds.has(extraTrack.id)) {
        tracks.push(extraTrack);
      }
      if (tracks.length > 0) {
        const ms = new MediaStream(tracks);
        remoteStreamRef.current = ms;
        setRemoteStream(ms);
        if (tracks.some((t) => t.kind === 'video')) {
          setActiveCall((prev) =>
            prev && prev.callId === callId && prev.mode === 'audio'
              ? { ...prev, mode: 'video' }
              : prev
          );
        }
      }
    },
    []
  );

  const flushPendingRemoteCandidates = useCallback(async (pc: RTCPeerConnection) => {
    const queued = pendingRemoteCandidatesRef.current;
    if (queued.length === 0) return;
    pendingRemoteCandidatesRef.current = [];
    for (const candidate of queued) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch {
        // Ignore stale candidate errors
      }
    }
  }, []);

  const createOrGetRtcPc = useCallback(
    (callId: string, peerId: string, peerUsername: string | undefined, mode: CallMode) => {
      if (rtcPcRef.current && rtcPcRef.current.signalingState !== 'closed') {
        return rtcPcRef.current;
      }

      const pc = new RTCPeerConnection({ iceServers: CALL_ICE_SERVERS });
      rtcPcRef.current = pc;

      const local = localStreamRef.current;
      if (local) {
        for (const track of local.getTracks()) {
          pc.addTrack(track, local);
        }
      }

      pc.ontrack = (event) => {
        if (activeCallRef.current?.callId !== callId) return;
        syncRemoteTracksFromPc(pc, callId, event.track);
        markCallConnected(callId);
      };

      pc.onicecandidate = (event) => {
        if (!event.candidate || activeCallRef.current?.callId !== callId) return;
        const json = JSON.stringify(event.candidate.toJSON());
        const seq = iceSeqRef.current;
        iceSeqRef.current += 1;
        sendSignalDual(
          peerId,
          peerUsername,
          { type: 'call-rtc-ice', callId, candidate: json, seq },
          'rtc-ice',
          mode,
          json,
          seq
        );
      };

      const handleIceOrConnState = () => {
        const cur = activeCallRef.current;
        if (!cur || cur.callId !== callId || endedCallIdsRef.current.has(callId)) return;
        const iceState = pc.iceConnectionState;
        const connState = pc.connectionState;

        if (
          iceState === 'connected' ||
          iceState === 'completed' ||
          connState === 'connected'
        ) {
          syncRemoteTracksFromPc(pc, callId);
          markCallConnected(callId);
          return;
        }

        if (iceState === 'disconnected' || connState === 'disconnected') {
          setActiveCall((prev) =>
            prev && prev.callId === callId
              ? { ...prev, phase: 'reconnecting', statusText: 'Reconnecting…' }
              : prev
          );
          try {
            pc.restartIce?.();
          } catch {
            // Ignore unsupported restartIce
          }
          if (reconnectGraceTimerRef.current === null) {
            reconnectGraceTimerRef.current = window.setTimeout(() => {
              reconnectGraceTimerRef.current = null;
              const latest = activeCallRef.current;
              if (!latest || latest.callId !== callId) return;
              if (
                pc.iceConnectionState === 'failed' ||
                pc.iceConnectionState === 'closed' ||
                pc.connectionState === 'failed'
              ) {
                finalizeCallEnd(callId, 'ended', true);
              }
            }, 15_000);
          }
          return;
        }

        if (iceState === 'failed' || connState === 'failed') {
          try {
            pc.restartIce?.();
          } catch {
            // Ignore
          }
          if (reconnectGraceTimerRef.current === null) {
            reconnectGraceTimerRef.current = window.setTimeout(() => {
              reconnectGraceTimerRef.current = null;
              const latest = activeCallRef.current;
              if (!latest || latest.callId !== callId) return;
              if (pc.iceConnectionState === 'failed' || pc.connectionState === 'failed') {
                finalizeCallEnd(callId, 'ended', true);
              }
            }, 8000);
          }
        }
      };

      pc.oniceconnectionstatechange = handleIceOrConnState;
      pc.onconnectionstatechange = handleIceOrConnState;

      return pc;
    },
    [finalizeCallEnd, markCallConnected, sendSignalDual, syncRemoteTracksFromPc]
  );

  const sendWebRtcOffer = useCallback(
    async (
      peerId: string,
      peerUsername: string | undefined,
      callId: string,
      mode: CallMode,
      iceRestart = false
    ) => {
      const cur = activeCallRef.current;
      if (!cur || cur.callId !== callId || !localStreamRef.current) return;

      const pc = createOrGetRtcPc(callId, peerId, peerUsername, mode);
      try {
        const offer = await pc.createOffer(iceRestart ? { iceRestart: true } : undefined);
        const tunedSdp = optimizeOpusSdp(offer.sdp || '');
        const localDesc: RTCSessionDescriptionInit = { type: offer.type, sdp: tunedSdp };
        await pc.setLocalDescription(localDesc);

        const serialized = JSON.stringify(pc.localDescription?.toJSON?.() ?? localDesc);
        const seq = offerSeqRef.current;
        offerSeqRef.current += 1;

        sendSignalDual(
          peerId,
          peerUsername,
          { type: 'call-rtc-offer', callId, sdp: serialized, seq },
          'rtc-offer',
          mode,
          serialized,
          seq
        );

        if (offerRetryTimerRef.current !== null) {
          window.clearTimeout(offerRetryTimerRef.current);
        }
        offerRetryTimerRef.current = window.setTimeout(() => {
          offerRetryTimerRef.current = null;
          const latest = activeCallRef.current;
          if (
            latest &&
            latest.callId === callId &&
            latest.phase === 'connecting' &&
            !remoteStreamRef.current &&
            offerSeqRef.current < 3
          ) {
            void sendWebRtcOffer(peerId, peerUsername, callId, mode, true);
          }
        }, 4500);
      } catch {
        // Fallback or transient SDP error handled by reconnect/retry
      }
    },
    [createOrGetRtcPc, sendSignalDual]
  );

  const processIncomingOffer = useCallback(
    async (params: {
      callId: string;
      peerId: string;
      peerUsername?: string;
      mode: CallMode;
      sdp: RTCSessionDescriptionInit;
      seq: number;
    }) => {
      const cur = activeCallRef.current;
      if (!cur || cur.callId !== params.callId) return;

      if (!localStreamRef.current) {
        pendingRemoteOfferRef.current = params;
        return;
      }

      const pc = createOrGetRtcPc(params.callId, params.peerId, params.peerUsername, params.mode);
      try {
        await pc.setRemoteDescription(new RTCSessionDescription(params.sdp));
        await flushPendingRemoteCandidates(pc);

        const answer = await pc.createAnswer();
        const tunedSdp = optimizeOpusSdp(answer.sdp || '');
        const localDesc: RTCSessionDescriptionInit = { type: answer.type, sdp: tunedSdp };
        await pc.setLocalDescription(localDesc);

        const serialized = JSON.stringify(pc.localDescription?.toJSON?.() ?? localDesc);
        const seq = answerSeqRef.current;
        answerSeqRef.current += 1;

        sendSignalDual(
          params.peerId,
          params.peerUsername,
          { type: 'call-rtc-answer', callId: params.callId, sdp: serialized, seq },
          'rtc-answer',
          params.mode,
          serialized,
          seq
        );
      } catch {
        // Ignore transient SDP race if superseded
      }
    },
    [createOrGetRtcPc, flushPendingRemoteCandidates, sendSignalDual]
  );

  const processIncomingAnswer = useCallback(
    async (callId: string, sdp: RTCSessionDescriptionInit) => {
      const cur = activeCallRef.current;
      const pc = rtcPcRef.current;
      if (!cur || cur.callId !== callId || !pc) return;
      try {
        if (pc.signalingState === 'have-local-offer') {
          await pc.setRemoteDescription(new RTCSessionDescription(sdp));
          await flushPendingRemoteCandidates(pc);
        }
      } catch {
        // Ignore duplicate answer state errors
      }
    },
    [flushPendingRemoteCandidates]
  );

  const processIncomingIce = useCallback(
    async (callId: string, candidate: RTCIceCandidateInit) => {
      const cur = activeCallRef.current;
      if (!cur || cur.callId !== callId) return;
      const pc = rtcPcRef.current;
      if (pc && pc.remoteDescription) {
        try {
          await pc.addIceCandidate(new RTCIceCandidate(candidate));
        } catch {
          // Ignore stale candidate error
        }
      } else {
        pendingRemoteCandidatesRef.current.push(candidate);
      }
    },
    []
  );

  const attachMediaConnection = useCallback(
    (mediaConn: MediaConnection, callId: string) => {
      if (mediaConnRef.current && mediaConnRef.current !== mediaConn) {
        try {
          mediaConnRef.current.removeAllListeners();
          mediaConnRef.current.close();
        } catch {
          // Ignore
        }
      }
      mediaConnRef.current = mediaConn;

      mediaConn.on('stream', (stream) => {
        if (activeCallRef.current?.callId !== callId) return;
        remoteStreamRef.current = stream;
        setRemoteStream(stream);
        stream.onaddtrack = () => {
          if (activeCallRef.current?.callId !== callId) return;
          setRemoteStream(new MediaStream(stream.getTracks()));
        };
        markCallConnected(callId);
      });

      mediaConn.on('close', () => {
        const cur = activeCallRef.current;
        if (!cur || cur.callId !== callId || endedCallIdsRef.current.has(callId)) return;
        if (rtcPcRef.current) return;
        if (mediaCloseGraceTimerRef.current !== null) {
          window.clearTimeout(mediaCloseGraceTimerRef.current);
        }
        setActiveCall((prev) =>
          prev && prev.callId === callId
            ? { ...prev, phase: 'reconnecting', statusText: 'Reconnecting…' }
            : prev
        );
        mediaCloseGraceTimerRef.current = window.setTimeout(() => {
          const latest = activeCallRef.current;
          if (!latest || latest.callId !== callId) return;
          finalizeCallEnd(callId, 'ended', true);
        }, 4000);
      });

      mediaConn.on('error', () => {
        const cur = activeCallRef.current;
        if (!cur || cur.callId !== callId || rtcPcRef.current) return;
        setActiveCall((prev) =>
          prev && prev.callId === callId
            ? { ...prev, phase: 'reconnecting', statusText: 'Stabilizing HD audio…' }
            : prev
        );
      });
    },
    [finalizeCallEnd, markCallConnected]
  );

  const startCall = useCallback(
    async (peerId: string, mode: CallMode) => {
      if (isGuestLocked || !peerId || isSelfChat(peerId) || peerId === ownPeerIdRef.current) {
        return;
      }
      if (activeCallRef.current) {
        setCallMinimized(false);
        return;
      }

      const stream = await captureLocalMedia(mode);
      if (!stream) return;

      const callId = createCallId();
      const { peerName, peerUsername } = resolvePeerMeta(peerId);
      const startedAt = Date.now();

      localStreamRef.current = stream;
      setLocalStream(stream);
      setMuted(false);
      setCallMinimized(false);
      setCallError(null);

      setActiveCall({
        callId,
        peerId,
        peerName,
        peerUsername,
        mode,
        direction: 'outgoing',
        phase: 'outgoing',
        startedAt,
        statusText: 'Calling…',
      });

      callTonePlayer.start('outgoing');
      connectToPeer(peerId, peerName, peerUsername);

      const senderName = displayNameRef.current.trim() || 'P2PChat User';
      const senderUser = currentUserRef.current?.username;

      const sendInviteBundle = () => {
        sendSignalDual(
          peerId,
          peerUsername,
          {
            type: 'call-invite',
            callId,
            mode,
            ts: startedAt,
            name: senderName,
            username: senderUser,
          },
          'invite',
          mode
        );
      };

      sendInviteBundle();

      // Send a single incoming call Web Push notification (no repeated ping spam)
      if (peerUsername && senderUser) {
        void sendRemoteWebPush({
          toUsername: peerUsername,
          fromUsername: senderUser,
          title: senderName,
          body: mode === 'video' ? 'Incoming HD video call' : 'Incoming HD audio call',
          peerId: ownPeerIdRef.current,
          kind: 'call',
          callId,
          callMode: mode,
        });
      }

      // Retry live PeerJS invite once shortly after connection opens if still waiting
      outgoingRetryTimerRef.current = window.setTimeout(() => {
        const cur = activeCallRef.current;
        if (cur && cur.callId === callId && cur.phase === 'outgoing') {
          sendCallPacket(peerId, {
            type: 'call-invite',
            callId,
            mode,
            ts: startedAt,
            name: senderName,
            username: senderUser,
          });
        }
      }, 1800);

      // Ring for up to 45 seconds before timing out as unanswered
      outgoingTimeoutRef.current = window.setTimeout(() => {
        const cur = activeCallRef.current;
        if (cur && cur.callId === callId && cur.phase === 'outgoing') {
          finalizeCallEnd(callId, 'missed', true);
        }
      }, 45_000);
    },
    [
      captureLocalMedia,
      connectToPeer,
      finalizeCallEnd,
      isGuestLocked,
      resolvePeerMeta,
      sendCallPacket,
      sendSignalDual,
    ]
  );

  const answerCall = useCallback(async () => {
    const cur = activeCallRef.current;
    if (!cur || cur.phase !== 'incoming') return;

    const callId = cur.callId;
    callTonePlayer.stop();
    void closeCallSystemNotification(callId);

    setActiveCall((prev) =>
      prev && prev.callId === callId
        ? { ...prev, phase: 'connecting', statusText: 'Connecting HD…' }
        : prev
    );

    const stream = await captureLocalMedia(cur.mode);
    if (!stream) {
      finalizeCallEnd(callId, 'declined', true, 'declined');
      return;
    }

    if (activeCallRef.current?.callId !== callId) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }

    localStreamRef.current = stream;
    setLocalStream(stream);
    setMuted(false);
    setCallMinimized(false);

    // Notify caller we answered via both PeerJS and GunDB
    connectToPeer(cur.peerId, cur.peerName, cur.peerUsername);
    sendSignalDual(
      cur.peerId,
      cur.peerUsername,
      { type: 'call-accept', callId, mode: cur.mode },
      'accept',
      cur.mode
    );

    // If a remote WebRTC offer arrived while capturing mic/cam, process it immediately
    const bufferedOffer = pendingRemoteOfferRef.current;
    if (bufferedOffer && bufferedOffer.callId === callId) {
      pendingRemoteOfferRef.current = null;
      void processIncomingOffer(bufferedOffer);
    }

    // Legacy PeerJS MediaConnection compatibility
    const buffered = bufferedMediaCallRef.current;
    if (buffered) {
      bufferedMediaCallRef.current = null;
      buffered.answer(stream, { sdpTransform: optimizeOpusSdp });
      attachMediaConnection(buffered, callId);
    }
  }, [
    attachMediaConnection,
    captureLocalMedia,
    connectToPeer,
    finalizeCallEnd,
    processIncomingOffer,
    sendSignalDual,
  ]);

  const declineCall = useCallback(() => {
    const cur = activeCallRef.current;
    if (!cur) return;
    finalizeCallEnd(cur.callId, 'declined', true, 'declined');
  }, [finalizeCallEnd]);

  const endCall = useCallback(() => {
    const cur = activeCallRef.current;
    if (!cur) return;
    finalizeCallEnd(cur.callId, cur.connectedAt ? 'answered' : 'ended', true);
  }, [finalizeCallEnd]);

  const toggleMuted = useCallback(() => {
    const nextMuted = !mutedRef.current;
    setMuted(nextMuted);
    if (localStreamRef.current) {
      localStreamRef.current.getAudioTracks().forEach((track) => {
        track.enabled = !nextMuted;
      });
    }
    const cur = activeCallRef.current;
    if (cur) {
      sendCallPacket(cur.peerId, {
        type: 'call-media-state',
        callId: cur.callId,
        muted: nextMuted,
        videoOff: videoOffRef.current,
      });
    }
  }, [sendCallPacket]);

  const toggleVideo = useCallback(async () => {
    const cur = activeCallRef.current;
    if (!cur) return;
    const stream = localStreamRef.current;
    if (!stream) return;

    const existingTracks = stream.getVideoTracks();
    if (existingTracks.length > 0) {
      const nextOff = !videoOffRef.current;
      existingTracks.forEach((t) => {
        t.enabled = !nextOff;
      });
      setVideoOff(nextOff);
      sendCallPacket(cur.peerId, {
        type: 'call-media-state',
        callId: cur.callId,
        muted: mutedRef.current,
        videoOff: nextOff,
      });
      return;
    }

    // Audio call -> upgrade camera track seamlessly
    try {
      const camStream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: facingModeRef.current,
          width: { ideal: 1280, max: 1920 },
          height: { ideal: 720, max: 1080 },
        },
        audio: false,
      });
      const newTrack = camStream.getVideoTracks()[0];
      if (!newTrack) return;
      stream.addTrack(newTrack);
      setLocalStream(new MediaStream(stream.getTracks()));
      setVideoOff(false);
      setActiveCall((prev) => (prev && prev.callId === cur.callId ? { ...prev, mode: 'video' } : prev));
      const pc =
        rtcPcRef.current ??
        (mediaConnRef.current as unknown as { peerConnection?: RTCPeerConnection } | null)
          ?.peerConnection;
      if (pc) {
        const videoSender = pc.getSenders().find((s) => s.track?.kind === 'video');
        if (videoSender) {
          await videoSender.replaceTrack(newTrack);
        } else {
          pc.addTrack(newTrack, stream);
          if (rtcPcRef.current === pc) {
            void sendWebRtcOffer(cur.peerId, cur.peerUsername, cur.callId, 'video');
          }
        }
      }
      sendCallPacket(cur.peerId, {
        type: 'call-media-state',
        callId: cur.callId,
        muted: mutedRef.current,
        videoOff: false,
      });
    } catch {
      showTempError('Could not turn on camera.');
    }
  }, [sendCallPacket, sendWebRtcOffer, showTempError]);

  const switchCamera = useCallback(async () => {
    const cur = activeCallRef.current;
    const stream = localStreamRef.current;
    if (!cur || !stream) return;

    const nextMode = facingModeRef.current === 'user' ? 'environment' : 'user';
    try {
      const camStream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: nextMode },
          width: { ideal: 1280, max: 1920 },
          height: { ideal: 720, max: 1080 },
        },
        audio: false,
      });
      const newTrack = camStream.getVideoTracks()[0];
      if (!newTrack) return;

      const oldTracks = stream.getVideoTracks();
      oldTracks.forEach((t) => {
        stream.removeTrack(t);
        t.stop();
      });
      stream.addTrack(newTrack);
      newTrack.enabled = !videoOffRef.current;

      const pc =
        rtcPcRef.current ??
        (mediaConnRef.current as unknown as { peerConnection?: RTCPeerConnection } | null)
          ?.peerConnection;
      if (pc) {
        const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
        if (sender) {
          await sender.replaceTrack(newTrack);
        }
      }

      setFacingMode(nextMode);
      setLocalStream(new MediaStream(stream.getTracks()));
    } catch {
      showTempError('Could not switch camera.');
    }
  }, [showTempError]);

  const toggleSpeaker = useCallback(() => {
    setSpeakerOn((v) => !v);
  }, []);

  const handleIncomingInvite = useCallback(
    (params: {
      callId: string;
      peerId: string;
      mode: CallMode;
      ts: number;
      name?: string;
      username?: string;
    }) => {
      if (isGuestLocked || !params.callId || endedCallIdsRef.current.has(params.callId)) return;
      if (Date.now() - params.ts > 65_000) return;

      const cur = activeCallRef.current;
      if (cur) {
        if (cur.callId === params.callId) return;
        const { peerUsername } = resolvePeerMeta(params.peerId, params.name, params.username);
        sendSignalDual(
          params.peerId,
          peerUsername,
          { type: 'call-decline', callId: params.callId, reason: 'busy' },
          'decline',
          params.mode
        );
        return;
      }

      const { peerName, peerUsername } = resolvePeerMeta(
        params.peerId,
        params.name,
        params.username
      );

      setCallMinimized(false);
      setActiveCall({
        callId: params.callId,
        peerId: params.peerId,
        peerName,
        peerUsername,
        mode: params.mode,
        direction: 'incoming',
        phase: 'incoming',
        startedAt: params.ts,
        statusText: params.mode === 'video' ? 'Incoming HD Video Call' : 'Incoming HD Audio Call',
      });

      callTonePlayer.start('incoming');
      connectToPeer(params.peerId, peerName, peerUsername);
      sendSignalDual(
        params.peerId,
        peerUsername,
        { type: 'call-ringing', callId: params.callId },
        'ringing',
        params.mode
      );

      if (typeof document !== 'undefined' && document.hidden) {
        void showIncomingCallSystemNotification({
          callId: params.callId,
          peerId: params.peerId,
          callerName: peerName,
          mode: params.mode,
        });
      }

      if (pendingAutoAnswerIdRef.current === params.callId) {
        pendingAutoAnswerIdRef.current = null;
        window.setTimeout(() => {
          void answerCall();
        }, 60);
      }
    },
    [answerCall, connectToPeer, isGuestLocked, resolvePeerMeta, sendSignalDual]
  );

  // Register PeerJS CallPacket & Incoming MediaConnection handlers
  useEffect(() => {
    setCallHandlers({
      onCallPacket: (peerId, packet) => {
        switch (packet.type) {
          case 'call-invite': {
            handleIncomingInvite({
              callId: packet.callId,
              peerId,
              mode: packet.mode,
              ts: packet.ts,
              name: packet.name,
              username: packet.username,
            });
            break;
          }
          case 'call-ringing': {
            setActiveCall((prev) =>
              prev && prev.callId === packet.callId && prev.phase === 'outgoing'
                ? { ...prev, statusText: 'Ringing…' }
                : prev
            );
            break;
          }
          case 'call-accept': {
            const cur = activeCallRef.current;
            if (
              !cur ||
              cur.callId !== packet.callId ||
              cur.phase === 'connected' ||
              rtcPcRef.current
            ) {
              return;
            }
            clearTimers();
            callTonePlayer.stop();
            setActiveCall((prev) =>
              prev && prev.callId === packet.callId
                ? { ...prev, phase: 'connecting', statusText: 'Connecting HD…' }
                : prev
            );
            void sendWebRtcOffer(cur.peerId, cur.peerUsername, cur.callId, cur.mode);
            break;
          }
          case 'call-decline': {
            const cur = activeCallRef.current;
            if (!cur || cur.callId !== packet.callId) return;
            showTempError(
              packet.reason === 'busy'
                ? `${cur.peerName} is on another call.`
                : `${cur.peerName} declined the call.`
            );
            finalizeCallEnd(packet.callId, 'declined', false);
            break;
          }
          case 'call-hangup': {
            endedCallIdsRef.current.add(packet.callId);
            void closeCallSystemNotification(packet.callId);
            const cur = activeCallRef.current;
            if (cur && cur.callId === packet.callId) {
              const wasUnansweredIncoming = cur.phase === 'incoming';
              finalizeCallEnd(
                packet.callId,
                wasUnansweredIncoming ? 'missed' : 'ended',
                false
              );
              if (wasUnansweredIncoming && typeof document !== 'undefined' && document.hidden) {
                void showMissedCallSystemNotification({
                  callId: packet.callId,
                  peerId: cur.peerId,
                  callerName: cur.peerName,
                  mode: cur.mode,
                });
              }
            }
            break;
          }
          case 'call-media-state': {
            setActiveCall((prev) =>
              prev && prev.callId === packet.callId
                ? {
                    ...prev,
                    mode: !packet.videoOff && prev.mode === 'audio' ? 'video' : prev.mode,
                    remoteMuted: packet.muted,
                    remoteVideoOff: packet.videoOff,
                  }
                : prev
            );
            break;
          }
          case 'call-rtc-offer': {
            const sigKey = `${packet.callId}:offer:${packet.seq}`;
            if (processedSignalsRef.current.has(sigKey)) return;
            processedSignalsRef.current.add(sigKey);
            const cur = activeCallRef.current;
            if (!cur || cur.callId !== packet.callId) return;
            try {
              const parsed = JSON.parse(packet.sdp) as RTCSessionDescriptionInit;
              void processIncomingOffer({
                callId: packet.callId,
                peerId: cur.peerId,
                peerUsername: cur.peerUsername,
                mode: cur.mode,
                sdp: parsed,
                seq: packet.seq,
              });
            } catch {
              // Ignore malformed SDP
            }
            break;
          }
          case 'call-rtc-answer': {
            const sigKey = `${packet.callId}:answer:${packet.seq}`;
            if (processedSignalsRef.current.has(sigKey)) return;
            processedSignalsRef.current.add(sigKey);
            try {
              const parsed = JSON.parse(packet.sdp) as RTCSessionDescriptionInit;
              void processIncomingAnswer(packet.callId, parsed);
            } catch {
              // Ignore malformed SDP
            }
            break;
          }
          case 'call-rtc-ice': {
            const sigKey = `${packet.callId}:ice:${packet.seq}`;
            if (processedSignalsRef.current.has(sigKey)) return;
            processedSignalsRef.current.add(sigKey);
            try {
              const parsed = JSON.parse(packet.candidate) as RTCIceCandidateInit;
              void processIncomingIce(packet.callId, parsed);
            } catch {
              // Ignore malformed ICE candidate
            }
            break;
          }
        }
      },
      onIncomingMediaCall: (mediaCall) => {
        const meta = (mediaCall.metadata ?? {}) as { callId?: string; mode?: CallMode };
        const cur = activeCallRef.current;
        const callId = meta.callId || cur?.callId || createCallId();

        if (endedCallIdsRef.current.has(callId) || rtcPcRef.current) {
          mediaCall.close();
          return;
        }

        if (cur && (cur.callId === callId || cur.peerId === mediaCall.peer) && localStreamRef.current) {
          mediaCall.answer(localStreamRef.current, { sdpTransform: optimizeOpusSdp });
          attachMediaConnection(mediaCall, cur.callId);
          return;
        }

        bufferedMediaCallRef.current = mediaCall;
        if (!cur) {
          handleIncomingInvite({
            callId,
            peerId: mediaCall.peer,
            mode: meta.mode === 'video' ? 'video' : 'audio',
            ts: Date.now(),
          });
        }
      },
    });
    return () => setCallHandlers(null);
  }, [
    attachMediaConnection,
    clearTimers,
    finalizeCallEnd,
    handleIncomingInvite,
    processIncomingAnswer,
    processIncomingIce,
    processIncomingOffer,
    sendWebRtcOffer,
    setCallHandlers,
    showTempError,
  ]);

  // Subscribe to GunDB real-time call signaling so closed-app / cross-device rings & media signaling never miss
  useEffect(() => {
    const uname = currentUser?.username;
    if (!uname || isGuestLocked) return;

    return subscribeCallSignalsFromGun(uname, (sig) => {
      switch (sig.type) {
        case 'invite':
          handleIncomingInvite({
            callId: sig.callId,
            peerId: sig.fromPeerId,
            mode: sig.mode,
            ts: sig.ts,
            name: sig.fromDisplayName,
            username: sig.fromUsername,
          });
          break;
        case 'ringing':
          setActiveCall((prev) =>
            prev && prev.callId === sig.callId && prev.phase === 'outgoing'
              ? { ...prev, statusText: 'Ringing…' }
              : prev
          );
          break;
        case 'accept': {
          const cur = activeCallRef.current;
          if (!cur || cur.callId !== sig.callId || cur.phase === 'connected' || rtcPcRef.current) {
            return;
          }
          clearTimers();
          callTonePlayer.stop();
          setActiveCall((prev) =>
            prev && prev.callId === sig.callId
              ? { ...prev, phase: 'connecting', statusText: 'Connecting HD…' }
              : prev
          );
          void sendWebRtcOffer(cur.peerId, cur.peerUsername, cur.callId, cur.mode);
          break;
        }
        case 'rtc-offer': {
          const seq = sig.seq ?? 0;
          const sigKey = `${sig.callId}:offer:${seq}`;
          if (processedSignalsRef.current.has(sigKey) || !sig.payload) return;
          processedSignalsRef.current.add(sigKey);
          const cur = activeCallRef.current;
          if (!cur || cur.callId !== sig.callId) return;
          try {
            const parsed = JSON.parse(sig.payload) as RTCSessionDescriptionInit;
            void processIncomingOffer({
              callId: sig.callId,
              peerId: cur.peerId,
              peerUsername: cur.peerUsername,
              mode: cur.mode,
              sdp: parsed,
              seq,
            });
          } catch {
            // Ignore malformed SDP
          }
          break;
        }
        case 'rtc-answer': {
          const seq = sig.seq ?? 0;
          const sigKey = `${sig.callId}:answer:${seq}`;
          if (processedSignalsRef.current.has(sigKey) || !sig.payload) return;
          processedSignalsRef.current.add(sigKey);
          try {
            const parsed = JSON.parse(sig.payload) as RTCSessionDescriptionInit;
            void processIncomingAnswer(sig.callId, parsed);
          } catch {
            // Ignore malformed SDP
          }
          break;
        }
        case 'rtc-ice': {
          const seq = sig.seq ?? 0;
          const sigKey = `${sig.callId}:ice:${seq}`;
          if (processedSignalsRef.current.has(sigKey) || !sig.payload) return;
          processedSignalsRef.current.add(sigKey);
          try {
            const parsed = JSON.parse(sig.payload) as RTCIceCandidateInit;
            void processIncomingIce(sig.callId, parsed);
          } catch {
            // Ignore malformed ICE
          }
          break;
        }
        case 'decline': {
          const cur = activeCallRef.current;
          if (!cur || cur.callId !== sig.callId) return;
          showTempError(`${cur.peerName} declined the call.`);
          finalizeCallEnd(sig.callId, 'declined', false);
          break;
        }
        case 'hangup': {
          endedCallIdsRef.current.add(sig.callId);
          void closeCallSystemNotification(sig.callId);
          const cur = activeCallRef.current;
          if (cur && cur.callId === sig.callId) {
            const wasUnansweredIncoming = cur.phase === 'incoming';
            finalizeCallEnd(
              sig.callId,
              wasUnansweredIncoming ? 'missed' : 'ended',
              false
            );
            if (wasUnansweredIncoming && typeof document !== 'undefined' && document.hidden) {
              void showMissedCallSystemNotification({
                callId: sig.callId,
                peerId: cur.peerId,
                callerName: cur.peerName,
                mode: cur.mode,
              });
            }
          }
          break;
        }
      }
    });
  }, [
    clearTimers,
    currentUser?.username,
    finalizeCallEnd,
    handleIncomingInvite,
    isGuestLocked,
    processIncomingAnswer,
    processIncomingIce,
    processIncomingOffer,
    sendWebRtcOffer,
    showTempError,
  ]);

  // Handle waking up from an incoming call push notification (URL query or SW postMessage)
  useEffect(() => {
    if (typeof window === 'undefined' || isGuestLocked) return;

    const handleAction = (params: {
      action: string;
      peerId: string;
      callId: string;
      mode: CallMode;
      name: string;
    }) => {
      if (!params.callId || !params.peerId) return;
      if (params.action === 'decline') {
        const { peerUsername } = resolvePeerMeta(params.peerId, params.name);
        sendSignalDual(
          params.peerId,
          peerUsername,
          { type: 'call-decline', callId: params.callId, reason: 'declined' },
          'decline',
          params.mode
        );
        endedCallIdsRef.current.add(params.callId);
        if (activeCallRef.current?.callId === params.callId) {
          finalizeCallEnd(params.callId, 'declined', false);
        }
        return;
      }

      if (params.action === 'answer') {
        pendingAutoAnswerIdRef.current = params.callId;
      }

      handleIncomingInvite({
        callId: params.callId,
        peerId: params.peerId,
        mode: params.mode,
        ts: Date.now(),
        name: params.name,
      });

      if (params.action === 'answer') {
        window.setTimeout(() => {
          void answerCall();
        }, 120);
      }
    };

    const sp = new URLSearchParams(window.location.search);
    const callPeer = sp.get('callPeer');
    const callId = sp.get('callId');
    if (callPeer && callId) {
      const callMode: CallMode = sp.get('callMode') === 'video' ? 'video' : 'audio';
      const callName = sp.get('callName') || '';
      const callAction = sp.get('callAction') || 'open';
      window.history.replaceState({}, '', window.location.origin + '/');
      handleAction({
        action: callAction,
        peerId: callPeer,
        callId,
        mode: callMode,
        name: callName,
      });
    }

    const onSwMsg = (event: MessageEvent) => {
      if (event.data?.type === 'CALL_NOTIFICATION_ACTION') {
        handleAction({
          action: typeof event.data.action === 'string' ? event.data.action : 'open',
          peerId: typeof event.data.peerId === 'string' ? event.data.peerId : '',
          callId: typeof event.data.callId === 'string' ? event.data.callId : '',
          mode: event.data.callMode === 'video' ? 'video' : 'audio',
          name: typeof event.data.callerName === 'string' ? event.data.callerName : '',
        });
      }
    };

    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', onSwMsg);
      return () => navigator.serviceWorker.removeEventListener('message', onSwMsg);
    }
    return undefined;
  }, [
    answerCall,
    finalizeCallEnd,
    handleIncomingInvite,
    isGuestLocked,
    resolvePeerMeta,
    sendSignalDual,
  ]);

  // Ensure tones stop on unmount
  useEffect(() => {
    return () => {
      callTonePlayer.stop();
      clearTimers();
      releaseWakeLock();
    };
  }, [clearTimers, releaseWakeLock]);

  return {
    activeCall,
    callMinimized,
    setCallMinimized,
    localStream,
    remoteStream,
    muted,
    videoOff,
    speakerOn,
    facingMode,
    callError,
    callHistory,
    startCall,
    answerCall,
    declineCall,
    endCall,
    toggleMuted,
    toggleVideo,
    switchCamera,
    toggleSpeaker,
    clearCallHistory,
  };
}
