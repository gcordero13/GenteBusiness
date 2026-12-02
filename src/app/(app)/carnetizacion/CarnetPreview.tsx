"use client";

import { useId, useMemo } from "react";
import { PT_EN_MM } from "@/lib/carnet/ajusteTexto";
import { fotoImprimible } from "@/lib/carnet/datos";
import type { MarcaCarnet, OpcionCarnet } from "@/lib/carnet/diseno";
import { ALTO, ANCHO, aD, construirEscena, rectRedondeado, type AvisoEscena, type Elemento, type InfoLogo, type TextoCarnet } from "@/lib/carnet/geometria";

export interface LogoPreview {
  /** The company's logo as uploaded. */
  url: string;
  /** The same logo as the white silhouette the PDF prints on the header (null when it doesn't allow it). */
  urlBlanco: string | null;
  info: InfoLogo;
}

/** The scene for a card, plus the layout warnings (shared by the preview and the warnings list). */
export function escenaCarnet(props: { texto: TextoCarnet; fotoUrl: string | null; empresa: string; marca: MarcaCarnet; opcion: OpcionCarnet; logo: LogoPreview | null }) {
  return construirEscena({
    texto: props.texto,
    // Same rule as the PDF: a photo it can't embed prints the silhouette, so the preview shows it too.
    tieneFoto: Boolean(props.fotoUrl && fotoImprimible(props.fotoUrl)),
    empresa: props.empresa,
    marca: props.marca,
    opcion: props.opcion,
    logo: props.logo?.info ?? null,
  });
}

export function avisosEscena(props: Parameters<typeof escenaCarnet>[0]): AvisoEscena[] {
  return escenaCarnet(props).avisos;
}

const FUENTE = "Helvetica, Arial, 'Liberation Sans', sans-serif";

/**
 * The ID badge drawn as an SVG in millimetres (53.98 × 85.6), from the very
 * same scene the PDF draws (src/lib/carnet/geometria.ts): what you see here is
 * what the card printer gets.
 */
export function CarnetPreview({
  texto,
  fotoUrl,
  empresa,
  marca,
  opcion,
  logo,
  className,
  titulo,
}: {
  texto: TextoCarnet;
  fotoUrl: string | null;
  empresa: string;
  marca: MarcaCarnet;
  opcion: OpcionCarnet;
  logo: LogoPreview | null;
  className?: string;
  titulo?: string;
}) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const escena = useMemo(() => escenaCarnet({ texto, fotoUrl, empresa, marca, opcion, logo }), [texto, fotoUrl, empresa, marca, opcion, logo]);
  const defs: React.ReactNode[] = [];
  const cuerpo: React.ReactNode[] = [];

  escena.elementos.forEach((e, i) => {
    const clave = `${id}-${i}`;
    let clipPath: string | undefined;
    if ((e.tipo === "forma" || e.tipo === "trazo") && e.recorte) {
      defs.push(
        <clipPath key={`c${clave}`} id={`c${clave}`}>
          <path d={aD(e.recorte)} />
        </clipPath>,
      );
      clipPath = `url(#c${clave})`;
    }
    cuerpo.push(dibujar(e, clave, clipPath, defs, fotoUrl, logo));
  });

  return (
    <svg
      viewBox={`0 0 ${ANCHO} ${ALTO}`}
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label={titulo ?? `Carnet de ${texto.nombre} ${texto.apellidos}`.trim()}
      className={className}
      // No kerning: the PDF prints without it, and both must break names at the same width.
      style={{ fontFamily: FUENTE, fontKerning: "none" }}
    >
      <defs>{defs}</defs>
      {cuerpo}
    </svg>
  );
}

function dibujar(e: Elemento, clave: string, clipPath: string | undefined, defs: React.ReactNode[], fotoUrl: string | null, logo: LogoPreview | null): React.ReactNode {
  switch (e.tipo) {
    case "forma": {
      let fill: string;
      if (typeof e.pintura === "string") fill = e.pintura;
      else {
        defs.push(
          <linearGradient key={`g${clave}`} id={`g${clave}`} gradientUnits="userSpaceOnUse" x1={e.pintura.x1} y1={e.pintura.y1} x2={e.pintura.x2} y2={e.pintura.y2}>
            <stop offset="0" stopColor={e.pintura.de} />
            <stop offset="1" stopColor={e.pintura.a} />
          </linearGradient>,
        );
        fill = `url(#g${clave})`;
      }
      return <path key={clave} d={aD(e.d)} fill={fill} fillOpacity={e.opacidad} clipPath={clipPath} />;
    }
    case "trazo":
      return (
        <path
          key={clave}
          d={aD(e.d)}
          fill="none"
          stroke={e.color}
          strokeWidth={e.grosor}
          strokeLinecap={e.redondo ? "round" : "butt"}
          strokeOpacity={e.opacidad}
          clipPath={clipPath}
        />
      );
    case "texto":
      return (
        <text
          key={clave}
          x={e.x}
          y={e.y}
          fontSize={e.tam * PT_EN_MM}
          fontWeight={e.negrita ? 700 : 400}
          fill={e.color}
          letterSpacing={e.espaciado || undefined}
          xmlSpace="preserve"
        >
          {e.texto}
        </text>
      );
    case "foto": {
      if (!fotoUrl) return null;
      defs.push(
        <clipPath key={`f${clave}`} id={`f${clave}`}>
          <path d={aD(rectRedondeado(e.x, e.y, e.w, e.h, e.radio))} />
        </clipPath>,
      );
      return <image key={clave} href={fotoUrl} x={e.x} y={e.y} width={e.w} height={e.h} preserveAspectRatio="xMidYMid slice" clipPath={`url(#f${clave})`} />;
    }
    case "logo": {
      if (!logo) return null;
      const href = e.variante === "blanco" ? logo.urlBlanco : logo.url;
      if (!href) return null;
      const { recorte, ancho, alto } = logo.info;
      // Only the visible part of the file (trimmed margins) is mapped onto the box, as in the PDF.
      return (
        <svg key={clave} x={e.x} y={e.y} width={e.w} height={e.h} viewBox={`${recorte.x} ${recorte.y} ${recorte.w} ${recorte.h}`} preserveAspectRatio="none">
          <image href={href} width={ancho} height={alto} preserveAspectRatio="none" />
        </svg>
      );
    }
  }
}
