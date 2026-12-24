import {
  useEffect,
  useReducer,
  useRef,
  type KeyboardEvent,
  type ReactNode,
} from "react"

import { Input } from "@/components/wrappers/input"
import { SelectField, type SelectOption } from "@/components/wrappers/select"
import { cn } from "@/components/ui/utils"

import {
  editableCellReducer,
  initialEditableCellState,
  shouldCommitChange,
} from "./editable-cell-state"

type EditableCellType = "text" | "number" | "date" | "email" | "tel" | "url"

export type EditableCellProps = {
  /** Accessible name for the cell + the editor. */
  label: string
  /** Current committed value. */
  value: string
  /** Input type used while editing (ignored when `options` is set). */
  type?: EditableCellType
  /** Fixed-set choices: while editing, renders a select instead of a text input. */
  options?: SelectOption[]
  /** Read-only cells render display only and never enter edit mode. */
  editable?: boolean
  /** Called with the new value when a changed draft is committed (Enter/blur/select). */
  onSave: (next: string) => void
  /** Custom display renderer; defaults to the raw value or an em dash. */
  renderDisplay?: (value: string) => ReactNode
  /** Placeholder shown in the editor. */
  placeholder?: string
  className?: string
}

/**
 * Table-first cell: renders plain text by default; **double-click** (or Enter /
 * Space / F2 when focused) switches to an inline editor sized to the cell. Enter
 * saves, Escape cancels, blur saves; it returns to normal display afterward. No
 * always-on input, no layout shift, no duplicate label. Fixed-set values edit
 * through a select (`options`); free text through an input (`type`).
 */
export function EditableCell({
  label,
  value,
  type = "text",
  options,
  editable = true,
  onSave,
  renderDisplay,
  placeholder,
  className,
}: EditableCellProps) {
  const [state, dispatch] = useReducer(editableCellReducer, value, initialEditableCellState)
  // Set when Escape cancels, so a subsequent blur doesn't commit the discarded draft.
  const cancelledRef = useRef(false)

  // Sync external value changes when not editing (never clobber in-progress typing).
  useEffect(() => {
    dispatch({ type: "reset", value })
  }, [value])

  function begin() {
    if (!editable) return
    cancelledRef.current = false
    dispatch({ type: "begin" })
  }

  function commit() {
    if (cancelledRef.current) {
      cancelledRef.current = false
      dispatch({ type: "cancel" })
      return
    }
    if (state.editing && shouldCommitChange(state.original, state.draft)) {
      onSave(state.draft)
    }
    dispatch({ type: "commit" })
  }

  function cancel() {
    cancelledRef.current = true
    dispatch({ type: "cancel" })
  }

  function onEditorKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") {
      event.preventDefault()
      event.currentTarget.blur()
    } else if (event.key === "Escape") {
      event.preventDefault()
      cancel()
    }
  }

  if (state.editing && options) {
    return (
      <SelectField
        label={label}
        labelClassName="sr-only"
        value={state.draft}
        options={options}
        placeholder={placeholder}
        onValueChange={(next) => {
          if (next && shouldCommitChange(state.original, next)) {
            onSave(next)
          }
          dispatch({ type: "commit" })
        }}
      />
    )
  }

  if (state.editing) {
    return (
      <Input
        aria-label={label}
        type={type}
        value={state.draft}
        placeholder={placeholder}
        autoFocus
        onChange={(event) => dispatch({ type: "change", value: event.target.value })}
        onBlur={commit}
        onKeyDown={onEditorKeyDown}
      />
    )
  }

  const display = renderDisplay
    ? renderDisplay(value)
    : value.trim() === ""
      ? <span className="text-muted-foreground">—</span>
      : value

  return (
    <span
      role="button"
      tabIndex={editable ? 0 : -1}
      aria-label={editable ? `${label}. Double-click to edit.` : label}
      className={cn(
        "block w-full rounded-sm px-1 py-0.5 text-left",
        editable &&
          "cursor-text hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
        className,
      )}
      onDoubleClick={begin}
      onKeyDown={(event) => {
        if (!editable) return
        if (event.key === "Enter" || event.key === " " || event.key === "F2") {
          event.preventDefault()
          begin()
        }
      }}
    >
      {display}
    </span>
  )
}