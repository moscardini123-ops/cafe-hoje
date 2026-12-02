import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";

let cliente: SupabaseClient | null = null;

/** Cliente do navegador (um só por aba). Não falha durante a pré-renderização no build. */
export function criarClienteNavegador(): SupabaseClient {
  if (cliente) return cliente;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const chave = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !chave) {
    if (typeof window === "undefined") {
      // Build/pré-render sem variáveis: devolve um cliente inerte apontando para um endereço inválido.
      return createBrowserClient("https://nao-configurado.invalid", "sem-chave");
    }
    throw new Error("Faltam NEXT_PUBLIC_SUPABASE_URL e NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY nas variáveis de ambiente.");
  }
  cliente = createBrowserClient(url, chave);
  return cliente;
}
