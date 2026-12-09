interface Employee {
  id: number;
  user_id?: number | null;
  is_default?: boolean;
  visibility?: string;
  created_at: string;
}

const visibilityOrder: Record<string, number> = { public: 1, tenant: 2, dept: 3, private: 4 };
const privateRank = visibilityOrder.private;

function rank(employee: Employee) {
  if (employee.is_default) return 0;
  return visibilityOrder[employee.visibility ?? "private"] ?? privateRank;
}

export function orderEmployees<T extends Employee>(employees: readonly T[], userId: number | undefined) {
  const sorted = [...employees].sort((a, b) => rank(a) - rank(b) ||
    Date.parse(b.created_at) - Date.parse(a.created_at) || b.id - a.id);
  const mine: T[] = [];
  const shared: T[] = [];
  for (const employee of sorted) {
    if (userId != null && employee.user_id === userId) mine.push(employee);
    else shared.push(employee);
  }
  return { sorted: [...mine, ...shared], mineCount: mine.length };
}
