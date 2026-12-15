import {
  CheckCircle2,
  Loader2,
  LogIn,
  LogOut,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
  X,
  XCircle,
} from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import type { UsernameCheckResult } from '../hooks/useUserProfile';
import type { UserProfile } from '../types';
import { getAvatarGradient, getInitials } from '../utils/chatStorage';
import { normalizeUsername } from '../utils/userDirectory';

interface ProfileModalProps {
  currentUser: UserProfile | null;
  localSavedProfiles: UserProfile[];
  onClose: () => void;
  onCheckUsername: (username: string, excludeCurrent?: boolean) => Promise<UsernameCheckResult>;
  onCreateProfile: (
    username: string,
    displayName?: string
  ) => Promise<{ ok: boolean; error?: string }>;
  onSignIn: (username: string) => Promise<{ ok: boolean; error?: string }>;
  onUpdateProfile: (
    username: string,
    displayName: string
  ) => Promise<{ ok: boolean; error?: string }>;
  onLogout: () => Promise<void>;
  onDeleteAccount: () => Promise<void>;
  hideDeleteIcons?: boolean;
}

export function ProfileModal({
  currentUser,
  localSavedProfiles,
  onClose,
  onCheckUsername,
  onCreateProfile,
  onSignIn,
  onUpdateProfile,
  onLogout,
  onDeleteAccount,
  hideDeleteIcons = false,
}: ProfileModalProps) {
  const [authMode, setAuthMode] = useState<'create' | 'signin'>('create');
  const [usernameInput, setUsernameInput] = useState(currentUser?.username || '');
  const [displayNameInput, setDisplayNameInput] = useState(currentUser?.displayName || '');
  const [checking, setChecking] = useState(false);
  const [availability, setAvailability] = useState<UsernameCheckResult | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const syncedUsername = currentUser?.username || '';
  const syncedDisplayName = currentUser?.displayName || '';
  useEffect(() => {
    setUsernameInput(syncedUsername);
    setDisplayNameInput(syncedDisplayName);
    setFormError(null);
    setFormSuccess(null);
    setConfirmDelete(false);
    setAvailability(null);
  }, [syncedUsername, syncedDisplayName]);

  // Live uniqueness check when creating or editing username
  const isSignedIn = Boolean(syncedUsername);
  useEffect(() => {
    if (!isSignedIn && authMode === 'signin') {
      setAvailability(null);
      setChecking(false);
      return;
    }

    const clean = normalizeUsername(usernameInput);
    if (!usernameInput.trim()) {
      setAvailability(null);
      setChecking(false);
      return;
    }
    if (isSignedIn && clean === syncedUsername) {
      setAvailability({ available: true, normalized: clean });
      setChecking(false);
      return;
    }

    let cancelled = false;
    setChecking(true);
    const timer = window.setTimeout(() => {
      void onCheckUsername(usernameInput, isSignedIn).then((res) => {
        if (!cancelled) {
          setAvailability(res);
          setChecking(false);
        }
      });
    }, 320);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [usernameInput, authMode, isSignedIn, syncedUsername, onCheckUsername]);

  const handleCreateOrUpdate = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setFormSuccess(null);
    setSubmitting(true);
    try {
      if (currentUser) {
        const res = await onUpdateProfile(usernameInput, displayNameInput);
        if (!res.ok) {
          setFormError(res.error || 'Could not update profile.');
        } else {
          setFormSuccess('Profile updated.');
        }
      } else if (authMode === 'create') {
        const res = await onCreateProfile(usernameInput, displayNameInput);
        if (!res.ok) {
          setFormError(res.error || 'Could not create profile.');
        } else {
          onClose();
        }
      } else {
        const res = await onSignIn(usernameInput);
        if (!res.ok) {
          setFormError(res.error || 'Could not sign in.');
        } else {
          onClose();
        }
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="profile-modal-title"
      className="fixed inset-0 z-[70] flex items-end justify-center bg-black/60 p-4 backdrop-blur-sm sm:items-center"
      onClick={onClose}
    >
      <div
        style={{
          backgroundColor: 'var(--app-surface)',
          borderColor: 'var(--app-border)',
          color: 'var(--app-text)',
        }}
        className="flex max-h-[90vh] w-full max-w-md flex-col overflow-hidden rounded-3xl border shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Fixed Header */}
        <div
          style={{ borderColor: 'var(--app-border)' }}
          className="flex shrink-0 items-center justify-between gap-3 border-b px-5 py-3.5"
        >
          <div className="flex min-w-0 items-center gap-3">
            {currentUser ? (
              <div
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/15 bg-gradient-to-br text-xs font-semibold text-white ${getAvatarGradient(
                  currentUser.peerId
                )}`}
              >
                {getInitials(currentUser.displayName)}
              </div>
            ) : (
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-violet-500/25 bg-violet-500/15 text-violet-600 dark:text-violet-300">
                <UserPlus className="h-4.5 w-4.5" aria-hidden="true" />
              </div>
            )}
            <div className="min-w-0">
              <h2 id="profile-modal-title" className="font-display truncate text-base font-semibold">
                {currentUser ? 'Your Profile' : authMode === 'create' ? 'Create Profile' : 'Sign In'}
              </h2>
              <p className="truncate text-xs text-[var(--app-text-muted)]">
                {currentUser
                  ? `@${currentUser.username}`
                  : 'Pick a unique username to chat'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            style={{
              backgroundColor: 'var(--app-surface-2)',
              borderColor: 'var(--app-border)',
            }}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border text-[var(--app-text-muted)] transition-colors hover:text-[var(--app-text)]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable Body — Profile actions only */}
        <div className="flex-1 overflow-y-auto overscroll-contain p-5">
          {!currentUser && (
            <div
              style={{
                backgroundColor: 'var(--app-surface-2)',
                borderColor: 'var(--app-border)',
              }}
              className="grid grid-cols-2 gap-1.5 rounded-2xl border p-1"
            >
              <button
                type="button"
                onClick={() => {
                  setAuthMode('create');
                  setFormError(null);
                }}
                className={`min-h-[36px] rounded-xl text-xs font-medium transition-colors ${
                  authMode === 'create'
                    ? 'bg-gradient-to-r from-violet-600 to-fuchsia-600 text-white'
                    : 'text-[var(--app-text-muted)] hover:text-[var(--app-text)]'
                }`}
              >
                Create New
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthMode('signin');
                  setFormError(null);
                }}
                className={`min-h-[36px] rounded-xl text-xs font-medium transition-colors ${
                  authMode === 'signin'
                    ? 'bg-gradient-to-r from-violet-600 to-fuchsia-600 text-white'
                    : 'text-[var(--app-text-muted)] hover:text-[var(--app-text)]'
                }`}
              >
                Sign In
              </button>
            </div>
          )}

          {!currentUser && authMode === 'signin' && localSavedProfiles.length > 0 && (
            <div className="mt-4">
              <p className="text-xs font-medium text-[var(--app-text-muted)]">Saved on this device</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {localSavedProfiles.map((prof) => (
                  <button
                    key={prof.username}
                    type="button"
                    onClick={async () => {
                      setSubmitting(true);
                      const res = await onSignIn(prof.username);
                      setSubmitting(false);
                      if (res.ok) onClose();
                      else setFormError(res.error || 'Failed to sign in.');
                    }}
                    style={{
                      backgroundColor: 'var(--app-surface-2)',
                      borderColor: 'var(--app-border)',
                    }}
                    className="flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-medium transition-colors hover:border-violet-400/50"
                  >
                    <LogIn className="h-3.5 w-3.5 text-violet-500 dark:text-violet-300" aria-hidden="true" />
                    <span>@{prof.username}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <form onSubmit={handleCreateOrUpdate} className={!currentUser ? 'mt-4 space-y-3.5' : 'space-y-3.5'}>
            <div>
              <label htmlFor="profile-username" className="block text-xs font-medium text-[var(--app-text-muted)]">
                Username (unique)
              </label>
              <div className="relative mt-1.5">
                <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm text-[var(--app-text-muted)]">
                  @
                </span>
                <input
                  id="profile-username"
                  type="text"
                  value={usernameInput}
                  onChange={(e) => {
                    setUsernameInput(e.target.value.replace(/\s+/g, ''));
                    setFormError(null);
                    setFormSuccess(null);
                  }}
                  maxLength={20}
                  autoComplete="username"
                  placeholder="e.g. rohit_99"
                  style={{
                    backgroundColor: 'var(--app-surface-2)',
                    borderColor: 'var(--app-border)',
                    color: 'var(--app-text)',
                  }}
                  className="h-11 w-full rounded-xl border pl-8 pr-10 text-sm placeholder:text-[var(--app-text-muted)]/70 outline-none focus:border-fuchsia-400 focus:ring-2 focus:ring-fuchsia-500/25"
                />
                <div className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2">
                  {checking && <Loader2 className="h-4 w-4 animate-spin text-[var(--app-text-muted)]" />}
                  {!checking && availability?.available && (
                    <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                  )}
                  {!checking && availability && !availability.available && (
                    <XCircle className="h-4 w-4 text-rose-500" />
                  )}
                </div>
              </div>
              {(currentUser || authMode === 'create') && availability && (
                <p
                  className={`mt-1.5 text-xs ${
                    availability.available
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {availability.available
                    ? `@${availability.normalized} is available`
                    : availability.reason}
                </p>
              )}
            </div>

            {(currentUser || authMode === 'create') && (
              <div>
                <label htmlFor="profile-display-name" className="block text-xs font-medium text-[var(--app-text-muted)]">
                  Display name (optional)
                </label>
                <input
                  id="profile-display-name"
                  type="text"
                  value={displayNameInput}
                  onChange={(e) => {
                    setDisplayNameInput(e.target.value);
                    setFormError(null);
                    setFormSuccess(null);
                  }}
                  maxLength={28}
                  placeholder="How your name appears in chats"
                  style={{
                    backgroundColor: 'var(--app-surface-2)',
                    borderColor: 'var(--app-border)',
                    color: 'var(--app-text)',
                  }}
                  className="mt-1.5 h-11 w-full rounded-xl border px-3.5 text-sm placeholder:text-[var(--app-text-muted)]/70 outline-none focus:border-fuchsia-400 focus:ring-2 focus:ring-fuchsia-500/25"
                />
              </div>
            )}

            {formError && (
              <p role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-600 dark:text-rose-300">
                {formError}
              </p>
            )}
            {formSuccess && (
              <p className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
                {formSuccess}
              </p>
            )}

            <button
              type="submit"
              disabled={
                submitting ||
                checking ||
                !usernameInput.trim() ||
                ((currentUser !== null || authMode === 'create') &&
                  Boolean(availability && !availability.available))
              }
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-500 via-fuchsia-500 to-rose-500 px-4 text-sm font-semibold text-white transition-opacity hover:opacity-95 disabled:opacity-45"
            >
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : currentUser ? (
                <>
                  <UserCheck className="h-4 w-4" aria-hidden="true" />
                  Update profile
                </>
              ) : authMode === 'create' ? (
                'Create profile'
              ) : (
                'Sign in'
              )}
            </button>
          </form>

          {currentUser && (
            <div
              style={{ borderColor: 'var(--app-border)' }}
              className="mt-5 space-y-2.5 border-t pt-4"
            >
              <button
                type="button"
                onClick={async () => {
                  await onLogout();
                  onClose();
                }}
                style={{
                  backgroundColor: 'var(--app-surface-2)',
                  borderColor: 'var(--app-border)',
                }}
                className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl border px-4 text-sm font-medium transition-colors hover:opacity-90"
              >
                <LogOut className="h-4 w-4 text-[var(--app-text-muted)]" aria-hidden="true" />
                Log out
              </button>

              {hideDeleteIcons ? (
                <div
                  style={{
                    backgroundColor: 'var(--app-surface-2)',
                    borderColor: 'var(--app-border)',
                  }}
                  className="flex items-start gap-2 rounded-xl border px-3 py-2 text-xs text-[var(--app-text-muted)]"
                >
                  <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" aria-hidden="true" />
                  <span>
                    Delete protection is On. Turn it off in Settings to delete account.
                  </span>
                </div>
              ) : !confirmDelete ? (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl border border-rose-500/25 bg-rose-500/10 px-4 text-xs font-medium text-rose-600 transition-colors hover:bg-rose-500/20 dark:text-rose-300"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Delete account permanently
                </button>
              ) : (
                <div className="rounded-2xl border border-rose-500/35 bg-rose-500/10 p-3.5">
                  <p className="text-xs leading-relaxed">
                    This removes your profile <span className="font-semibold">@{currentUser.username}</span> and clears all your chats. Pending messages &amp; photos already sent to offline users will still deliver when they come online.
                  </p>
                  <div className="mt-3 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(false)}
                      style={{ backgroundColor: 'var(--app-surface-2)' }}
                      className="min-h-[38px] flex-1 rounded-xl text-xs font-medium"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await onDeleteAccount();
                        onClose();
                      }}
                      className="min-h-[38px] flex-1 rounded-xl bg-rose-600 text-xs font-semibold text-white hover:bg-rose-500"
                    >
                      Delete my account
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
