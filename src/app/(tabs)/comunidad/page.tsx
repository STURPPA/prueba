import { PageHeader } from "@/components/page-header";

export const metadata = { title: "Comunidad · Rumbo" };

export default function CommunityPage() {
  return (
    <>
      <PageHeader title="Comunidad" />
      <div className="p-6 text-center">
        <p className="text-lg font-semibold">Próximamente</p>
        <p className="mt-2 text-sm text-muted">
          Aquí podrás compartir vuelos, ver reportes de otros pilotos sobre aeródromos y seguir a tus amigos.
          Necesita cuentas de usuario y un servidor, que llegarán en una siguiente fase.
        </p>
      </div>
    </>
  );
}
