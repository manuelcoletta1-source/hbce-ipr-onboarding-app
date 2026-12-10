import {
  identityIntakeHold
} from "@/lib/server/ipr-identity-intake-hold";

export const dynamic = "force-dynamic";

export async function GET() {
  return identityIntakeHold("CIVIL_IDENTITY");
}

export async function POST() {
  return identityIntakeHold("CIVIL_IDENTITY");
}
