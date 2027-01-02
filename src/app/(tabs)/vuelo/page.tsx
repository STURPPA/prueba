import { PageHeader } from "@/components/page-header";
import { FlightLog } from "@/components/flight-log";

export const metadata = { title: "Bitácora · FlyWithFer" };

export default function FlightsPage() {
  return (
    <>
      <PageHeader title="Bitácora" subtitle="Bitácora de vuelos grabados en este dispositivo" />
      <FlightLog />
    </>
  );
}
