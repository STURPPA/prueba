import { PageHeader } from "@/components/page-header";
import { ProfileSettings } from "@/components/profile-settings";

export const metadata = { title: "Ajustes · FlyWithFer" };

export default function ProfilePage() {
  return (
    <>
      <PageHeader title="Ajustes" subtitle="Modo, pantalla, sin conexión y simulador" />
      <ProfileSettings />
    </>
  );
}
