"use client";

import { useEffect, useState } from "react";
import { AppShell } from "@/components/app-shell";

type Doc={id:string;documentNumber:string;supplierName:string;supplierIco:string|null;supplierDic:string|null;issueDate:string;dueDate:string|null;amount:string;paidAmount:string;paymentMethod:string;note:string|null;attachmentUrl:string|null;categoryId:string|null;category:{name:string}|null};
type Account={id:string;name:string};
type Category={id:string;name:string;type:string;isActive:boolean};
const money=(v:number)=>v.toLocaleString("cs-CZ",{minimumFractionDigits:2,maximumFractionDigits:2})+" Kč";

export default function ReceivedPage(){
 const [items,setItems]=useState<Doc[]>([]);
 const [bankAccounts,setBankAccounts]=useState<Account[]>([]);
 const [cashRegisters,setCashRegisters]=useState<Account[]>([]);
 const [categories,setCategories]=useState<Category[]>([]);
 const [error,setError]=useState("");
 const [search,setSearch]=useState("");
 const [openId,setOpenId]=useState<string|null>(null);
 const [saving,setSaving]=useState(false);
 const [documentOpen,setDocumentOpen]=useState(false);
 const [editingDocument,setEditingDocument]=useState<Doc|null>(null);
 const [documentForm,setDocumentForm]=useState({supplierName:"",supplierIco:"",supplierDic:"",documentNumber:"",issueDate:new Date().toISOString().slice(0,10),dueDate:"",amount:"",paymentMethod:"BANK_TRANSFER",categoryId:"",note:"",attachmentUrl:""});
 const [form,setForm]=useState({amount:"",paidAt:new Date().toISOString().slice(0,10),method:"BANK_TRANSFER",bankAccountId:"",cashRegisterId:"",note:""});

 async function load(){
   const [dr,ar,cr]=await Promise.all([fetch("/api/received-documents"),fetch("/api/finance/accounts"),fetch("/api/settings/categories")]);
   const d=await dr.json().catch(()=>({})); const a=await ar.json().catch(()=>({}));
   const c=await cr.json().catch(()=>({}));
   if(!dr.ok) throw new Error(d.error??"Nepodařilo se načíst přijaté doklady.");
   setItems(d.documents??[]);
   if(ar.ok){setBankAccounts(a.bankAccounts??[]);setCashRegisters(a.cashRegisters??[]);}
   if(cr.ok)setCategories((c.categories??[]).filter((x:Category)=>x.isActive&&(x.type==="EXPENSE"||x.type==="BOTH")));
 }
 useEffect(()=>{load().catch(e=>setError(e.message));},[]);
 const outstanding=items.reduce((s,x)=>s+Math.max(0,Number(x.amount)-Number(x.paidAmount)),0);
 const filteredItems=items.filter(x=>{const q=search.trim().toLocaleLowerCase("cs");return !q||[x.documentNumber,x.supplierName,x.supplierIco,x.category?.name].filter(Boolean).some(value=>value!.toLocaleLowerCase("cs").includes(q));});

 function openPayment(x:Doc){
   const remaining=Math.max(0,Number(x.amount)-Number(x.paidAmount));
   setOpenId(x.id);
   setForm({amount:remaining.toFixed(2),paidAt:new Date().toISOString().slice(0,10),method:"BANK_TRANSFER",bankAccountId:"",cashRegisterId:"",note:""});
   setError("");
 }
 async function createPayment(e:React.FormEvent){
   e.preventDefault(); if(!openId)return; setSaving(true);setError("");
   try{
     const r=await fetch("/api/received-documents/"+openId+"/payments",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(form)});
     const d=await r.json().catch(()=>({}));
     if(!r.ok)throw new Error(d.error??"Úhradu se nepodařilo uložit.");
     setOpenId(null); await load();
   }catch(e){setError(e instanceof Error?e.message:"Úhradu se nepodařilo uložit.");}
   finally{setSaving(false);}
 }
 function openNewDocument(){setEditingDocument(null);setDocumentForm({supplierName:"",supplierIco:"",supplierDic:"",documentNumber:"",issueDate:new Date().toISOString().slice(0,10),dueDate:"",amount:"",paymentMethod:"BANK_TRANSFER",categoryId:"",note:"",attachmentUrl:""});setDocumentOpen(true);setError("");}
 function editDocument(doc:Doc){setEditingDocument(doc);setDocumentForm({supplierName:doc.supplierName,supplierIco:doc.supplierIco??"",supplierDic:doc.supplierDic??"",documentNumber:doc.documentNumber,issueDate:doc.issueDate.slice(0,10),dueDate:doc.dueDate?.slice(0,10)??"",amount:String(doc.amount),paymentMethod:doc.paymentMethod,categoryId:doc.categoryId??"",note:doc.note??"",attachmentUrl:doc.attachmentUrl??""});setDocumentOpen(true);setError("");}
 async function saveDocument(e:React.FormEvent){e.preventDefault();setSaving(true);setError("");try{const r=await fetch(editingDocument?"/api/received-documents/"+editingDocument.id:"/api/received-documents",{method:editingDocument?"PATCH":"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(documentForm)});const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.error??"Doklad se nepodařilo uložit.");setDocumentOpen(false);setEditingDocument(null);await load();}catch(e){setError(e instanceof Error?e.message:"Doklad se nepodařilo uložit.");}finally{setSaving(false);}}
 async function deleteDocument(doc:Doc){if(Number(doc.paidAmount)>0){setError("Uhrazený doklad nelze smazat, dokud nejsou zrušeny úhrady.");return;}if(!window.confirm("Opravdu chcete tento přijatý doklad smazat?"))return;const r=await fetch("/api/received-documents/"+doc.id,{method:"DELETE"});const d=await r.json().catch(()=>({}));if(!r.ok){setError(d.error??"Doklad se nepodařilo smazat.");return;}await load();}

 return <AppShell><div className="content">
  <header className="page-header"><div><p className="eyebrow">Přijaté</p><h1 className="page-title">Přijaté faktury</h1><p className="page-subtitle">Evidence dodavatelských dokladů a závazků. Úhrada se zapisuje jako skutečný výdaj.</p></div><button className="button button-primary" onClick={openNewDocument}>+ Nový doklad</button></header>
  {error&&<div className="auth-error settings-message">{error}</div>}
  <section className="stats-grid"><div className="stat-card"><span>Počet dokladů</span><strong>{items.length}</strong><small>evidovaných dodavatelských dokladů</small></div><div className="stat-card"><span>Závazky</span><strong>{money(outstanding)}</strong><small>neuhrazená část</small></div></section>
  {documentOpen&&<form className="panel invoice-editor" onSubmit={saveDocument}><div className="panel-header"><div><h2>{editingDocument?"Upravit":"Nový"} přijatý doklad</h2><span>Doklad s úhradou nelze snížit pod již zaplacenou částku.</span></div></div><div className="settings-grid"><Field label="Dodavatel" value={documentForm.supplierName} onChange={v=>setDocumentForm({...documentForm,supplierName:v})} required/><Field label="Číslo dokladu" value={documentForm.documentNumber} onChange={v=>setDocumentForm({...documentForm,documentNumber:v})} required/><Field label="IČO dodavatele" value={documentForm.supplierIco} onChange={v=>setDocumentForm({...documentForm,supplierIco:v})}/><Field label="DIČ dodavatele" value={documentForm.supplierDic} onChange={v=>setDocumentForm({...documentForm,supplierDic:v})}/><Field label="Datum vystavení" type="date" value={documentForm.issueDate} onChange={v=>setDocumentForm({...documentForm,issueDate:v})} required/><Field label="Splatnost" type="date" value={documentForm.dueDate} onChange={v=>setDocumentForm({...documentForm,dueDate:v})}/><Field label="Částka" type="number" value={documentForm.amount} onChange={v=>setDocumentForm({...documentForm,amount:v})} required/><div className="auth-field"><label>Způsob úhrady</label><select value={documentForm.paymentMethod} onChange={e=>setDocumentForm({...documentForm,paymentMethod:e.target.value})}><option value="BANK_TRANSFER">Bankovní převod</option><option value="CASH">Hotově</option><option value="CARD">Kartou</option><option value="OTHER">Jiné</option></select></div><div className="auth-field"><label>Kategorie výdaje</label><select value={documentForm.categoryId} onChange={e=>setDocumentForm({...documentForm,categoryId:e.target.value})}><option value="">Bez kategorie</option>{categories.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></div><Field label="Poznámka" value={documentForm.note} onChange={v=>setDocumentForm({...documentForm,note:v})}/><Field label="Odkaz na přílohu" value={documentForm.attachmentUrl} onChange={v=>setDocumentForm({...documentForm,attachmentUrl:v})}/></div><div className="invoice-form-actions"><button type="button" className="button button-secondary" onClick={()=>setDocumentOpen(false)}>Zrušit</button><button className="button button-primary" disabled={saving}>{saving?"Ukládám…":"Uložit doklad"}</button></div></form>}
  {openId&&<form className="panel invoice-editor" onSubmit={createPayment}>
   <div className="panel-header"><div><h2>Úhrada přijatého dokladu</h2><span>{items.find(x=>x.id===openId)?.supplierName} · {items.find(x=>x.id===openId)?.documentNumber}</span></div></div>
   <div className="settings-grid">
    <Field label="Částka" type="number" value={form.amount} onChange={v=>setForm({...form,amount:v})} required/>
    <Field label="Datum úhrady" type="date" value={form.paidAt} onChange={v=>setForm({...form,paidAt:v})}/>
    <div className="auth-field"><label>Způsob úhrady</label><select value={form.method} onChange={e=>setForm({...form,method:e.target.value,bankAccountId:"",cashRegisterId:""})}><option value="BANK_TRANSFER">Bankovní převod</option><option value="CASH">Hotově</option><option value="CARD">Kartou</option><option value="OTHER">Jiné</option></select></div>
    {form.method==="BANK_TRANSFER"&&<div className="auth-field"><label>Bankovní účet</label><select value={form.bankAccountId} onChange={e=>setForm({...form,bankAccountId:e.target.value})} required><option value="">Vyberte účet</option>{bankAccounts.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></div>}
    {form.method==="CASH"&&<div className="auth-field"><label>Pokladna</label><select value={form.cashRegisterId} onChange={e=>setForm({...form,cashRegisterId:e.target.value})} required><option value="">Vyberte pokladnu</option>{cashRegisters.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></div>}
    <Field label="Poznámka" value={form.note} onChange={v=>setForm({...form,note:v})}/>
   </div>
   <div className="invoice-form-actions"><button className="button button-secondary" type="button" onClick={()=>setOpenId(null)}>Zrušit</button><button className="button button-primary" disabled={saving}>{saving?"Ukládám…":"Zadat úhradu"}</button></div>
  </form>}
  <section className="panel"><div className="panel-header"><div><h2>Evidence dokladů</h2><span>{filteredItems.length} z {items.length} dokladů</span></div><input className="customer-search" placeholder="Hledat číslo, dodavatele nebo IČO…" value={search} onChange={e=>setSearch(e.target.value)}/></div><div className="table-wrap"><table className="data-table"><thead><tr><th>Číslo</th><th>Dodavatel</th><th>Datum</th><th>Splatnost</th><th>Kategorie</th><th className="amount">Částka</th><th className="amount">Zbývá</th><th></th></tr></thead><tbody>{filteredItems.length?filteredItems.map(x=>{const remaining=Math.max(0,Number(x.amount)-Number(x.paidAmount));return <tr key={x.id}><td>{x.documentNumber}</td><td>{x.supplierName}</td><td>{new Date(x.issueDate).toLocaleDateString("cs-CZ")}</td><td>{x.dueDate?new Date(x.dueDate).toLocaleDateString("cs-CZ"):"—"}</td><td>{x.category?.name||"—"}</td><td className="amount">{money(Number(x.amount))}</td><td className="amount">{money(remaining)}</td><td><div className="row-actions">{remaining>0&&<button className="button button-secondary button-small" onClick={()=>openPayment(x)}>Úhrada</button>}<button className="button button-secondary button-small" onClick={()=>editDocument(x)}>Upravit</button><button className="button button-secondary button-small button-delete-subtle" disabled={Number(x.paidAmount)>0} onClick={()=>deleteDocument(x)}>Smazat</button></div></td></tr>}) : <tr><td colSpan={8} className="empty-cell">Žádný doklad neodpovídá filtru.</td></tr>}</tbody></table></div></section>
 </div></AppShell>
}
function Field({label,value,onChange,type="text",required=false}:{label:string;value:string;onChange:(v:string)=>void;type?:string;required?:boolean}){
 const id=label.toLowerCase().replace(/[^a-z0-9]+/g,"-");
 return <div className="auth-field"><label htmlFor={id}>{label}{required?" *":""}</label><input id={id} type={type} value={value} required={required} min={type==="number"?"0":undefined} step={type==="number"?"0.01":undefined} onChange={e=>onChange(e.target.value)}/></div>;
}

