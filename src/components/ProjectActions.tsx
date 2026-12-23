import { useRef, useState } from "react";
import { useRouter } from "next/router";
import { EllipsisIcon, PencilIcon, Trash2Icon } from "lucide-react";
import RemoveProject from "@/components/RemoveProject";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useLanguage } from "@/lib/language";

type Project = { id: string; label: string; description: string; repo?: string };

export default function ProjectActions({ project }: { project: Project }) {
  const { t } = useLanguage();
  const router = useRouter();
  const trigger = useRef<HTMLButtonElement>(null);
  const [dialog, setDialog] = useState<"edit" | "remove" | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const changed = name.trim() !== project.label || description.trim() !== project.description;
  const canSave = !pending && changed && name.trim().length > 0;

  function edit() {
    setName(project.label);
    setDescription(project.description);
    setFailed(false);
    setDialog("edit");
  }

  async function save() {
    if (!canSave) return;
    setPending(true);
    setFailed(false);
    try {
      const response = await fetch(`/api/projects/${encodeURIComponent(project.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim(), description: description.trim() }),
      });
      if (response.status === 401) {
        await router.replace("/sign-in");
        return;
      }
      if (response.ok) {
        // Replacing a run or history permalink with the same hash skips server-side props.
        const path = router.query.id === project.id && (router.query.run || router.query.page)
          ? `/dashboard/projects/${project.id}`
          : router.asPath;
        await router.replace(path, undefined, { scroll: false });
        setDialog(null);
        return;
      }
      setFailed(true);
    } catch {
      setFailed(true);
    } finally {
      setPending(false);
    }
  }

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
          <DropdownMenuItem className="min-h-9 gap-2.5 px-2.5 pointer-coarse:min-h-11" onClick={edit}>
            <PencilIcon aria-hidden="true" />
            {t("project.edit")}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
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
      <Dialog open={dialog === "edit"} onOpenChange={(open) => { if (!open && !pending) setDialog(null); }}>
        <DialogContent finalFocus={trigger} showCloseButton={false}
          className="top-1/2 max-h-[90dvh] max-w-md -translate-y-1/2 overflow-y-auto overscroll-contain rounded-[var(--radius-surface)] p-5 motion-reduce:transition-none">
          <DialogTitle>{t("project.edit")}</DialogTitle>
          <DialogDescription>{t("project.editNote")}</DialogDescription>
          <form className="flex flex-col gap-4" onSubmit={(event) => { event.preventDefault(); void save(); }}>
            <label className="grid gap-2 text-sm font-medium">
              {t("project.name")}
              <Input required maxLength={120} autoComplete="off" value={name} disabled={pending}
                onChange={(event) => setName(event.target.value)} className="h-10" />
            </label>
            <label className="grid gap-2 text-sm font-medium">
              {t("project.description")}
              <Textarea maxLength={1000} value={description} disabled={pending}
                onChange={(event) => setDescription(event.target.value)} className="min-h-24 max-h-48" />
            </label>
            {failed && <p role="alert" className="text-sm">{t("project.editError")}</p>}
            <div className="flex flex-wrap justify-end gap-2">
              <DialogClose render={<Button type="button" variant="outline" disabled={pending} />}>
                {t("project.cancel")}
              </DialogClose>
              <Button type="submit" disabled={!canSave}>{t(pending ? "project.saving" : "project.save")}</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
      <RemoveProject id={project.id} label={project.label} repo={project.repo}
        open={dialog === "remove"} onClose={() => setDialog(null)} trigger={trigger} />
    </>
  );
}
