# PixelForge — Production Launch Checklist

Use this checklist before directing real paying clients to the live website.

## Already Completed in Code
- [x] Supabase Public Signup OFF (confirmed by owner on `ywuonhlgdhkwbygkpoza`)
- [x] `vercel.json` fixed for `work.html` preview iframe (`SAMEORIGIN` + `frame-src 'self'` + `frame-ancestors 'self'`) and Cloudflare Turnstile CSP
- [x] Dev/DB files blocked on ALL hosts via `.vercelignore` (Vercel), `_redirects` (Netlify/Cloudflare Pages), `.htaccess` (Apache/cPanel), and `vercel.json` redirects
- [x] Branded `1200×630` `assets/og-image.jpg` generated for WhatsApp/Instagram/LinkedIn link previews
- [x] Multi-layer bot protection (`antibot.js`) on `order.html`, `contact.html`, and `track.html` (honeypot + timing trap + burst cooldown + optional Cloudflare Turnstile auto-mount)
- [x] Printable A4 PDF Payment Receipt (`receipt.js`) added on both `track.html` (client side) and `payments.html` (admin side)
- [x] `config.js` cleaned (removed `rzp_test_REPLACE_WITH_YOUR_KEY` and generic empty `instagram.com/`/`github.com/` placeholder URLs)
- [x] All 10 admin HTML pages verified to have `<meta name="robots" content="noindex, nofollow">`

## Manual Items Required Before Taking Live Orders
1. **Buy & connect your domain** — replace `https://your-domain.com` across HTML canonical/OG tags, `index.html` JSON-LD, `robots.txt`, `sitemap.xml`, and `schema.sql` (`track_url`).
2. **EmailJS key rotation & Vault** — rotate the old EmailJS private key from commit `e7c2a53`, store the new key in Supabase Vault as `emailjs_access_token`, and create distinct EmailJS templates for admin vs client notifications in `config.js`.
3. **Real business email & social links** — update `CONFIG.EMAIL` and `CONFIG.SOCIALS` in `config.js` (or via Admin → Settings / Content).
4. **Optional Cloudflare Turnstile CAPTCHA** — create a free Turnstile widget for your domain and paste the public Site Key into `CONFIG.TURNSTILE_SITE_KEY` in `config.js` (widget renders automatically on forms).
5. **Analytics & Search Console** — add GA4 snippet and submit `sitemap.xml` in Google Search Console.
6. **Git backup & deploy** — commit all changes to Git before deploying.

## Mandatory Live End-to-End Mobile Test (Run on Real Phone After Deploy)
1. Open `https://<your-domain>/order.html` → place a test order (₹999 plan) with resume upload.
2. Verify redirect to `thank-you.html` with Tracking ID and confirm admin receives notification.
3. Open `leads.html` → set status to **Demo ready**, add live Demo URL, keep `Advance paid` **unticked**, click Save.
4. Open `track.html` on phone → search Tracking ID + Email → verify **₹499.50 QR** appears, PhonePe link opens cleanly, and submit a test 12-digit UTR.
5. Open `payments.html` → verify pending UTR appears → click **Verify & Mark Paid** → check **Receipt** button opens clean PDF receipt.
6. Refresh `track.html` on phone → verify **50% Advance · Verified ✅** and **📄 Advance Receipt** download works.
7. Set status to **Approved**, verify Final 50% QR appears, repeat verification → confirm **Live & Complete** badge.
8. Open `work.html` → tap **Preview** button on a card → verify live iframe loads cleanly on production (not blocked by CSP).
9. Delete the test lead & payment row after verification.
