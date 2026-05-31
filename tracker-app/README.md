# Vaibhav's Tracker

A personal mobile-first tracker — smoking, meals, expenses, goals, jobs, mood.
Data lives **on your phone** (browser localStorage). No accounts, no servers, no Claude dependency.

---

## How to deploy this to `your-tracker.vercel.app` (15 minutes, one-time)

You'll need: a GitHub account, a Vercel account (both free, you can sign up with Google).

### Step 1: Get this code onto GitHub

**Easiest way — via GitHub web UI, no command line needed:**

1. Go to https://github.com and sign in (create account if needed)
2. Click the `+` icon top right → **New repository**
3. Name it `vaibhav-tracker` (or anything you like). Keep it **Public** (Vercel free tier requires public for easiest setup) OR **Private** (works fine, just one extra click on Vercel)
4. Click **Create repository**
5. On the next page, click **uploading an existing file** (link in the middle of the page)
6. Drag every file from this folder INTO the GitHub upload area:
   - `package.json`
   - `vite.config.js`
   - `index.html`
   - The `src/` folder (with `App.jsx` and `main.jsx` inside)
   - The `public/` folder (with `icon.svg` inside)
   - This `README.md`
7. Scroll down, click **Commit changes**

### Step 2: Deploy to Vercel

1. Go to https://vercel.com — sign in with your GitHub account
2. Click **Add New** → **Project**
3. Find `vaibhav-tracker` in the list, click **Import**
4. Vercel auto-detects it as a Vite app. Leave everything default.
5. Click **Deploy**
6. Wait ~30 seconds. You'll get a URL like `vaibhav-tracker.vercel.app`

That's it. Open the URL on your phone.

### Step 3: Install on your phone (PWA, looks like a real app)

**On iPhone (Safari):**
1. Open the Vercel URL in Safari
2. Tap the **share button** (square with up arrow)
3. Scroll down → **Add to Home Screen**
4. Name it "tracker", tap **Add**
5. Done — app icon now on your home screen

**On Android (Chrome):**
1. Open the Vercel URL in Chrome
2. Tap the **three-dot menu** top right
3. Tap **Add to Home Screen** (or **Install app**)
4. Confirm

The app will run full-screen, just like a real app. Your data stays in your phone's browser storage.

---

## About your data

- All data is stored in `localStorage` on the device you opened the app on.
- It does NOT sync between devices.
- It does NOT go to any server.
- If you clear browser data / cache for that site, the data is gone.
- **Use the CSV export button regularly** to back up your data.

## To update the app later

Edit the files in GitHub directly (via the web UI — click any file, then the pencil icon). When you commit, Vercel will auto-redeploy in ~30 seconds.

---

Made with care. Track honestly.
