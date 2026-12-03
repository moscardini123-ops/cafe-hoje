/** Transcreve um áudio do Telegram (ogg/opus) em texto. Usa Groq, OpenAI ou Deepgram, o que estiver configurado. */
export function transcricaoConfigurada() {
  return !!(process.env.GROQ_API_KEY || process.env.OPENAI_API_KEY || process.env.DEEPGRAM_API_KEY);
}

const DICA = "Mensagem sobre estoque de cafeteria: compras, latas, pacotes, quilos, litros, marcas como Nescau, Toddy, preços em reais.";

export async function transcrever(bytes: ArrayBuffer, mime = "audio/ogg"): Promise<string> {
  const groq = process.env.GROQ_API_KEY;
  const openai = process.env.OPENAI_API_KEY;
  const deepgram = process.env.DEEPGRAM_API_KEY;

  if (deepgram && !groq && !openai) {
    const r = await fetch("https://api.deepgram.com/v1/listen?model=nova-3&language=pt-BR&smart_format=true&keyterm=Nescau&keyterm=Toddy", {
      method: "POST",
      headers: { Authorization: `Token ${deepgram}`, "Content-Type": mime },
      body: bytes,
    });
    if (!r.ok) throw new Error(`Transcrição falhou (${r.status}): ${(await r.text()).slice(0, 200)}`);
    const j = (await r.json()) as { results?: { channels?: { alternatives?: { transcript?: string }[] }[] } };
    return (j.results?.channels?.[0]?.alternatives?.[0]?.transcript ?? "").trim();
  }

  if (!groq && !openai) throw new Error("Transcrição de áudio não configurada (GROQ_API_KEY, OPENAI_API_KEY ou DEEPGRAM_API_KEY).");
  const url = groq ? "https://api.groq.com/openai/v1/audio/transcriptions" : "https://api.openai.com/v1/audio/transcriptions";
  const modelo = groq ? "whisper-large-v3-turbo" : "whisper-1";
  const form = new FormData();
  form.append("file", new Blob([bytes], { type: mime }), mime.includes("mp4") || mime.includes("m4a") ? "audio.m4a" : mime.includes("mpeg") ? "audio.mp3" : "audio.ogg");
  form.append("model", modelo);
  form.append("language", "pt");
  form.append("prompt", DICA);
  const r = await fetch(url, { method: "POST", headers: { Authorization: `Bearer ${groq || openai}` }, body: form });
  if (!r.ok) throw new Error(`Transcrição falhou (${r.status}): ${(await r.text()).slice(0, 200)}`);
  const j = (await r.json()) as { text?: string };
  return (j.text ?? "").trim();
}
