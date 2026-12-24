// EXPECT test-layout: 1 (describe is not an export)
import { prorateMonthly } from "./money";
describe("money utils", () => {
  describe("inner titles are free", () => prorateMonthly(1));
});
