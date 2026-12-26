import pool from "./db";

// Server-only JSON object. Resolve only on OA requests so other routes
// do not depend on this optional integration.
function oaUsers(): Map<string, string> {
  const raw = process.env.PROCESS_OA_USER_IDS?.trim();
  const result = new Map<string, string>();
  if (!raw) return result;
  let config: unknown;
  try {
    config = JSON.parse(raw);
  } catch {
    throw new Error("Invalid PROCESS_OA_USER_IDS JSON");
  }
  if (!config || typeof config !== "object" || Array.isArray(config)) {
    throw new Error("Invalid PROCESS_OA_USER_IDS mapping");
  }
  for (const [key, value] of Object.entries(config)) {
    const code = key.trim().toUpperCase();
    if (!code || result.has(code) || typeof value !== "string" || !value.trim()) {
      throw new Error("Invalid PROCESS_OA_USER_IDS entry");
    }
    result.set(code, value.trim());
  }
  return result;
}

// Parse ZN_TENANT_MAPPING env: "north-1:south-2" → Map<tenantId, companyCode>
function parseTenantMapping(): Map<number, string> {
  const raw = process.env.ZN_TENANT_MAPPING;
  const map = new Map<number, string>();
  if (!raw) return map;

  for (const segment of raw.split(":")) {
    const dashIdx = segment.lastIndexOf("-");
    if (dashIdx <= 0) continue;

    const code = segment.slice(0, dashIdx).toUpperCase();
    const id = Number(segment.slice(dashIdx + 1));
    if (Number.isNaN(id)) continue;

    map.set(id, code);
  }
  return map;
}

const tenantToCompany = parseTenantMapping();

export function getCompanyCodeByTenantId(tenantId: number): string | undefined {
  return tenantToCompany.get(tenantId);
}

export function getTenantIdByCompanyCode(companyCode: string): number | undefined {
  for (const [tenantId, code] of Array.from(tenantToCompany)) {
    if (code === companyCode) return tenantId;
  }
  return undefined;
}

// Parse ZN_KB_DATASET_MAP env: "north-<uuid>:south-<uuid>" → Map<companyCode, datasetId>
function parseKbDatasetMap(): Map<string, string> {
  const raw = process.env.ZN_KB_DATASET_MAP;
  const map = new Map<string, string>();
  if (!raw) return map;

  for (const segment of raw.split(":")) {
    const dashIdx = segment.indexOf("-");
    if (dashIdx <= 0) continue;

    const code = segment.slice(0, dashIdx).toUpperCase();
    const datasetId = segment.slice(dashIdx + 1);
    if (!datasetId) continue;

    map.set(code, datasetId);
  }
  return map;
}

const companyToDataset = parseKbDatasetMap();

export function getDatasetIdByCompanyCode(companyCode: string): string | undefined {
  return companyToDataset.get(companyCode.toUpperCase());
}

export function getOaUserIdByTenantId(tenantId: number): string | undefined {
  const code = tenantToCompany.get(tenantId);
  return code ? oaUsers().get(code) : undefined;
}

export async function getUserTenantId(userId: number): Promise<number | null> {
  const client = await pool.connect();
  try {
    const result = await client.query("SELECT tenant_id FROM users WHERE id = $1", [userId]);
    return result.rows[0]?.tenant_id ?? null;
  } finally {
    client.release();
  }
}
