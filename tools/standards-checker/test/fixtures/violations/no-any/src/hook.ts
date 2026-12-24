// EXPECT no-any: 9
export const a: any = 1;
export const b = JSON.parse("1") as any;
export type C = any[];
export type D = Array<any>;
export type E = Promise<any>;
export type F = Record<string, any>;
export function g<T = any>(value: T) {
  // @ts-ignore
  return value.nope;
}
// @ts-expect-error silencing
export const h: number = "h";
