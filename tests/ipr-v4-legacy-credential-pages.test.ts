import { createElement } from "react";

import {
  renderToStaticMarkup
} from "react-dom/server";

import {
  describe,
  expect,
  it
} from "vitest";

import AdminReview
  from "../app/admin/review/page";

import IprCard
  from "../app/ipr-card/page";

import Certificate
  from "../app/certificate/page";

const pages = [
  ["Approvazione amministrativa", AdminReview],
  ["IPR Card", IprCard],
  ["Certificato operativo", Certificate]
] as const;

describe("Legacy credential presentation boundary", () => {

  for (const [title, Page] of pages) {

    it(`${title} renders a non-issuing HOLD page`, () => {

      const html = renderToStaticMarkup(
        createElement(Page)
      );

      expect(html).toContain(title);

      expect(html).toContain(
        "SERVIZIO IN QUALIFICAZIONE"
      );

      expect(html).toContain(
        "Nessuna credenziale viene emessa"
      );

      expect(html).toContain(
        'href="/onboarding/start?profile=v4"'
      );

      expect(html).not.toContain("<form");
      expect(html).not.toContain("<input");
      expect(html).not.toContain("<button");
      expect(html).not.toContain("download=");
      expect(html).not.toContain("<script");

    });
  }
});
