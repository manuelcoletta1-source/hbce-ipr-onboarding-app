import {readFileSync} from "node:fs";
import {describe,it,expect} from "vitest";
const sql=readFileSync("db/migrations/0028_contact_object_custody_candidate.sql","utf8");
describe("P7-O2 isolated contact object persistence contract",()=>{
 it("adds only separate candidate relations",()=>{expect(sql).toContain("CREATE TABLE public.hbce_contact_object_evidence");expect(sql).toContain("CREATE TABLE public.hbce_contact_object_private");expect(sql).not.toMatch(/ALTER TABLE|DROP TABLE/i);});
 it("keeps protected material outside evidence",()=>{const evidence=sql.split("CREATE TABLE public.hbce_contact_object_private")[0];expect(evidence).not.toMatch(/wrapped_dek|payload text|kek_id/);});
 it("requires atomic private material at commit",()=>{expect(sql).toContain("DEFERRABLE INITIALLY DEFERRED");expect(sql).toContain("CONTACT_OBJECT_PRIVATE_REQUIRED");});
 it("preserves mutation holds",()=>{expect(sql).toContain("CONTACT_OBJECT_EVIDENCE_IMMUTABLE");expect(sql).toContain("CONTACT_OBJECT_PRIVATE_MUTATION_HOLD");});
 it("binds private ciphertext to exact digest",()=>{expect(sql).toContain("encode(sha256(convert_to(payload,'UTF8')),'hex')=ciphertext_sha256");expect(sql).toContain("FOREIGN KEY(object_id,scope_id,ciphertext_sha256)");});
});
