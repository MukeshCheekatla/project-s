import { describe, expect, it } from "vitest"

import {
  editableCellReducer,
  initialEditableCellState,
  shouldCommitChange,
} from "./editable-cell-state"

describe("editableCellReducer", () => {
  it("starts in display mode with draft == original", () => {
    expect(initialEditableCellState("hi")).toEqual({
      editing: false,
      draft: "hi",
      original: "hi",
    })
  })

  it("begin enters edit mode seeded with the original value", () => {
    const state = editableCellReducer(initialEditableCellState("hi"), { type: "begin" })
    expect(state).toEqual({ editing: true, draft: "hi", original: "hi" })
  })

  it("begin is a no-op when already editing", () => {
    const editing = editableCellReducer(initialEditableCellState("hi"), { type: "begin" })
    const again = editableCellReducer({ ...editing, draft: "hix" }, { type: "begin" })
    expect(again.draft).toBe("hix")
    expect(again.editing).toBe(true)
  })

  it("change updates the draft only while editing", () => {
    const idle = editableCellReducer(initialEditableCellState("a"), { type: "change", value: "b" })
    expect(idle.draft).toBe("a")

    const editing = editableCellReducer(initialEditableCellState("a"), { type: "begin" })
    const changed = editableCellReducer(editing, { type: "change", value: "b" })
    expect(changed.draft).toBe("b")
  })

  it("commit leaves edit mode and restores draft to original (caller persists)", () => {
    let s = editableCellReducer(initialEditableCellState("a"), { type: "begin" })
    s = editableCellReducer(s, { type: "change", value: "b" })
    s = editableCellReducer(s, { type: "commit" })
    expect(s.editing).toBe(false)
    expect(s.draft).toBe("a")
    expect(s.original).toBe("a")
  })

  it("cancel leaves edit mode and discards the draft", () => {
    let s = editableCellReducer(initialEditableCellState("a"), { type: "begin" })
    s = editableCellReducer(s, { type: "change", value: "zzz" })
    s = editableCellReducer(s, { type: "cancel" })
    expect(s).toEqual({ editing: false, draft: "a", original: "a" })
  })

  it("reset syncs original+draft from external value when not editing", () => {
    const s = editableCellReducer(initialEditableCellState("a"), { type: "reset", value: "c" })
    expect(s).toEqual({ editing: false, draft: "c", original: "c" })
  })

  it("reset is ignored while editing so server sync cannot clobber typing", () => {
    let s = editableCellReducer(initialEditableCellState("a"), { type: "begin" })
    s = editableCellReducer(s, { type: "change", value: "typing" })
    s = editableCellReducer(s, { type: "reset", value: "server" })
    expect(s.editing).toBe(true)
    expect(s.draft).toBe("typing")
    expect(s.original).toBe("a")
  })
})

describe("shouldCommitChange", () => {
  it("commits only when the draft differs from the original", () => {
    expect(shouldCommitChange("a", "a")).toBe(false)
    expect(shouldCommitChange("a", "b")).toBe(true)
    expect(shouldCommitChange("a", "a ")).toBe(true)
  })
})
