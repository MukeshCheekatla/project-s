// Pure state logic for EditableCell, kept separate so it can be unit-tested
// without rendering. The component is a thin shell over this reducer.

export type EditableCellState = {
  /** Whether the cell is currently in edit mode. */
  editing: boolean
  /** The in-progress value while editing; equals `original` when not editing. */
  draft: string
  /** The last committed value. */
  original: string
}

export type EditableCellAction =
  | { type: "begin" }
  | { type: "change"; value: string }
  | { type: "commit" }
  | { type: "cancel" }
  | { type: "reset"; value: string }

export function initialEditableCellState(value: string): EditableCellState {
  return { editing: false, draft: value, original: value }
}

/**
 * Reducer for EditableCell.
 *
 * - `begin` enters edit mode seeded with the current original value.
 * - `change` updates the draft (ignored when not editing).
 * - `commit` leaves edit mode; the caller persists `draft`. Draft collapses
 *   back to `original` until the caller confirms with `reset`.
 * - `cancel` leaves edit mode and discards the draft (back to original).
 * - `reset` syncs `original`/`draft` from an external value when not
 *   editing; ignored while editing so a server sync can't clobber typing.
 */
export function editableCellReducer(
  state: EditableCellState,
  action: EditableCellAction,
): EditableCellState {
  switch (action.type) {
    case "begin":
      if (state.editing) return state
      return { ...state, editing: true, draft: state.original }
    case "change":
      if (!state.editing) return state
      return { ...state, draft: action.value }
    case "commit":
      if (!state.editing) return state
      return { ...state, editing: false, draft: state.original }
    case "cancel":
      if (!state.editing) return state
      return { ...state, editing: false, draft: state.original }
    case "reset":
      if (state.editing) return state
      return { editing: false, draft: action.value, original: action.value }
    default:
      return state
  }
}

/** Whether committing `draft` should fire `onSave` (any change vs original). */
export function shouldCommitChange(original: string, draft: string): boolean {
  return draft !== original
}
