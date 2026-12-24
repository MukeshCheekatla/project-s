"use client"

import * as React from "react"
import { Check, Circle, Eye, EyeOff } from "lucide-react"

import {
  PasswordInput as UiPasswordInput,
  PasswordInputControl,
  PasswordInputToggle,
} from "@ui-sdk/react/password-input"

import { cn } from "@/components/ui/utils"
import { PASSWORD_RULES } from "@/contracts/password"

import { inputClassName } from "./input"

/**
 * UI SDK password input behind the project wrapper (AGENTS.md: @ui-sdk only in
 * wrappers). Put form options (name, value, autoComplete, required, disabled)
 * on this component; native input options (placeholder, minLength) are
 * forwarded to the control, per the ui-sdk Password Input docs.
 */
export type PasswordInputProps = Omit<React.ComponentProps<typeof UiPasswordInput>, "children"> & {
  id?: string
  placeholder?: string
  minLength?: number
  maxLength?: number
  controlClassName?: string
  toggleLabel?: string
}

export function PasswordInput({
  id,
  placeholder,
  minLength,
  maxLength,
  controlClassName,
  toggleLabel = "Show password",
  className,
  ...props
}: PasswordInputProps) {
  return (
    <UiPasswordInput data-slot="password-input" className={cn("relative", className)} {...props}>
      <PasswordInputControl
        id={id}
        data-slot="input"
        placeholder={placeholder}
        minLength={minLength}
        maxLength={maxLength}
        className={cn(inputClassName, "pr-10", controlClassName)}
      />
      <PasswordInputToggle
        aria-label={toggleLabel}
        className="absolute top-1/2 right-1 inline-flex size-8 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0"
      >
        {(state) => (state.visible ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />)}
      </PasswordInputToggle>
    </UiPasswordInput>
  )
}

/** Live password checklist: each rule ticks as the user types. */
export function PasswordRequirements({
  value,
  className,
}: {
  value: string
  className?: string
}) {
  return (
    <ul
      aria-label="Password requirements"
      className={cn("flex flex-col gap-1 text-xs", className)}
    >
      {PASSWORD_RULES.map((rule) => {
        const met = rule.test(value)
        return (
          <li
            key={rule.id}
            className={cn(
              "flex items-center gap-1.5",
              met ? "text-foreground" : "text-muted-foreground",
            )}
          >
            {met ? (
              <Check className="size-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <Circle className="size-3.5 shrink-0" aria-hidden="true" />
            )}
            <span>
              <span className="sr-only">{met ? "Done: " : "Not yet: "}</span>
              {rule.label}
            </span>
          </li>
        )
      })}
    </ul>
  )
}
