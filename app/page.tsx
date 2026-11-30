import { headers } from "next/headers";
import CoffeeApp from "@/components/CoffeeApp";
import { siteOriginFrom } from "@/lib/site";
import pkg from "@/package.json";

export default async function Home() {
  const siteUrl = siteOriginFrom(await headers());
  return <CoffeeApp siteUrl={siteUrl} version={pkg.version} />;
}
