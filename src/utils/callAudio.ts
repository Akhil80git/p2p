import type { CallRecord } from '../types';

const CALL_HISTORY_PREFIX = 'blinkqr_call_history_v1_';
const MAX_CALL_HISTORY = 50;

export function loadCallHistory(username?: string | null): CallRecord[] {
  try {
    const key = `${CALL_HISTORY_PREFIX}${username ? username.trim().toLowerCase() : '__local__'}`;
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is CallRecord =>
        Boolean(item && typeof item === 'object' && typeof (item as CallRecord).id === 'string')
    );
  } catch {
    return [];
  }
}

export function saveCallHistory(records: CallRecord[], username?: string | null): void {
  try {
    const key = `${CALL_HISTORY_PREFIX}${username ? username.trim().toLowerCase() : '__local__'}`;
    window.localStorage.setItem(key, JSON.stringify(records.slice(0, MAX_CALL_HISTORY)));
  } catch {
    // Ignore storage quota errors
  }
}

export function formatCallDuration(seconds: number): string {
  const clean = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(clean / 3600);
  const mins = Math.floor((clean % 3600) / 60);
  const secs = clean % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatCallTimestamp(ts: number): string {
  const diff = Date.now() - ts;
  if (diff < 60_000) return 'Just now';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  const d = new Date(ts);
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) {
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

export const CALL_ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:openrelay.metered.ca:80' },
  {
    urls: 'turn:openrelay.metered.ca:80',
    username: 'openrelayproject',
    credential: 'openrelayproject',
  },
  {
    urls: 'turn:openrelay.metered.ca:443',
    username: 'openrelayproject',
    credential: 'openrelayproject',
  },
  {
    urls: 'turns:openrelay.metered.ca:443',
    username: 'openrelayproject',
    credential: 'openrelayproject',
  },
];

export function optimizeOpusSdp(sdp: string): string {
  if (!sdp) return sdp;
  const lines = sdp.split(/\r\n/);
  let opusPayload: string | null = null;
  for (const line of lines) {
    const m = /^a=rtpmap:(\d+)\s+opus\/48000\/2/i.exec(line);
    if (m) {
      opusPayload = m[1];
      break;
    }
  }
  if (!opusPayload) return sdp;

  const fmtpPrefix = `a=fmtp:${opusPayload} `;
  let foundFmtp = false;
  const updated = lines.map((line) => {
    if (!line.startsWith(fmtpPrefix)) return line;
    foundFmtp = true;
    const params = line.slice(fmtpPrefix.length);
    const additions: string[] = [];
    if (!/useinbandfec=/.test(params)) additions.push('useinbandfec=1');
    if (!/usedtx=/.test(params)) additions.push('usedtx=0');
    if (!/maxaveragebitrate=/.test(params)) additions.push('maxaveragebitrate=64000');
    return additions.length > 0
      ? `${line.replace(/;+$/, '')};${additions.join(';')}`
      : line;
  });

  if (!foundFmtp) {
    const idx = updated.findIndex((l) => l.startsWith(`a=rtpmap:${opusPayload} `));
    if (idx >= 0) {
      updated.splice(
        idx + 1,
        0,
        `a=fmtp:${opusPayload} minptime=10;useinbandfec=1;usedtx=0;maxaveragebitrate=64000`
      );
    }
  }
  return updated.join('\r\n');
}

class CallTonePlayer {
  unlock() {
    // Ringtones are disabled per user preference; keep method for API compatibility.
  }

  start(_kind: 'incoming' | 'outgoing') {
    this.stop();
  }

  stop() {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(0);
      } catch {
        // Ignore
      }
    }
  }
}

export const callTonePlayer = new CallTonePlayer();
