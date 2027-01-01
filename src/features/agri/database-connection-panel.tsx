import { useEffect, useState } from "react";
import { Database, Lock, RefreshCw, ShieldCheck } from "lucide-react";
import { connectDatabase, databaseOverview, disconnectDatabase, hasDatabaseSession, type DatabaseWorkspace } from "./database-connection";
import "./database-connection.css";

const rupees=(paise:number)=>new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR",minimumFractionDigits:2}).format(Number(paise)/100);
const count=(n:number)=>new Intl.NumberFormat("en-IN").format(Number(n));
export function DatabaseConnectionPanel(){
  const [rows,setRows]=useState<DatabaseWorkspace[]|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [signedIn,setSignedIn]=useState(false);
  const [checked,setChecked]=useState("");
  const load=async()=>{
    setBusy(true);setError("");
    try{const data=await databaseOverview();setRows(data);setSignedIn(true);setChecked(new Date().toLocaleTimeString("en-IN"));}
    catch(e){setRows(null);setSignedIn(hasDatabaseSession());setError(e instanceof Error?e.message:"Connection failed.");}
    finally{setBusy(false);}
  };
  useEffect(()=>{if(hasDatabaseSession())void load()},[]);
  const login=async(form:HTMLFormElement)=>{
    if(busy||!form.reportValidity())return;
    const data=new FormData(form);
    const email=String(data.get("email")??""),password=String(data.get("password")??"");
    form.reset();setBusy(true);setError("");setRows(null);
    try{const result=await connectDatabase(email,password);setRows(result);setSignedIn(true);setChecked(new Date().toLocaleTimeString("en-IN"));}
    catch(error){setSignedIn(false);setError(error instanceof Error?error.message:"Connection failed.");}
    finally{setBusy(false)}
  };
  const logout=async()=>{setBusy(true);setRows(null);setSignedIn(false);setError("");try{await disconnectDatabase()}catch{setError("Could not complete sign-out. Try again.")}finally{setBusy(false)}};
  return <div className="ag-settings-content ag-settings-content-full ag-db-panel">
    <section className="ag-settings-card ag-db-intro">
      <div className="ag-db-banner"><span className="ag-db-icon"><Database size={23}/></span><div><h2>Cloud database</h2><p>Secure Supabase connection · separate shops and workspaces</p></div><span className={`ag-db-state ${rows?.length?"ag-db-connected":""}`}>{rows?.length?"Connected":signedIn?"No authorized shop":"Not signed in"}</span></div>
      <p className="ag-db-note"><Lock size={17}/> Sign in once to your shop. The active session reconnects automatically when you refresh or change screens.</p>
      {!signedIn?<form className="ag-db-login" method="post" onSubmit={e=>{e.preventDefault();void login(e.currentTarget)}}>
        <label className="ag-setting-field"><span>Shop account email</span><input aria-label="Shop account email" name="email" type="email" autoComplete="username" required placeholder="Owner email"/></label>
        <label className="ag-setting-field"><span>Password</span><input aria-label="Shop account password" name="password" type="password" autoComplete="current-password" required placeholder="Shop account password"/></label>
        <button type="submit" className="ag-btn ag-btn-primary" disabled={busy} onClick={e=>{e.preventDefault();const form=e.currentTarget.form;if(form)void login(form);}}><ShieldCheck size={16}/>{busy?"Connecting…":"Sign in to shop"}</button>
      </form>:<div className="ag-db-actions"><button type="button" className="ag-btn ag-btn-primary" onClick={load} disabled={busy}><RefreshCw size={15}/> Refresh connection</button><button type="button" className="ag-btn ag-btn-outline" onClick={logout} disabled={busy}>Disconnect</button>{checked&&<small>Checked at {checked}</small>}</div>}
      {!signedIn&&<p className="ag-settings-description"><a href="/shop-recovery.html">Forgot shop password?</a></p>}
      {error&&<p role="alert" className="ag-db-error">{error}</p>}
      {rows?.length===0&&<p role="status">This login has no authorized AgriLedger shop. Contact the shop owner.</p>}
    </section>
    {!!rows?.length&&<section className="ag-settings-card"><h2>Database records</h2><p className="ag-settings-description">These counts come directly from the cloud database, not this browser.</p><div className="ag-db-records">{rows.map(r=><article key={r.workspace_id} className="ag-db-workspace">
      <header><div><b>{r.workspace==="old"?"Old Data":r.workspace==="new"?"New Data":r.workspace}</b><p>{r.shop_name}</p></div><span className="ag-db-state">{r.status==="STAGING"?"Ready for review":r.status}</span></header>
      <dl>{[["Customers",count(r.party_count)],["Products",count(r.product_count)],["Source invoices",count(r.source_bills)],["Source receipts",count(r.source_receipts)],["Source account due",rupees(r.source_due_paise)],["Source stock quantity",count(r.source_stock_qty)],["Invoice identity review",r.pending_identity_review==null?"—":count(r.pending_identity_review)],["Invoices missing item lines",r.missing_item_bills==null?"—":count(r.missing_item_bills)],["Posted sale invoices",r.posted_sales==null?"—":count(r.posted_sales)],["Posted payments",r.posted_payments==null?"—":count(r.posted_payments)]].map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      <p className="ag-db-posting">{r.posting_enabled?"Posting enabled":"Posting not enabled · migration review required"}</p></article>)}</div></section>}
    <section className="ag-settings-card"><h2>Transaction storage</h2><p className="ag-settings-description">Existing billing, payments and stock remain in the current working workspace. Cloud source records are independent and read-only during reconciliation. Connection does not move or duplicate money.</p></section>
  </div>;
}
