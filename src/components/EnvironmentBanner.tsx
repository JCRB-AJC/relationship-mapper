/**
 * A warning strip shown on non-production copies of the app, so nobody mistakes
 * the staging site for the live one.
 *
 * Driven by NEXT_PUBLIC_ENVIRONMENT_NAME, which is set ONLY on staging. The
 * check is deliberately opt-IN: with no variable there is no banner, so
 * production — which has no such variable — cannot display one. The opposite
 * design ("show it unless this looks like production") fails the dangerous
 * way, putting a TESTING banner across the live donor site the moment the
 * detection is wrong.
 *
 * Rendered above the navbar in the root layout, so it appears on every page
 * including the login screen — staff should see it before they sign in, not
 * after.
 *
 * Deliberately not dismissible, and deliberately not hidden when printing: a
 * printed page from staging that looks like a real report is its own hazard.
 */
export default function EnvironmentBanner() {
  const name = process.env.NEXT_PUBLIC_ENVIRONMENT_NAME?.trim();

  if (!name) return null;

  return (
    <div
      role="status"
      // Deliberately NOT sticky. A pinned banner stays put while the navbar
      // scrolls up underneath it, catching the menu half-covered and making
      // it unreadable. Normal flow means it can never overlap anything.
      //
      // The height is fixed (h-10) rather than derived from the text, because
      // globals.css offsets the landing page's fixed nav by exactly this
      // amount — see --env-banner-height. A banner that changed height would
      // silently misalign that nav.
      className="flex h-10 items-center justify-center bg-amber-400 px-4 text-center text-sm font-semibold text-amber-950 border-b border-amber-600"
    >
      <span aria-hidden="true" className="mr-2">
        ⚠
      </span>
      {name.toUpperCase()} — this is a testing copy of the app. Nothing you do
      here affects real records.
    </div>
  );
}
