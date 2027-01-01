/** Single catalogue; the compact sidebar is a filtered view of this order. */
export const SIDEBAR_GROUPS=[
 {label:"Overview",modules:["dashboard"]},
 {label:"Sales",modules:["sales-invoices","new-sale","estimates","sales-returns","e-invoices"]},
 {label:"Farmers & collections",modules:["customers","dues","receipts","cash-advances","season"]},
 {label:"Inventory",modules:["stock","products","batches","stock-adjustments"]},
 {label:"Purchases & suppliers",modules:["purchase-bills","suppliers","purchase-orders","goods-receipts","purchase-returns","supplier-payments"]},
 {label:"Crop trading",modules:["crop-purchases","crop-logistics"]},
 {label:"Accounts",modules:["cashbook","expenses","gst"]},
 {label:"Reports & history",modules:["reports","audit-history","vyapar-archive"]},
 {label:"Communication",modules:["whatsapp-queue"]},
 {label:"Administration",modules:["settings","shop","users","brands","licences","tax-settings","tax-rates"]},
] as const;
export const SIDEBAR_LABELS:Record<string,string>={
 dashboard:"Dashboard","sales-invoices":"Counter Sales","new-sale":"New Sale Bill",estimates:"Estimates","sales-returns":"Sales Returns","e-invoices":"G-Invoice",
 customers:"Farmers Ledger",dues:"Collection Planner",receipts:"Payment In","cash-advances":"Cash Lent",season:"Season Settlement",
 stock:"Inventory",products:"Products",batches:"Expiry & Batches","stock-adjustments":"Stock Adjustments",
 "purchase-bills":"Purchase Bills",suppliers:"Suppliers","purchase-orders":"Purchase Orders","goods-receipts":"Goods Received","purchase-returns":"Purchase Returns","supplier-payments":"Supplier Payments",
 "crop-purchases":"Crop Purchases","crop-logistics":"Crop Dispatch",
 cashbook:"Cash & Bank",expenses:"Expenses",gst:"GST Summary",reports:"Reports","audit-history":"Audit History","vyapar-archive":"Vyapar History",
 "whatsapp-queue":"WhatsApp",settings:"Settings",shop:"Shop Profile",users:"Staff & Access",brands:"Brands",licences:"Licences","tax-settings":"Tax Settings","tax-rates":"HSN & GST Rates",
};
const CORE=new Set(["dashboard","sales-invoices","customers","dues","stock","purchase-bills","crop-purchases","crop-logistics","receipts","cashbook","reports","settings"]);
export const MERGED_STOCK_ROUTES=["products","batches","stock-adjustments"] as const;
const SEARCH_ALIASES:Record<string,string>={"sales-invoices":"sales bills invoices counter billing","new-sale":"create sales bill invoice","customers":"farmers customer parties party ledger","dues":"village dues promises follow up collection","receipts":"payments receive receipt money collection","cash-advances":"cash loan lending payment out","season":"season settlement crop credit","crop-logistics":"receiving dispatch mill weighment","purchase-bills":"purchase suppliers invoices","cashbook":"cashbook money bank","gst":"tax report","e-invoices":"e invoice gst irn g invoice","batches":"expiry expired stock"};
export function sidebarActiveId(activeId:string,all:boolean,bulk:boolean){
 if(bulk&&MERGED_STOCK_ROUTES.some(x=>x===activeId))return "stock";
 return !all&&activeId==="new-sale"?"sales-invoices":activeId;
}
export function sidebarGroups({all,bulk,activeId,allowed,query=""}:{all:boolean;bulk:boolean;activeId:string;allowed:(id:string)=>boolean;query?:string}){
 const active=sidebarActiveId(activeId,all,bulk),terms=query.trim().toLowerCase().split(/\s+/).filter(Boolean);
 return SIDEBAR_GROUPS.flatMap(group=>{
  const modules=group.modules.filter(id=>{
   if(!allowed(id)||bulk&&MERGED_STOCK_ROUTES.some(x=>x===id))return false;
   if(!all&&!CORE.has(id)&&id!==active)return false;
   const haystack=[SIDEBAR_LABELS[id],group.label,SEARCH_ALIASES[id]||"",bulk&&id==="stock"?"products items stock adjustments batches expiry watch":"",id].join(" ").toLowerCase();
   return terms.every(q=>haystack.includes(q));
  });
  return modules.length?[{label:group.label,modules}]:[];
 });
}
