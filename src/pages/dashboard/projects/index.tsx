import DashboardShell from "@/components/DashboardShell";
import ProjectDeletedToast from "@/components/ProjectDeletedToast";
import { workspaceProps, type WorkspaceProps } from "@/server/pages";

export const getServerSideProps = workspaceProps;

export default function DashboardProjects(props: WorkspaceProps) {
  return (
    <>
      <DashboardShell view="projects" {...props} />
      <ProjectDeletedToast />
    </>
  );
}
