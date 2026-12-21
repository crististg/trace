import { useRouter } from "next/router";
import DashboardShell from "@/components/DashboardShell";
import { workspaceProps, type WorkspaceProps } from "@/server/pages";

export const getServerSideProps = workspaceProps;

export default function ProjectHistoryPage(props: WorkspaceProps) {
  const { id } = useRouter().query;
  return <DashboardShell view="project" projectId={typeof id === "string" ? id : ""} projectSection="history" {...props} />;
}
