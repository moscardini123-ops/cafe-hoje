"use client";

import { useEffect, useRef, useState } from "react";

/** Lê código de barras (EAN, QR) pela câmera do aparelho. Fecha ao ler ou ao cancelar. */
export function LeitorCodigo({ aoLer, aoFechar, titulo = "Aponte para o código de barras" }: { aoLer: (codigo: string) => void; aoFechar: () => void; titulo?: string }) {
  const video = useRef<HTMLVideoElement>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [manual, setManual] = useState("");

  useEffect(() => {
    let parar: (() => void) | null = null;
    let vivo = true;
    (async () => {
      try {
        const { BrowserMultiFormatReader } = await import("@zxing/browser");
        const leitor = new BrowserMultiFormatReader(undefined, { delayBetweenScanAttempts: 150 });
        const controles = await leitor.decodeFromVideoDevice(undefined, video.current!, (resultado) => {
          if (resultado && vivo) {
            vivo = false;
            const texto = resultado.getText().trim();
            controles.stop();
            if (navigator.vibrate) navigator.vibrate(60);
            aoLer(texto);
          }
        });
        parar = () => controles.stop();
      } catch (e) {
        setErro(
          /NotAllowed|Permission/i.test(String(e))
            ? "Sem permissão para usar a câmera. Libere a câmera para este site ou digite o código abaixo."
            : "Não consegui abrir a câmera neste aparelho. Digite o código abaixo.",
        );
      }
    })();
    return () => { vivo = false; parar?.(); };
  }, [aoLer]);

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black text-white" role="dialog" aria-modal="true">
      <div className="flex items-center justify-between px-4 py-3">
        <p className="font-medium">{titulo}</p>
        <button className="rounded-lg border border-white/40 px-3 py-1 text-sm" onClick={aoFechar}>Cancelar</button>
      </div>
      <div className="relative flex-1 overflow-hidden">
        <video ref={video} className="h-full w-full object-cover" muted playsInline />
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="h-32 w-72 max-w-[80%] rounded-xl border-4 border-white/80" />
        </div>
      </div>
      <form
        className="flex gap-2 p-3"
        onSubmit={(e) => { e.preventDefault(); if (manual.trim()) aoLer(manual.trim()); }}
      >
        <input className="flex-1 rounded-lg px-3 py-2 text-black" inputMode="numeric" placeholder={erro ? "Digite o código" : "ou digite o código"} value={manual} onChange={(e) => setManual(e.target.value)} />
        <button className="rounded-lg bg-white px-4 py-2 font-medium text-black" disabled={!manual.trim()}>OK</button>
      </form>
      {erro && <p className="px-4 pb-4 text-sm text-amber-300">{erro}</p>}
    </div>
  );
}
