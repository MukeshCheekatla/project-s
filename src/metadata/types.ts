// Route classification for metadata policy
export type RoutePrivacy = "public" | "authenticated" | "internal" | "api"

export type RouteCategory =
  | "landing"
  | "auth"
  | "employer"
  | "consultant"
  | "job"
  | "pricing"
  | "docs"
  | "settings"
  | "reports"
  | "teams"
  | "activity"
  | "requirements"
  | "submissions"
  | "interviews"
  | "hotlists"
  | "profile"
  | "invite"
  | "reset-password"
  | "terms"
  | "privacy"
  | "about"
  | "internal"
  | "api"

export interface SiteMetadata {
  title: string
  description: string
  siteName: string
  // Open Graph
  ogTitle: string
  ogDescription: string
  ogType: "website" | "article" | "profile" | "job" | "product"
  ogSiteName: string
  ogLocale: string
  ogImage: string
  ogImageWidth: number
  ogImageHeight: number
  ogImageAlt: string
  // Twitter Cards
  twitterCard: "summary" | "summary_large_image" | "app" | "player"
  twitterTitle: string
  twitterDescription: string
  twitterImage: string
  twitterImageAlt: string
  twitterSite: string | null
  twitterCreator: string | null
  // Canonical
  canonical: string
  // Robots
  robots: "index" | "noindex" | "follow" | "nofollow"
  // OG enable/visibility
  enableOg: boolean
  indexable: boolean
}

// Base site configuration from repository
export const SITE_METADATA: SiteMetadata = {
  title: "Project S",
  description: "C2C staffing workspace for bench sales and recruiting teams",
  siteName: "Project S",
  ogTitle: "Project S — C2C Staffing Platform",
  ogDescription: "The C2C staffing workspace for bench sales and recruiting teams",
  ogType: "website",
  ogSiteName: "Project S",
  ogLocale: "en_US",
  ogImage: "https://projects.mailchecker.workers.dev/favicon.svg",
  ogImageWidth: 1200,
  ogImageHeight: 630,
  ogImageAlt: "Project S C2C staffing platform",
  enableOg: true,
  indexable: true,
  twitterCard: "summary_large_image",
  twitterTitle: "Project S — C2C Staffing Platform",
  twitterDescription: "The C2C staffing workspace for bench sales and recruiting teams",
  twitterImage: "https://projects.mailchecker.workers.dev/favicon.svg",
  twitterImageAlt: "Project S C2C staffing platform",
  twitterSite: null,
  twitterCreator: null,
  canonical: "https://projects.mailchecker.workers.dev",
  robots: "index",
}

// Brand colors and image configuration
export const BRAND_CONFIG = {
  primaryColor: "primary",
  secondaryColor: "secondary",
  faviconUrl: "https://projects.mailchecker.workers.dev/favicon.svg",
  ogImagePath: "favicon.svg",
  ogImageFullUrl: "https://projects.mailchecker.workers.dev/favicon.svg",
}
// Classify route privacy and category
export function classifyRoute(pathname: string): {
  privacy: RoutePrivacy
  category: RouteCategory
  // Whether OG metadata should be enabled
  enableOg: boolean
  // Whether the route is indexable by crawlers
  indexable: boolean
} {
  // Public marketing routes
  if (
    pathname === "/" ||
    pathname.startsWith("/_public") ||
    pathname.startsWith("/jobs") ||
    pathname.startsWith("/consultants") ||
    pathname.startsWith("/all-candidates") ||
    pathname.startsWith("/pricing") ||
    pathname.startsWith("/about") ||
    pathname.startsWith("/terms") ||
    pathname.startsWith("/privacy") ||
    pathname.startsWith("/contact") ||
    pathname.startsWith("/docs")
  ) {
    return {
      privacy: "public",
      category: "landing" as RouteCategory,
      enableOg: true,
      indexable: true,
    }
  }

  // Auth routes
  if (
    pathname.startsWith("/login") ||
    pathname.startsWith("/signup") ||
    pathname.startsWith("/reset-password") ||
    pathname.startsWith("/employer/login") ||
    pathname.startsWith("/employer/signup")
  ) {
    return {
      privacy: "public",
      category: "auth" as RouteCategory,
      enableOg: true,
      indexable: true,
    }
  }

  // Dynamic entity routes
  if (pathname.startsWith("/consultants/") || pathname.startsWith("/jobs/")) {
    return {
      privacy: "authenticated",
      category: "consultant" as RouteCategory,
      enableOg: true,
      indexable: true,
    }
  }

  // Internal/workspace routes
  if (
    pathname.startsWith("/_internal") ||
    pathname.startsWith("/bench") ||
    pathname.startsWith("/recruiter") ||
    pathname.startsWith("/teams") ||
    pathname.startsWith("/my-candidates") ||
    pathname.startsWith("/my-jobs")
  ) {
    return {
      privacy: "internal",
      category: "internal" as RouteCategory,
      enableOg: false,
      indexable: false,
    }
  }

  // API and system routes
  if (pathname.startsWith("/api/") || pathname.startsWith("/mcp/")) {
    return {
      privacy: "api",
      category: "api" as RouteCategory,
      enableOg: false,
      indexable: false,
    }
  }

  // Default - treat as authenticated private
  return {
    privacy: "authenticated",
    category: "internal" as RouteCategory,
    enableOg: true,
    indexable: false,
  }
}