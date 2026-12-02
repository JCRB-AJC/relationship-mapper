# Staging Site for Staff Testing

A full copy of the app that staff can use without touching live data.

**Address:** https://relationship-mapper-staging-jcrb-ajc.vercel.app

Anyone can open it — no Vercel account needed. Staff sign in with the **same
email and password they use on the live site**, because the staging database
started as a copy of production.

## What it is for

Trying things. Practising. Training someone new. Seeing what a feature does
before it matters. Nothing done on staging reaches the live site or real
donors.

It runs **exactly the code that is live**, because it deploys from `main`, the
same branch as production. It is not a place to preview unreleased changes —
it is a place to use the real app safely.

## What is different from the live site

| | Live | Staging |
|---|---|---|
| Data | Real, in use | A copy, disposable |
| Email | Sends | **Cannot send** |
| Stripe / QuickBooks / Constant Contact / Zeffy | Connected | **Not connected** |
| Passkeys | Work | Must be set up again |
| Logging in | Password or passkey | **Password only, at first** |

Passkeys are tied to the web address, so an existing one will not work on
staging. Sign in with a password; a passkey can be registered separately there
if wanted.

Email is switched off on purpose — staging holds real names and addresses, and
a test should never put a message in a donor's inbox. Anything that tries to
send mail will show an error. That is expected, not a fault.

The integrations are disconnected on purpose too. A "Sync Now" on staging must
not reach the real Zeffy account.

## Refreshing the data

Staging drifts as people use it. To start again from a fresh copy of
production:

1. Vercel → Storage → `relationship-mapper-db` → **Open in Neon**
2. Choose the **`staging`** branch
3. **Reset from parent**

**Then run the scrub:**

```
npm run db:scrub-staging
```

A reset copies production again — including the real Zeffy and Claude
credentials. The command needs `STAGING_DATABASE_URL` and `STAGING_DB_HOST` in
`.env` (see `.env.example`), and it refuses to run against any database it
cannot positively identify as staging.

**If you forget, nothing breaks.** Two things cover you now:

- The staging site **cannot use** those credentials even while they sit in its
  database. Integrations show as "not connected" there no matter what, so
  staging can never reach the real Zeffy, QuickBooks or Stripe account.
- The scrub also runs **automatically on every staging deploy**, so the rows
  are cleared the next time anything merges to `main`.

Running it by hand is still the tidiest thing to do — it clears the rows now
rather than at the next deploy — but it is optional, and skipping it leaves you
exposed to nothing. The staging site could not use those credentials either
way.

## Things worth knowing

- **Staging still holds real people's details.** It is a copy of the live
  database, so treat the address like the live one: do not post it publicly,
  and do not hand out logins casually. "Not production" is not "not sensitive".
- **It updates itself.** Every change merged to `main` deploys to staging as
  well as to the live site, usually within a couple of minutes.
- **It cannot affect the live site.** Separate database branch, separate
  secrets. A staging login is not valid on the live site, and staging cannot
  decrypt anything the live site encrypted.
- **Database changes apply automatically.** Staging runs its own migrations
  when it deploys, so its structure keeps up with the live site.

## If something looks wrong

Check whether the live site has the same problem. If it does, it is a real bug
— staging runs identical code. If only staging has it, suspect the deliberate
differences above: no email, no integrations, a stale copy of the data.

To put staging back to a known state, reset it from parent and run the scrub.
Nothing on staging is worth preserving.
