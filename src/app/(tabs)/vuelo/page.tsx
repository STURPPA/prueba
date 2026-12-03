import { PageHeader } from "@/components/page-header";
import { FlightLog } from "@/components/flight-log";

export const metadata = { title: "Vuelos · Rumbo" };

export default function FlightsPage() {
  return (
    <>
      <PageHeader title="Vuelos" subtitle="Bitácora de vuelos grabados en este dispositivo" />
      <FlightLog />
    </>
  );
}
