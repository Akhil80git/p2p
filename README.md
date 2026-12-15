# BlinkQR — Direct QR Chat PWA

Instant peer-to-peer WebRTC & GunDB chat opened directly by scanning a QR code, installable as a Progressive Web App (PWA) with offline queuing, optional Web Push notifications, and a built-in Extension browser with a persistent floating mini-player.

## Features

- **Instant QR Connect**: Start direct peer-to-peer WebRTC text, photo, and voice chats by scanning a QR code.
- **PWA Ready**: Offline app shell caching via Workbox (`vite-plugin-pwa`), standalone mobile/desktop install support, hardware Back gesture navigation, and background delivery worker (`sw-delivery.js`).
- **Web Push Support**: Optional VAPID push notifications via `/api/push-config` and `/api/send-push` (compatible with both Node/Express and Vercel Serverless Functions).
- **Extension Tab & Floating Mini-Player**: Embed custom web tools or music/video sites and minimize them into a draggable corner mini-player that stays active across app tabs.

## Getting Started

```bash
npm install
npm run dev
```

The development server runs on `http://localhost:3000`.

## Production Build & Run

```bash
npm run build
NODE_ENV=production npm start
```

## Environment Variables

Copy `.env.example` to `.env` if you want to enable optional Web Push notifications:

- `VAPID_PUBLIC_KEY` — Public VAPID key for Web Push
- `VAPID_PRIVATE_KEY` — Private VAPID key for Web Push
- `VAPID_SUBJECT` — Contact URI (e.g. `mailto:notifications@example.com`)
