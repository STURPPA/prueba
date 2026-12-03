import { PageHeader } from "@/components/page-header";
import { ProfileSettings } from "@/components/profile-settings";

export const metadata = { title: "Perfil · Rumbo" };

export default function ProfilePage() {
  return (
    <>
      <PageHeader title="Perfil" subtitle="Ajustes de la app" />
      <ProfileSettings />
    </>
  );
}
