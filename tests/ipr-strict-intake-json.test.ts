import {
  describe,
  expect,
  it
} from "vitest";

import {
  parseStrictIntakeJson
} from "../lib/ipr-strict-intake-json";

describe("Strict identity intake JSON", () => {
  it("accepts string-only objects", () => {
    expect(
      parseStrictIntakeJson(
        '{"first_name":"Mario","last_name":"Esempio"}'
      )
    ).toEqual({
      first_name: "Mario",
      last_name: "Esempio"
    });
  });

  it.each([
    '{"a":"1","a":"2"}',
    '{"a":"1","\\u0061":"2"}',
    '{"a":true}',
    '{"a":null}',
    '{"a":123}',
    '{"a":[]}',
    '{"a":{}}',
    '{"a":"1",}',
    '{"a":"1"}{}',
    '{"a":"1"',
    '{"a":"\\q"}',
    '{"a":"\\uD800"}',
    '{"a":"\\uDC00"}',
    '[]',
    'null',
    '',
    '{"a":"1","b":"2","c":"3","d":"4","e":"5","f":"6","g":"7","h":"8"}'
  ])("rejects malformed or ambiguous JSON %s", (raw) => {
    expect(() =>
      parseStrictIntakeJson(raw)
    ).toThrow();
  });

  it("handles escaped quotation marks", () => {
    expect(
      parseStrictIntakeJson(
        '{"a":"A\\"B"}'
      ).a
    ).toBe('A"B');
  });

  it("accepts valid Unicode pairs", () => {
    expect(
      parseStrictIntakeJson(
        '{"a":"\\uD83D\\uDE00"}'
      ).a
    ).toBe("\u{1F600}");
  });

  it("uses a null prototype", () => {
    const output = parseStrictIntakeJson(
      '{"__proto__":"synthetic"}'
    );

    expect(
      Object.getPrototypeOf(output)
    ).toBeNull();

    expect(output["__proto__"])
      .toBe("synthetic");
  });

  it("rejects oversized input", () => {
    expect(() =>
      parseStrictIntakeJson(" ".repeat(8193))
    ).toThrow();
  });
});
