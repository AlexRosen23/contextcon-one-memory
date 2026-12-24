// EXPECT timestamps: 6
export interface Invoice {
  paid_at: Date | null;
  voided_at?: number;
  created: string;
}
export const a = { id: "inv_1", timestamp: "x" };
export const b = { issued_at: new Date() };
export const c = Date.now();
