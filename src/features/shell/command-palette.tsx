"use client"

import { useEffect, useState } from "react"
import { useNavigate } from "@tanstack/react-router"
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/wrappers/command"

import {
  BENCH_NAV,
  HOME_NAV_ITEM,
  RECRUITER_NAV,
  SHARED_NAV,
  WORKSPACE_NAV,
  type NavItem,
} from "@/features/shell/nav"

/** ⌘K / Ctrl-K palette. Navigates between real routes only. */
export function CommandPalette() {
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (
        (event.metaKey || event.ctrlKey) &&
        event.key.toLowerCase() === "k"
      ) {
        event.preventDefault()
        setOpen((value) => !value)
      }
    }
    function onOpen() {
      setOpen(true)
    }
    window.addEventListener("keydown", onKeyDown)
    window.addEventListener("projects:open-palette", onOpen)
    return () => {
      window.removeEventListener("keydown", onKeyDown)
      window.removeEventListener("projects:open-palette", onOpen)
    }
  }, [])

  function go(item: NavItem) {
    setOpen(false)
    void navigate({ to: item.to, search: item.search })
  }

  return (
    <CommandDialog
      open={open}
      onOpenChange={setOpen}
      title="Go to"
      description="Search for a page to go to"
    >
      <Command>
        <CommandInput placeholder="Search pages…" aria-label="Search pages" />
        <CommandList>
          <CommandEmpty>No pages found.</CommandEmpty>
          {[
            { heading: "Workspace", items: [...WORKSPACE_NAV, HOME_NAV_ITEM] },
            { heading: "Talent", items: BENCH_NAV },
            { heading: "Hiring", items: RECRUITER_NAV },
            { heading: "Shared", items: SHARED_NAV },
          ].map((group) => (
            <CommandGroup key={group.heading} heading={group.heading}>
              {group.items.map((item) => (
                <CommandItem
                  key={item.to}
                  value={item.label}
                  onSelect={() => go(item)}
                >
                  <item.icon data-icon="inline-start" />
                  {item.label}
                </CommandItem>
              ))}
            </CommandGroup>
          ))}
        </CommandList>
      </Command>
    </CommandDialog>
  )
}
