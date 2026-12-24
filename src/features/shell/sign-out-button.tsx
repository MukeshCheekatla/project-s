import type { ComponentProps } from "react"
import { useNavigate } from "@tanstack/react-router"
import { LogOut } from "lucide-react"

import { Button } from "@/components/wrappers/button"
import { toast } from "@/components/wrappers/toast"
import { authClient } from "@/lib/auth-client"

/**
 * The one sign-out action for screens outside the app shell (onboarding),
 * so leaving is never blocked by a gate and the handler lives in one place.
 */
export function SignOutButton({
  variant = "outline",
  size,
  className,
  redirectTo = "/employer/login",
}: Pick<ComponentProps<typeof Button>, "variant" | "size" | "className"> & {
  /** Login page to open after sign-out: employer by default, individual on /my-profile. */
  redirectTo?: "/employer/login" | "/login"
}) {
  const navigate = useNavigate()

  async function signOut() {
    try {
      await authClient.signOut()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not sign out")
      return
    }
    await navigate({ to: redirectTo })
  }

  return (
    <Button
      type="button"
      variant={variant}
      size={size}
      className={className}
      onClick={() => void signOut()}
    >
      <LogOut data-icon="inline-start" />
      Sign out
    </Button>
  )
}
