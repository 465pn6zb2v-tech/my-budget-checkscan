(function(root){
'use strict';
const B=typeof module!=='undefined'?require('./core'):root.Budget;
const empty=()=>({income:[],goals:[],moves:[],plans:[],custom:[],rules:[],lineEdits:[],productEdits:[]});
const need=(v,msg)=>{if(!v)throw Error(msg)};
const text=(v,max=120)=>{need(typeof v==='string'&&v.trim()&&v.trim().length<=max,'Заполни корректное название');return v.trim()};
const path=v=>{v=text(v,300).split('/').map(x=>x.trim()).join('/');need(v.split('/').every(Boolean),'Некорректная категория');return v};
const special=v=>['Нераспределённое','Требует уточнения','Без категории'].some(x=>v===x||v.startsWith(x+'/'));
const monthOK=v=>typeof v==='string'&&/^\d{4}-(0[1-9]|1[0-2])$/.test(v)&&v.slice(0,4)>='1900';
const positive=n=>Number.isSafeInteger(n)&&n>0,nonneg=n=>Number.isSafeInteger(n)&&n>=0;
const date=v=>{need(B.validDate(v),'Некорректная дата');return v};
const id=()=>globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
const validId=v=>{need(typeof v==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(v),'Некорректный идентификатор');return v};
const under=(v,p)=>v===p||v.startsWith(p+'/');
const active=a=>a.filter(x=>!x.deleted);
function mapped(v,rules){for(const r of rules)if(under(v,r.from))v=r.to+(r.flatten?'':v.slice(r.from.length));return v}
function rule(r){const from=path(r.from),to=path(r.to);need(!special(from)&&!special(to)&&!under(to,from),'Нельзя переместить категорию в саму себя или служебный раздел');return r.flatten===true?{from,to,flatten:true}:{from,to}}
function normalize(x){
 if(x==null)return empty();
 need(typeof x==='object'&&!Array.isArray(x),'Некорректные данные бюджета');
 const out=empty();
 x={lineEdits:[],productEdits:[],...x};
 for(const k of Object.keys(out))need(Array.isArray(x[k])&&x[k].length<=10000,'Некорректный раздел бюджета: '+k);
 function rows(k,fn){const seen=new Set();return x[k].map(o=>{need(o&&typeof o==='object','Некорректная запись');let key=validId(o.id);need(!seen.has(key),'Повтор идентификатора');seen.add(key);return o.deleted===true?{id:key,deleted:true}:fn(o,key)})}
 out.income=rows('income',(o,key)=>{need(positive(o.amount),'Некорректный доход');return {id:key,date:date(o.date),amount:o.amount,name:text(o.name)}});
 out.goals=rows('goals',(o,key)=>{need(positive(o.target)&&nonneg(o.initial),'Некорректная цель');return {id:key,name:text(o.name),target:o.target,initial:o.initial,deadline:o.deadline?date(o.deadline):'',archived:o.archived===true}});
 out.moves=rows('moves',(o,key)=>{need(Number.isSafeInteger(o.amount)&&o.amount!==0,'Некорректное пополнение');return {id:key,goal:validId(o.goal),date:date(o.date),amount:o.amount}});
 out.plans=rows('plans',(o,key)=>{need(monthOK(o.month)&&o.month===key&&nonneg(o.total)&&Array.isArray(o.limits)&&o.limits.length<=1000,'Некорректный план');const seen=new Set();let limits=o.limits.map(l=>{let category=path(l.category);need(!special(category)&&positive(l.amount)&&!seen.has(category),'Некорректный лимит');seen.add(category);return {category,amount:l.amount}});return {id:key,month:o.month,total:o.total,limits}});
 out.custom=[...new Set(x.custom.map(path))];need(out.custom.every(v=>!special(v)),'Служебная категория');
 out.rules=x.rules.map(rule);need(out.rules.length<=500,'Слишком много преобразований категорий');
 out.lineEdits=normalizeEdits(x.lineEdits,'line');out.productEdits=normalizeEdits(x.productEdits,'product');
 const gs=new Map(active(out.goals).map(g=>[g.id,g]));
 for(const move of active(out.moves))need(gs.has(move.goal),'Пополнение без цели');
 for(const g of gs.values())goalBalance(out,g.id);
 B.sum(active(out.income).map(i=>i.amount));B.sum(active(out.moves).map(i=>i.amount));B.sum([...gs.values()].map(g=>goalBalance(out,g.id)));
 return out;
}

const lineId=i=>JSON.stringify([i.key,i.index]);
const productId=i=>JSON.stringify([B.norm(i.store||''),B.norm(i.raw||i.name||'')]);
function normalizeEdits(a,kind){
 need(Array.isArray(a)&&a.length<=10000,'Слишком много правил товаров');
 const seen=new Set();
 return a.map(e=>{
  need(e&&typeof e.id==='string'&&e.id.length<=2000&&!seen.has(e.id),'Некорректное правило товара');seen.add(e.id);
  let p;try{p=JSON.parse(e.id)}catch{throw Error('Некорректный идентификатор')}
  need(Array.isArray(p)&&p.length===2&&typeof p[0]==='string'&&(kind==='line'?Number.isSafeInteger(p[1])&&p[1]>=0:typeof p[1]==='string'&&p[1].length>0),'Некорректный идентификатор');
  if(e.deleted===true)return {id:e.id,deleted:true};
  const category=path(e.category);need(!special(category),'Выбери обычную категорию');
  return e.name==null?{id:e.id,category}:{id:e.id,category,name:text(e.name,250)};
 });
}
function assign(x,lines,selected,category,scope='line',name){
 x=normalize(x);category=path(category);
 need(!special(category)&&mapped(category,x.rules)===category,'Выбери действующую категорию');
 need(['line','product'].includes(scope)&&Array.isArray(selected)&&selected.length>0&&selected.length<=10000,'Выбери товары');
 const byId=new Map(lines.filter(i=>i.index>=0).map(i=>[lineId(i),i]));
 const chosen=[...new Set(selected)].map(k=>{const i=byId.get(k);need(i,'Покупка не найдена');return i});
 if(scope==='line'){
  const a=new Map(x.lineEdits.map(e=>[e.id,e]));
  for(const i of chosen){const id=lineId(i),n=name??a.get(id)?.name;a.set(id,n==null?{id,category}:{id,category,name:n})}
  x.lineEdits=[...a.values()];
 }else{
  const a=new Map(x.productEdits.map(e=>[e.id,e])),single=new Map(x.lineEdits.map(e=>[e.id,e])),keys=new Set(chosen.map(productId));
  for(const id of keys){const n=name??a.get(id)?.name;a.set(id,n==null?{id,category}:{id,category,name:n})}
  for(const i of lines.filter(i=>i.index>=0&&keys.has(productId(i)))){const id=lineId(i),old=single.get(id);if(old&&!old.deleted)single.set(id,name==null&&old.name?{id,category,name:old.name}:{id,deleted:true})}
  x.productEdits=[...a.values()];x.lineEdits=[...single.values()];
 }
 return normalize(x);
}
function clearLine(x,i){x=normalize(x);const id=lineId(i);if(x.lineEdits.some(e=>e.id===id))x.lineEdits=upsert(x.lineEdits,{id,deleted:true});return normalize(x)}

function upsert(a,row){return [...a.filter(x=>x.id!==row.id),row]}
function goalBalance(x,key){
 const g=active(x.goals).find(z=>z.id===key);need(g,'Цель не найдена');let balance=g.initial;
 const daily=new Map();
 for(const m of active(x.moves).filter(z=>z.goal===key))daily.set(m.date,B.sum([daily.get(m.date)||0,m.amount]));
 for(const [,n] of [...daily].sort(([a],[b])=>a.localeCompare(b))){balance=B.sum([balance,n]);need(balance>=0,'Снятие превышает накопления на эту дату')}
 return balance;
}
function edit(x,kind,data){
 x=normalize(x);const key=data.id||id();
 if(kind==='income')x.income=upsert(x.income,{...data,id:key});
 else if(kind==='goal')x.goals=upsert(x.goals,{...data,id:key});
 else if(kind==='move')x.moves=upsert(x.moves,{...data,id:key});
 else if(kind==='plan'){const m=data.month;let p=active(x.plans).find(z=>z.id===m)||{id:m,month:m,total:0,limits:[]};x.plans=upsert(x.plans,{...p,total:data.total})}
 else if(kind==='limit'){const m=data.month,c=path(data.category);let p=active(x.plans).find(z=>z.id===m)||{id:m,month:m,total:0,limits:[]};need(nonneg(data.amount),'Некорректный лимит');let limits=p.limits.filter(l=>l.category!==c);if(data.amount)limits.push({category:c,amount:data.amount});x.plans=upsert(x.plans,{...p,limits})}
 else if(kind==='delete'){need(['income','moves'].includes(data.collection),'Нельзя удалить');need(active(x[data.collection]).some(z=>z.id===key),'Запись не найдена');x[data.collection]=upsert(x[data.collection],{id:key,deleted:true})}
 else if(kind==='custom'){const c=path(data.category);need(!special(c)&&mapped(c,x.rules)===c,'Выбери новое название категории');x.custom=[...new Set([...x.custom,c])]}
 else if(kind==='rule'){
   const r=rule(data);need(mapped(r.to,x.rules)===r.to,'Выбери действующую целевую категорию');
   x.rules.push(r);x.custom=[...new Set([...x.custom.map(c=>mapped(c,[r])),r.to])];
   x.plans=x.plans.map(p=>{if(p.deleted)return p;const limits=p.limits.map(l=>({...l,category:mapped(l.category,[r])}));need(new Set(limits.map(l=>l.category)).size===limits.length,'Сначала убери один из совпадающих лимитов в плане');return {...p,limits}});
 }else throw Error('Неизвестная операция');
 return normalize(x);
}
function displayLines(lines,x){const p=new Map((x.productEdits||[]).filter(e=>!e.deleted).map(e=>[e.id,e])),l=new Map((x.lineEdits||[]).filter(e=>!e.deleted).map(e=>[e.id,e]));return lines.map(i=>{const a=i.index>=0?p.get(productId(i)):null,b=i.index>=0?l.get(lineId(i)):null;return {...i,name:b?.name??a?.name??i.name,category:mapped(b?.category??a?.category??i.category,x.rules)}})}
function catalog(base,x){return [...new Set([...base.map(v=>mapped(v,x.rules)),...x.custom,...(x.lineEdits||[]).filter(e=>!e.deleted).map(e=>mapped(e.category,x.rules)),...(x.productEdits||[]).filter(e=>!e.deleted).map(e=>mapped(e.category,x.rules)),...active(x.plans).flatMap(p=>p.limits.map(l=>l.category))].flatMap(v=>v.split('/').map((_,i,a)=>a.slice(0,i+1).join('/'))))].sort((a,b)=>a.localeCompare(b,'ru'))}
function summary(x,lines,month){
 need(monthOK(month),'Некорректный месяц');
 const items=lines.filter(i=>i.date.startsWith(month)),incomeRows=active(x.income).filter(i=>i.date.startsWith(month)),moves=active(x.moves).filter(i=>i.date.startsWith(month)),plan=active(x.plans).find(p=>p.month===month)||{total:0,limits:[]};
 const income=B.sum(incomeRows.map(i=>i.amount)),spent=B.sum(items.map(i=>i.amount)),allocated=B.sum(moves.map(i=>i.amount));
 return {income,spent,allocated,balance:B.sum([income,-spent,-allocated]),plan:plan.total,remaining:plan.total?B.sum([plan.total,-spent]):null,limits:plan.limits.map(l=>({...l,spent:B.sum(items.filter(i=>under(i.category,l.category)).map(i=>i.amount))})),incomeRows,moves};
}
function insights(lines){
 const valid=lines.filter(i=>i.index>=0&&i.amount>0),p=new Map();
 for(const i of valid){const key=B.norm(i.raw)+'|'+B.norm(i.store);let g=p.get(key)||{name:i.name,store:i.store,keys:new Set(),months:new Set(),amount:0};g.keys.add(i.key);g.months.add(i.date.slice(0,7));g.amount=B.sum([g.amount,i.amount]);p.set(key,g)}
 return [...p.values()].filter(g=>g.keys.size>=2).map(g=>({name:g.name,store:g.store,count:g.keys.size,months:g.months.size,amount:g.amount})).sort((a,b)=>b.count-a.count||b.amount-a.amount).slice(0,20);
}
function merge(local,incoming){
 local=normalize(local);incoming=normalize(incoming);
 const out={...local};let conflicts=0;
 const same=JSON.stringify(local.rules)===JSON.stringify(incoming.rules);
 // Keep current taxonomy if it is already used; do not silently merge incompatible limits.
 const adopt=!local.rules.length&&!local.plans.length&&!local.custom.length&&!local.lineEdits.length&&!local.productEdits.length;
 if(adopt)out.rules=incoming.rules;else if(!same&&incoming.rules.length)conflicts++;
 for(const k of ['income','goals','moves','plans']){
  const m=new Map(local[k].map(r=>[r.id,r]));
  for(const r of incoming[k]){
   if(!m.has(r.id)){if(k==='plans'&&!same&&!adopt){conflicts++;continue}m.set(r.id,r)}
   else if(JSON.stringify(m.get(r.id))!==JSON.stringify(r))conflicts++;
  }
  out[k]=[...m.values()];
 }
 out.custom=[...new Set([...local.custom,...incoming.custom.map(c=>same||adopt?c:mapped(c,out.rules))])];
 for(const k of ['lineEdits','productEdits']){const m=new Map(local[k].map(r=>[r.id,r]));for(const r of incoming[k]){if(!m.has(r.id)){if(!same&&!adopt&&!r.deleted){conflicts++;continue}m.set(r.id,r)}else if(JSON.stringify(m.get(r.id))!==JSON.stringify(r))conflicts++}out[k]=[...m.values()]}
 return {finance:normalize(out),conflicts};
}
const api={lineId,productId,assign,clearLine,empty,normalize,edit,active,goalBalance,displayLines,catalog,summary,insights,merge,monthOK,special};
if(typeof module!=='undefined')module.exports=api;else root.Finance=api;
})(globalThis);
