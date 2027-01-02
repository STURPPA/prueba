import Link from "next/link";
import { PageHeader } from "@/components/page-header";

export const metadata = { title: "Comunidad · FlyWithFer" };

export default function CommunityPage() {
  return (
    <>
      <PageHeader title="Comunidad" />
      <div className="p-6 text-center">
        <Link href="/perfil" className="mb-4 inline-block text-accent">‹ Volver a Ajustes</Link>
        <p className="text-lg font-semibold">Próximamente</p>
        <p className="mt-2 text-sm text-muted">
          Aquí podrás compartir vuelos, ver reportes de otros pilotos sobre aeródromos y seguir a tus amigos.
          Necesita cuentas de usuario y un servidor, que llegarán en una siguiente fase.
        </p>
      </div>
    </>
  );
}
