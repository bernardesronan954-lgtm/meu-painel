// Transforma o que vem do Pluggy no formato do painel. Não guarda CPF, CNPJ nem número de conta.
export const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const txt=(s,n=120)=>String(s??'').replace(/[\u0000-\u001f]+/g,' ').replace(/\d{3}\.?\d{3}\.?\d{3}-?\d{2}|\d{2}\.?\d{3}\.?\d{3}\/\d{4}-?\d{2}/g,'').replace(/\s+/g,' ').trim().slice(0,n);
export const cent=v=>Number.isFinite(+v)&&v!==null&&v!==''?Math.round(+v*100):null;
// meia-noite em UTC é só a data; com hora, passa pro horário de Brasília
export function dia(s){s=String(s||'');if(!/^\d{4}-\d\d-\d\d/.test(s))return '';if(s.length<11||/T00:00:00(\.0+)?Z?$/.test(s))return s.slice(0,10);const t=Date.parse(s);return Number.isNaN(t)?s.slice(0,10):new Date(t-108e5).toISOString().slice(0,10)}
export const ruim=i=>['LOGIN_ERROR','WAITING_USER_INPUT','WAITING_USER_ACTION'].includes(i?.status)||i?.consentExpiresAt&&Date.parse(i.consentExpiresAt)<Date.now();
export function conta(a,item){const cr=a.type==='CREDIT',c=a.creditData||{},cn=item.connector||{};return{banco:txt(cn.name,40)||'Banco',nome:txt(a.marketingName||a.name,50)||(cr?'Cartão':'Conta'),sub:txt(a.subtype,30),cr,pj:cn.type==='BUSINESS_BANK'||/empresa|\bpj\b|business/i.test(cn.name||''),saldo:cent(a.balance)??0,
 ...(cr?{lim:cent(c.creditLimit),disp:cent(c.availableCreditLimit),vence:dia(c.balanceDueDate)||'',f4:String(a.number||'').replace(/\D/g,'').slice(-4)}:{}),item:item.id,em:item.lastUpdatedAt||item.updatedAt||''}}
export function mov(t,cr){const d=dia(t.date);const bruto=cent(t.currencyCode&&t.currencyCode!=='BRL'&&t.amountInAccountCurrency!=null?t.amountInAccountCurrency:t.amount);if(!d||bruto===null||!t.id)return null;
 // cartão: valor positivo é compra. conta: quem manda é o tipo
 const sai=cr?bruto>0:t.type==='DEBIT',m=t.creditCardMetadata||{},x={i:String(t.id),d,t:txt(t.description||t.descriptionRaw)||'Sem descrição',v:Math.abs(bruto),s:sai?1:0};
 const nome=txt(t.merchant?.name||(sai?t.paymentData?.receiver?.name:t.paymentData?.payer?.name),60);if(nome)x.n=nome;if(t.category)x.c=txt(t.category,50);if(m.payeeMCC)x.m=+m.payeeMCC||0;if(m.totalInstallments>1)x.p=`${+m.installmentNumber||1}/${+m.totalInstallments}`;if(t.status==='PENDING')x.f=1;if(t.operationType)x.o=txt(t.operationType,40);return x}
export function porMes(l){const M={};for(const x of l)(M[x.d.slice(0,7)]??=[]).push(x);for(const k in M)M[k].sort((a,b)=>a.d<b.d?1:a.d>b.d?-1:a.i<b.i?-1:1);return M}
