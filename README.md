# Tap Tracker

A small, private web app that tracks credit card taps and shows where your money went. It runs as static files on GitHub Pages and stores each person's data in their own free Firebase project, behind a sign-in.

## What it does

- Logs card taps from the iPhone Shortcuts "Transaction" automation, and lets you add purchases by hand.
- Shows a total for each spending period, a breakdown by category, and an activity list.
- Sorts merchants into categories automatically, with your own rules and a note field for "Other".
- Keeps a saved list of cards with a default.
- Lets you choose the day each period starts, and an optional budget.
- Syncs across devices and exports or imports CSV backups.
- Tracks card payment plans (what is left, payments made), monthly fees charged to each card, and an estimate of what each card's next statement will be.
- Can be added to the iPhone home screen and opens offline.
- Optional iPhone widget (see `WIDGET.md`).

## Files

| File | Purpose |
|---|---|
| `index.html`, `style.css`, `app.js`, `insights.js` | The spending page and its Insights view |
| `plans/` | The Payment plans page (plans, statements, monthly fees, backup) |
| `cards.js` | Shared card editor (rename, credit or debit, statement closing and due days) |
| `manifest.webmanifest`, `sw.js`, `icons/` | Home screen icon, name and offline support |
| `firebase-config.js` | Your Firebase web app settings (you fill this in) |
| `firestore.rules` | Security rules to publish in Firebase |
| `SHORTCUT.md` | Setup for silent logging from an iPhone Shortcut |

## Set up your own copy

### 1. Firebase

1. Create a project at https://console.firebase.google.com on the free Spark plan.
2. **Authentication → Sign-in method → Email/Password → Enable.**
3. **Firestore Database → Create database** (production mode, a region near you).
4. **Project settings → Your apps → Web app.** Copy the config values into `firebase-config.js`.

### 2. Publish the security rules

Firestore Database → **Rules**. Replace everything with the contents of `firestore.rules`, then **Publish**. The rules let each signed-in user read and write only their own data, and they check the fields and sizes of everything saved.

### 3. Host it on GitHub Pages

1. Put the app files in a repository. GitHub Pages on a free account needs a public repository.
2. **Settings → Pages → Deploy from a branch → `main` → `/ (root)`.**
3. In Firebase, add `<your-username>.github.io` under **Authentication → Settings → Authorized domains**.

### 4. Create your account, then lock sign-ups

Open your site, create an account, then turn off **Enable create (sign-up)** under Firebase **Authentication → Settings → User actions**.

### 5. Add it to your home screen (optional)

In Safari, open your site, tap **Share → Add to Home Screen**. The home screen copy keeps its own sign-in, so sign in once there.

### 6. Log taps automatically

Follow `SHORTCUT.md`.

## Security notes

- This repository contains no personal data. Your purchases are stored in your own Firebase project, never in the repository.
- The Firebase web config in `firebase-config.js` identifies your project. It is meant to be public. Your data is protected by sign-in and the Firestore rules, not by hiding that file.
- Restrict your API key to the services the app uses (Identity Toolkit API, Token Service API, Cloud Firestore API) in the Google Cloud console under **APIs & Services → Credentials**. Don't restrict it by website, or the iPhone Shortcut will be blocked.
- Use a strong, unique password, and set a billing budget alert in Google Cloud as a safeguard.
- The Shortcut token acts as your account. Keep it private, and change your password if a phone is lost.
- `index.html` includes a content security policy so only the app's own code and Firebase can run.

## Free limits

Firestore's free tier covers 1 GiB of storage, 50,000 reads and 20,000 writes per day. Personal use stays far below that.
