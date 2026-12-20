import DashboardShell from "@/components/DashboardShell";
import { workspaceProps, type WorkspaceProps } from "@/server/pages";

export const getServerSideProps = workspaceProps;

export default function ConnectionsPage(props: WorkspaceProps) {
  return <DashboardShell view="connections" {...props} />;
}
