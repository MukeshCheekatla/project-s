"use client"

import { useSyncExternalStore } from "react"
import { MoonStar, Sun } from "lucide-react"

import { Button } from "@/components/wrappers/button"

type Theme = "light" | "dark"

function currentTheme(): Theme {
  if (typeof document === "undefined") return "light"
  return document.documentElement.classList.contains("dark") ? "dark" : "light"
}

function subscribe(onChange: () => void) {
  const root = document.documentElement
  let isDark = root.classList.contains("dark")
  const observer = new MutationObserver(() => {
    const next = root.classList.contains("dark")
    if (next === isDark) return
    isDark = next
    onChange()
  })
  observer.observe(root, { attributes: true, attributeFilter: ["class"] })
  return () => observer.disconnect()
}

function serverTheme(): Theme {
  return "light"
}

/** Both icons render; CSS hides one so server and first client paint match. */
export function ThemeToggle() {
  const theme = useSyncExternalStore(subscribe, currentTheme, serverTheme)
  const label = theme === "dark" ? "Switch to light mode" : "Switch to dark mode"

  function toggle() {
    const root = document.documentElement
    const next: Theme = currentTheme() === "dark" ? "light" : "dark"
    root.classList.add("theme-switching")
    root.classList.toggle("dark", next === "dark")
    root.style.colorScheme = next
    try {
      localStorage.setItem("theme", next)
    } catch {
      // Storage blocked: the visual switch still applies for this page.
    }
    void root.offsetWidth
    requestAnimationFrame(() => root.classList.remove("theme-switching"))
  }

  return (
    <Button
      type="button"
      variant="outline"
      size="icon"
      onClick={toggle}
      aria-label={label}
      title={label}
    >
      <Sun data-icon="inline-start" className="dark:hidden" />
      <MoonStar data-icon="inline-start" className="hidden dark:block" />
    </Button>
  )
}
