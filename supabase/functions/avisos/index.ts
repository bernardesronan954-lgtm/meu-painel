// Lembretes da rotina. O relógio do banco chama a cada minuto; o painel chama pra pegar a chave e pra testar.
import { createClient } from "npm:@supabase/supabase-js@2";
import { agoraBR, devidos } from "./quando.js";
import { manda, novaChave } from "./envia.js";
const H = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS", "Content-Type": "application/json", "Cache-Control": "no-store" };
const diz = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: H });
const URL_ = Deno.env.get("SUPABASE_URL")!;
type Ap = { endpoint: string; p256dh: string; auth: string };
const igual = (a: string, b: string) => { if (a.length !== b.length) return false; let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0; };
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: H });
  if (req.method !== "POST") return diz({ erro: "metodo" }, 405);
  try {
    const sv = createClient(URL_, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false, autoRefreshToken: false } });
    const rpc = async (f: string, a: Record<string, unknown> = {}) => { const { data, error } = await sv.rpc(f, a); if (error) throw error; return data; };
    const segredo = req.headers.get("x-segredo");
    const auth = req.headers.get("Authorization") || "", token = auth.replace(/^Bearer /i, "");
    let uid = "";
    if (!segredo) {
      const { data: u, error } = await sv.auth.getUser(token);
      if (error || !u.user) return diz({ erro: "sessao" }, 401);
      uid = u.user.id;
      // quem ligou o código no login só passa depois de confirmar
      let aal = "";
      try { aal = JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).aal; } catch { /* sem nível */ }
      if (aal !== "aal2" && u.user.factors?.some((f) => f.status === "verified")) return diz({ erro: "codigo" }, 403);
    }
    let ch = await rpc("avisos_chave");
    if (segredo && !igual(segredo, ch.segredo)) return diz({ erro: "nao" }, 403);
    if (!ch.pub) { const k = await novaChave(); ch = await rpc("avisos_chave_guarda", { p_pub: k.pub, p_priv: k.priv }); }
    const envia = async (aps: Ap[], m: unknown) => {
      const st = await Promise.all((aps || []).map(async (a) => {
        try { const s = await manda(a, m, ch, URL_); if (s === 404 || s === 410) await rpc("avisos_tira", { p_endpoint: a.endpoint }); else if (s >= 300) console.error("envio", s, new globalThis.URL(a.endpoint).hostname); return s; } catch { console.error("envio falhou"); return 0; }
      }));
      return st.filter((s) => s >= 200 && s < 300).length;
    };
    const ag = agoraBR();
    if (!segredo) {
      const corpo = await req.json().catch(() => ({}));
      if (corpo.acao === "chave") return diz({ chave: ch.pub });
      if (corpo.acao !== "teste") return diz({ erro: "acao" }, 400);
      const [p] = await rpc("avisos_pega", { p_dia: ag.d, p_user: uid });
      return diz({ ok: await envia(p?.aparelhos, { titulo: "Funcionou", corpo: "É assim que os lembretes vão chegar.", url: "/#inicio", tag: "teste" }), total: p?.aparelhos?.length || 0 });
    }
    let n = 0;
    for (const p of await rpc("avisos_pega", { p_dia: ag.d })) {
      try {
        const D = devidos(p.itens, ag);
        if (!D.length) continue;
        // marca antes de mandar: dois relógios juntos não avisam duas vezes
        const novas = new Set<string>(await rpc("avisos_marca", { p_user: p.user, p_chaves: D.map((x: { chave: string }) => x.chave) }));
        for (const x of D) if (novas.has(x.chave)) n += await envia(p.aparelhos, { titulo: x.titulo, corpo: x.corpo, url: x.url, tag: x.chave });
      } catch (e) { console.error("pessoa:", (e as { code?: string })?.code || "erro"); }
    }
    return diz({ ok: n });
  } catch (e) { console.error("avisos:", (e as { code?: string })?.code || "erro"); return diz({ erro: "geral" }, 500); }
});
