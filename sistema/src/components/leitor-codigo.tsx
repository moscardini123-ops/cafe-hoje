"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type Props = { aoLer: (codigo: string) => void; aoFechar: () => void; titulo?: string };

/** Lê código de barras (EAN/UPC/Code 128/QR) pela câmera traseira.
 *  Ordem: BarcodeDetector nativo (Android/Chrome) → ZXing no vídeo → foto tirada com a câmera → digitar. */
export function LeitorCodigo({ aoLer, aoFechar, titulo = "Aponte para o código de barras" }: Props) {
  const video = useRef<HTMLVideoElement>(null);
  const aoLerRef = useRef(aoLer);
  useEffect(() => { aoLerRef.current = aoLer; }, [aoLer]);
  const [estado, setEstado] = useState<"abrindo" | "lendo" | "erro">("abrindo");
  const [erro, setErro] = useState<string | null>(null);
  const [manual, setManual] = useState("");
  const [lendoFoto, setLendoFoto] = useState(false);
  const lido = useRef(false);

  const entregar = useCallback((texto: string) => {
    if (lido.current) return;
    lido.current = true;
    try { navigator.vibrate?.(60); } catch {}
    aoLerRef.current(texto.trim());
  }, []);

  useEffect(() => {
    let parar: (() => void) | null = null;
    let cancelado = false;
    (async () => {
      const el = video.current;
      if (!el) return;
      if (!navigator.mediaDevices?.getUserMedia) {
        setEstado("erro");
        setErro("Este navegador não dá acesso à câmera. Use a foto ou digite o código.");
        return;
      }
      try {
        const restricoes = { audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } } };
        const stream = await navigator.mediaDevices.getUserMedia(restricoes);
        if (cancelado) { stream.getTracks().forEach((t) => t.stop()); return; }
        el.srcObject = stream;
        el.setAttribute("playsinline", "true");
        el.muted = true;
        await el.play().catch(() => {});
        // espera o vídeo ter dimensão antes de começar a ler
        if (el.readyState < 2 || !el.videoWidth) {
          await new Promise<void>((r) => { const f = () => { el.removeEventListener("loadeddata", f); r(); }; el.addEventListener("loadeddata", f); setTimeout(f, 4000); });
        }
        if (cancelado) { stream.getTracks().forEach((t) => t.stop()); return; }
        setEstado("lendo");

        const [{ BrowserMultiFormatReader }, { BarcodeFormat, DecodeHintType }] = await Promise.all([import("@zxing/browser"), import("@zxing/library")]);
        const hints = new Map();
        hints.set(DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A, BarcodeFormat.UPC_E, BarcodeFormat.CODE_128, BarcodeFormat.CODE_39, BarcodeFormat.ITF, BarcodeFormat.QR_CODE]);
        hints.set(DecodeHintType.TRY_HARDER, true);
        const leitor = new BrowserMultiFormatReader(hints);
        const canvas = document.createElement("canvas");
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        const Nativo = (window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => { detect: (v: HTMLVideoElement) => Promise<{ rawValue: string }[]> } }).BarcodeDetector;
        let detector: { detect: (v: HTMLVideoElement) => Promise<{ rawValue: string }[]> } | null = null;
        if (Nativo) { try { detector = new Nativo({ formats: ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "code_39", "qr_code", "itf"] }); } catch { detector = null; } }

        let timer: ReturnType<typeof setTimeout> | null = null;
        const laco = async () => {
          if (cancelado || lido.current) return;
          if (el.videoWidth && el.videoHeight && ctx) {
            // 1) detector nativo (Chrome no Android)
            if (detector) {
              try { const r = await detector.detect(el); if (r.length && r[0].rawValue) { entregar(r[0].rawValue); return; } } catch { /* segue para o ZXing */ }
            }
            // 2) ZXing no quadro atual
            try {
              canvas.width = el.videoWidth; canvas.height = el.videoHeight;
              ctx.drawImage(el, 0, 0, canvas.width, canvas.height);
              const r = leitor.decodeFromCanvas(canvas);
              if (r) { entregar(r.getText()); return; }
            } catch { /* nada neste quadro */ }
          }
          timer = setTimeout(laco, 150);
        };
        laco();
        parar = () => { if (timer) clearTimeout(timer); stream.getTracks().forEach((t) => t.stop()); el.srcObject = null; };
      } catch (e) {
        const msg = String((e as Error)?.name || e);
        setEstado("erro");
        setErro(
          /NotAllowed|Permission|Security/i.test(msg) ? "A câmera está bloqueada para este site. No navegador, toque no cadeado ao lado do endereço e permita a câmera. Enquanto isso, use a foto ou digite o código."
            : /NotFound|Devices/i.test(msg) ? "Nenhuma câmera encontrada neste aparelho. Use a foto ou digite o código."
            : /NotReadable|TrackStart|AbortError/i.test(msg) ? "A câmera está em uso por outro aplicativo. Feche-o e tente de novo, ou use a foto."
            : `Não consegui abrir a câmera (${msg}). Use a foto ou digite o código.`,
        );
      }
    })();
    return () => { cancelado = true; parar?.(); };
  }, [entregar]);

  async function lerFoto(arquivo: File) {
    setLendoFoto(true);
    try {
      const [{ BrowserMultiFormatReader }, { BarcodeFormat, DecodeHintType }] = await Promise.all([import("@zxing/browser"), import("@zxing/library")]);
      const hints = new Map();
      hints.set(DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A, BarcodeFormat.UPC_E, BarcodeFormat.CODE_128, BarcodeFormat.CODE_39, BarcodeFormat.ITF, BarcodeFormat.QR_CODE]);
      hints.set(DecodeHintType.TRY_HARDER, true);
      const leitor = new BrowserMultiFormatReader(hints);
      const url = URL.createObjectURL(arquivo);
      try {
        const r = await leitor.decodeFromImageUrl(url);
        entregar(r.getText());
      } finally { URL.revokeObjectURL(url); }
    } catch {
      setErro("Não achei um código nessa foto. Tente mais perto, com o código inteiro e bem iluminado, ou digite os números.");
    } finally { setLendoFoto(false); }
  }

  return (
    <div className="fixed inset-0 z-50 flex flex-col overflow-y-auto bg-black text-white" role="dialog" aria-modal="true">
      <div className="flex items-center justify-between px-4 py-3">
        <p className="font-medium">{titulo}</p>
        <button className="rounded-lg border border-white/40 px-3 py-1 text-sm" onClick={aoFechar}>Cancelar</button>
      </div>
      <div className="relative h-[55dvh] min-h-[220px] shrink-0 overflow-hidden bg-black">
        <video ref={video} className="h-full w-full object-cover" muted autoPlay playsInline />
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className={`h-36 w-80 max-w-[85%] rounded-xl border-4 ${estado === "lendo" ? "border-white/80" : "border-white/30"}`} />
        </div>
        {estado === "abrindo" && <p className="absolute inset-x-0 bottom-3 text-center text-sm text-white/80">Abrindo a câmera…</p>}
        {estado === "lendo" && <p className="absolute inset-x-0 bottom-3 text-center text-sm text-white/80">Encaixe o código no quadro. Ele é lido sozinho.</p>}
      </div>
      <div className="space-y-2 p-3 pb-[max(12px,env(safe-area-inset-bottom))]">
        {erro && <p className="rounded-lg bg-amber-500/20 px-3 py-2 text-sm text-amber-200">{erro}</p>}
        <div className="flex gap-2">
          <label className={`flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg border border-white/40 px-3 py-2 text-sm ${lendoFoto ? "opacity-60" : ""}`}>
            <input type="file" accept="image/*" capture="environment" className="hidden" disabled={lendoFoto} onChange={(e) => { const f = e.target.files?.[0]; if (f) lerFoto(f); e.target.value = ""; }} />
            {lendoFoto ? "Lendo a foto…" : "Tirar foto do código"}
          </label>
        </div>
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (manual.trim()) entregar(manual.trim()); }}>
          <input className="min-h-10 min-w-0 flex-1 rounded-lg bg-white px-3 py-2 text-black placeholder:text-neutral-500" inputMode="numeric" placeholder="ou digite os números do código" value={manual} onChange={(e) => setManual(e.target.value)} />
          <button className="rounded-lg bg-white px-4 py-2 font-medium text-black" disabled={!manual.trim()}>OK</button>
        </form>
      </div>
    </div>
  );
}
