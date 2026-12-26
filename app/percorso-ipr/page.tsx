import { Journey } from "./Journey";

export default async function Page({searchParams}: {
  searchParams: Promise<{fase?: string}>
}) {
  const active = (await searchParams).fase === "contatti";
  return <Journey key={String(active)} contacts={active} />;
}
