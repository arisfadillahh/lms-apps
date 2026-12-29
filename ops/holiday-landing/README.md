# Holiday Class · WhatsApp-first review

WhatsApp-first revision dated 27 December 2026. Docker container `holiday-class-preview2` serves `/holiday-class/` from the read-only mount `/root/holiday-class-preview2`. The LMS release script does not publish these files. The old Next.js `/holidayclas2026` has a different source.

## Links and content

- Public landing [https://lms.clev.io/holiday-class/](https://lms.clev.io/holiday-class/) keeps `#program`, `#jadwal`, `#harga`, `#faq`. The six fixed WhatsApp links go straight to `api.whatsapp.com/send/?phone=6285117143238` with the Holiday Class message in `text`. Keep the static links and the exact URL check in `meta-tracking-v5.js` in sync. The standalone registration page still uses v4. No public registration button is required.
- CS continues to send [https://lms.clev.io/holiday-class/?daftar=1](https://lms.clev.io/holiday-class/?daftar=1). The `#daftar` alias also works. `kelas` is 1–12. `program` and `batch` are zero-based indices into the API catalogue. Example `?daftar=1&kelas=6&program=1&batch=4`. Do not reindex after filtering.
- `holiday-v1.js` picks the page before paint. The legacy link mounts the main section from `daftar.html` without rewriting the URL or clicking a button. The document also works independently. Both use the same API, bundle and Open Code rules, invoice destination and required participation consent.
- The schedule closes at the end of H−1 in Jakarta as described in `clevio-wa-ai/src/knowledge/holiday-class.md`. The API still resolves retries of committed requests before checking the deadline. The public catalogue has no seat counts. Confirm availability in chat. Show three-class packages only when three distinct, non-overlapping programmes fit.
- Project examples are the existing public gallery assets. No new endorsements, student attributions or claims of available seats. The admin fee comes from `src/lib/invoicePaymentMethods.ts`. Recheck its amount before publication if payment settings change.
- The live v8 form and promo rules match commit `d7602d3`. Its server discount and tests are preserved on this branch. The past promotion stays inactive outside its configured day. Older versioned static files must remain available for cached pages and rollback.

## Measurement contract

The Clevio Innovator Camp Pixel is `710028324574763`. The existing measurement preference is independent of the mandatory registration checkbox. Respect opt-out across tabs and disable measurement when preference storage is blocked.

| Event | Trigger | Exclusions |
| --- | --- | --- |
| PageView | Once per measured document | In-page anchors, modals, preference changes and choosing classes |
| Contact | One trusted activation of an allowlisted WhatsApp link | Opening a form, scripted clicks, chat delivery or student enrolment |
| CompleteRegistration | New order accepted with a valid same-origin invoice and canonical event ID | Validation/API errors, returning an existing order and duplicate callbacks |
| InitiateCheckout | Payment instructions successfully issued | Opening an invoice, picking a method, failed instructions or regeneration of the same checkout |
| Purchase | Confirmed paid webhook through the existing server flow | All browser navigation, including viewing paid status |

`pixel-v1.html` runs the Pixel in a script-only sandbox with no referrer. It receives only fixed event fields and the canonical registration identifier. The clean measurement URLs use `?view=landing` and `?view=registration`. Check exact-URL audiences if any are configured in Ads Manager. Contact parameters are limited to `contact_method`, `content_name`, `cta_position`. No contact form or query values are forwarded. Campaign data for the order stays on the first-party side. Existing CAPI matching data governed by the measurement preference (including the hashed phone, browser identifiers and network metadata) is separate from event parameters.

The browser uses the same event ID as the server outbox. A blocked registration Pixel leaves a session marker for the invoice to retry. The invoice sandbox uses `/holiday-measurement` and keeps its bearer token out of measurement. A successful browser acknowledgement suppresses repeated delivery in the same session. A local SDK invocation does not prove ingestion by Meta.

## Reproducible local checks

Use the project Node runtime from the repository root.

- `node scripts/qa-holiday-landing.mjs` exercises the real static files with intercepted API, Pixel and WhatsApp requests. Set `HOLIDAY_ASSET_ROOT` to an existing local copy of the static directory containing `assets/` and `projects/` for full visual checks. Set `HOLIDAY_QA_OUT` to save screenshots and a report. Set `QA_WEBKIT=1` for WebKit.
- `npx vitest run src/lib/__tests__/holiday` covers order rules, consent, server and browser event IDs, queued events and replay.
- `node scripts/qa-holiday-funnel.mjs` exercises the local Next production build with local database and payment fixtures. Use local-only build values, `NEXTAUTH_URL=http://localhost:3210` and `NEXT_PUBLIC_META_PIXEL_ID=710028324574763`. No real payment, registration or message is needed.

## Publication gate

No release until the owner reviews and approves. This revision has no new database migration. Check the existing Holiday prerequisites in `docs/holiday-funnel-release-checklist.md` and reconcile the LMS changes against the current release without publishing unrelated branch changes.

1. Inspect the current live source read-only.
   - `node scripts/verify-holiday-landing-hashes.mjs https://lms.clev.io/holiday-class/ --baseline`
   - Compare `docker inspect holiday-class-preview2` mount source with `/root/holiday-class-preview2`.
   - The checker pins all seven live text files seen on 27 December, including `preview2-v4.js`, `registration-v8.js` and `meta-tracking-v3.js`.
   - If any baseline hash differs, stop, capture the changed source and review it. Do not overwrite newer work.
2. On the VPS, create a unique rollback directory outside the served mount, e.g. `/root/holiday-class-rollbacks/<approved-SHA>-<timestamp>/`. Copy the current `index.html`, JS and CSS into it, preserving filenames. Save their SHA-256 manifest. Do not touch `assets/`, `projects/`, LMS releases, `.env` or WhatsApp authentication.
3. Upload only candidate text files into a **staging directory** outside the served mount. Compare uploaded SHA-256 hashes with the local candidate. No `rsync --delete` and no directory replacement.
4. After approval, stage `holiday-v1.js`, `preview2-v5.js`, `preview2-v10.css`, `registration-v9.js`, `registration-v3.css`, `meta-tracking-v4.js`, `meta-tracking-v5.js`, `pixel-v1.html`, and `daftar.html` before the index. Verify that unchanged `meta-tracking-v1.css` matches. Retain old files and the existing media directories.
5. Copy the staged candidate index to a temporary file **in the served directory**, verify its hash, then atomically rename it to `index.html`. This avoids exposing an index that references scripts not uploaded yet. Preserve normal readable file permissions.
6. Run `node scripts/verify-holiday-landing-hashes.mjs https://lms.clev.io/holiday-class/` without `--baseline`. All candidate HTML, CSS and script hashes must match. A mismatch exits 2. Request failures exit 1. The script performs only GETs and local reads, never deployment.
7. Check mobile/desktop and browser console, register only in the approved Sandbox/staging flow, and verify event IDs in Meta Test Events. Confirm ordinary LMS paths are still served by LMS, not the static container. Record the final SHA, timestamp and hash report.

### Rollback

1. Do not run migration rollbacks or modify invoice data to revert landing code.
2. Verify the saved baseline index and its referenced scripts still match the rollback manifest. If an old script was accidentally replaced, restore that exact backed-up file **before** the index.
3. Copy the backup `index.html` to a temporary file beside the served index and atomically rename it. This restores the old script references. Leave previously versioned assets in place for cached documents. If the standalone registration page needs to be withdrawn, restore its captured predecessor or remove only its newly introduced entry point.
4. Run the read-only checker with `--baseline` and verify the original seven hashes. If rolling back to a newer approved snapshot rather than this captured baseline, compare against that snapshot's manifest instead.
5. Recheck `/holiday-class/`, a public invoice and `/login`. Do not restart unrelated containers or change proxy routes. LMS code rollback, if needed, uses its own release workflow separately.
