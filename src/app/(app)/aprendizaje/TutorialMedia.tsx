"use client";

import { useEffect } from "react";
import { archivoUrl, type DriveFileRef } from "@/lib/aprendizaje/types";
import { tieneVideo } from "@/lib/aprendizaje/tutoriales";
import { LeccionVideo } from "./[cursoId]/LeccionContent";
import { registrarVistaTutorial } from "../actions";

/**
 * A tutorial's one thing to show: its video (file or link) or its image.
 * With `tutorialId`, showing it records that the person saw it, and an
 * uploaded video played to the end records that too (Gestión › Tutoriales).
 */
export function TutorialMedia({
  tutorial,
  tutorialId,
}: {
  tutorial: { title: string; videoUrl: string | null; videoFile: DriveFileRef | null; imagen: DriveFileRef | null };
  tutorialId?: string;
}) {
  useEffect(() => {
    if (tutorialId) void registrarVistaTutorial(tutorialId);
  }, [tutorialId]);

  if (tieneVideo(tutorial)) {
    return (
      <LeccionVideo
        leccion={{ title: tutorial.title, videoUrl: tutorial.videoUrl, videoFile: tutorial.videoFile }}
        onTerminado={tutorialId ? () => void registrarVistaTutorial(tutorialId, true) : undefined}
      />
    );
  }
  if (!tutorial.imagen) return null;
  return (
    <div className="flex max-h-[65dvh] justify-center overflow-hidden rounded-xl bg-muted">
      {/* eslint-disable-next-line @next/next/no-img-element -- redirect to a short-lived SharePoint URL */}
      <img src={archivoUrl(tutorial.imagen)} alt={tutorial.title} className="max-h-[65dvh] w-auto max-w-full object-contain" />
    </div>
  );
}
