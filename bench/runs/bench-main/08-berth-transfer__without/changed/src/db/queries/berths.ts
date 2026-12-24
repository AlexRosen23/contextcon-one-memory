import { queryRows, type Querier } from "../pool.js";

export async function selectBerthMarina(db: Querier, berth_id: string): Promise<string | null> {
  const rows = await queryRows<{ marina_id: string }>(
    db,
    "SELECT marina_id FROM berths WHERE id = $1",
    [berth_id],
  );
  return rows[0]?.marina_id ?? null;
}
