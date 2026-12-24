// EXPECT test-layout: 3 (wrong directory, .spec suffix, top-level test/)
import { prorateMonthly } from "../src/money";
describe("prorateMonthly", () => prorateMonthly(1));
