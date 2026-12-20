import DashboardShell from "@/components/DashboardShell";
import { workspaceProps, type WorkspaceProps } from "@/server/pages";

export const getServerSideProps = workspaceProps;

export default function PreferencesPage(props: WorkspaceProps) {
  return <DashboardShell view="preferences" {...props} />;
}
