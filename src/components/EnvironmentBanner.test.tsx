import { describe, it, expect, afterEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import EnvironmentBanner from "./EnvironmentBanner";

/**
 * The property worth protecting is the NEGATIVE one: with no
 * NEXT_PUBLIC_ENVIRONMENT_NAME set, this must render nothing at all.
 *
 * Production has no such variable, so that is what keeps a "TESTING COPY"
 * banner off the live donor site. If someone later rewrites this to detect
 * production and hide itself, these tests fail — which is the point. The
 * detection direction is the safety property, not an implementation detail.
 *
 * Rendered with renderToStaticMarkup rather than Testing Library because the
 * vitest environment is "node"; this needs no DOM and asserts on real output
 * rather than on the shape of a React element.
 */

const ORIGINAL = process.env.NEXT_PUBLIC_ENVIRONMENT_NAME;

afterEach(() => {
  if (ORIGINAL === undefined) {
    delete process.env.NEXT_PUBLIC_ENVIRONMENT_NAME;
  } else {
    process.env.NEXT_PUBLIC_ENVIRONMENT_NAME = ORIGINAL;
  }
});

describe("EnvironmentBanner", () => {
  it("renders nothing when no environment name is set", () => {
    delete process.env.NEXT_PUBLIC_ENVIRONMENT_NAME;

    expect(renderToStaticMarkup(<EnvironmentBanner />)).toBe("");
  });

  it("renders nothing when the name is set but empty", () => {
    // An empty or whitespace value is a misconfiguration, not a request for a
    // blank banner.
    process.env.NEXT_PUBLIC_ENVIRONMENT_NAME = "   ";

    expect(renderToStaticMarkup(<EnvironmentBanner />)).toBe("");
  });

  it("warns clearly when an environment name is set", () => {
    process.env.NEXT_PUBLIC_ENVIRONMENT_NAME = "staging";

    const html = renderToStaticMarkup(<EnvironmentBanner />);

    expect(html).toContain("STAGING");
    expect(html).toContain("testing copy");
    expect(html).toContain("affects real records");
  });

  it("is not hidden when printing", () => {
    // A printed staging page that looks like a real report is its own hazard,
    // so this must not pick up the print-hide class the navbar uses.
    process.env.NEXT_PUBLIC_ENVIRONMENT_NAME = "staging";

    expect(renderToStaticMarkup(<EnvironmentBanner />)).not.toContain("print-hide");
  });

  it("uses the name it is given, so another environment reads correctly", () => {
    process.env.NEXT_PUBLIC_ENVIRONMENT_NAME = "training";

    expect(renderToStaticMarkup(<EnvironmentBanner />)).toContain("TRAINING");
  });
});
