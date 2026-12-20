import DashboardShell from "@/components/DashboardShell";
import { workspaceProps, type WorkspaceProps } from "@/server/pages";

export const getServerSideProps = workspaceProps;

export default function Settings(props: WorkspaceProps) {
  return <DashboardShell view="settings" {...props} />;
}
