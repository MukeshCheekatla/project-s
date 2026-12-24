import { describe, expect, it } from "vitest";

import {
  buildRobotsTxt,
  buildSitemapXml,
  dedupeSitemapEntries,
  publicJobPath,
  resolveSitemapBaseUrl,
  robotsResponse,
  sitemapResponse,
  staticSitemapEntries,
} from "./sitemap";

describe("buildSitemapXml", () => {
  it("builds a urlset with absolute locs and no duplicated slash", () => {
    const xml = buildSitemapXml(
      [{ path: "/jobs" }, { path: "pricing" }],
      "https://example.com///",
    );
    expect(xml).toContain(
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    );
    expect(xml).toContain("<loc>https://example.com/jobs</loc>");
    expect(xml).toContain("<loc>https://example.com/pricing</loc>");
    expect(xml).not.toContain("example.com//jobs");
    expect(xml.endsWith("</urlset>\n")).toBe(true);
  });

  it("escapes XML-special characters in locs", () => {
    const xml = buildSitemapXml(
      [{ path: "/jobs/a&b<c>d\"e'f" }],
      "https://example.com",
    );
    expect(xml).toContain(
      "<loc>https://example.com/jobs/a&amp;b&lt;c&gt;d&quot;e&apos;f</loc>",
    );
    expect(xml).not.toContain("/jobs/a&b<");
  });

  it("emits lastmod only for valid dates", () => {
    const xml = buildSitemapXml(
      [
        { path: "/jobs/a", lastModified: new Date("2026-01-02T03:04:05Z") },
        { path: "/jobs/b", lastModified: "2026-02-03" },
        { path: "/jobs/c", lastModified: "not-a-date" },
        { path: "/jobs/d", lastModified: null },
        { path: "/jobs/e" },
      ],
      "https://example.com",
    );
    expect(xml).toContain("<lastmod>2026-01-02T03:04:05.000Z</lastmod>");
    expect(xml).toContain("<lastmod>2026-02-03T00:00:00.000Z</lastmod>");
    expect(xml.match(/<lastmod>/g)).toHaveLength(2);
  });

  it("dedupes by path, filling a missing lastmod from a later duplicate", () => {
    const xml = buildSitemapXml(
      [
        { path: "/jobs" },
        { path: "/jobs" },
        { path: "/jobs/a" },
        { path: "/jobs/a", lastModified: "2026-01-02" },
      ],
      "https://example.com",
    );
    expect(xml.match(/<url>/g)).toHaveLength(2);
    expect(xml).toContain("<loc>https://example.com/jobs/a</loc>");
    expect(xml).toContain("<lastmod>2026-01-02T00:00:00.000Z</lastmod>");
    expect(dedupeSitemapEntries([
      { path: "/x" },
      { path: "x" },
      { path: "/x" },
    ])).toHaveLength(1);
  });
});

describe("static entries", () => {
  it("lists the public pages without lastmod", () => {
    expect(staticSitemapEntries().map((e) => e.path)).toEqual([
      "/",
      "/jobs",
      "/all-candidates",
      "/about",
      "/pricing",
      "/contact",
      "/terms",
      "/privacy",
    ]);
  });
});

describe("publicJobPath", () => {
  it("prefers slug, falls back to id (including blank slug)", () => {
    expect(publicJobPath({ id: "42", slug: "senior-java-dev" })).toBe(
      "/jobs/senior-java-dev",
    );
    expect(publicJobPath({ id: "42", slug: null })).toBe("/jobs/42");
    expect(publicJobPath({ id: "42", slug: "  " })).toBe("/jobs/42");
    expect(publicJobPath({ id: "42" })).toBe("/jobs/42");
  });

  it("url-encodes the segment", () => {
    expect(publicJobPath({ id: "a b/c" })).toBe("/jobs/a%20b%2Fc");
  });
});

describe("buildRobotsTxt", () => {
  it("allows all and points at the sitemap", () => {
    expect(buildRobotsTxt("https://example.com/")).toBe(
      [
        "User-agent: *",
        "Allow: /",
        "Disallow: /api/",
        "Disallow: /dashboard",
        "Disallow: /my-candidates",
        "Disallow: /my-jobs",
        "Disallow: /candidates",
        "Disallow: /matches",
        "Disallow: /submissions",
        "Disallow: /interviews",
        "Disallow: /alerts",
        "Disallow: /activity",
        "Disallow: /team",
        "Disallow: /billing",
        "Disallow: /onboarding",
        "",
        "Sitemap: https://example.com/sitemap.xml",
        "",
      ].join("\n"),
    );
  });
});

describe("resolveSitemapBaseUrl", () => {
  it("uses the request origin first", () => {
    expect(
      resolveSitemapBaseUrl("https://jobs.example.com/sitemap.xml", {
        BETTER_AUTH_URL: "https://auth.example.com",
      }),
    ).toBe("https://jobs.example.com");
  });

  it("falls back to BETTER_AUTH_URL for a relative request URL", () => {
    expect(
      resolveSitemapBaseUrl("/sitemap.xml", {
        BETTER_AUTH_URL: "https://auth.example.com/",
      }),
    ).toBe("https://auth.example.com");
  });
});

describe("response handlers", () => {
  it("sitemapResponse serves static + injected jobs with xml/cache headers", async () => {
    const response = await sitemapResponse(
      new Request("https://example.com/sitemap.xml"),
      {
        listJobs: async () => [
          { path: "/jobs", lastModified: "2026-01-02" },
          { path: publicJobPath({ id: "7", slug: "go-dev" }), lastModified: "2026-01-03" },
        ],
      },
    );
    expect(response.headers.get("content-type")).toContain("application/xml");
    expect(response.headers.get("cache-control")).toBe("public, max-age=3600");
    const body = await response.text();
    // static /jobs wins the dedupe slot but keeps the filled lastmod
    expect(body.match(/<url>/g)).toHaveLength(9);
    expect(body).toContain("<loc>https://example.com/jobs/go-dev</loc>");
    expect(body).toContain("<loc>https://example.com/contact</loc>");
  });

  it("sitemapResponse still serves static pages when the job query fails", async () => {
    const response = await sitemapResponse(
      new Request("https://example.com/sitemap.xml"),
      {
        listJobs: async () => {
          throw new Error("db down");
        },
      },
    );
    expect(response.status).toBe(200);
    const body = await response.text();
    expect(body.match(/<url>/g)).toHaveLength(8);
    expect(body).toContain("<loc>https://example.com/</loc>");
  });

  it("robotsResponse serves plain-text robots with cache header", async () => {
    const response = robotsResponse(
      new Request("https://example.com/robots.txt"),
    );
    expect(response.headers.get("content-type")).toContain("text/plain");
    expect(response.headers.get("cache-control")).toBe("public, max-age=3600");
    const body = await response.text();
    expect(body).toBe(buildRobotsTxt("https://example.com"));
    expect(body).toContain("Disallow: /billing");
  });
});
