import DashboardShell from "@/components/DashboardShell";
import { dashboardProps, type WorkspaceProps } from "@/server/pages";

export const getServerSideProps = dashboardProps;

export default function DashboardHome(props: WorkspaceProps) {
  return <DashboardShell view="home" {...props} />;
}
