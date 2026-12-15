import {
  Bell,
  BellOff,
  Phone,
  PhoneCall,
  PhoneIncoming,
  PhoneMissed,
  PhoneOutgoing,
  Trash2,
  Video,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import type {
  CallMode,
  CallRecord,
  ChatThread,
  PeerConnectionState,
  UserProfile,
} from '../types';
import { formatCallDuration, formatCallTimestamp } from '../utils/callAudio';
import { getAvatarGradient, getInitials, isSelfChat } from '../utils/chatStorage';
import { peerIdToUsername } from '../utils/userDirectory';

interface CallsViewProps {
  threads: ChatThread[];
  connectionStates: Record<string, PeerConnectionState>;
  directory: Record<string, UserProfile>;
  callHistory: CallRecord[];
  activeCallPeerId: string | null;
  isThreadNotifOn: (thread: ChatThread) => boolean;
  onToggleThreadNotif: (thread: ChatThread) => void;
  onStartCall: (peerId: string, mode: CallMode) => void;
  onClearHistory: () => void;
  onOpenChats: () => void;
}

export function CallsView({
  threads,
  connectionStates,
  directory,
  callHistory,
  activeCallPeerId,
  isThreadNotifOn,
  onToggleThreadNotif,
  onStartCall,
  onClearHistory,
  onOpenChats,
}: CallsViewProps) {
  const [section, setSection] = useState<'contacts' | 'recent'>('contacts');

  // Strictly ONLY users present in Chat threads (excluding personal Self Chat)
  const chatContacts = useMemo(() => {
    return threads
      .filter((t) => !isSelfChat(t.peerId))
      .sort((a, b) => {
        const aUname = (a.peerUsername || peerIdToUsername(a.peerId) || '').toLowerCase();
        const bUname = (b.peerUsername || peerIdToUsername(b.peerId) || '').toLowerCase();
        const aOnline =
          connectionStates[a.peerId] === 'connected' ||
          Boolean(aUname && directory[aUname]?.online);
        const bOnline =
          connectionStates[b.peerId] === 'connected' ||
          Boolean(bUname && directory[bUname]?.online);
        if (aOnline !== bOnline) return aOnline ? -1 : 1;
        return b.updatedAt - a.updatedAt;
      });
  }, [connectionStates, directory, threads]);

  return (
    <section
      aria-label="Calling"
      className="mx-auto flex w-full max-w-2xl flex-1 flex-col px-4 pb-8 pt-4 sm:px-6"
    >
      {/* Header + Tabs */}
      <div className="mb-4 flex items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-lg font-semibold tracking-tight text-[var(--app-text)]">
            HD Calls
          </h1>
          <p className="text-xs text-[var(--app-text-muted)]">
            Audio &amp; video calls for your Chat contacts
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Call sections"
          style={{
            backgroundColor: 'var(--app-surface)',
            borderColor: 'var(--app-border)',
          }}
          className="grid grid-cols-2 gap-0.5 rounded-xl border p-0.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={section === 'contacts'}
            onClick={() => setSection('contacts')}
            className={`h-8 rounded-lg px-3 text-xs font-medium transition-colors ${
              section === 'contacts'
                ? 'bg-violet-600 text-white'
                : 'text-[var(--app-text-muted)] hover:text-[var(--app-text)]'
            }`}
          >
            Contacts ({chatContacts.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={section === 'recent'}
            onClick={() => setSection('recent')}
            className={`h-8 rounded-lg px-3 text-xs font-medium transition-colors ${
              section === 'recent'
                ? 'bg-violet-600 text-white'
                : 'text-[var(--app-text-muted)] hover:text-[var(--app-text)]'
            }`}
          >
            Recent ({callHistory.length})
          </button>
        </div>
      </div>

      {section === 'contacts' ? (
        chatContacts.length === 0 ? (
          <div
            style={{
              backgroundColor: 'var(--app-surface)',
              borderColor: 'var(--app-border)',
            }}
            className="flex flex-1 flex-col items-center justify-center rounded-2xl border px-6 py-12 text-center"
          >
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-500 dark:text-emerald-300">
              <PhoneCall className="h-6 w-6" aria-hidden="true" />
            </div>
            <h2 className="mt-4 text-sm font-semibold text-[var(--app-text)]">
              No chat contacts to call yet
            </h2>
            <p className="mt-1.5 max-w-xs text-xs leading-relaxed text-[var(--app-text-muted)]">
              Only people from your Chats appear here. Start a chat first to call them in HD audio or video.
            </p>
            <button
              type="button"
              onClick={onOpenChats}
              className="mt-5 min-h-[40px] rounded-xl bg-gradient-to-r from-violet-500 to-fuchsia-500 px-4 text-xs font-semibold text-white transition-opacity hover:opacity-95"
            >
              Go to Chats
            </button>
          </div>
        ) : (
          <ul
            style={{
              backgroundColor: 'var(--app-surface)',
              borderColor: 'var(--app-border)',
            }}
            className="overflow-hidden rounded-2xl border"
          >
            {chatContacts.map((thread, idx) => {
              const uname = (
                thread.peerUsername ||
                peerIdToUsername(thread.peerId) ||
                ''
              ).toLowerCase();
              const isOnline =
                connectionStates[thread.peerId] === 'connected' ||
                Boolean(uname && directory[uname]?.online);
              const notifOn = isThreadNotifOn(thread);
              const isInCall = activeCallPeerId === thread.peerId;

              return (
                <li
                  key={thread.peerId}
                  style={{
                    borderTopColor: idx > 0 ? 'var(--app-border)' : undefined,
                  }}
                  className={`flex items-center justify-between gap-2.5 px-3.5 py-3 ${
                    idx > 0 ? 'border-t' : ''
                  }`}
                >
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <div className="relative shrink-0">
                      <div
                        className={`flex h-11 w-11 items-center justify-center rounded-full border border-white/15 bg-gradient-to-br text-sm font-semibold text-white ${getAvatarGradient(
                          thread.peerId
                        )}`}
                      >
                        {getInitials(thread.peerName)}
                      </div>
                      <span
                        aria-hidden="true"
                        className={`absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-[var(--app-surface)] ${
                          isOnline ? 'bg-emerald-400' : 'bg-zinc-400'
                        }`}
                      />
                    </div>

                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-[var(--app-text)]">
                        {thread.peerName}
                      </p>
                      <p className="truncate text-xs text-[var(--app-text-muted)]">
                        {isInCall
                          ? 'In active call'
                          : isOnline
                            ? uname
                              ? `@${uname} · Online`
                              : 'Online · Ready for HD'
                            : uname
                              ? `@${uname} · Alerts ring if enabled`
                              : 'Tap to call'}
                      </p>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onToggleThreadNotif(thread)}
                      aria-label={
                        notifOn
                          ? `Mute call & message alerts for ${thread.peerName}`
                          : `Enable call & message alerts for ${thread.peerName}`
                      }
                      title={
                        notifOn
                          ? 'Ring & message alerts ON'
                          : 'Turn ON call & message alerts'
                      }
                      style={{
                        borderColor: notifOn ? undefined : 'var(--app-border)',
                      }}
                      className={`flex h-9 w-9 items-center justify-center rounded-xl border transition-colors ${
                        notifOn
                          ? 'border-emerald-500/35 bg-emerald-500/12 text-emerald-600 dark:text-emerald-300'
                          : 'bg-[var(--app-surface-2)] text-[var(--app-text-muted)] hover:text-[var(--app-text)]'
                      }`}
                    >
                      {notifOn ? (
                        <Bell className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <BellOff className="h-4 w-4" aria-hidden="true" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => onStartCall(thread.peerId, 'audio')}
                      aria-label={`Audio call ${thread.peerName}`}
                      title="HD Audio Call"
                      className="flex h-10 w-10 items-center justify-center rounded-xl border border-emerald-500/35 bg-emerald-500/15 text-emerald-600 transition-colors hover:bg-emerald-500/25 active:scale-95 dark:text-emerald-300"
                    >
                      <Phone className="h-4 w-4" aria-hidden="true" />
                    </button>

                    <button
                      type="button"
                      onClick={() => onStartCall(thread.peerId, 'video')}
                      aria-label={`Video call ${thread.peerName}`}
                      title="HD Video Call"
                      className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-violet-500 to-fuchsia-500 text-white shadow-sm transition-opacity hover:opacity-95 active:scale-95"
                    >
                      <Video className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )
      ) : callHistory.length === 0 ? (
        <div
          style={{
            backgroundColor: 'var(--app-surface)',
            borderColor: 'var(--app-border)',
          }}
          className="flex flex-1 flex-col items-center justify-center rounded-2xl border px-6 py-12 text-center"
        >
          <Phone className="h-8 w-8 text-[var(--app-text-muted)]/60" aria-hidden="true" />
          <p className="mt-3 text-sm font-medium text-[var(--app-text)]">No recent calls</p>
          <p className="mt-1 text-xs text-[var(--app-text-muted)]">
            Your audio and video call history will show here.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={onClearHistory}
              className="flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium text-[var(--app-text-muted)] hover:bg-rose-500/10 hover:text-rose-500"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              Clear log
            </button>
          </div>
          <ul
            style={{
              backgroundColor: 'var(--app-surface)',
              borderColor: 'var(--app-border)',
            }}
            className="overflow-hidden rounded-2xl border"
          >
            {callHistory.map((item, idx) => {
              const isMissed = item.status === 'missed' || item.status === 'declined';
              const DirIcon = isMissed
                ? PhoneMissed
                : item.direction === 'incoming'
                  ? PhoneIncoming
                  : PhoneOutgoing;

              return (
                <li
                  key={item.id}
                  style={{
                    borderTopColor: idx > 0 ? 'var(--app-border)' : undefined,
                  }}
                  className={`flex items-center justify-between gap-2.5 px-3.5 py-3 ${
                    idx > 0 ? 'border-t' : ''
                  }`}
                >
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <div
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/15 bg-gradient-to-br text-xs font-semibold text-white ${getAvatarGradient(
                        item.peerId
                      )}`}
                    >
                      {getInitials(item.peerName)}
                    </div>

                    <div className="min-w-0">
                      <p
                        className={`truncate text-sm font-semibold ${
                          isMissed ? 'text-rose-500 dark:text-rose-400' : 'text-[var(--app-text)]'
                        }`}
                      >
                        {item.peerName}
                      </p>
                      <p className="mt-0.5 flex items-center gap-1.5 text-xs text-[var(--app-text-muted)]">
                        <DirIcon
                          className={`h-3.5 w-3.5 shrink-0 ${
                            isMissed ? 'text-rose-500' : 'text-emerald-500'
                          }`}
                          aria-hidden="true"
                        />
                        <span>
                          {item.mode === 'video' ? 'Video' : 'Audio'}
                          {typeof item.durationSec === 'number'
                            ? ` · ${formatCallDuration(item.durationSec)}`
                            : item.status === 'missed'
                              ? ' · Missed'
                              : item.status === 'declined'
                                ? ' · Declined'
                                : ' · Unanswered'}
                        </span>
                        <span>· {formatCallTimestamp(item.startedAt)}</span>
                      </p>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onStartCall(item.peerId, 'audio')}
                      aria-label={`Audio call ${item.peerName}`}
                      className="flex h-9 w-9 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/12 text-emerald-600 hover:bg-emerald-500/20 dark:text-emerald-300"
                    >
                      <Phone className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onStartCall(item.peerId, 'video')}
                      aria-label={`Video call ${item.peerName}`}
                      className="flex h-9 w-9 items-center justify-center rounded-xl border border-violet-500/30 bg-violet-500/12 text-violet-600 hover:bg-violet-500/20 dark:text-violet-300"
                    >
                      <Video className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
