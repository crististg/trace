import { useRef, useState } from "react";
import { EllipsisIcon, Trash2Icon } from "lucide-react";
import RemoveProject from "@/components/RemoveProject";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useLanguage } from "@/lib/language";

type Project = { id: string; label: string; description: string; repo?: string };

export default function ProjectActions({ project }: { project: Project }) {
  const { t } = useLanguage();
  const trigger = useRef<HTMLButtonElement>(null);
  const [dialog, setDialog] = useState<"remove" | null>(null);

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          ref={trigger}
          aria-label={t("project.options", project.label)}
          render={<Button type="button" variant="ghost" size="icon-sm"
            className="relative z-2 size-8 text-muted-foreground hover:text-foreground data-popup-open:bg-accent data-popup-open:text-foreground pointer-coarse:size-10" />}
        >
          <EllipsisIcon className="size-5" aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent
          finalFocus={dialog === null}
          className="w-max! min-w-44 rounded-[var(--radius-surface)] motion-reduce:animate-none"
          sideOffset={6}
        >
          <DropdownMenuItem
            variant="destructive"
            className="min-h-9 gap-2.5 px-2.5 pointer-coarse:min-h-11"
            onClick={() => setDialog("remove")}
          >
            <Trash2Icon aria-hidden="true" />
            {t("project.remove")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <RemoveProject id={project.id} label={project.label} repo={project.repo}
        open={dialog === "remove"} onClose={() => setDialog(null)} trigger={trigger} />
    </>
  );
}
