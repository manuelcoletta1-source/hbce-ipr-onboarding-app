import {readFileSync} from "node:fs";
import {describe,it,expect} from "vitest";
const sql=readFileSync("db/migrations/0029_contact_object_removal_candidate.sql","utf8");
describe("P7-O3 removal candidate contract",()=>{
 it("requires exact scoped authorization",()=>{expect(sql).toContain("x.authorization_id=p_authorization AND x.object_id=p_object AND x.scope_id=p_scope AND x.ciphertext_sha256=p_ciphertext");});
 it("checks expiry after locking",()=>{expect(sql).toContain("a.expires_at<=t");expect(sql.indexOf("FOR UPDATE;",sql.indexOf("CREATE FUNCTION public.hbce_remove"))).toBeLessThan(sql.indexOf("t:=clock_timestamp()"));});
 it("uses exact retry receipt",()=>{expect(sql).toContain("r.authorization_id=p_authorization AND r.request_sha256=p_request");expect(sql).toContain("ALREADY_REMOVED");});
 it("blocks recreation",()=>{expect(sql).toContain("CONTACT_OBJECT_REMOVED");expect(sql).toContain("hbce_contact_object_no_recreation");});
 it("requires logical removal at commit",()=>{expect(sql).toContain("DEFERRABLE INITIALLY DEFERRED");expect(sql).toContain("CONTACT_OBJECT_REMOVAL_UNCONFIRMED");});
 it("does not grant runtime access",()=>{expect(sql).toContain("REVOKE ALL ON FUNCTION public.hbce_remove_contact_object(text,text,text,text,text) FROM PUBLIC");expect(sql).not.toMatch(/\bGRANT\s/i);expect(sql).toContain("SECURITY INVOKER");});
});
