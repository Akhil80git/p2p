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
    return additions.length > 0 ? `${line};${additions.join(';')}` : line;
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
  private ctx: AudioContext | null = null;
  private timer: number | null = null;
  private subTimers: number[] = [];
  private activeKind: 'incoming' | 'outgoing' | null = null;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    if (!this.ctx || this.ctx.state === 'closed') {
      this.ctx = new Ctor();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  unlock() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
  }

  private playTone(
    freqs: number[],
    durationMs: number,
    gainLevel: number,
    waveType: OscillatorType = 'triangle'
  ) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const master = ctx.createGain();
      master.gain.setValueAtTime(0.0001, now);
      master.gain.exponentialRampToValueAtTime(gainLevel, now + 0.025);
      master.gain.setValueAtTime(gainLevel, now + Math.max(0.04, durationMs / 1000 - 0.045));
      master.gain.exponentialRampToValueAtTime(0.0001, now + durationMs / 1000);
      master.connect(ctx.destination);

      for (const f of freqs) {
        const osc = ctx.createOscillator();
        osc.type = waveType;
        osc.frequency.setValueAtTime(f, now);
        osc.connect(master);
        osc.start(now);
        osc.stop(now + durationMs / 1000 + 0.02);
      }
    } catch {
      // Ignore autoplay restrictions before user gesture
    }
  }

  private clearSubTimers() {
    for (const id of this.subTimers) {
      window.clearTimeout(id);
    }
    this.subTimers = [];
  }

  start(kind: 'incoming' | 'outgoing') {
    if (this.activeKind === kind) return;
    this.stop();
    this.activeKind = kind;

    const trigger = () => {
      if (this.activeKind !== kind) return;
      this.clearSubTimers();
      if (kind === 'outgoing') {
        // Gentle universal dual-tone ringback burst
        this.playTone([440, 480], 1100, 0.045, 'sine');
      } else {
        // Crisp melodic phone ringtone cadence that loops until answered or cut
        this.playTone([659.25, 830.61], 220, 0.14, 'triangle');
        this.subTimers.push(
          window.setTimeout(() => {
            if (this.activeKind === 'incoming') {
              this.playTone([783.99, 987.77], 220, 0.15, 'triangle');
            }
          }, 240)
        );
        this.subTimers.push(
          window.setTimeout(() => {
            if (this.activeKind === 'incoming') {
              this.playTone([987.77, 1318.51], 360, 0.16, 'triangle');
            }
          }, 480)
        );
        this.subTimers.push(
          window.setTimeout(() => {
            if (this.activeKind === 'incoming') {
              this.playTone([783.99, 1046.5], 280, 0.13, 'triangle');
            }
          }, 900)
        );
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          try {
            navigator.vibrate([400, 150, 400, 150, 400]);
          } catch {
            // Ignore vibration failure
          }
        }
      }
    };

    trigger();
    this.timer = window.setInterval(trigger, kind === 'outgoing' ? 3200 : 2100);
  }

  stop() {
    this.activeKind = null;
    this.clearSubTimers();
    if (this.timer !== null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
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
