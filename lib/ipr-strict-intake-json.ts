export function parseStrictIntakeJson(
  raw: string
): Record<string, string> {
  if (
    typeof raw !== "string" ||
    raw.length > 8192
  ) {
    throw new Error("INVALID_JSON");
  }

  let offset = 0;

  const output: Record<string, string> =
    Object.create(null);

  const seen = new Set<string>();

  function whitespace() {
    while (
      offset < raw.length &&
      /[ \t\r\n]/.test(raw.charAt(offset))
    ) {
      offset++;
    }
  }

  function consume(expected: string) {
    whitespace();

    if (raw[offset] !== expected) {
      throw new Error("INVALID_JSON");
    }

    offset++;
  }

  function readString(): string {
    whitespace();

    if (raw[offset] !== '"') {
      throw new Error("INVALID_JSON");
    }

    const start = offset++;

    while (offset < raw.length) {
      const char = raw[offset++];

      if (char === "\\") {
        offset++;
        continue;
      }

      if (char === '"') {
        const value = JSON.parse(
          raw.slice(start, offset)
        );

        if (
          typeof value !== "string" ||
          /\p{Cs}/u.test(value)
        ) {
          throw new Error("INVALID_UNICODE");
        }

        return value;
      }
    }

    throw new Error("INVALID_JSON");
  }

  consume("{");
  whitespace();

  if (raw[offset] === "}") {
    offset++;
  } else {
    while (true) {
      const key = readString();

      if (seen.has(key)) {
        throw new Error("DUPLICATE_JSON_KEY");
      }

      if (seen.size >= 7) {
        throw new Error("TOO_MANY_FIELDS");
      }

      seen.add(key);

      consume(":");

      output[key] = readString();

      whitespace();

      if (raw[offset] === "}") {
        offset++;
        break;
      }

      consume(",");
    }
  }

  whitespace();

  if (offset !== raw.length) {
    throw new Error("INVALID_JSON");
  }

  return output;
}
