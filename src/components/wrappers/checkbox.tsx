"use client"

/**
 * Checkbox behind the project wrapper. Always labelled for a11y/agents.
 *
 * NOTE: the UI-SDK controlled checkbox did not toggle in table cells
 * (click/Space left aria-checked=false in live testing), so this uses a
 * native checkbox input with the same props API. Swap back to
 * @ui-sdk/react/checkbox once its controlled sync is fixed upstream.
 */
export function Checkbox({
  label,
  checked,
  disabled,
  onCheckedChange,
}: {
  label: string
  checked: boolean
  disabled?: boolean
  onCheckedChange: (checked: boolean) => void
}) {
  return (
    <input
      type="checkbox"
      aria-label={label}
      checked={checked}
      disabled={disabled}
      onChange={(event) => onCheckedChange(event.target.checked)}
      className="size-4 shrink-0 cursor-pointer rounded border border-input accent-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-40"
    />
  )
}
