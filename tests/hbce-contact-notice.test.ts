import {describe,it,expect} from "vitest";
import {createHash} from "node:crypto";

import {
 START_NOTICE_VERSION,
 START_NOTICE_TEXT,
 START_NOTICE_SHA256,
 LEGACY_START_NOTICE_VERSION,
 LEGACY_START_NOTICE_TEXT,
 LEGACY_START_NOTICE_SHA256
} from "../lib/onboarding-start-notice";

describe("Versioned onboarding acknowledgements",()=>{
 it("binds the exact V2 bytes",()=>{
   expect(createHash("sha256")
     .update(START_NOTICE_TEXT,"utf8")
     .digest("hex")).toBe(START_NOTICE_SHA256);
 });

 it("preserves historical V1 bytes",()=>{
   expect(createHash("sha256")
     .update(LEGACY_START_NOTICE_TEXT,"utf8")
     .digest("hex")).toBe(LEGACY_START_NOTICE_SHA256);
 });

 it("does not reuse the historical version or digest",()=>{
   expect(START_NOTICE_VERSION)
     .not.toBe(LEGACY_START_NOTICE_VERSION);
   expect(START_NOTICE_SHA256)
     .not.toBe(LEGACY_START_NOTICE_SHA256);
 });
});
