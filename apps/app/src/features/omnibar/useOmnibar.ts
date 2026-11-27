import { useCallback, useState } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { useAgent } from "@/agent";
import { db, setKv } from "@/data/db";
import { frontDoor } from "@/data/intent";
import { addFile, addPdf, addPhoto, addUrl } from "@/features/library/lib/sources";

/** The key the syllabus flow reads the pasted text from. */
export const SYLLABUS_DRAFT_KEY = "draft.syllabus";

/** A link typed alone: shown as a card to add, decided in code (no model needed). */
export interface LinkCard {
  url: string;
  added: boolean;
}

/**
 * The omnibar (plan 3.4, C1): what needs no model is decided in code (a bare link, a dropped file, a long outline); everything
 * else goes to the study agent, which answers, opens a page or proposes something. Offline the agent hook answers on the
 * device. Questions are saved as omnibar threads.
 */
export function useOmnibar() {
  const agent = useAgent("omnibar", { web: "auto" });
  const navigate = useNavigate();
  const [link, setLink] = useState<LinkCard | null>(null);

  const submit = useCallback(
    async (raw: string) => {
      const door = frontDoor(raw);
      if (!door) return;
      setLink(null);
      if (door.kind === "outline") {
        await setKv(SYLLABUS_DRAFT_KEY, raw.trim(), db);
        navigate("/course/new");
        return;
      }
      if (door.kind === "link") {
        setLink({ url: door.url, added: false });
        return;
      }
      await agent.ask(raw.trim());
    },
    [agent, navigate],
  );

  const addLink = useCallback(async () => {
    if (!link) return;
    try {
      await addUrl(link.url);
      setLink({ ...link, added: true });
      toast.success("Adding to your library");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "That address could not be added.");
    }
  }, [link]);

  const askAboutLink = useCallback(async () => {
    if (!link) return;
    const url = link.url;
    setLink(null);
    await agent.ask(`What is on this page, and what should I learn from it? ${url}`);
  }, [agent, link]);

  /** A file dropped on the box: added to the library like Add source (read on this device where it can be). */
  const dropFile = useCallback(async (file: File) => {
    try {
      const name = file.name.toLowerCase();
      if (file.type === "application/pdf" || name.endsWith(".pdf")) await addPdf(file);
      else if (file.type.startsWith("image/")) await addPhoto(file);
      else if (/\.(txt|md|markdown)$/.test(name) || file.type.startsWith("text/")) await addFile(file);
      else throw new Error("That kind of file cannot be added yet. Try a PDF, a photo, or a text or Markdown file.");
      toast.success(`Adding “${file.name}” to your library`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "That file could not be added.");
    }
  }, []);

  return { agent, link, submit, addLink, askAboutLink, dismissLink: () => setLink(null), dropFile };
}
