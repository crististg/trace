import { useRouter } from "next/router";
import DashboardShell from "@/components/DashboardShell";
import { workspaceProps, type WorkspaceProps } from "@/server/pages";

export const getServerSideProps = workspaceProps;

export default function DashboardProject(props: WorkspaceProps) {
  const router = useRouter();
  const projectId = typeof router.query.id === "string" ? router.query.id : "";

  return <DashboardShell view="project" projectId={projectId} {...props} />;
}
