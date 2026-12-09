interface Employee {
  id: number;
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

export function orderEmployees<T extends Employee>(employees: readonly T[]) {
  const sorted = [...employees].sort((a, b) => rank(a) - rank(b) ||
    Date.parse(b.created_at) - Date.parse(a.created_at) || b.id - a.id);
  return { sorted, sharedCount: sorted.filter(employee => rank(employee) < privateRank).length };
}
