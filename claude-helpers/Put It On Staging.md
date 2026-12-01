# Let Staff Test Something Before It Goes Live

Say **"put it on staging"** and I will build whatever we have been working on
onto the staging site, so staff can try it before it reaches the live site.

The live site is not touched. Nothing is merged. Nothing is released.

---

## The order things happen in

```
  we build something
          │
          ▼
  "put it on staging"   ──►   staff test it on the staging URL
          │                   (live site unchanged)
          ▼
  staff are happy
          │
          ▼
  "push to live"        ──►   PR ──► CI ──► merge ──► LIVE SITE
```

The staging URL is the same one staff already use:

**https://relationship-mapper-staging-jcrb-ajc.vercel.app**

No new link to send round.

---

## How staff know which version they are looking at

The amber banner at the top normally says **STAGING**. While a candidate is up
it says the name of the thing being tested, for example:

> ⚠ STAGING · DONATION-HISTORY-TAB — this is a testing copy of the app.
> Nothing you do here affects real records.

So if someone reports a problem, you can tell which version they were on. Worth
asking them to include that line in anything they send you.

---

## What staff should know before they start

- **Their changes are thrown away.** Staging has its own copy of the database.
  Anything they add, edit or delete there never reaches the live site.
- **Integrations are off.** No email goes out. Stripe, QuickBooks, Constant
  Contact and Zeffy all read as not connected, on purpose.
- **It still holds real donor records**, because the copy came from production.
  Treat the URL as carefully as the live one.

---

## When it goes back to normal

Staging returns to mirroring the live site:

- automatically, the next time anything is merged to `main`, or
- straight away, if you say **"put staging back"**

You do not have to remember to do this. If you forget, the next release does it.

---

## What about the database?

If the work includes a database change, staging gets that change too — so staff
are testing the real thing, screens and data shape together.

Two things follow from that:

- Staging's database is now ahead of the live one until the work is released.
  That is expected and fine.
- If we end up reworking the database change, staging's copy may need starting
  again. I will tell you if that happens; it is the "Reset from parent" step in
  `Staging Site for Staff Testing.md`, followed by `npm run db:scrub-staging`.

---

## Things this does not do

- **It does not release anything.** Staff saying yes on staging is not the same
  as you saying yes. I will still ask you before anything goes to the live site.
- **It does not skip the checks.** The normal lint / typecheck / tests / build
  still have to pass before the work can be merged.
- **It cannot touch the live site.** The script can only deploy to the staging
  project — the live one is not reachable from it.

---

## If something goes wrong

A failed staging build does not affect the live site at all. Tell me and I will
read the build log. See also `If Something Goes Wrong.md`.
