import { PageHeader } from "@/components/page-header";
import { ExploreAirports } from "@/components/explore-airports";

export const metadata = { title: "Explorar · Rumbo" };

export default function ExplorePage() {
  return (
    <>
      <PageHeader title="Explorar" subtitle="Busca aeródromos de todo el mundo" />
      <ExploreAirports />
    </>
  );
}
