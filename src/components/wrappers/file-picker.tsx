"use client"

import { FileInput, FileInputDropzone, FileInputTrigger } from "@ui-sdk/react/file-input"

/** UI SDK file input behind the project wrapper. Single-file selection. */
export function FilePicker({
  accept,
  disabled,
  fileName,
  prompt,
  onFile,
}: {
  accept?: string | string[]
  disabled?: boolean
  fileName?: string
  prompt: string
  onFile: (file: File) => void
}) {
  return (
    <FileInput
      accept={accept}
      disabled={disabled}
      onValueChange={(files) => {
        const file = files[0]
        if (file) onFile(file)
      }}
    >
      <FileInputDropzone className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-dashed px-3 py-2.5 transition-colors hover:border-ring hover:bg-accent/40">
        <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground">{fileName || prompt}</span>
        <FileInputTrigger className="shrink-0 rounded-md border border-input bg-background px-3 py-1 text-xs font-medium transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
          Browse
        </FileInputTrigger>
      </FileInputDropzone>
    </FileInput>
  )
}
