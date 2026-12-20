import DashboardShell from "@/components/DashboardShell";
import { workspaceProps, type WorkspaceProps } from "@/server/pages";

export const getServerSideProps = workspaceProps;

export default function DashboardHome(props: WorkspaceProps) {
  return <DashboardShell view="home" {...props} />;
}
