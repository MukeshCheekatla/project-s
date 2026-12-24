"use client"

import { Link, useNavigate } from "@tanstack/react-router"
import { Check, ChevronDown, UserRound, LogOut } from "lucide-react"

import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from "@/components/ui/sidebar"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/wrappers/dropdown-menu"
import { toast } from "@/components/wrappers/toast"
import { switchTeam } from "@/features/teams/functions"
import { authClient } from "@/lib/auth-client"
import {
  workspaceLabel,
  workspaceNavGroups,
  type NavGroup as NavGroupData,
  type NavItem,
  type ProductRole,
} from "@/features/shell"

type SidebarUser = {
  name: string
  email: string
}

function initialsOf(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  const first = parts[0]?.[0] ?? "T"
  const last = parts.length > 1 ? parts[parts.length - 1]![0] : ""
  return (first + last).toUpperCase()
}

function isActive(pathname: string, item: NavItem) {
  if (item.to === "/") return pathname === "/"
  return pathname === item.to || pathname.startsWith(item.to + "/")
}

function NavMenu({
  items,
  pathname,
}: {
  items: NavItem[]
  pathname: string
}) {
  return (
    <SidebarMenu>
      {items.map((item) => (
        <SidebarMenuItem key={item.to}>
          <SidebarMenuButton
            asChild
            isActive={isActive(pathname, item)}
            tooltip={item.label}
          >
            <Link to={item.to} search={item.search}>
              <item.icon data-icon="inline-start" />
              <span>{item.label}</span>
            </Link>
          </SidebarMenuButton>
        </SidebarMenuItem>
      ))}
    </SidebarMenu>
  )
}

/** A labelled group of links. Static label, no folding. */
function NavGroup({
  group,
  pathname,
}: {
  group: NavGroupData
  pathname: string
}) {
  return (
    <SidebarGroup>
      <SidebarGroupLabel>{group.label}</SidebarGroupLabel>
      <SidebarGroupContent>
        <NavMenu items={group.items} pathname={pathname} />
      </SidebarGroupContent>
    </SidebarGroup>
  )
}

function BrandMark({ companyName }: { companyName?: string }) {
  return (
    <>
      <span className="grid size-8 shrink-0 place-items-center rounded-md bg-primary text-sm font-semibold text-primary-foreground">
        T
      </span>
      <span className="grid flex-1 text-left text-sm leading-tight">
        <span className="truncate font-semibold">Project S</span>
        <span className="truncate text-xs text-muted-foreground">
          {companyName ?? workspaceLabel(null)}
        </span>
      </span>
    </>
  )
}

function WorkspaceSwitcher({
  productRole,
  companies,
  activeCompanyId,
}: {
  productRole: ProductRole | null
  companies: Array<{ id: string; name: string }>
  activeCompanyId: string | null
}) {
  async function switchCompany(teamId: string) {
    try {
      await switchTeam({ data: { teamId } })
      window.location.reload()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not switch company")
    }
  }

  if (!productRole && companies.length === 0) {
    return (
      <SidebarMenu>
        <SidebarMenuItem>
          <SidebarMenuButton size="lg">
            <BrandMark />
          </SidebarMenuButton>
        </SidebarMenuItem>
      </SidebarMenu>
    )
  }

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton size="lg" className="cursor-pointer">
              <BrandMark
                companyName={companies.find((c) => c.id === activeCompanyId)?.name}
              />
              <ChevronDown
                className="ml-auto size-4 shrink-0 opacity-60"
                aria-hidden="true"
              />
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" side="right" className="min-w-56">
            {companies.length > 0 ? (
              <>
                <DropdownMenuLabel>Company</DropdownMenuLabel>
                {companies.map((company) => (
                  <DropdownMenuItem
                    key={company.id}
                    onSelect={() => void switchCompany(company.id)}
                  >
                    <span className="flex-1">{company.name}</span>
                    {company.id === activeCompanyId ? (
                      <Check data-icon="inline-end" />
                    ) : null}
                  </DropdownMenuItem>
                ))}
              </>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}

function UserMenu({ user }: { user: SidebarUser }) {
  const navigate = useNavigate()
  const { isMobile } = useSidebar()

  async function signOut() {
    try {
      await authClient.signOut()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not sign out")
      return
    }
    await navigate({ to: "/employer/login" })
  }

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton size="lg" className="cursor-pointer">
              <span className="grid size-8 shrink-0 place-items-center rounded-md bg-muted text-xs font-semibold text-muted-foreground">
                {initialsOf(user.name)}
              </span>
              <span className="grid flex-1 text-left text-sm leading-tight">
                <span className="truncate font-medium">{user.name}</span>
                <span className="truncate text-xs text-muted-foreground">
                  {user.email}
                </span>
              </span>
              <ChevronDown
                className="ml-auto size-4 shrink-0 opacity-60"
                aria-hidden="true"
              />
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            side={isMobile ? "bottom" : "right"}
            className="min-w-56"
          >
            <DropdownMenuLabel className="flex flex-col">
              <span className="font-medium">{user.name}</span>
              <span className="text-xs font-normal text-muted-foreground">
                {user.email}
              </span>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem render={<Link to="/team" />}>
              <UserRound data-icon="inline-start" />
              Team
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => void signOut()}>
              <LogOut data-icon="inline-start" />
              Sign out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}

/**
 * App sidebar following the dashboard-01 structure: workspace switcher in the
 * header, plain labelled nav groups, user menu in the footer. All menu
 * interaction comes from UI SDK wrappers; the shell is the local visual layer.
 */
export function AppSidebar({
  pathname,
  productRole,
  user,
  companies,
  activeCompanyId,
}: {
  pathname: string
  productRole: ProductRole | null
  user: SidebarUser
  companies: Array<{ id: string; name: string }>
  activeCompanyId: string | null
}) {
  // One employer workspace: no bench/recruiter app split, no per-desk landing.

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <WorkspaceSwitcher
          productRole={productRole}
          companies={companies}
          activeCompanyId={activeCompanyId}
        />
      </SidebarHeader>
      <SidebarContent>
        {workspaceNavGroups(null).map((group) => (
          <NavGroup
            key={group.label}
            group={group}
            pathname={pathname}
          />
        ))}
      </SidebarContent>
      <SidebarFooter>
        <UserMenu user={user} />
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  )
}
