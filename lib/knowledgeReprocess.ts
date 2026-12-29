type ReviewFile = { has_manual_edits?: boolean };

export function planReprocessing<T extends ReviewFile>(files: T[], keep: boolean, confirmed: boolean) {
  if (keep) return [{ files, options: undefined }];
  const protectedFiles = files.filter(file => file.has_manual_edits !== false);
  if (protectedFiles.length && !confirmed) return [];
  // A later edit to a previously clean file must still trigger the backend conflict check.
  return [
    { files: files.filter(file => file.has_manual_edits === false),
      options: { reparse: true as const, confirm_manual_edits: false } },
    { files: protectedFiles, options: { reparse: true as const, confirm_manual_edits: true } },
  ].filter(group => group.files.length > 0);
}

export function reparseFlags(body: { reparse?: unknown; confirm_manual_edits?: unknown }) {
  return body.reparse === true
    ? { reparse: true, confirm_manual_edits: body.confirm_manual_edits === true }
    : {};
}
