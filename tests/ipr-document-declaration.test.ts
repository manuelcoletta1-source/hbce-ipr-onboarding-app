import { describe, expect, it } from "vitest";

import {
  parseDocumentDeclaration
} from "../lib/ipr-document-declaration";

const fiscal = {
  firstName: "TEST",
  lastName: "SYNTHETIC",
  fiscalCode: "AAAAAA00A01A000A",
  birthDate: "2000-01-01",
  birthPlace: "TEST",
  sex: "M",
  expiryDate: "2030-01-01"
};

const cie = {
  ...fiscal,
  documentNumber: "AA00000AA",
  citizenship: "ITALIANA",
  issueDate: "2025-01-01"
};

describe("HBCE document declaration", () => {
  it("accepts structured Gate 02 data", () => {
    expect(
      parseDocumentDeclaration(2, fiscal)
    ).toEqual(fiscal);
  });

  it("accepts structured Gate 03 data", () => {
    expect(
      parseDocumentDeclaration(3, cie)
    ).toEqual(cie);
  });

  it("rejects empty names", () => {
    expect(() =>
      parseDocumentDeclaration(2, {
        ...fiscal,
        firstName: ""
      })
    ).toThrow();
  });

  it("rejects malformed fiscal codes", () => {
    expect(() =>
      parseDocumentDeclaration(2, {
        ...fiscal,
        fiscalCode: "INVALID"
      })
    ).toThrow();
  });

  it("rejects impossible dates", () => {
    expect(() =>
      parseDocumentDeclaration(2, {
        ...fiscal,
        birthDate: "2000-02-31"
      })
    ).toThrow();
  });

  it("rejects missing CIE fields", () => {
    expect(() =>
      parseDocumentDeclaration(3, fiscal)
    ).toThrow();
  });

  it("rejects unexpected fields", () => {
    expect(() =>
      parseDocumentDeclaration(2, {
        ...fiscal,
        identityVerified: true
      })
    ).toThrow();
  });

  it("rejects inconsistent CIE dates", () => {
    expect(() =>
      parseDocumentDeclaration(3, {
        ...cie,
        issueDate: "1990-01-01"
      })
    ).toThrow();
  });

  it("normalizes lowercase fiscal codes", () => {
    expect(
      parseDocumentDeclaration(2, {
        ...fiscal,
        fiscalCode: fiscal.fiscalCode.toLowerCase()
      }).fiscalCode
    ).toBe(fiscal.fiscalCode);
  });

  it("rejects expiry before birth", () => {
    expect(() =>
      parseDocumentDeclaration(2, {
        ...fiscal,
        expiryDate: "1999-01-01"
      })
    ).toThrow();
  });
});
