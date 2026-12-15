import {
  ChevronDown,
  Maximize2,
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  RefreshCw,
  ShieldCheck,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { ActiveCallSession } from '../types';
import { formatCallDuration } from '../utils/callAudio';
import { getAvatarGradient, getInitials } from '../utils/chatStorage';

interface CallOverlayProps {
  call: ActiveCallSession;
  minimized: boolean;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  muted: boolean;
  videoOff: boolean;
  speakerOn: boolean;
  onSetMinimized: (minimized: boolean) => void;
  onAnswer: () => void;
  onDecline: () => void;
  onEnd: () => void;
  onToggleMuted: () => void;
  onToggleVideo: () => void;
  onSwitchCamera: () => void;
  onToggleSpeaker: () => void;
}

export function CallOverlay({
  call,
  minimized,
  localStream,
  remoteStream,
  muted,
  videoOff,
  speakerOn,
  onSetMinimized,
  onAnswer,
  onDecline,
  onEnd,
  onToggleMuted,
  onToggleVideo,
  onSwitchCamera,
  onToggleSpeaker,
}: CallOverlayProps) {
  const [elapsedSec, setElapsedSec] = useState(0);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);

  const tryPlayMedia = () => {
    const audioEl = remoteAudioRef.current;
    if (audioEl && audioEl.srcObject) {
      audioEl.muted = false;
      audioEl.volume = speakerOn ? 1 : 0.35;
      void audioEl
        .play()
        .then(() => setAudioBlocked(false))
        .catch(() => setAudioBlocked(true));
    }
    const vidEl = remoteVideoRef.current;
    if (vidEl && vidEl.srcObject) {
      void vidEl.play().catch(() => {});
    }
  };

  useEffect(() => {
    if (!call.connectedAt) {
      setElapsedSec(0);
      return;
    }
    const update = () => {
      setElapsedSec(Math.max(0, Math.floor((Date.now() - (call.connectedAt ?? Date.now())) / 1000)));
    };
    update();
    const id = window.setInterval(update, 500);
    return () => window.clearInterval(id);
  }, [call.connectedAt]);

  // Persistent audio element ensures crystal-clear HD voice even while minimized or toggling video
  useEffect(() => {
    const audioEl = remoteAudioRef.current;
    if (!audioEl) return;
    if (remoteStream) {
      if (audioEl.srcObject !== remoteStream) {
        audioEl.srcObject = remoteStream;
      }
      audioEl.muted = false;
      audioEl.volume = speakerOn ? 1 : 0.35;
      void audioEl
        .play()
        .then(() => setAudioBlocked(false))
        .catch(() => setAudioBlocked(true));
    } else {
      audioEl.srcObject = null;
      setAudioBlocked(false);
    }
  }, [remoteStream, speakerOn, call.phase, minimized]);

  const hasRemoteVideo = Boolean(
    remoteStream &&
      remoteStream.getVideoTracks().some((t) => t.readyState === 'live' && t.enabled) &&
      !call.remoteVideoOff
  );
  const hasLocalVideo = Boolean(
    localStream &&
      localStream.getVideoTracks().some((t) => t.readyState === 'live' && t.enabled) &&
      !videoOff
  );

  useEffect(() => {
    const vidEl = remoteVideoRef.current;
    if (!vidEl) return;
    if (remoteStream && !minimized) {
      if (vidEl.srcObject !== remoteStream) {
        vidEl.srcObject = remoteStream;
      }
      void vidEl.play().catch(() => {});
    } else {
      vidEl.srcObject = null;
    }
  }, [minimized, remoteStream, hasRemoteVideo]);

  useEffect(() => {
    const vidEl = localVideoRef.current;
    if (!vidEl) return;
    if (localStream && !minimized && hasLocalVideo) {
      if (vidEl.srcObject !== localStream) {
        vidEl.srcObject = localStream;
      }
      void vidEl.play().catch(() => {});
    } else {
      vidEl.srcObject = null;
    }
  }, [hasLocalVideo, localStream, minimized]);

  const phaseLabel =
    call.phase === 'connected'
      ? formatCallDuration(elapsedSec)
      : call.statusText ||
        (call.phase === 'incoming'
          ? call.mode === 'video'
            ? 'Incoming HD Video Call'
            : 'Incoming HD Audio Call'
          : call.phase === 'outgoing'
            ? 'Calling…'
            : call.phase === 'reconnecting'
              ? 'Reconnecting…'
              : 'Connecting HD…');

  return (
    <>
      {/* Hidden persistent remote audio sink keeps HD audio uninterrupted across view transitions */}
      <audio
        ref={remoteAudioRef}
        autoPlay
        playsInline
        className="pointer-events-none fixed h-0 w-0 opacity-0"
      />

      {minimized ? (
        <div
          role="region"
          aria-label="Active call bar"
          onPointerDown={tryPlayMedia}
          className="fixed left-1/2 top-[calc(0.65rem+env(safe-area-inset-top))] z-[80] flex w-[min(92vw,340px)] -translate-x-1/2 items-center justify-between gap-2 rounded-full border border-emerald-500/40 bg-zinc-950/92 px-3 py-1.5 text-white shadow-2xl shadow-black/50 backdrop-blur-xl"
        >
          <button
            type="button"
            onClick={() => onSetMinimized(false)}
            className="flex min-w-0 flex-1 items-center gap-2 text-left"
          >
            <span
              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-gradient-to-br text-[11px] font-bold text-white ${getAvatarGradient(
                call.peerId
              )}`}
            >
              {getInitials(call.peerName)}
            </span>
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold leading-tight">{call.peerName}</p>
              <p className="flex items-center gap-1 text-[10px] text-emerald-300">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                <span>{phaseLabel}</span>
              </p>
            </div>
          </button>

          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={onToggleMuted}
              aria-label={muted ? 'Unmute mic' : 'Mute mic'}
              className={`flex h-7 w-7 items-center justify-center rounded-full transition-colors ${
                muted ? 'bg-amber-500 text-zinc-950' : 'bg-white/10 text-white hover:bg-white/20'
              }`}
            >
              {muted ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
            </button>

            <button
              type="button"
              onClick={() => onSetMinimized(false)}
              aria-label="Expand call screen"
              className="flex h-7 w-7 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={onEnd}
              aria-label="End call"
              className="flex h-7 w-7 items-center justify-center rounded-full bg-rose-500 text-white hover:bg-rose-600"
            >
              <PhoneOff className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      ) : (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`${call.mode === 'video' ? 'Video' : 'Audio'} call with ${call.peerName}`}
          onPointerDown={tryPlayMedia}
          className="fixed inset-0 z-[80] flex flex-col justify-between overflow-hidden bg-zinc-950 text-white"
        >
          {/* Ambient background or Fullscreen Remote Video */}
          {call.mode === 'video' && hasRemoteVideo ? (
            <video
              ref={remoteVideoRef}
              autoPlay
              playsInline
              muted
              className="absolute inset-0 h-full w-full object-cover"
            />
          ) : (
            <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_28%,rgba(139,92,246,0.28),transparent_58%),radial-gradient(circle_at_80%_78%,rgba(16,185,129,0.18),transparent_50%)]" />
          )}

          {/* Top Bar */}
          <div className="pt-safe relative z-20 flex items-center justify-between gap-2 bg-gradient-to-b from-black/70 via-black/35 to-transparent px-4 py-3.5">
            {call.phase !== 'incoming' ? (
              <button
                type="button"
                onClick={() => onSetMinimized(true)}
                aria-label="Minimize call"
                className="flex h-10 w-10 items-center justify-center rounded-full bg-white/12 text-white backdrop-blur-md transition-colors hover:bg-white/20"
              >
                <ChevronDown className="h-5 w-5" />
              </button>
            ) : (
              <div className="w-10" />
            )}

            <div className="flex items-center gap-1.5 rounded-full border border-white/15 bg-black/40 px-3 py-1 text-[11px] font-medium text-emerald-300 backdrop-blur-md">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>P2P HD Encrypted</span>
            </div>

            {call.mode === 'video' && hasLocalVideo ? (
              <button
                type="button"
                onClick={onSwitchCamera}
                aria-label="Switch front or back camera"
                className="flex h-10 w-10 items-center justify-center rounded-full bg-white/12 text-white backdrop-blur-md transition-colors hover:bg-white/20"
              >
                <RefreshCw className="h-4.5 w-4.5" />
              </button>
            ) : (
              <div className="w-10" />
            )}
          </div>

          {audioBlocked && remoteStream && (
            <div className="relative z-20 mx-auto mt-1">
              <button
                type="button"
                onClick={tryPlayMedia}
                className="flex items-center gap-1.5 rounded-full bg-amber-400 px-3.5 py-1.5 text-xs font-semibold text-zinc-950 shadow-lg"
              >
                <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Tap to enable call audio</span>
              </button>
            </div>
          )}

          {/* Center Caller Avatar & Live Status (shown in audio call or before remote video connects) */}
          {(!hasRemoteVideo || call.mode === 'audio') && (
            <div className="relative z-10 flex flex-1 flex-col items-center justify-center px-6 text-center">
              <div className="relative flex items-center justify-center">
                {(call.phase === 'outgoing' || call.phase === 'incoming' || call.phase === 'connected') && (
                  <>
                    <span
                      aria-hidden="true"
                      className={`absolute h-36 w-36 rounded-full border ${
                        call.phase === 'connected'
                          ? 'border-emerald-400/25'
                          : 'animate-ping border-violet-400/30'
                      }`}
                    />
                    <span
                      aria-hidden="true"
                      className="absolute h-44 w-44 rounded-full border border-white/10"
                    />
                  </>
                )}

                <div
                  className={`relative flex h-28 w-28 items-center justify-center rounded-full border-2 border-white/25 bg-gradient-to-br text-3xl font-bold text-white shadow-2xl ${getAvatarGradient(
                    call.peerId
                  )}`}
                >
                  {getInitials(call.peerName)}
                </div>
              </div>

              <h2 className="font-display mt-6 max-w-xs truncate text-2xl font-bold tracking-tight">
                {call.peerName}
              </h2>
              {call.peerUsername && (
                <p className="mt-0.5 text-xs text-white/60">@{call.peerUsername}</p>
              )}

              <p
                className={`mt-2.5 inline-flex items-center gap-1.5 rounded-full px-3.5 py-1 text-xs font-medium ${
                  call.phase === 'connected'
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : call.phase === 'reconnecting'
                      ? 'bg-amber-500/20 text-amber-200'
                      : 'bg-white/10 text-white/85'
                }`}
              >
                {call.phase === 'connected' && (
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                )}
                <span>{phaseLabel}</span>
              </p>

              {call.remoteMuted && call.phase === 'connected' && (
                <p className="mt-2 flex items-center gap-1 text-xs text-amber-300/90">
                  <MicOff className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{call.peerName} is muted</span>
                </p>
              )}
            </div>
          )}

          {/* Local PiP Camera Preview (in video calls when remote video is fullscreen) */}
          {call.mode === 'video' && hasRemoteVideo && (
            <div className="relative z-10 flex-1">
              <div className="mx-auto mt-2 w-fit rounded-full bg-black/45 px-3 py-1 text-xs font-medium text-white backdrop-blur-md">
                {call.peerName} · {phaseLabel}
              </div>
            </div>
          )}

          {hasLocalVideo && call.phase !== 'incoming' && (
            <div className="absolute bottom-28 right-4 z-20 h-36 w-24 overflow-hidden rounded-2xl border border-white/25 bg-black shadow-2xl sm:bottom-32 sm:right-6 sm:h-44 sm:w-32">
              <video
                ref={localVideoRef}
                autoPlay
                playsInline
                muted
                className="h-full w-full -scale-x-100 object-cover"
              />
            </div>
          )}

          {/* Bottom Controls */}
          <div className="pb-safe relative z-20 bg-gradient-to-t from-black/85 via-black/50 to-transparent px-6 pb-8 pt-6">
            {call.phase === 'incoming' ? (
              <div className="mx-auto flex max-w-xs items-center justify-around gap-6">
                <div className="flex flex-col items-center gap-2">
                  <button
                    type="button"
                    onClick={onDecline}
                    aria-label="Decline call"
                    className="flex h-16 w-16 items-center justify-center rounded-full bg-rose-500 text-white shadow-lg shadow-rose-500/35 transition-transform active:scale-95 hover:bg-rose-600"
                  >
                    <PhoneOff className="h-7 w-7" />
                  </button>
                  <span className="text-xs font-medium text-white/80">Decline</span>
                </div>

                <div className="flex flex-col items-center gap-2">
                  <button
                    type="button"
                    onClick={onAnswer}
                    aria-label="Answer call"
                    className="flex h-16 w-16 items-center justify-center rounded-full bg-emerald-500 text-white shadow-lg shadow-emerald-500/40 transition-transform active:scale-95 hover:bg-emerald-600 animate-pulse"
                  >
                    {call.mode === 'video' ? (
                      <Video className="h-7 w-7" />
                    ) : (
                      <Phone className="h-7 w-7" />
                    )}
                  </button>
                  <span className="text-xs font-medium text-emerald-300">Answer</span>
                </div>
              </div>
            ) : (
              <div className="mx-auto flex max-w-sm items-center justify-around gap-3 rounded-3xl border border-white/10 bg-zinc-900/75 px-4 py-3.5 backdrop-blur-xl">
                <button
                  type="button"
                  onClick={onToggleMuted}
                  aria-label={muted ? 'Unmute microphone' : 'Mute microphone'}
                  className={`flex h-12 w-12 items-center justify-center rounded-full transition-colors ${
                    muted ? 'bg-white text-zinc-950' : 'bg-white/12 text-white hover:bg-white/20'
                  }`}
                >
                  {muted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
                </button>

                <button
                  type="button"
                  onClick={onToggleVideo}
                  aria-label={videoOff ? 'Turn camera on' : 'Turn camera off'}
                  className={`flex h-12 w-12 items-center justify-center rounded-full transition-colors ${
                    videoOff ? 'bg-white text-zinc-950' : 'bg-white/12 text-white hover:bg-white/20'
                  }`}
                >
                  {videoOff ? <VideoOff className="h-5 w-5" /> : <Video className="h-5 w-5" />}
                </button>

                <button
                  type="button"
                  onClick={onToggleSpeaker}
                  aria-label={speakerOn ? 'Lower speaker volume' : 'Max speaker volume'}
                  className={`flex h-12 w-12 items-center justify-center rounded-full transition-colors ${
                    speakerOn
                      ? 'bg-white/12 text-white hover:bg-white/20'
                      : 'bg-amber-500 text-zinc-950'
                  }`}
                >
                  {speakerOn ? <Volume2 className="h-5 w-5" /> : <VolumeX className="h-5 w-5" />}
                </button>

                <button
                  type="button"
                  onClick={onEnd}
                  aria-label="End call"
                  className="flex h-12 w-14 items-center justify-center rounded-full bg-rose-500 text-white shadow-lg shadow-rose-500/35 transition-transform active:scale-95 hover:bg-rose-600"
                >
                  <PhoneOff className="h-5 w-5" />
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
