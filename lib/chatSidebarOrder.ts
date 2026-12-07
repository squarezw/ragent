export interface SidebarSession {
  id: number;
  summary: string;
  running: boolean;
}

/** Keep visible rows in place while status and summaries refresh in the background. */
export function sidebarRows(
  previous: SidebarSession[], recent: SidebarSession[], headIds: Set<number>,
  active: SidebarSession[] | undefined, unread: SidebarSession[], selected: string | null
): SidebarSession[] {
  const rows = new Map<number, SidebarSession>();
  const activeIds = new Set(active?.map(row => row.id));
  const selectedRow = previous.find(row => String(row.id) === selected);
  for (const row of [...(selectedRow ? [selectedRow] : []), ...unread, ...recent, ...(active ?? [])]) {
    rows.set(row.id, { ...row, running: active ? activeIds.has(row.id) : row.running });
  }
  const previousIds = new Set(previous.map(row => row.id));
  const prepend = [...(active ?? []).filter(row => !headIds.has(row.id)), ...unread, ...recent.filter(row => headIds.has(row.id))];
  const result: SidebarSession[] = [];
  function take(id: number) {
    const row = rows.get(id);
    if (row) result.push(row);
    rows.delete(id);
  }
  for (const row of prepend) if (!previousIds.has(row.id)) take(row.id);
  for (const row of previous) take(row.id);
  for (const row of recent) take(row.id);
  return result;
}

export interface SidebarRun {
  id: number;
  run_id: string;
  status: string;
  summary: string;
}

export function sidebarActivity(runs: SidebarRun[], selected: string | null, readRuns: Set<string>) {
  const active: SidebarSession[] = [];
  const completed = new Map<number, SidebarSession>();
  for (const run of runs) {
    const running = ["queued", "running", "stopping"].includes(run.status);
    const row = { id: run.id, summary: run.summary, running };
    if (running) active.push(row);
    if (run.status === "completed" && !readRuns.has(run.run_id) && String(row.id) !== selected)
      completed.set(row.id, row);
  }
  return { active, completed };
}
