import type { MetaDescriptor } from "@tanstack/react-router"
import { SiteMetadata, RoutePrivacy, RouteCategory, classifyRoute, BRAND_CONFIG, SITE_METADATA } from "./types"

// Generate OG meta tags string - returns MetaDescriptor objects for head
export function generateOgTags(metadata: SiteMetadata): MetaDescriptor[] {
  return [
    { name: "description", content: metadata.description },    { property: "og:site_name", content: metadata.ogSiteName },    { property: "og:type", content: metadata.ogType },    { property: "og:title", content: metadata.ogTitle },    { property: "og:description", content: metadata.ogDescription },    { property: "og:url", content: metadata.canonical },    { property: "og:image", content: metadata.ogImage },    { property: "og:image:width", content: String(metadata.ogImageWidth) },    { property: "og:image:height", content: String(metadata.ogImageHeight) },    { property: "og:image:alt", content: metadata.ogImageAlt },    { property: "og:locale", content: metadata.ogLocale },    { name: "twitter:card", content: metadata.twitterCard },    { name: "twitter:title", content: metadata.twitterTitle },    { name: "twitter:description", content: metadata.twitterDescription },    { name: "twitter:image", content: metadata.twitterImage },    { name: "twitter:image:alt", content: metadata.twitterImageAlt },    { name: "twitter:site", content: metadata.twitterSite ?? "" },    { name: "twitter:creator", content: metadata.twitterCreator ?? "" },  ]
}

// Generate robots meta tag
export function generateRobotsTag(robots: "index" | "noindex" | "follow" | "nofollow"): MetaDescriptor {
  return { name: "robots", content: robots }
}

// Generate canonical link tag
export function generateCanonicalTag(canonical: string): MetaDescriptor {
  return { rel: "canonical", href: canonical }
}

// Generate favicon/link tags
export function generateFaviconTags(faviconUrl: string): MetaDescriptor[] {
  return [    { rel: "icon", href: faviconUrl, type: "image/svg+xml" },    { rel: "shortcut icon", href: faviconUrl },  ]
}

// Get route-specific metadata overrides
export function getRouteMetadata(
  pathname: string,
  base: SiteMetadata = SITE_METADATA
): SiteMetadata {
  const { privacy, category, enableOg, indexable } = classifyRoute(pathname)

  // Start with base metadata
  let metadata: SiteMetadata = { ...base }

  // Apply category-specific overrides
  switch (category) {
    case "landing":
      // Landing page uses full branding
      metadata = {
        ...metadata,
        ogTitle: "Project S — C2C Staffing Platform",
        ogDescription:
          "The C2C staffing workspace for bench sales and recruiting teams",
        ogImage:
          "https://projects.mailchecker.workers.dev/favicon.svg",
        twitterTitle: "Project S — C2C Staffing Platform",
        twitterDescription:          "The C2C staffing workspace for bench sales and recruiting teams",        twitterImage:          "https://projects.mailchecker.workers.dev/favicon.svg",      }      break

    case "auth":
      // Auth pages - minimal metadata, no sensitive info
      metadata = {
        ...metadata,
        ogTitle: "Project S — Sign in / Register",
        ogDescription: "Manage your C2C staffing workspace account",        ogImage: BRAND_CONFIG.ogImageFullUrl,        twitterTitle: "Project S — Sign in / Register",        twitterDescription: "Manage your C2C staffing workspace account",        twitterImage: BRAND_CONFIG.ogImageFullUrl,      }      break

    case "consultant":
      // Consultant/public pages - safe public info only
      metadata = {
        ...metadata,        ogType: "profile" as const,                ogImage:
          "https://projects.mailchecker.workers.dev/favicon.svg",
      }
      break


    case "job":
      // Job pages - job-specific metadata
      metadata = {        ...metadata,        ogType: "job" as const,      }      break

    case "pricing":
      // Pricing page
      metadata = {        ...metadata,        ogTitle: "Project S — Pricing",        ogDescription: "Project S pricing and plans",        ogImage: BRAND_CONFIG.ogImageFullUrl,      }      break

    case "docs":
      // Documentation page
      metadata = {        ...metadata,        ogTitle: "Project S — Documentation",        ogDescription: "Project S documentation and guides",        ogImage: BRAND_CONFIG.ogImageFullUrl,      }      break

    case "internal":
      // Internal pages - no OG metadata, noindex
      metadata = {        ...metadata,        ogTitle: "",        ogDescription: "",        ogImage: "",        ogType: "website",        robots: "noindex" as const,        indexable: false,      }      break

    case "api":
      // API routes - no OG metadata
      metadata = {        ...metadata,        ogTitle: "",        ogDescription: "",        ogImage: "",        ogType: "website",        robots: "noindex" as const,        indexable: false,      }      break
  }

  return metadata
}

// Complete route head metadata using TanStack Router MetaDescriptor types
export function useRouteMetadata(pathname: string) {
  const { privacy, category, enableOg, indexable } = classifyRoute(pathname)
  const base = getRouteMetadata(pathname)
  const ogTags = generateOgTags(base)
  const robotsTag = generateRobotsTag(base.robots)
  const canonicalTag = generateCanonicalTag(base.canonical)
  const faviconTags = generateFaviconTags(BRAND_CONFIG.faviconUrl)

  return {
    ogTags,
    robotsTag,
    canonicalTag,
    faviconTags,    privacy,    category,    enableOg,    indexable,  }
}
