# Teacher Guide

An AI platform for teachers: content generation, 3D simulations, AI chat, photo notes,
and individual student diagnostics — all in one connected workspace.

This is a real, deployable web app (Next.js). Once it's live at a URL, anyone can
open it in a browser on **any device** — phone, tablet, Mac, Windows, Linux — and
**install it like a native app** straight from the browser (no app store needed).

---

## What's real vs. what's still a demo

- **Real:** every AI feature (Content Generator, AI Chat, Photo Notes, Diagnostics)
  calls Anthropic's API through this app's own backend, using your own API key,
  which is kept private on the server and never sent to the browser.
- **Demo:** sign-in accepts any email/password — it's not a real account system.
  Data (classes, students, generated content) is saved **per device** in the
  browser's local storage, not synced across devices. If you want real multi-user
  accounts with a shared database, that's a follow-up project — ask and I can build it.

---

## 1. Get an Anthropic API key

1. Go to <https://console.anthropic.com> and create an account if you don't have one.
2. Create an API key.
3. Usage is billed to your Anthropic account based on how much the app is used
   (each generated test, chat reply, or photo-notes request is one API call).
   Check current pricing at <https://www.anthropic.com/pricing> — for a single
   classroom's worth of use this is typically a small monthly cost, but you should
   set a spending limit in the Anthropic console to be safe.

## 2. Run it locally (optional, to try it first)

Requires [Node.js](https://nodejs.org) 18 or newer.

```bash
npm install
cp .env.example .env.local
# open .env.local and paste your API key after ANTHROPIC_API_KEY=
npm run dev
```

Open <http://localhost:3000>.

## 3. Deploy it live (recommended: Vercel — free)

**Option A — fastest, no GitHub needed:**

```bash
npm install -g vercel
vercel
```

Follow the prompts (link or create a Vercel account, accept the defaults). When it
finishes, it gives you a live URL. Then add your API key:

```bash
vercel env add ANTHROPIC_API_KEY
```

Paste your key when asked, choose "Production", then redeploy so the key takes effect:

```bash
vercel --prod
```

**Option B — via GitHub (better if you'll keep making changes):**

1. Push this folder to a new GitHub repository.
2. Go to <https://vercel.com/new>, sign in, and import that repository.
3. In the "Environment Variables" step, add `ANTHROPIC_API_KEY` with your key.
4. Click Deploy. You'll get a live URL (e.g. `teacher-guide.vercel.app`), and every
   future push to GitHub redeploys it automatically.

**Alternative hosts:** this is a standard Next.js app, so Netlify, Render, and
Railway all work too — the only required step anywhere is setting the
`ANTHROPIC_API_KEY` environment variable before/after deploying.

## 4. "Download" it to any device

Once it's live at a URL, open that URL and:

- **Android (Chrome):** tap the menu (⋮) → "Add to Home screen" / "Install app".
- **iPhone/iPad (Safari):** tap the Share icon → "Add to Home Screen".
- **Windows/Mac/Linux (Chrome or Edge):** click the install icon (⊕ or a small
  monitor icon) in the address bar → "Install".

It then behaves like a real installed app: its own icon, its own window, no
browser address bar.

## 5. Project structure

```
app/
  api/claude/route.js   ← the only backend endpoint; holds your API key server-side
  layout.js              ← page shell, PWA metadata
  page.js                 ← renders the app
components/
  TeacherGuideApp.jsx    ← the entire application (nav, all views, 3D sims, chat, etc.)
  ServiceWorkerRegister.jsx
lib/
  storagePolyfill.js     ← per-device data persistence (localStorage)
public/
  manifest.json, sw.js, icons/   ← PWA install support
```

## 6. Natural next steps

- **Real accounts + cross-device sync** — replace the demo sign-in with real auth
  (e.g. NextAuth.js, Clerk, or Supabase Auth) and swap `localStorage` for a hosted
  database (e.g. Postgres via Supabase/Neon) so a teacher's data follows them
  across devices.
- **App store listings** — tools like [PWABuilder](https://www.pwabuilder.com) can
  wrap this PWA into Android/iOS store submissions if you want real app store
  listings later; that still requires developer accounts with Apple/Google.
