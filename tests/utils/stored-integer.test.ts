/**
 * A stored integer setting reads as the integer however it was stored: a
 * number, or the digit string an older PostgreSQL write left.
 */
import { describe, it, expect } from "vitest";
import {
  storedAmount,
  storedColumn,
  storedInteger,
} from "@/lib/utils/stored-integer";

describe("storedInteger", () => {
  it.each([
    [2, 2],
    ["2", 2],
    [0, 0],
    ["0", 0],
  ])("reads %j as %j", (raw, value) => {
    expect(storedInteger(raw, null)).toBe(value);
  });

  it.each([[undefined], [null], ["two"], ["1.5"], [1.5], ["-1"], [true], [{}]])(
    "reads %j as unset",
    (raw) => {
      expect(storedInteger(raw, null)).toBeNull();
      expect(storedInteger(raw, 0)).toBe(0);
    },
  );
});

describe("storedColumn", () => {
  it.each([
    [0, 0],
    ["2", 2],
  ])("reads %j as %j", (raw, value) => {
    expect(storedColumn(raw, null)).toBe(value);
  });

  it.each([[-1], [1.5], ["abc"], [null]])("reads %j as unset", (raw) => {
    expect(storedColumn(raw, null)).toBeNull();
  });
});

describe("storedAmount", () => {
  it.each([
    ["1500", 1500],
    ["0", 0],
    ["1500.50", 1500.5],
    [1200, 1200],
  ])("reads %j as %j", (raw, value) => {
    expect(storedAmount(raw, null)).toBe(value);
  });

  it.each([
    ["abc"],
    ["-5"],
    [-5],
    [Number.NaN],
    [Infinity],
    ["9".repeat(400)],
    ["99999999999999"],
    [1e12],
    [""],
    [null],
  ])("reads %j as unset", (raw) => {
    expect(storedAmount(raw, null)).toBeNull();
  });
});
