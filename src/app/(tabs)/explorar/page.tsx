import { PageHeader } from "@/components/page-header";
import { ExploreAirports } from "@/components/explore-airports";

export const metadata = { title: "Aeródromos · FlyWithFer" };

export default function ExplorePage() {
  return (
    <>
      <PageHeader title="Aeródromos" subtitle="Busca cualquier aeródromo del mundo: info, clima, cartas y NOTAM" />
      <ExploreAirports />
    </>
  );
}
