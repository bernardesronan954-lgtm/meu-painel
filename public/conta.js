// Conta de cada pessoa e gravação dos dados, no Supabase. O painel continua o mesmo por cima.
(()=>{const C=window.PAINEL||{},$=i=>document.getElementById(i),MK='mp_manter';
const ls={get:(s,k)=>{try{return s.getItem(k)}catch{return null}},set:(s,k,v)=>{try{s.setItem(k,v)}catch{}},del:(s,k)=>{try{s.removeItem(k)}catch{}}};
// manter conectado: guarda a sessão no aparelho; sem manter, some ao fechar o navegador
const cofre={getItem:k=>ls.get(localStorage,k)??ls.get(sessionStorage,k),setItem:(k,v)=>{const m=ls.get(localStorage,MK)!=='0';ls.set(m?localStorage:sessionStorage,k,v);ls.del(m?sessionStorage:localStorage,k)},removeItem:k=>{ls.del(localStorage,k);ls.del(sessionStorage,k)}};
const falta=!C.url||!C.chave,sb=falta?null:supabase.createClient(C.url,C.chave,{auth:{storage:cofre,persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
let eu=null,dados=null,carga=null,canal=null;const ouv={};
const foto=c=>({docs:Object.entries(dados[c]||{}).map(([id,v])=>({id,exists:true,data:()=>v,metadata:{fromCache:false}})),metadata:{fromCache:false}});
const avisa=c=>{for(const f of ouv[c]||[])f(foto(c))};
async function busca(){const d={};for(let i=0;;i+=1000){const{data,error}=await sb.from('itens').select('lista,id,dados').order('lista').order('id').range(i,i+999);if(error)throw error;for(const x of data)(d[x.lista]??={})[x.id]=x.dados;if(data.length<1000)return d}}
async function recarrega(){if(!eu||!dados)return;try{const d=await busca();dados=d;for(const c in ouv)avisa(c)}catch{}}
function escuta(){canal=sb.channel('itens-'+eu.id).on('postgres_changes',{event:'*',schema:'public',table:'itens',filter:'user_id=eq.'+eu.id},p=>{const n=p.eventType==='DELETE'?p.old:p.new;if(!n?.lista||!n.id)return;const m={...dados[n.lista]};if(p.eventType==='DELETE')delete m[n.id];else m[n.id]=n.dados;dados[n.lista]=m;avisa(n.lista)}).subscribe()}
document.addEventListener('visibilitychange',()=>{if(!document.hidden)recarrega()});
const parte=p=>p.split('/').slice(-2);
const db={doc:p=>{const[c,id]=parte(p);return{
 set:async v=>{const{error}=await sb.from('itens').upsert({user_id:eu.id,lista:c,id,dados:v,em:new Date().toISOString()});if(error)throw error;dados[c]={...dados[c],[id]:v};avisa(c)},
 delete:async()=>{const{error}=await sb.from('itens').delete().eq('user_id',eu.id).eq('lista',c).eq('id',id);if(error)throw error;const m={...dados[c]};delete m[id];dados[c]=m;avisa(c)}}},
 collection:p=>{const c=p.split('/').pop();return{onSnapshot:(f,erro)=>{(ouv[c]??=[]).push(f);carga??=busca().then(d=>{dados=d;escuta()});carga.then(()=>f(foto(c)),e=>erro?.(e))}}}};
// imagens das notas: ficam numa pasta particular e abrem com um endereço temporário
const caixa=()=>sb.storage.from('imagens'),URLS=new Map,urlDe=id=>{if(!URLS.has(id))URLS.set(id,caixa().download(eu.id+'/'+id).then(r=>{if(r.error)throw r.error;return URL.createObjectURL(r.data)}).catch(e=>{URLS.delete(id);throw e}));return URLS.get(id)};
const assets={upload:async b=>{const id=crypto.randomUUID(),{error}=await caixa().upload(eu.id+'/'+id,b,{contentType:b.type});if(error)throw error;URLS.set(id,Promise.resolve(URL.createObjectURL(b)));return{id}},delete:async id=>{await caixa().remove([eu.id+'/'+id]);URLS.delete(id)}};
const troca=e=>{const m=/^\/_blob\/([\w-]+)$/.exec(e.getAttribute('src')||'');if(!m)return;e.removeAttribute('src');urlDe(m[1]).then(u=>e.src=u,()=>e.alt='Imagem não carregou')};
new MutationObserver(R=>{for(const r of R)for(const n of r.addedNodes)if(n.nodeType===1){if(n.matches('img'))troca(n);n.querySelectorAll?.('img[src^="/_blob/"]').forEach(troca)}}).observe(document.documentElement,{childList:true,subtree:true});
const downloads={save:async({filename,data})=>{const f=new File([data],filename,{type:'application/json'});if(navigator.canShare?.({files:[f]})&&matchMedia('(pointer:coarse)').matches)return navigator.share({files:[f]});const a=document.createElement('a');a.href=URL.createObjectURL(f);a.download=filename;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),6e4)}};
window.claude={use:async n=>({db,assets,downloads,user:{id:async()=>eu?.id}})[n]||null};
// ---------- tela de entrada ----------
const ERR=e=>{const m=(e?.code||'')+' '+(e?.message||'');return /invalid.*credentials/i.test(m)?'E-mail ou senha não conferem.':/not.?confirmed/i.test(m)?'Confirme o e-mail pelo link que você recebeu e entre de novo.':/email_nao_convidado|Database error saving/i.test(m)?'Este e-mail não está na lista de quem pode usar o painel.':/already/i.test(m)?'Já existe uma conta com este e-mail. Toque em Entrar.':/rate|too many|429/i.test(m)?'Muitas tentativas seguidas. Espere alguns minutos e tente de novo.':/weak|password.*(least|short)/i.test(m)?'Escolha uma senha mais forte, com pelo menos 8 caracteres.':/same.*password|different from the old/i.test(m)?'A senha nova precisa ser diferente da atual.':/signup.*disabled|signups not allowed/i.test(m)?'Novas contas estão desligadas.':/invalid.*email|validate email/i.test(m)?'Confira o e-mail.':/fetch|network/i.test(m)?'Sem conexão. Confira a internet e tente de novo.':'Não deu certo agora. Tente de novo em instantes.'};
let segue=null,rec=false;
async function envia(md,d){if(md!=='nova'&&md!=='esqueci')ls.set(localStorage,MK,d.lembra?'1':'0');let r;
 if(md==='entrar')r=await sb.auth.signInWithPassword({email:d.mail,password:d.senha});else if(md==='criar')r=await sb.auth.signUp({email:d.mail,password:d.senha,options:{data:{nome:d.nome.slice(0,60)},emailRedirectTo:location.origin}});else if(md==='esqueci')r=await sb.auth.resetPasswordForEmail(d.mail,{redirectTo:location.origin});else r=await sb.auth.updateUser({password:d.senha});
 if(r.error)return{erro:ERR(r.error)};if(md==='esqueci')return{modo:'entrar',msg:'Se este e-mail tiver conta, o link chega em alguns minutos.'};if(md==='criar'&&!r.data.session)return{modo:'entrar',msg:'Conta criada. Confirme pelo link no seu e-mail e entre.'};
 rec=false;if(md==='nova')history.replaceState(null,'',location.pathname);const u=md==='nova'?(await sb.auth.getUser()).data.user:r.data.user;return{ok:1,nome:u.user_metadata?.nome||'',depois:()=>entra(u)}}
function tela(md){document.body.classList.add('fora');$('login').innerHTML='';LGN.on({email:1,md,min:8,lembra:ls.get(localStorage,MK)!=='0',envia:async(m,d)=>{try{return await envia(m,d)}catch(x){return{erro:ERR(x)}}}})}
function entra(u){if(eu)return;eu=u;segue()}
window.SITE={get nome(){return eu?.user_metadata?.nome||eu?.email?.split('@')[0]||''},get email(){return eu?.email||''},
 abre(f){segue=f;if(falta){tiraSpl();document.body.classList.add('fora');$('login').innerHTML='<p>Falta preencher o config.js com o endereço e a chave pública do Supabase.</p>';return}
  sb.auth.onAuthStateChange((ev,s)=>{if(ev==='PASSWORD_RECOVERY'){rec=true;eu=null;setTimeout(()=>tela('nova'))}else if(eu&&(ev==='SIGNED_OUT'||s?.user&&s.user.id!==eu.id))location.reload()});
  sb.auth.getSession().then(({data})=>setTimeout(()=>{if(rec)return;data.session?entra(data.session.user):tela('entrar')},60),()=>tela('entrar'))},
 async sair(){if(canal)await sb.removeChannel(canal).catch(()=>{});await sb.auth.signOut({scope:'local'}).catch(()=>{});location.hash='';location.reload()},
 async trocaSenha(a,n){if(n.length<8)return 'Use pelo menos 8 caracteres na senha nova.';const r=await sb.auth.signInWithPassword({email:eu.email,password:a});if(r.error)return /credentials/i.test(r.error.message)?'A senha atual não confere.':ERR(r.error);const q=await sb.auth.updateUser({password:n});return q.error?ERR(q.error):''}}
})();
