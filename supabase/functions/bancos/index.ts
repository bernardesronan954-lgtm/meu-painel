// Busca saldo e compras no Pluggy. Só leitura no banco, e só pra quem está liberado e entrou com o código.
import { createClient } from "npm:@supabase/supabase-js@2";
import { conta, dono, fatura, mov, porMes, ruim, separado, UUID } from "./trata.js";
const API = "https://api.pluggy.ai";
const H = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS", "Content-Type": "application/json", "Cache-Control": "no-store" };
const diz = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: H });
class Erro extends Error { constructor(public cod: string, public st = 0) { super(cod); } }
async function pede(cam: string, chave: string) {
  for (let i = 0; ; i++) {
    const r = await fetch(API + cam, { headers: { "X-API-KEY": chave }, redirect: "error", signal: AbortSignal.timeout(25000) });
    if (r.ok) return r.json();
    await r.body?.cancel();
    if ((r.status === 429 || r.status >= 500) && i < 2) { await new Promise((k) => setTimeout(k, 800 * (i + 1))); continue; }
    throw new Erro("pluggy", r.status);
  }
}
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: H });
  if (req.method !== "POST") return diz({ erro: "metodo" }, 405);
  try {
    const auth = req.headers.get("Authorization") || "", token = auth.replace(/^Bearer /i, "");
    const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } }, auth: { persistSession: false, autoRefreshToken: false } });
    const { data: u, error: eu } = await sb.auth.getUser(token);
    if (eu || !u.user) return diz({ erro: "sessao" }, 401);
    let aal = "";
    try { aal = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)))).aal; } catch { /* sem nível */ }
    if (aal !== "aal2") return diz({ erro: "codigo" }, 403);
    const { data: lib } = await sb.from("convidados").select("bancos").limit(1);
    if (lib?.[0]?.bancos !== true) return diz({ erro: "liberado" }, 403);
    const uid = u.user.id, le = (l: string) => sb.from("itens").select("id,dados").eq("user_id", uid).eq("lista", l);
    const { data: cf, error: ec } = await sb.from("itens").select("id,dados").eq("user_id", uid).eq("lista", "config").in("id", ["pluggy", "extst"]);
    if (ec) throw ec;
    const ids: string[] = [...new Set<string>((cf.find((x) => x.id === "pluggy")?.dados?.itens || []).filter((x: string) => UUID.test(x)))].slice(0, 5);
    const ult = Date.parse(cf.find((x) => x.id === "extst")?.dados?.em || "") || 0;
    const cid = Deno.env.get("PLUGGY_CLIENT_ID"), seg = Deno.env.get("PLUGGY_CLIENT_SECRET");
    if (!cid || !seg) return diz({ erro: "chave" }, 409);
    if (!ids.length) return diz({ erro: "itens" }, 409);
    if (Date.now() - ult < 45000) return diz({ ok: true, cedo: true });
    const a = await fetch(API + "/auth", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ clientId: cid.trim(), clientSecret: seg.trim() }), redirect: "error", signal: AbortSignal.timeout(20000) });
    if (!a.ok) { await a.body?.cancel(); return diz({ erro: a.status < 500 ? "chaveErrada" : "pluggy" }, 502); }
    const chave = (await a.json()).apiKey;
    const h = new Date(Date.now() - 108e5), ini = new Date(Date.UTC(h.getUTCFullYear(), h.getUTCMonth() - 6, 1)).toISOString().slice(0, 10);
    const [{ data: B, error: e1 }, { data: E, error: e2 }] = await Promise.all([le("bancos"), le("extrato")]);
    if (e1 || e2) throw e1 || e2;
    const grava: { lista: string; id: string; dados: unknown }[] = [], tira: { lista: string; id: string }[] = [], falhas: { item: string; cod: string }[] = [], vivas = new Set<string>();
    const mudou = (v: unknown, n: unknown) => JSON.stringify(ordena(v)) !== JSON.stringify(ordena(n));
    await Promise.all(ids.map(async (id) => {
      try {
        const item = await pede("/items/" + id, chave);
        if (ruim(item)) throw new Erro("reconectar");
        const cs = (await pede("/accounts?itemId=" + id, chave)).results || [], pronto: typeof grava = [], fora: typeof tira = [];
        if (!cs.length) throw new Erro("vazio");
        const d = dono(cs, item);
        // faturas e dinheiro separado são extras: se o banco não mandar, o resto continua
        const extra = async (cam: string) => { try { return (await pede(cam, chave)).results || []; } catch { return null; } };
        const inv = await extra("/investments?itemId=" + id), sep = inv && inv.length ? separado(inv) : null;
        let posto = false;
        for (const c of cs) {
          if (!UUID.test(c.id)) continue;
          const cr = c.type === "CREDIT", l = [];
          let q = `?accountId=${c.id}&dateFrom=${ini}`;
          for (let p = 0; q && p < 40; p++) {
            const r = await pede("/v2/transactions" + q, chave);
            for (const t of r.results || []) { const x = mov(t, cr); if (x) l.push(x); }
            q = r.next ? (String(r.next).startsWith("?") ? String(r.next) : `?accountId=${c.id}&after=${encodeURIComponent(r.next)}`) : "";
          }
          const fats = cr ? await extra("/bills?accountId=" + c.id) : null, dados: Record<string, unknown> = conta(c, item, d);
          if (fats) dados.fats = fats.map(fatura).filter(Boolean).sort((a: { v: string }, b: { v: string }) => (a.v < b.v ? 1 : -1)).slice(0, 14);
          if (!cr && !posto && sep !== null) { dados.sep = sep; posto = true; }
          pronto.push({ lista: "bancos", id: c.id, dados });
          const M = porMes(l);
          for (const m in M) pronto.push({ lista: "extrato", id: c.id + "_" + m, dados: { c: c.id, m, l: M[m] } });
          for (const x of E!) if (x.dados.c === c.id && x.dados.m >= ini.slice(0, 7) && !M[x.dados.m]) fora.push({ lista: "extrato", id: x.id });
          vivas.add(c.id);
        }
        grava.push(...pronto); tira.push(...fora);
      } catch (e) {
        // banco com problema não apaga nada: só marca, e o que já veio continua no painel
        const cod = e instanceof Erro ? (e.st === 404 ? "sumiu" : e.cod) : "pluggy";
        falhas.push({ item: id, cod });
        for (const b of B!) if (b.dados.item === id) { vivas.add(b.id); grava.push({ lista: "bancos", id: b.id, dados: { ...b.dados, erro: cod } }); }
      }
    }));
    // conta que saiu da lista de conexões só é apagada se todos os bancos responderam
    if (!falhas.length) for (const b of B!) if (!vivas.has(b.id)) { tira.push({ lista: "bancos", id: b.id }); for (const x of E!) if (x.dados.c === b.id) tira.push({ lista: "extrato", id: x.id }); }
    const velho = new Map([...B!.map((x) => ["bancos/" + x.id, x.dados] as const), ...E!.map((x) => ["extrato/" + x.id, x.dados] as const)]);
    const em = new Date().toISOString(), linhas = grava.filter((x) => mudou(velho.get(x.lista + "/" + x.id), x.dados)).map((x) => ({ user_id: uid, ...x, em }));
    linhas.push({ user_id: uid, lista: "config", id: "extst", dados: { em, falhas, v: 2 }, em });
    for (let i = 0; i < linhas.length; i += 50) { const { error } = await sb.from("itens").upsert(linhas.slice(i, i + 50)); if (error) throw error; }
    for (const l of ["bancos", "extrato"]) { const x = tira.filter((t) => t.lista === l).map((t) => t.id); if (x.length) { const { error } = await sb.from("itens").delete().eq("user_id", uid).eq("lista", l).in("id", x); if (error) throw error; } }
    return diz({ ok: true, falhas });
  } catch (e) {
    console.error("bancos:", e instanceof Erro ? e.cod + " " + e.st : (e as { code?: string })?.code || "erro");
    return diz({ erro: "geral" }, 500);
  }
});
function ordena(v: unknown): unknown { return Array.isArray(v) ? v.map(ordena) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, ordena((v as Record<string, unknown>)[k])])) : v ?? null; }
