import { and, desc, eq, sql } from "drizzle-orm";

import { db } from "@/db";
import { candidate, requirement } from "@/db/schema";

export type SitemapEntry = {
  path: string;
  lastModified?: Date | string | null;
};

export type PublicJobSitemapRow = {
  id: string;
  slug?: string | null;
  updatedAt?: Date | string | null;
};

/** Static public pages, in sitemap order. No lastmod: their content has no server timestamp. */
export const STATIC_SITEMAP_PATHS = [
  "/",
  "/jobs",
  "/all-candidates",
  "/about",
  "/pricing",
  "/contact",
  "/terms",
  "/privacy",
] as const;

export const SITEMAP_CACHE_CONTROL = "public, max-age=3600";

const MAX_PUBLIC_JOB_ENTRIES = 10_000;

export function staticSitemapEntries(): SitemapEntry[] {
  return STATIC_SITEMAP_PATHS.map((path) => ({ path }));
}

/** Trimmed, with no trailing slash to duplicate when a path is appended. */
export function normalizeBaseUrl(baseUrl: string): string {
  return baseUrl.trim().replace(/\/+$/, "");
}

function normalizePath(path: string): string {
  const trimmed = path.trim();
  if (!trimmed) return "/";
  return trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
}

function toValidDate(value: Date | string | null | undefined): Date | null {
  if (value == null || value === "") return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/**
 * Dedupe by path, first occurrence wins (order preserved). A later duplicate
 * may only fill in a lastmod the first occurrence was missing.
 */
export function dedupeSitemapEntries(
  entries: readonly SitemapEntry[],
): SitemapEntry[] {
  const byPath = new Map<string, SitemapEntry>();
  for (const entry of entries) {
    const path = normalizePath(entry.path);
    const existing = byPath.get(path);
    if (!existing) {
      byPath.set(path, { ...entry, path });
    } else if (
      !toValidDate(existing.lastModified) &&
      toValidDate(entry.lastModified)
    ) {
      byPath.set(path, { ...existing, lastModified: entry.lastModified });
    }
  }
  return [...byPath.values()];
}

function toAbsoluteUrl(path: string, baseUrl: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  const cleanPath = normalizePath(path);
  const base = normalizeBaseUrl(baseUrl);
  return base ? `${base}${cleanPath}` : cleanPath;
}

export function buildSitemapXml(
  entries: readonly SitemapEntry[],
  baseUrl: string,
): string {
  const urls = dedupeSitemapEntries(entries).map((entry) => {
    const loc = escapeXml(toAbsoluteUrl(entry.path, baseUrl));
    const lastModified = toValidDate(entry.lastModified);
    const lastmod = lastModified
      ? `<lastmod>${lastModified.toISOString()}</lastmod>`
      : "";
    return `  <url><loc>${loc}</loc>${lastmod}</url>`;
  });
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...urls,
    "</urlset>",
    "",
  ].join("\n");
}

export function buildRobotsTxt(baseUrl: string): string {
  const base = normalizeBaseUrl(baseUrl);
  const sitemap = base ? `${base}/sitemap.xml` : "/sitemap.xml";
  return [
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
    `Sitemap: ${sitemap}`,
    "",
  ].join("\n");
}

export async function listPublicConsultantSitemapEntries(): Promise<SitemapEntry[]> {
  const rows = await db
    .select({ id: candidate.id, updatedAt: candidate.updatedAt })
    .from(candidate)
    .where(sql`${candidate.publicVisibleAt} IS NOT NULL`)
    .orderBy(desc(candidate.updatedAt))
    .limit(MAX_PUBLIC_JOB_ENTRIES);
  return dedupeSitemapEntries(rows.map((row) => ({
    path: `/consultants/${encodeURIComponent(row.id)}`,
    lastModified: row.updatedAt,
  })));
}

/** Slug when the backfill has run, else the id — the /jobs/$slug detail accepts both. */
export function publicJobPath(row: PublicJobSitemapRow): string {
  const slug = row.slug?.trim();
  const segment = slug ? slug : row.id;
  return `/jobs/${encodeURIComponent(segment)}`;
}

export async function listPublicJobSitemapEntries(): Promise<SitemapEntry[]> {
  const rows = await db
    .select({
      slug: requirement.slug,
      id: requirement.id,
      updatedAt: requirement.updatedAt,
    })
    .from(requirement)
    .where(
      and(eq(requirement.isPublic, true), eq(requirement.status, "open")),
    )
    .orderBy(desc(requirement.updatedAt))
    .limit(MAX_PUBLIC_JOB_ENTRIES);
  return dedupeSitemapEntries(rows.map((row) => ({
    path: publicJobPath(row),
    lastModified: row.updatedAt,
  })));
}

/**
 * Request origin, falling back to BETTER_AUTH_URL when the request URL has
 * no usable origin (e.g. a relative URL in tests or a same-process call).
 */
export function resolveSitemapBaseUrl(
  requestUrl: string,
  env: { BETTER_AUTH_URL?: string | undefined } = process.env,
): string {
  try {
    const origin = new URL(requestUrl).origin;
    if (origin && origin !== "null") return normalizeBaseUrl(origin);
  } catch {
    // fall through to the env fallback
  }
  const fallback = env.BETTER_AUTH_URL?.trim();
  return fallback ? normalizeBaseUrl(fallback) : "";
}

export async function sitemapResponse(
  request: Request,
  deps: {
    listJobs?: () => Promise<SitemapEntry[]>;
    listConsultants?: () => Promise<SitemapEntry[]>;
    env?: { BETTER_AUTH_URL?: string | undefined };
  } = {},
): Promise<Response> {
  const baseUrl = resolveSitemapBaseUrl(request.url, deps.env);
  let jobs: SitemapEntry[] = [];
  try {
    jobs = await (deps.listJobs ?? listPublicJobSitemapEntries)();
  } catch {
    // A sitemap with the static pages beats a 500 for crawlers; /jobs stays
    // discoverable through the site itself while the query is unavailable.
    jobs = [];
  }
  let consultants: SitemapEntry[] = [];
  try {
    consultants = await (deps.listConsultants ?? listPublicConsultantSitemapEntries)();
  } catch {
    consultants = [];
  }
  const xml = buildSitemapXml([...staticSitemapEntries(), ...jobs, ...consultants], baseUrl);
  return new Response(xml, {
    headers: {
      "content-type": "application/xml; charset=utf-8",
      "cache-control": SITEMAP_CACHE_CONTROL,
    },
  });
}

export function robotsResponse(
  request: Request,
  env: { BETTER_AUTH_URL?: string | undefined } = process.env,
): Response {
  const baseUrl = resolveSitemapBaseUrl(request.url, env);
  return new Response(buildRobotsTxt(baseUrl), {
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": SITEMAP_CACHE_CONTROL,
    },
  });
}
