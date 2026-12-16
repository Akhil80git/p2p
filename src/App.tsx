import {
  ChevronDown,
  Download,
  Globe,
  MessageSquare,
  Mic,
  Phone,
  Puzzle,
  QrCode,
  ScanLine,
  Settings,
  User,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BrandLogo } from './components/BrandLogo';
import { CallOverlay } from './components/CallOverlay';
import { CallsView } from './components/CallsView';
import { ChatDetailsPanel } from './components/ChatDetailsPanel';
import { ChatHistoryView } from './components/ChatHistoryView';
import { ChatRoomView } from './components/ChatRoomView';
import { DesktopSidebar } from './components/DesktopSidebar';
import { ExtensionsView } from './components/ExtensionsView';
import { InstallGuideModal } from './components/InstallGuideModal';
import { MyQRView } from './components/MyQRView';
import { OnlineUsersView } from './components/OnlineUsersView';
import { ProfileModal } from './components/ProfileModal';
import { QRScannerView } from './components/QRScannerView';
import { SettingsModal } from './components/SettingsModal';
import { SplitVoiceView } from './components/SplitVoiceView';
import { useIsDesktop } from './hooks/useMediaQuery';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { usePeerCall } from './hooks/usePeerCall';
import { usePeerChat } from './hooks/usePeerChat';
import { detectStandaloneMode, usePWAInstall } from './hooks/usePWAInstall';
import { useUserProfile } from './hooks/useUserProfile';
import type {
  AppearanceSettings,
  AppTab,
  BgPresetId,
  ExtensionSite,
  FontPresetId,
  ImagePrivacySettings,
  ImageSource,
  ParsedPeerTarget,
  ThemeMode,
} from './types';
import {
  clearUrlTarget,
  createSelfThread,
  defaultPeerLabel,
  getAvatarGradient,
  getInitials,
  isSelfChat,
  loadDeleteProtection,
  readInitialUrlTarget,
  saveDeleteProtection,
} from './utils/chatStorage';
import { loadExtensionSites, saveExtensionSites } from './utils/extensionStorage';
import {
  applyAppearanceToDocument,
  loadAppearanceSettings,
  saveAppearanceSettings,
} from './utils/themeSettings';
import {
  loadImagePrivacySettings,
  saveImagePrivacySettings,
} from './utils/mediaPrivacy';
import {
  ensureWebPushSubscription,
  isNotificationsActive,
  isPeerNotificationAllowed,
  setPeerNotificationAllowed,
  toggleSystemNotifications,
} from './utils/notifications';
import { peerIdToUsername } from './utils/userDirectory';

export default function App() {
  const initialTargetRef = useRef<ParsedPeerTarget | null | undefined>(undefined);
  if (initialTargetRef.current === undefined) {
    initialTargetRef.current = readInitialUrlTarget();
  }
  const initialTarget = initialTargetRef.current;

  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const isOnline = useOnlineStatus();
  const isDesktop = useIsDesktop();

  const [appearance, setAppearance] = useState<AppearanceSettings>(() =>
    loadAppearanceSettings()
  );
  const [imagePrivacy, setImagePrivacy] = useState<ImagePrivacySettings>(() =>
    loadImagePrivacySettings()
  );
  const [hideDeleteIcons, setHideDeleteIcons] = useState<boolean>(() =>
    loadDeleteProtection()
  );

  const handleToggleHideDelete = useCallback(() => {
    setHideDeleteIcons((prev) => {
      const next = !prev;
      saveDeleteProtection(next);
      return next;
    });
  }, []);

  useEffect(() => {
    applyAppearanceToDocument(appearance);
    saveAppearanceSettings(appearance);
  }, [appearance]);

  useEffect(() => {
    saveImagePrivacySettings(imagePrivacy);
  }, [imagePrivacy]);

  const handleChangeTheme = useCallback((theme: ThemeMode) => {
    setAppearance((prev) => ({ ...prev, theme }));
  }, []);

  const handleChangeBgPreset = useCallback((bgPreset: BgPresetId) => {
    setAppearance((prev) => ({ ...prev, bgPreset }));
  }, []);

  const handleChangeFontPreset = useCallback((fontPreset: FontPresetId) => {
    setAppearance((prev) => ({ ...prev, fontPreset }));
  }, []);

  const {
    currentUser,
    directory,
    allOtherUsers,
    onlineUsers,
    localSavedProfiles,
    checkUsernameAvailable,
    createProfile,
    signInWithUsername,
    updateProfile,
    logout,
    deleteAccount,
    mergeDiscoveredUsers,
    ensureDiscoveredUser,
    getDirectorySnapshot,
  } = useUserProfile();

  // Guest link mode: arrived by scanning a QR code directly in a regular browser tab without a profile.
  const [guestLocked, setGuestLocked] = useState<boolean>(
    () => Boolean(initialTarget) && !detectStandaloneMode()
  );
  const [guestErased, setGuestErased] = useState(false);
  const [activePeerId, setActivePeerId] = useState<string | null>(() => {
    if (initialTarget?.peerId) return initialTarget.peerId;
    if (typeof window !== 'undefined') {
      const openChatParam = new URLSearchParams(window.location.search).get('openChat');
      if (openChatParam) return openChatParam.trim();
    }
    return null;
  });
  const [activeTab, setActiveTab] = useState<AppTab>('chats');
  const [splitVoiceOpen, setSplitVoiceOpen] = useState(false);
  const [showInstallGuide, setShowInstallGuide] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [showProfileModal, setShowProfileModal] = useState<boolean>(
    () => !currentUser && !initialTarget
  );
  const [desktopDetailsOpen, setDesktopDetailsOpen] = useState(true);
  const [openImageRequestId, setOpenImageRequestId] = useState<string | null>(null);
  const [incomingNotice, setIncomingNotice] = useState<{
    peerId: string;
    peerName: string;
  } | null>(null);
  const [notifAllowVersion, setNotifAllowVersion] = useState(0);
  const [extensionSites, setExtensionSites] = useState<ExtensionSite[]>(() =>
    loadExtensionSites()
  );
  const [mainExtensionId, setMainExtensionId] = useState<string | null>(null);
  const [pinnedExtensionId, setPinnedExtensionId] = useState<string | null>(null);
  const inPlacePinRef = useRef(false);
  const hasRunningExtension = Boolean(mainExtensionId || pinnedExtensionId);

  useEffect(() => {
    saveExtensionSites(extensionSites);
  }, [extensionSites]);

  const handleAddExtensionSite = useCallback((site: ExtensionSite) => {
    setExtensionSites((prev) => [site, ...prev]);
  }, []);

  const handleRemoveExtensionSite = useCallback((id: string) => {
    setExtensionSites((prev) => prev.filter((s) => s.id !== id));
    setMainExtensionId((cur) => (cur === id ? null : cur));
    setPinnedExtensionId((cur) => (cur === id ? null : cur));
  }, []);

  const handleSelectExtensionSite = useCallback(
    (id: string) => {
      inPlacePinRef.current = false;
      if (id === pinnedExtensionId) {
        setPinnedExtensionId(null);
        setMainExtensionId(id);
        return;
      }
      if (!pinnedExtensionId && mainExtensionId && mainExtensionId !== id) {
        const curSite = extensionSites.find((s) => s.id === mainExtensionId);
        const looksLikeMedia =
          curSite &&
          (curSite.id === 'ext_default_youtube_advance' ||
            curSite.id === 'ext_default_yt_music_gamma' ||
            /youtube|music|spotify|radio|audio/i.test(`${curSite.name} ${curSite.url}`));
        if (looksLikeMedia) {
          setPinnedExtensionId(mainExtensionId);
        }
      }
      setMainExtensionId(id);
    },
    [extensionSites, mainExtensionId, pinnedExtensionId]
  );

  const handlePinMainExtensionInPlace = useCallback(() => {
    if (mainExtensionId) {
      inPlacePinRef.current = true;
      setPinnedExtensionId(mainExtensionId);
      setMainExtensionId(null);
    }
  }, [mainExtensionId]);

  const handleMinimizeExtensionToPopup = useCallback(() => {
    inPlacePinRef.current = false;
    if (!pinnedExtensionId && mainExtensionId) {
      setPinnedExtensionId(mainExtensionId);
      setMainExtensionId(null);
    }
    setActiveTab('chats');
  }, [mainExtensionId, pinnedExtensionId]);

  const handleStopMainExtension = useCallback(() => {
    setMainExtensionId(null);
  }, []);

  const handleStopPinnedExtension = useCallback(() => {
    inPlacePinRef.current = false;
    setPinnedExtensionId(null);
  }, []);

  const isExtensionSurfaceVisible =
    !guestLocked &&
    !guestErased &&
    activeTab === 'extensions' &&
    !activePeerId &&
    !splitVoiceOpen &&
    !showSettingsModal &&
    !showProfileModal &&
    !showInstallGuide;

  // Automatically promote any running main Extension site to the floating top popup when leaving Extensions,
  // and restore it seamlessly into the main view when returning to Extensions (so music/video stays open without re-tapping).
  useEffect(() => {
    if (isExtensionSurfaceVisible) {
      if (!mainExtensionId && pinnedExtensionId && !inPlacePinRef.current) {
        setMainExtensionId(pinnedExtensionId);
        setPinnedExtensionId(null);
      }
    } else {
      inPlacePinRef.current = false;
      if (mainExtensionId && !pinnedExtensionId) {
        setPinnedExtensionId(mainExtensionId);
        setMainExtensionId(null);
      }
    }
  }, [isExtensionSurfaceVisible, mainExtensionId, pinnedExtensionId]);

  useEffect(() => {
    setOpenImageRequestId(null);
  }, [activePeerId]);

  // Mobile system Back button & gesture history stack management
  const chatInnerBackRef = useRef<(() => boolean) | null>(null);
  const pushedCountRef = useRef(0);
  const ignoreNextPopRef = useRef(0);
  const hasLoadedExtensionRef = useRef(false);
  if (hasRunningExtension) {
    hasLoadedExtensionRef.current = true;
  }
  const prevDesiredDepthRef = useRef(0);
  const latestUiStateRef = useRef({
    showInstallGuide,
    showSettingsModal,
    showProfileModal,
    activePeerId,
    guestLocked,
    splitVoiceOpen,
    activeTab,
    onMinimizeExtension: handleMinimizeExtensionToPopup,
    activeCallFull: false,
    onMinimizeCall: () => {},
  });
  latestUiStateRef.current = {
    showInstallGuide,
    showSettingsModal,
    showProfileModal,
    activePeerId,
    guestLocked,
    splitVoiceOpen,
    activeTab,
    onMinimizeExtension: handleMinimizeExtensionToPopup,
    activeCallFull: latestUiStateRef.current.activeCallFull,
    onMinimizeCall: latestUiStateRef.current.onMinimizeCall,
  };

  useEffect(() => {
    const onPopState = () => {
      if (ignoreNextPopRef.current > 0) {
        ignoreNextPopRef.current -= 1;
        return;
      }

      const cur = latestUiStateRef.current;
      if (cur.activeCallFull) {
        pushedCountRef.current = Math.max(0, pushedCountRef.current - 1);
        prevDesiredDepthRef.current = Math.max(0, prevDesiredDepthRef.current - 1);
        cur.onMinimizeCall();
        return;
      }
      // First give active ChatRoomView a chance to close an open photo lightbox / language picker / menu.
      if (cur.activePeerId && chatInnerBackRef.current && chatInnerBackRef.current()) {
        // Re-push to keep the chat entry on the stack since we only closed an inner overlay.
        window.history.pushState({ blinkqrLayer: pushedCountRef.current }, '');
        return;
      }

      pushedCountRef.current = Math.max(0, pushedCountRef.current - 1);

      if (cur.showInstallGuide) {
        prevDesiredDepthRef.current = Math.max(0, prevDesiredDepthRef.current - 1);
        setShowInstallGuide(false);
        return;
      }
      if (cur.showSettingsModal) {
        prevDesiredDepthRef.current = Math.max(0, prevDesiredDepthRef.current - 1);
        setShowSettingsModal(false);
        return;
      }
      if (cur.showProfileModal) {
        prevDesiredDepthRef.current = Math.max(0, prevDesiredDepthRef.current - 1);
        setShowProfileModal(false);
        return;
      }
      if (cur.activePeerId && !cur.guestLocked) {
        prevDesiredDepthRef.current = Math.max(0, prevDesiredDepthRef.current - 1);
        setActivePeerId(null);
        return;
      }
      if (cur.splitVoiceOpen) {
        prevDesiredDepthRef.current = Math.max(0, prevDesiredDepthRef.current - 1);
        setSplitVoiceOpen(false);
        return;
      }
      if (cur.activeTab !== 'chats') {
        prevDesiredDepthRef.current = Math.max(0, prevDesiredDepthRef.current - 1);
        if (cur.activeTab === 'extensions') {
          cur.onMinimizeExtension();
        } else {
          setActiveTab('chats');
        }
      }
    };

    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Unlock full app experience once installed as a PWA or signed into a profile.
  useEffect(() => {
    if ((isInstalled || currentUser) && guestLocked) {
      setGuestLocked(false);
      clearUrlTarget();
    }
  }, [isInstalled, currentUser, guestLocked]);

  const handleAutoOpenPeer = useCallback(
    (peerId: string) => {
      if (guestLocked) return;
      setSplitVoiceOpen(false);
      setActivePeerId(peerId);
      setIncomingNotice(null);
    },
    [guestLocked]
  );

  const handleIncomingNotice = useCallback(
    (peerId: string, peerName: string) => {
      if (guestLocked) return;
      setIncomingNotice({ peerId, peerName });
    },
    [guestLocked]
  );

  const handlePeerMigrated = useCallback((oldPeerId: string, newPeerId: string) => {
    setActivePeerId((cur) => (cur === oldPeerId ? newPeerId : cur));
  }, []);

  const {
    ownPeerId,
    displayName,
    setDisplayName,
    preferredLanguage,
    setPreferredLanguage,
    retryTranslateMessage,
    nodeStatus,
    threads,
    connectionStates,
    typingPeers,
    errorHints,
    connectToPeer,
    sendMessage,
    sendChecklist,
    toggleChecklistItem,
    sendImages,
    saveImageMessage,
    markImageViewed,
    autoSaveImages,
    setAutoSaveImages,
    sendTyping,
    deleteMessage,
    clearMessages,
    deleteThread,
    clearAllThreads,
    regeneratePeerId,
    broadcastProfileUpdate,
    retryNode,
    getPeer,
    sendCallPacket,
    setCallHandlers,
  } = usePeerChat({
    isInstalled,
    isGuestSession: Boolean(initialTarget) && !detectStandaloneMode() && !currentUser,
    activePeerId,
    currentUser,
    directory,
    imagePrivacy,
    onMergeUsers: mergeDiscoveredUsers,
    getDirectorySnapshot,
    onAutoOpenPeer: handleAutoOpenPeer,
    onIncomingNotice: handleIncomingNotice,
    onPeerMigrated: handlePeerMigrated,
  });

  const {
    activeCall,
    callMinimized,
    setCallMinimized,
    localStream,
    remoteStream,
    muted: callMuted,
    videoOff: callVideoOff,
    speakerOn: callSpeakerOn,
    callError,
    callHistory,
    startCall,
    answerCall,
    declineCall,
    endCall,
    toggleMuted: toggleCallMuted,
    toggleVideo: toggleCallVideo,
    switchCamera: switchCallCamera,
    toggleSpeaker: toggleCallSpeaker,
    clearCallHistory,
  } = usePeerCall({
    ownPeerId,
    displayName,
    currentUser,
    threads,
    isGuestLocked: guestLocked || guestErased,
    connectToPeer,
    getPeer,
    sendCallPacket,
    setCallHandlers,
  });

  latestUiStateRef.current.activeCallFull = Boolean(activeCall && !callMinimized);
  latestUiStateRef.current.onMinimizeCall = () => setCallMinimized(true);

  const desiredHistoryDepth =
    isDesktop
      ? 0
      : (activeTab !== 'chats' ? 1 : 0) +
        (splitVoiceOpen ? 1 : 0) +
        (activePeerId && !guestLocked ? 1 : 0) +
        (showProfileModal ? 1 : 0) +
        (showSettingsModal ? 1 : 0) +
        (showInstallGuide ? 1 : 0) +
        (activeCall && !callMinimized && !guestLocked ? 1 : 0);

  useEffect(() => {
    if (isDesktop) {
      prevDesiredDepthRef.current = 0;
      return;
    }
    const prev = prevDesiredDepthRef.current;
    prevDesiredDepthRef.current = desiredHistoryDepth;
    if (desiredHistoryDepth > prev) {
      const diff = desiredHistoryDepth - prev;
      for (let i = 0; i < diff; i++) {
        pushedCountRef.current += 1;
        window.history.pushState({ blinkqrLayer: pushedCountRef.current }, '');
      }
    } else if (
      desiredHistoryDepth < prev &&
      pushedCountRef.current > desiredHistoryDepth &&
      !hasRunningExtension &&
      !hasLoadedExtensionRef.current &&
      !activeCall
    ) {
      // Closed via UI button or swipe gesture -> pop synthetic history entries silently.
      // Never call history.go() once an Extension iframe has been used, because iframes share
      // session history with window.history and history.go(-1) would back-navigate & stop playback.
      const diff = pushedCountRef.current - desiredHistoryDepth;
      pushedCountRef.current = desiredHistoryDepth;
      ignoreNextPopRef.current += diff;
      window.history.go(-diff);
    }
  }, [activeCall, desiredHistoryDepth, hasRunningExtension, isDesktop]);

  const handleUpdateProfile = useCallback(
    async (nextUsername: string, nextDisplayName: string) => {
      const res = await updateProfile(nextUsername, nextDisplayName, broadcastProfileUpdate);
      if (res.ok && res.user) {
        setDisplayName(res.user.displayName);
      }
      return res;
    },
    [updateProfile, broadcastProfileUpdate, setDisplayName]
  );

  // Immediately dial the peer encoded in the scanned QR URL on mount.
  const dialedInitialRef = useRef(false);
  useEffect(() => {
    if (dialedInitialRef.current || !initialTarget) return;
    dialedInitialRef.current = true;
    if (initialTarget.peerId === ownPeerId) {
      setActivePeerId(null);
      setGuestLocked(false);
      clearUrlTarget();
      return;
    }
    if (initialTarget.peerUsername) {
      ensureDiscoveredUser(
        initialTarget.peerUsername,
        initialTarget.peerName,
        initialTarget.peerId
      );
    }
    connectToPeer(initialTarget.peerId, initialTarget.peerName, initialTarget.peerUsername);
    if (detectStandaloneMode()) {
      clearUrlTarget();
    }
  }, [initialTarget, ownPeerId, connectToPeer, ensureDiscoveredUser]);

  // Handle tapping a system notification (service worker postMessage, fallback Notification onclick, or ?openChat= URL)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.has('openChat') && !initialTarget) {
      window.history.replaceState({}, '', window.location.origin + '/');
    }

    const openPeerFromNotif = (peerId: string) => {
      if (!peerId || guestLocked) return;
      setShowProfileModal(false);
      setShowSettingsModal(false);
      setSplitVoiceOpen(false);
      setIncomingNotice(null);
      setActivePeerId(peerId);
      const existing = threads[peerId];
      connectToPeer(peerId, existing?.peerName, existing?.peerUsername);
    };

    const onWindowOpenChat = (e: Event) => {
      const detail = (e as CustomEvent<{ peerId?: string }>).detail;
      if (detail?.peerId) openPeerFromNotif(detail.peerId);
    };
    const onSwMessage = (event: MessageEvent) => {
      if (event.data?.type === 'OPEN_CHAT' && typeof event.data.peerId === 'string') {
        openPeerFromNotif(event.data.peerId);
      }
    };

    window.addEventListener('blinkqr:open-chat', onWindowOpenChat);
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', onSwMessage);
    }
    return () => {
      window.removeEventListener('blinkqr:open-chat', onWindowOpenChat);
      if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('message', onSwMessage);
      }
    };
  }, [connectToPeer, guestLocked, initialTarget, threads]);

  const sortedThreads = useMemo(
    () =>
      Object.values(threads).sort((a, b) => {
        if (isSelfChat(a.peerId)) return -1;
        if (isSelfChat(b.peerId)) return 1;
        return b.updatedAt - a.updatedAt;
      }),
    [threads]
  );

  const totalUnread = useMemo(
    () => sortedThreads.reduce((sum, t) => sum + t.unread, 0),
    [sortedThreads]
  );

  const handleRequestInstall = useCallback(async () => {
    if (isInstalled) return;
    if (isInstallable) {
      await install();
      return;
    }
    setShowInstallGuide(true);
  }, [install, isInstallable, isInstalled]);

  const handleDetectedQR = useCallback(
    (target: ParsedPeerTarget) => {
      if (target.peerUsername) {
        ensureDiscoveredUser(target.peerUsername, target.peerName, target.peerId);
      }
      setSplitVoiceOpen(false);
      setActiveTab('chats');
      setActivePeerId(target.peerId);
      setIncomingNotice(null);
      connectToPeer(target.peerId, target.peerName, target.peerUsername);
    },
    [connectToPeer, ensureDiscoveredUser]
  );

  const handleOpenSavedChat = useCallback(
    (peerId: string) => {
      setSplitVoiceOpen(false);
      setActiveTab('chats');
      setActivePeerId(peerId);
      setIncomingNotice(null);
      const existing = threads[peerId];
      connectToPeer(peerId, existing?.peerName, existing?.peerUsername);
    },
    [connectToPeer, threads]
  );

  const handleStartChatWithUser = useCallback(
    (user: { peerId: string; displayName: string; username: string }) => {
      ensureDiscoveredUser(user.username, user.displayName, user.peerId);
      setSplitVoiceOpen(false);
      setActiveTab('chats');
      setActivePeerId(user.peerId);
      setIncomingNotice(null);
      connectToPeer(user.peerId, user.displayName, user.username);
    },
    [connectToPeer, ensureDiscoveredUser]
  );

  const handleLeaveAndErase = useCallback(() => {
    if (activePeerId) {
      deleteThread(activePeerId);
    }
    setActivePeerId(null);
    clearUrlTarget();
    if (guestLocked) {
      setGuestErased(true);
    }
  }, [activePeerId, deleteThread, guestLocked]);

  const handleLogout = useCallback(async () => {
    setActivePeerId(null);
    setIncomingNotice(null);
    await logout();
  }, [logout]);

  const handleDeleteAccount = useCallback(async () => {
    setActivePeerId(null);
    setIncomingNotice(null);
    await deleteAccount();
  }, [deleteAccount]);

  const handleTogglePeerNotifications = useCallback(
    async (peerId: string, peerUsername?: string | null) => {
      const owner = currentUser?.username ?? null;
      const resolvedPeerUser = peerUsername || peerIdToUsername(peerId);
      const currentlyOn = isPeerNotificationAllowed(owner, peerId, resolvedPeerUser);

      if (!currentlyOn) {
        if (!isNotificationsActive()) {
          const res = await toggleSystemNotifications(true, owner);
          if (!res.enabled || res.permission !== 'granted') {
            return;
          }
        } else if (owner) {
          void ensureWebPushSubscription(owner);
        }
        setPeerNotificationAllowed(owner, peerId, resolvedPeerUser, true);
      } else {
        setPeerNotificationAllowed(owner, peerId, resolvedPeerUser, false);
      }
      setNotifAllowVersion((v) => v + 1);
    },
    [currentUser?.username]
  );

  const activeThread = activePeerId
    ? threads[activePeerId] ??
      (isSelfChat(activePeerId)
        ? createSelfThread()
        : {
            peerId: activePeerId,
            peerName:
              (initialTarget?.peerId === activePeerId && initialTarget.peerName) ||
              defaultPeerLabel(activePeerId),
            peerUsername:
              initialTarget?.peerId === activePeerId ? initialTarget.peerUsername : undefined,
            messages: [],
            updatedAt: Date.now(),
            unread: 0,
          })
    : null;

  return (
    <div
      style={{ backgroundColor: 'var(--app-bg)', color: 'var(--app-text)' }}
      className="flex min-h-full flex-col overflow-x-hidden"
    >
      {/* Guest Erased Confirmation State */}
      {guestErased ? (
        <main className="flex flex-1 flex-col items-center justify-center px-6 text-center">
          <h1 className="font-display text-2xl font-semibold tracking-tight">
            Chat erased
          </h1>
          <p className="mt-2 max-w-xs text-sm leading-relaxed text-[var(--app-text-muted)]">
            The connection is closed and every message from this session has been cleared.
          </p>
          <button
            type="button"
            onClick={() => {
              setGuestErased(false);
              setGuestLocked(false);
              setActiveTab('chats');
            }}
            className="mt-6 min-h-[44px] rounded-xl bg-gradient-to-r from-violet-500 via-fuchsia-500 to-rose-500 px-5 text-sm font-medium text-white transition-opacity hover:opacity-95 whitespace-nowrap"
          >
            Open P2PChat
          </button>
        </main>
      ) : isDesktop && !guestLocked ? (
        /* Desktop & PC Multi-Pane Workspace */
        <div className="relative z-20 flex h-[100dvh] w-full overflow-hidden">
          <DesktopSidebar
            activeTab={activeTab}
            splitVoiceOpen={splitVoiceOpen}
            extensionRunning={hasRunningExtension}
            callRunning={Boolean(activeCall)}
            currentUser={currentUser}
            totalUnread={totalUnread}
            onlineCount={onlineUsers.length}
            isOnline={isOnline}
            isInstalled={isInstalled}
            isInstallable={isInstallable}
            onSelectTab={(tab) => {
              setSplitVoiceOpen(false);
              if (
                tab === 'extensions' &&
                activeTab === 'extensions' &&
                !activePeerId &&
                !splitVoiceOpen &&
                hasRunningExtension
              ) {
                handleMinimizeExtensionToPopup();
                return;
              }
              setActiveTab(tab);
              if (tab !== 'chats') {
                setActivePeerId(null);
              }
            }}
            onOpenSplitVoice={() => {
              setActivePeerId(null);
              setSplitVoiceOpen(true);
            }}
            onOpenSettings={() => setShowSettingsModal(true)}
            onOpenProfile={() => setShowProfileModal(true)}
            onInstallClick={handleRequestInstall}
          />

          <div className="h-full w-[300px] shrink-0 xl:w-[324px]">
            <ChatHistoryView
              compactSidebar
              selectedPeerId={activePeerId}
              hideDeleteIcons={hideDeleteIcons}
              threads={sortedThreads}
              connectionStates={connectionStates}
              isInstalled={isInstalled}
              currentUser={currentUser}
              directory={directory}
              onOpenChat={handleOpenSavedChat}
              onDeleteThread={(pid) => {
                if (activePeerId === pid) setActivePeerId(null);
                deleteThread(pid);
              }}
              onClearAll={() => {
                setActivePeerId(null);
                clearAllThreads();
              }}
              onRequestInstall={handleRequestInstall}
              onOpenScanner={() => {
                setSplitVoiceOpen(false);
                setActivePeerId(null);
                setActiveTab('scan');
              }}
              onOpenOnlineUsers={() => {
                setSplitVoiceOpen(false);
                setActivePeerId(null);
                setActiveTab('online');
              }}
              isThreadNotifOn={(t) => {
                void notifAllowVersion;
                return isPeerNotificationAllowed(
                  currentUser?.username ?? null,
                  t.peerId,
                  t.peerUsername
                );
              }}
            />
          </div>

          <main className="relative flex h-full min-w-0 flex-1 flex-col overflow-hidden">
            {splitVoiceOpen ? (
              <SplitVoiceView
                embedded
                initialBottomLang={preferredLanguage}
                onBack={() => setSplitVoiceOpen(false)}
              />
            ) : activeThread ? (
              <ChatRoomView
                key={activeThread.peerId}
                embedded
                desktopDetailsOpen={desktopDetailsOpen}
                onToggleDesktopDetails={() => setDesktopDetailsOpen((v) => !v)}
                openImageRequestId={openImageRequestId}
                onConsumeOpenImageRequest={() => setOpenImageRequestId(null)}
                thread={activeThread}
                myLanguage={preferredLanguage}
                viewerLabel={currentUser?.username || displayName || undefined}
                connectionState={connectionStates[activeThread.peerId] ?? 'idle'}
                isTyping={Boolean(typingPeers[activeThread.peerId])}
                errorHint={errorHints[activeThread.peerId]}
                isInstalled={isInstalled}
                isGuestLocked={false}
                autoSaveImages={autoSaveImages}
                hideDeleteIcons={hideDeleteIcons}
                notificationsOn={(() => {
                  void notifAllowVersion;
                  return isPeerNotificationAllowed(
                    currentUser?.username ?? null,
                    activeThread.peerId,
                    activeThread.peerUsername
                  );
                })()}
                innerBackRef={chatInnerBackRef}
                onToggleHideDelete={handleToggleHideDelete}
                onToggleAutoSaveImages={setAutoSaveImages}
                onToggleNotifications={() =>
                  handleTogglePeerNotifications(activeThread.peerId, activeThread.peerUsername)
                }
                onSelectLanguage={setPreferredLanguage}
                onRetryTranslate={(msgId) => retryTranslateMessage(activeThread.peerId, msgId)}
                onBack={() => setActivePeerId(null)}
                onLeaveAndErase={handleLeaveAndErase}
                onReconnect={() =>
                  connectToPeer(
                    activeThread.peerId,
                    activeThread.peerName,
                    activeThread.peerUsername
                  )
                }
                onSendMessage={(text) => sendMessage(activeThread.peerId, text)}
                onSendList={(title, items) => sendChecklist(activeThread.peerId, title, items)}
                onToggleListItem={(messageId, itemId) =>
                  toggleChecklistItem(activeThread.peerId, messageId, itemId)
                }
                onSendImages={(files: File[], source?: ImageSource) =>
                  sendImages(activeThread.peerId, files, source)
                }
                onSaveImage={(msgId) => saveImageMessage(activeThread.peerId, msgId)}
                onViewImage={(msgId) => markImageViewed(activeThread.peerId, msgId)}
                onTypingChange={(active) => sendTyping(activeThread.peerId, active)}
                onDeleteMessage={(msgId, forEveryone) =>
                  deleteMessage(activeThread.peerId, msgId, forEveryone)
                }
                onClearMessages={(forBoth) => clearMessages(activeThread.peerId, forBoth)}
                onRequestInstall={handleRequestInstall}
              />
            ) : activeTab === 'online' ? (
              <div className="flex-1 overflow-y-auto">
                <OnlineUsersView
                  currentUser={currentUser}
                  allUsers={allOtherUsers}
                  onStartChatWithUser={handleStartChatWithUser}
                  onOpenProfileModal={() => setShowProfileModal(true)}
                />
              </div>
            ) : activeTab === 'calls' ? (
              <div className="flex-1 overflow-y-auto">
                <CallsView
                  threads={sortedThreads}
                  connectionStates={connectionStates}
                  directory={directory}
                  callHistory={callHistory}
                  activeCallPeerId={activeCall?.peerId ?? null}
                  isThreadNotifOn={(t) => {
                    void notifAllowVersion;
                    return isPeerNotificationAllowed(
                      currentUser?.username ?? null,
                      t.peerId,
                      t.peerUsername
                    );
                  }}
                  onToggleThreadNotif={(t) =>
                    void handleTogglePeerNotifications(t.peerId, t.peerUsername)
                  }
                  onStartCall={(peerId, mode) => void startCall(peerId, mode)}
                  onClearHistory={clearCallHistory}
                  onOpenChats={() => setActiveTab('chats')}
                />
              </div>
            ) : activeTab === 'qr' ? (
              <div className="flex flex-1 flex-col justify-center overflow-y-auto py-6">
                <MyQRView
                  peerId={ownPeerId}
                  displayName={displayName}
                  username={currentUser?.username}
                  nodeStatus={nodeStatus}
                  onChangeDisplayName={(next) => {
                    setDisplayName(next);
                    if (currentUser) {
                      void updateProfile(currentUser.username, next, broadcastProfileUpdate);
                    }
                  }}
                  onRegenerate={regeneratePeerId}
                  onRetryNode={retryNode}
                  onOpenScanner={() => setActiveTab('scan')}
                  onOpenSplitVoice={() => setSplitVoiceOpen(true)}
                />
              </div>
            ) : activeTab === 'scan' ? (
              <div className="flex flex-1 flex-col justify-center overflow-y-auto py-6">
                <QRScannerView ownPeerId={ownPeerId} onDetected={handleDetectedQR} />
              </div>
            ) : (
              <div className="flex flex-1 flex-col items-center justify-center px-8 text-center">
                <div
                  style={{
                    backgroundColor: 'var(--app-bubble-me)',
                    borderColor: 'var(--app-bubble-me-border)',
                  }}
                  className="flex h-16 w-16 items-center justify-center rounded-3xl border text-violet-600 dark:text-violet-300"
                >
                  <MessageSquare className="h-7 w-7" aria-hidden="true" />
                </div>
                <h2 className="font-display mt-5 text-2xl font-semibold tracking-tight">
                  Welcome to P2PChat
                </h2>
                <p className="mt-2 max-w-md text-sm leading-relaxed text-[var(--app-text-muted)]">
                  Pick a conversation from the chat list, browse contacts to start a direct chat, or share your QR code.
                </p>
                <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => setActiveTab('online')}
                    className="flex min-h-[44px] items-center gap-2 rounded-xl bg-gradient-to-r from-violet-500 via-fuchsia-500 to-rose-500 px-5 text-sm font-semibold text-white transition-opacity hover:opacity-95 whitespace-nowrap"
                  >
                    <Globe className="h-4 w-4" aria-hidden="true" />
                    Browse contacts
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('qr')}
                    style={{
                      backgroundColor: 'var(--app-surface)',
                      borderColor: 'var(--app-border)',
                    }}
                    className="flex min-h-[44px] items-center gap-2 rounded-xl border px-5 text-sm font-medium transition-colors hover:border-violet-400/50 whitespace-nowrap"
                  >
                    <QrCode className="h-4 w-4" aria-hidden="true" />
                    My QR code
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('scan')}
                    style={{
                      backgroundColor: 'var(--app-surface)',
                      borderColor: 'var(--app-border)',
                    }}
                    className="flex min-h-[44px] items-center gap-2 rounded-xl border px-5 text-sm font-medium transition-colors hover:border-violet-400/50 whitespace-nowrap"
                  >
                    <ScanLine className="h-4 w-4" aria-hidden="true" />
                    Scan QR
                  </button>
                </div>
              </div>
            )}
          </main>

          {activeThread && !splitVoiceOpen && desktopDetailsOpen && (
            <ChatDetailsPanel
              thread={activeThread}
              myLanguage={preferredLanguage}
              connectionState={connectionStates[activeThread.peerId] ?? 'idle'}
              autoSaveImages={autoSaveImages}
              hideDeleteIcons={hideDeleteIcons}
              notificationsOn={(() => {
                void notifAllowVersion;
                return isPeerNotificationAllowed(
                  currentUser?.username ?? null,
                  activeThread.peerId,
                  activeThread.peerUsername
                );
              })()}
              onClose={() => setDesktopDetailsOpen(false)}
              onReconnect={() =>
                connectToPeer(
                  activeThread.peerId,
                  activeThread.peerName,
                  activeThread.peerUsername
                )
              }
              onToggleNotifications={() =>
                handleTogglePeerNotifications(activeThread.peerId, activeThread.peerUsername)
              }
              onToggleAutoSaveImages={setAutoSaveImages}
              onSelectLanguage={setPreferredLanguage}
              onOpenMedia={(msgId) => setOpenImageRequestId(msgId)}
              onClearMessages={(forBoth) => clearMessages(activeThread.peerId, forBoth)}
            />
          )}
        </div>
      ) : (
        /* Mobile & PWA Single-Screen Stack (unchanged responsive experience) */
        <>
          {/* Top Navigation Header: Brand + My QR / Scan / Self + Install + Profile (hidden on Extension tab for full view) */}
          {!activeThread && activeTab !== 'extensions' && (
            <header
              style={{
                backgroundColor: 'var(--app-header)',
                borderColor: 'var(--app-border)',
              }}
              className="pt-safe sticky top-0 z-30 border-b backdrop-blur-md"
            >
              <div className="mx-auto flex h-14 w-full max-w-5xl items-center justify-between gap-1.5 px-2.5 sm:gap-4 sm:px-8 lg:h-16">
                <a
                  href="/"
                  onClick={(e) => {
                    e.preventDefault();
                    setActiveTab('chats');
                  }}
                  className="flex items-center gap-2 whitespace-nowrap shrink-0"
                >
                  <BrandLogo className="h-7 w-7 shrink-0 rounded-lg shadow-xs sm:h-8 sm:w-8" />
                  <span className="font-display bg-gradient-to-r from-violet-500 via-fuchsia-500 to-amber-400 bg-clip-text text-base font-bold tracking-tight text-transparent sm:text-lg">
                    P2PChat
                  </span>
                </a>

                <nav aria-label="Primary tools" className="flex items-center gap-0.5 sm:gap-3">
                  <button
                    type="button"
                    onClick={() => setActiveTab('qr')}
                    className={`flex min-h-[36px] items-center gap-1 rounded-xl px-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 sm:gap-1.5 sm:px-3 sm:text-sm ${
                      activeTab === 'qr'
                        ? 'bg-violet-500/20 text-violet-700 ring-1 ring-violet-500/40 dark:text-violet-200'
                        : 'text-[var(--app-text-muted)] hover:bg-black/5 hover:text-[var(--app-text)] dark:hover:bg-white/[0.06]'
                    }`}
                  >
                    <QrCode className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" aria-hidden="true" />
                    <span>My QR</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab('scan')}
                    className={`flex min-h-[36px] items-center gap-1 rounded-xl px-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 sm:gap-1.5 sm:px-3 sm:text-sm ${
                      activeTab === 'scan'
                        ? 'bg-sky-500/20 text-sky-700 ring-1 ring-sky-500/40 dark:text-sky-200'
                        : 'text-[var(--app-text-muted)] hover:bg-black/5 hover:text-[var(--app-text)] dark:hover:bg-white/[0.06]'
                    }`}
                  >
                    <ScanLine className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" aria-hidden="true" />
                    <span>Scan</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSplitVoiceOpen(true)}
                    className="flex min-h-[36px] items-center gap-1 rounded-xl px-2 text-xs font-medium text-emerald-700 transition-colors hover:bg-emerald-500/15 dark:text-emerald-300/90 whitespace-nowrap shrink-0 sm:gap-1.5 sm:px-3 sm:text-sm"
                  >
                    <Mic className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" aria-hidden="true" />
                    <span>Self</span>
                  </button>
                </nav>

                <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
                  {!isInstalled && (
                    <button
                      type="button"
                      onClick={handleRequestInstall}
                      aria-label="Install app"
                      className="flex h-9 items-center gap-1.5 rounded-xl bg-gradient-to-r from-violet-500 to-fuchsia-500 px-2.5 text-xs font-medium text-white transition-opacity hover:opacity-95 whitespace-nowrap shrink-0 sm:px-3"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      <span className="hidden sm:inline">Install</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setShowProfileModal(true)}
                    aria-label={
                      currentUser
                        ? `Open profile @${currentUser.username}`
                        : 'Open profile'
                    }
                    className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-transform active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400"
                  >
                    {currentUser ? (
                      <>
                        <span
                          className={`flex h-9 w-9 items-center justify-center rounded-full border border-white/25 bg-gradient-to-br text-xs font-bold text-white shadow-sm ${getAvatarGradient(
                            currentUser.peerId
                          )}`}
                        >
                          {getInitials(currentUser.displayName)}
                        </span>
                        <span
                          aria-hidden="true"
                          className={`absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full border-2 border-[var(--app-bg)] ${
                            isOnline ? 'bg-emerald-400' : 'bg-zinc-400'
                          }`}
                        />
                      </>
                    ) : (
                      <span
                        style={{
                          backgroundColor: 'var(--app-surface-2)',
                          borderColor: 'var(--app-border)',
                        }}
                        className="flex h-9 w-9 items-center justify-center rounded-full border text-fuchsia-500 dark:text-fuchsia-300"
                      >
                        <User className="h-4 w-4" aria-hidden="true" />
                      </span>
                    )}
                  </button>
                </div>
              </div>
            </header>
          )}

          {/* Main Home Content */}
          {!activeThread && (
            <main className="relative z-20 flex flex-1 flex-col pb-24">
              {activeTab === 'chats' && (
                <ChatHistoryView
                  threads={sortedThreads}
                  connectionStates={connectionStates}
                  isInstalled={isInstalled}
                  currentUser={currentUser}
                  directory={directory}
                  hideDeleteIcons={hideDeleteIcons}
                  onOpenChat={handleOpenSavedChat}
                  onDeleteThread={deleteThread}
                  onClearAll={clearAllThreads}
                  onRequestInstall={handleRequestInstall}
                  onOpenScanner={() => setActiveTab('scan')}
                  onOpenOnlineUsers={() => setActiveTab('online')}
                  isThreadNotifOn={(t) => {
                    void notifAllowVersion;
                    return isPeerNotificationAllowed(
                      currentUser?.username ?? null,
                      t.peerId,
                      t.peerUsername
                    );
                  }}
                />
              )}
              {activeTab === 'online' && (
                <OnlineUsersView
                  currentUser={currentUser}
                  allUsers={allOtherUsers}
                  onStartChatWithUser={handleStartChatWithUser}
                  onOpenProfileModal={() => setShowProfileModal(true)}
                />
              )}
              {activeTab === 'calls' && (
                <CallsView
                  threads={sortedThreads}
                  connectionStates={connectionStates}
                  directory={directory}
                  callHistory={callHistory}
                  activeCallPeerId={activeCall?.peerId ?? null}
                  isThreadNotifOn={(t) => {
                    void notifAllowVersion;
                    return isPeerNotificationAllowed(
                      currentUser?.username ?? null,
                      t.peerId,
                      t.peerUsername
                    );
                  }}
                  onToggleThreadNotif={(t) =>
                    void handleTogglePeerNotifications(t.peerId, t.peerUsername)
                  }
                  onStartCall={(peerId, mode) => void startCall(peerId, mode)}
                  onClearHistory={clearCallHistory}
                  onOpenChats={() => setActiveTab('chats')}
                />
              )}
              {activeTab === 'qr' && (
                <div className="flex flex-1 flex-col justify-center">
                  <MyQRView
                    peerId={ownPeerId}
                    displayName={displayName}
                    username={currentUser?.username}
                    nodeStatus={nodeStatus}
                    onChangeDisplayName={(next) => {
                      setDisplayName(next);
                      if (currentUser) {
                        void updateProfile(currentUser.username, next, broadcastProfileUpdate);
                      }
                    }}
                    onRegenerate={regeneratePeerId}
                    onRetryNode={retryNode}
                    onOpenScanner={() => setActiveTab('scan')}
                    onOpenSplitVoice={() => setSplitVoiceOpen(true)}
                  />
                </div>
              )}
              {activeTab === 'scan' && (
                <div className="flex flex-1 flex-col justify-center">
                  <QRScannerView ownPeerId={ownPeerId} onDetected={handleDetectedQR} />
                </div>
              )}
            </main>
          )}

          {/* Bottom Tab Bar: Chats · Online · Calls · Extension · Settings */}
          {!activeThread && (
            <nav
              aria-label="Bottom Navigation"
              style={{
                backgroundColor: 'var(--app-header)',
                borderColor: 'var(--app-border)',
              }}
              className="pb-safe fixed bottom-0 left-0 right-0 z-40 border-t backdrop-blur-md"
            >
              <div className="mx-auto grid h-16 max-w-2xl grid-cols-5 items-center px-0.5 sm:px-5">
                <button
                  type="button"
                  onClick={() => setActiveTab('chats')}
                  className={`flex h-full flex-col items-center justify-center gap-0.5 transition-colors sm:flex-row sm:gap-2 ${
                    activeTab === 'chats'
                      ? 'text-fuchsia-600 dark:text-fuchsia-400'
                      : 'text-[var(--app-text-muted)] hover:text-[var(--app-text)]'
                  }`}
                >
                  <span className="relative">
                    <MessageSquare
                      className="h-5 w-5"
                      strokeWidth={activeTab === 'chats' ? 2.2 : 1.8}
                      aria-hidden="true"
                    />
                    {totalUnread > 0 && (
                      <span className="absolute -right-2 -top-1 rounded-full bg-fuchsia-500 px-1 text-[9px] font-bold leading-tight tabular-nums text-white sm:hidden">
                        {totalUnread > 9 ? '9+' : totalUnread}
                      </span>
                    )}
                  </span>
                  <span className="text-[10px] font-medium sm:text-sm">Chats</span>
                  {totalUnread > 0 && (
                    <span className="hidden rounded-full bg-fuchsia-500/20 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-fuchsia-700 dark:text-fuchsia-200 sm:inline">
                      {totalUnread}
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('online')}
                  className={`flex h-full flex-col items-center justify-center gap-0.5 transition-colors sm:flex-row sm:gap-2 ${
                    activeTab === 'online'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-[var(--app-text-muted)] hover:text-[var(--app-text)]'
                  }`}
                >
                  <span className="relative">
                    <Globe
                      className="h-5 w-5"
                      strokeWidth={activeTab === 'online' ? 2.2 : 1.8}
                      aria-hidden="true"
                    />
                    <span className="absolute -right-2.5 -top-1 rounded-full bg-emerald-500/20 px-1 text-[9px] font-bold leading-tight tabular-nums text-emerald-700 dark:text-emerald-300 sm:hidden">
                      {onlineUsers.length}
                    </span>
                  </span>
                  <span className="text-[10px] font-medium sm:text-sm">Online</span>
                  <span className="hidden items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-emerald-700 dark:text-emerald-300 sm:inline-flex">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                    {onlineUsers.length}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('calls')}
                  aria-label="Open calls"
                  className={`flex h-full flex-col items-center justify-center gap-0.5 transition-colors sm:flex-row sm:gap-2 ${
                    activeTab === 'calls'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-[var(--app-text-muted)] hover:text-[var(--app-text)]'
                  }`}
                >
                  <span className="relative">
                    <Phone
                      className="h-5 w-5"
                      strokeWidth={activeTab === 'calls' ? 2.2 : 1.8}
                      aria-hidden="true"
                    />
                    {activeCall && (
                      <span
                        aria-hidden="true"
                        className="absolute -right-1 -top-0.5 h-2 w-2 rounded-full bg-emerald-500 animate-pulse"
                      />
                    )}
                  </span>
                  <span className="text-[10px] font-medium sm:text-sm">Calls</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (activeTab === 'extensions' && hasRunningExtension) {
                      handleMinimizeExtensionToPopup();
                    } else {
                      setActiveTab('extensions');
                    }
                  }}
                  aria-label={
                    activeTab === 'extensions' && hasRunningExtension
                      ? 'Minimize extension to popup'
                      : 'Open extensions'
                  }
                  className={`flex h-full flex-col items-center justify-center gap-0.5 transition-colors sm:flex-row sm:gap-2 ${
                    activeTab === 'extensions'
                      ? 'text-violet-600 dark:text-violet-300'
                      : 'text-[var(--app-text-muted)] hover:text-[var(--app-text)]'
                  }`}
                >
                  <span className="relative">
                    <Puzzle
                      className="h-5 w-5"
                      strokeWidth={activeTab === 'extensions' ? 2.2 : 1.8}
                      aria-hidden="true"
                    />
                    {hasRunningExtension && (
                      <span
                        aria-label="Running in popup"
                        className="absolute -right-2 -top-1 flex items-center justify-center rounded-full bg-emerald-500 p-0.5 text-white shadow-xs"
                      >
                        <ChevronDown className="h-2.5 w-2.5" aria-hidden="true" />
                      </span>
                    )}
                  </span>
                  <span className="text-[10px] font-medium sm:text-sm">Extension</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowSettingsModal(true)}
                  aria-label="Open settings"
                  className={`relative flex h-full flex-col items-center justify-center gap-0.5 transition-colors sm:flex-row sm:gap-2 ${
                    showSettingsModal
                      ? 'text-violet-600 dark:text-violet-300'
                      : 'text-[var(--app-text-muted)] hover:text-[var(--app-text)]'
                  }`}
                >
                  <span className="relative">
                    <Settings
                      className="h-5 w-5"
                      strokeWidth={showSettingsModal ? 2.2 : 1.8}
                      aria-hidden="true"
                    />
                    {(!imagePrivacy.allowDownload || imagePrivacy.viewDurationSec > 0) && (
                      <span
                        aria-hidden="true"
                        className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-violet-500"
                      />
                    )}
                  </span>
                  <span className="text-[10px] font-medium sm:text-sm">Settings</span>
                </button>
              </div>
            </nav>
          )}

          {/* Full-Page 1-on-1 Chat View */}
          {activeThread && (
            <ChatRoomView
              key={activeThread.peerId}
              thread={activeThread}
              myLanguage={preferredLanguage}
              viewerLabel={currentUser?.username || displayName || undefined}
              connectionState={connectionStates[activeThread.peerId] ?? 'idle'}
              isTyping={Boolean(typingPeers[activeThread.peerId])}
              errorHint={errorHints[activeThread.peerId]}
              isInstalled={isInstalled}
              isGuestLocked={guestLocked}
              autoSaveImages={autoSaveImages}
              hideDeleteIcons={hideDeleteIcons}
              notificationsOn={(() => {
                void notifAllowVersion;
                return isPeerNotificationAllowed(
                  currentUser?.username ?? null,
                  activeThread.peerId,
                  activeThread.peerUsername
                );
              })()}
              innerBackRef={chatInnerBackRef}
              onToggleHideDelete={handleToggleHideDelete}
              onToggleAutoSaveImages={setAutoSaveImages}
              onToggleNotifications={() =>
                handleTogglePeerNotifications(activeThread.peerId, activeThread.peerUsername)
              }
              onSelectLanguage={setPreferredLanguage}
              onRetryTranslate={(msgId) => retryTranslateMessage(activeThread.peerId, msgId)}
              onBack={() => setActivePeerId(null)}
              onLeaveAndErase={handleLeaveAndErase}
              onReconnect={() =>
                connectToPeer(
                  activeThread.peerId,
                  activeThread.peerName,
                  activeThread.peerUsername
                )
              }
              onSendMessage={(text) => sendMessage(activeThread.peerId, text)}
              onSendList={(title, items) => sendChecklist(activeThread.peerId, title, items)}
              onToggleListItem={(messageId, itemId) =>
                toggleChecklistItem(activeThread.peerId, messageId, itemId)
              }
              onSendImages={(files: File[], source?: ImageSource) =>
                sendImages(activeThread.peerId, files, source)
              }
              onSaveImage={(msgId) => saveImageMessage(activeThread.peerId, msgId)}
              onViewImage={(msgId) => markImageViewed(activeThread.peerId, msgId)}
              onTypingChange={(active) => sendTyping(activeThread.peerId, active)}
              onDeleteMessage={(msgId, forEveryone) =>
                deleteMessage(activeThread.peerId, msgId, forEveryone)
              }
              onClearMessages={(forBoth) => clearMessages(activeThread.peerId, forBoth)}
              onRequestInstall={handleRequestInstall}
            />
          )}

          {/* Full-Screen 50/50 Same-Phone Split Voice Translator */}
          {!activeThread && splitVoiceOpen && (
            <SplitVoiceView
              initialBottomLang={preferredLanguage}
              onBack={() => setSplitVoiceOpen(false)}
            />
          )}
        </>
      )}

      {/* Non-intrusive incoming chat notice while viewing another peer */}
      {incomingNotice && !guestLocked && incomingNotice.peerId !== activePeerId && (
        <div
          style={{
            backgroundColor: 'var(--app-surface)',
            borderColor: 'var(--app-border)',
            color: 'var(--app-text)',
          }}
          className="fixed left-4 right-4 top-16 z-[60] mx-auto flex max-w-sm items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-sm shadow-2xl"
        >
          <span className="truncate">{incomingNotice.peerName} sent a message</span>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => {
                setActivePeerId(incomingNotice.peerId);
                setIncomingNotice(null);
              }}
              className="min-h-[36px] rounded-lg bg-violet-600 px-3 text-xs font-medium text-white hover:bg-violet-500"
            >
              Open
            </button>
            <button
              type="button"
              onClick={() => setIncomingNotice(null)}
              aria-label="Dismiss notification"
              className="flex h-9 w-9 items-center justify-center rounded-lg text-[var(--app-text-muted)] hover:text-[var(--app-text)]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* Persistent Extension Host (keeps pinned popup site live everywhere, even while using other extension sites) */}
      {!guestLocked &&
        !guestErased &&
        (isExtensionSurfaceVisible || hasRunningExtension) && (
          <ExtensionsView
            isVisible={isExtensionSurfaceVisible}
            isDesktop={isDesktop}
            sites={extensionSites}
            mainSiteId={mainExtensionId}
            pinnedSiteId={pinnedExtensionId}
            onAddSite={handleAddExtensionSite}
            onRemoveSite={handleRemoveExtensionSite}
            onSelectSite={handleSelectExtensionSite}
            onPinMainInPlace={handlePinMainExtensionInPlace}
            onMinimizeToPopup={handleMinimizeExtensionToPopup}
            onStopMainSite={handleStopMainExtension}
            onStopPinnedSite={handleStopPinnedExtension}
          />
        )}

      {/* Offline Banner */}
      {!isOnline && (
        <div
          role="status"
          className="fixed bottom-20 left-4 z-[60] rounded-xl border border-amber-500/35 bg-amber-950/90 px-3.5 py-2 text-xs font-medium text-amber-100 shadow-lg backdrop-blur-sm"
        >
          You are offline — messages & photos will deliver when back online.
        </div>
      )}

      {/* Profile Modal (Profile Details & Account Only) */}
      {showProfileModal && (
        <ProfileModal
          currentUser={currentUser}
          localSavedProfiles={localSavedProfiles}
          hideDeleteIcons={hideDeleteIcons}
          onClose={() => setShowProfileModal(false)}
          onCheckUsername={checkUsernameAvailable}
          onCreateProfile={createProfile}
          onSignIn={signInWithUsername}
          onUpdateProfile={handleUpdateProfile}
          onLogout={handleLogout}
          onDeleteAccount={handleDeleteAccount}
        />
      )}

      {/* Compact Settings Modal (Appearance, Alerts, Photo Privacy) */}
      {showSettingsModal && (
        <SettingsModal
          settings={imagePrivacy}
          appearance={appearance}
          currentUsername={currentUser?.username}
          hideDeleteIcons={hideDeleteIcons}
          onChangeTheme={handleChangeTheme}
          onChangeBgPreset={handleChangeBgPreset}
          onChangeFontPreset={handleChangeFontPreset}
          onToggleHideDelete={handleToggleHideDelete}
          onChange={setImagePrivacy}
          onClose={() => setShowSettingsModal(false)}
        />
      )}

      {/* Fallback Install Instructions Sheet */}
      {showInstallGuide && (
        <InstallGuideModal isIOS={isIOS} onClose={() => setShowInstallGuide(false)} />
      )}

      {/* HD Audio & Video Call Overlay */}
      {activeCall && !guestLocked && !guestErased && (
        <CallOverlay
          call={activeCall}
          minimized={callMinimized}
          localStream={localStream}
          remoteStream={remoteStream}
          muted={callMuted}
          videoOff={callVideoOff}
          speakerOn={callSpeakerOn}
          onSetMinimized={setCallMinimized}
          onAnswer={() => void answerCall()}
          onDecline={declineCall}
          onEnd={endCall}
          onToggleMuted={toggleCallMuted}
          onToggleVideo={() => void toggleCallVideo()}
          onSwitchCamera={() => void switchCallCamera()}
          onToggleSpeaker={toggleCallSpeaker}
        />
      )}

      {/* Call Status Notice */}
      {callError && (
        <div
          role="status"
          className="fixed left-1/2 top-16 z-[85] -translate-x-1/2 rounded-xl border border-rose-500/40 bg-zinc-950/92 px-4 py-2 text-xs font-medium text-rose-200 shadow-2xl backdrop-blur-md"
        >
          {callError}
        </div>
      )}
    </div>
  );
}
