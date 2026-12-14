# iPhone widget: spent and still owed

A small widget for your Home Screen or Lock Screen that shows this period's spending and what you still owe on your payment plans, without opening the app.

**How it works:** whenever you open the app, it saves two small numbers in your private database (a summary). The widget signs in as you, reads that summary and shows it. Nothing else is read.

**Good to know**
- The numbers are as fresh as the last time you opened the app. Taps are filed by the app when it opens, so open it once after you pay and the widget catches up. "Spent" refreshes when the spending page is open, and "Still owed" when the Payment plans page is open.
- The sign-in token inside the widget acts as your account. Keep the script private, like the Shortcut.

## Option A: a real widget (Scriptable)

Scriptable is a free app from the App Store that runs small scripts and can show them as widgets. A normal Shortcut cannot draw a widget with live numbers.

1. Install **Scriptable**, open it, tap **+** and paste the script below. Name it **Tap Tracker**.
2. Replace the four values at the top:
   - `YOUR_API_KEY`: the `apiKey` in your `firebase-config.js`
   - `YOUR_PROJECT_ID`: the `projectId` in the same file
   - `YOUR_USER_ID` and `YOUR_TOKEN`: in the app, **Settings → Silent logging**, tap **Copy user ID** and **Copy token**, then paste each one
3. Tap the play button to test. A medium widget preview should show your numbers.
4. Long press your Home Screen, tap **+**, choose **Scriptable**, pick a size, then tap the new widget, choose **Edit Widget** and set **Script** to Tap Tracker.

Tip: paste the script instead of typing it, because iOS can turn straight quotes into curly ones.

```js
// Tap Tracker widget for the Scriptable app
const API_KEY = "YOUR_API_KEY";
const PROJECT = "YOUR_PROJECT_ID";
const UID = "YOUR_USER_ID";
const REFRESH_TOKEN = "YOUR_TOKEN";

const money = n => (n == null || isNaN(n) ? "-" : new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD" }).format(n));

async function idToken() {
  const r = new Request("https://securetoken.googleapis.com/v1/token?key=" + API_KEY);
  r.method = "POST";
  r.headers = { "Content-Type": "application/x-www-form-urlencoded" };
  r.body = "grant_type=refresh_token&refresh_token=" + encodeURIComponent(REFRESH_TOKEN);
  const j = await r.loadJSON();
  if (!j.id_token) throw new Error("Sign-in failed. Check the token.");
  return j.id_token;
}

async function load() {
  const r = new Request("https://firestore.googleapis.com/v1/projects/" + PROJECT + "/databases/(default)/documents/users/" + UID + "/summary/now");
  r.headers = { Authorization: "Bearer " + (await idToken()) };
  const j = await r.loadJSON();
  if (j.error) throw new Error(j.error.message || "Could not read your numbers.");
  const f = j.fields || {};
  const num = k => (f[k] ? Number(f[k].doubleValue !== undefined ? f[k].doubleValue : f[k].integerValue) : null);
  const str = k => (f[k] ? f[k].stringValue : "");
  return { spent: num("spent"), period: str("period"), owed: num("owed"), billed: num("billed"), nextDue: str("nextDue"), at: Math.max(num("spentAt") || 0, num("owedAt") || 0) };
}

function ago(ms) {
  if (!ms) return "";
  const m = Math.round((Date.now() - ms) / 60000);
  return m < 60 ? m + " min ago" : m < 1440 ? Math.round(m / 60) + " h ago" : Math.round(m / 1440) + " d ago";
}

function build(d, err) {
  const w = new ListWidget();
  w.backgroundColor = new Color("#0D1014");
  w.setPadding(14, 16, 12, 16);
  const muted = new Color("#8B93A1");
  const line = (text, size, bold, color) => {
    const t = w.addText(text);
    t.font = bold ? Font.boldSystemFont(size) : Font.systemFont(size);
    t.textColor = color || Color.white();
    t.minimumScaleFactor = 0.6;
    t.lineLimit = 1;
    return t;
  };
  if (err) { line("Tap Tracker", 13, true); w.addSpacer(6); line(err, 12, false, muted).lineLimit = 4; return w; }
  line("Spent" + (d.period ? ", " + d.period : ""), 11, false, muted);
  line(money(d.spent), 26, true);
  w.addSpacer(8);
  line("Still owed on plans", 11, false, muted);
  line(money(d.owed), 22, true);
  if (config.widgetFamily !== "small") {
    w.addSpacer(8);
    if (d.billed > 0) line("Billed on cards: " + money(d.billed), 12, false);
    if (d.nextDue) line("Next payment: " + d.nextDue, 12, false);
  }
  w.addSpacer();
  line("Updated " + ago(d.at), 10, false, muted);
  w.refreshAfterDate = new Date(Date.now() + 30 * 60 * 1000);
  return w;
}

let data = null, error = "";
try { data = await load(); } catch (e) { error = String(e.message || e); }
const widget = build(data, error);
if (config.runsInWidget) Script.setWidget(widget); else await widget.presentMedium();
Script.complete();
```

## Option B: a Shortcut (no extra app)

A Shortcut cannot show a live widget, but it can show the numbers when you tap it, ask Siri, or press the Action Button.

1. New Shortcut. Add **Get Contents of URL** exactly like step 2 of `SHORTCUT.md` (the token request), then **Get Dictionary Value** for `id_token`.
2. Add **Get Contents of URL**:
   - URL: `https://firestore.googleapis.com/v1/projects/YOUR_PROJECT_ID/databases/(default)/documents/users/YOUR_USER_ID/summary/now`
   - Method **GET**. Add a header: `Authorization` = `Bearer ` followed by the `id_token` variable.
3. Add **Get Dictionary Value** for `fields`, then again for `spent`, then for `doubleValue` (use `integerValue` if it is a whole number). Do the same for `owed`.
4. Add **Show Notification** with text like `Spent SPENT, still owed OWED`, using those variables.
5. Add it to the Home Screen, or set it to the Action Button or Back Tap in Settings.

## If something does not show

- "Sign-in failed": the token is wrong or was reset. Copy a fresh one from Settings.
- "Missing or insufficient permissions": publish the latest `firestore.rules`.
- Empty numbers: open the spending page and the Payment plans page once, so the app saves the summary.
