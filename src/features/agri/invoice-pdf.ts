import {invoiceDisplayTime} from "./invoice-time";
import {historicalSourceOpenBillDue} from "./historical-firm-balance";
import {invoicePaymentStatus} from "./imported-invoice-status";
import {historicalCancellationOf} from "./historical-cancel";
import {ledgerBill} from "./farmer-ledger-model";
import {hasActiveRateCorrections,invoiceRateSummary} from "./format";
import { cropAllocationIndex } from "./paddy-settlement";
import { invoiceCashReceived, invoiceAccountAfter } from "./farmer-ledger-model";
import { date, dueOf, inWords, inWordsExact, lineTax, lineTaxable, linesOf, money, num, text, totalsOf } from "./format";
import type { Row, Store } from "./types";
import { invoiceDesignNumber,PRINT_DESIGNS } from "./invoice-designs";
import { DEMO_BANK, DEMO_QR, DEMO_PAYMENT_LABEL } from "./invoice-bank-demo";
import { gReferenceSyntax,gTaxBreakdown } from "./ginvoice";

/**
 * A4 vector tax invoice, matching the bordered counter-bill print format.
 * Uses built-in PDF fonts (no network assets or extra packages). For non-Latin
 * customer/item text the caller uses the normal Unicode browser print sheet.
 */
const W=595.28, H=841.89, M=29, R=W-M, WIDTH=W-2*M;
const rs=(value:unknown)=>money(value).replace("₹","Rs.");
const correctionText=(row:Row)=>invoiceRateSummary(row).replace(/₹/g,"Rs.").replace(/→/g,"to");
const isoDate=(v:unknown)=>{const s=text(v).slice(0,10);return /^\d{4}-\d{2}-\d{2}$/.test(s)?s.split("-").reverse().join("/"):date(v)};

const monthYear=(v:unknown)=>{const s=text(v);return /^\d{4}-\d{2}/.test(s)?s.slice(5,7)+"/"+s.slice(0,4):s};
const ascii=(v:unknown)=>text(v).replace(/₹/g,"Rs.").replace(/[–—−]/g,"-").replace(/[‘’]/g,"'").replace(/[“”]/g,'"').replace(/·/g," - ").replace(/\s+/g," ").trim();
const safe=(v:unknown)=>ascii(v).replace(/\\/g,"\\\\").replace(/\(/g,"\\(").replace(/\)/g,"\\)");
const couldPrint=(values:unknown[])=>values.every(v=>/^[\x20-\x7e]*$/.test(ascii(v)));
const n=(v:number)=>Number(v.toFixed(2)).toString();
const HELVETICA=[278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
const HELVETICA_BOLD=[278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584];
function measure(v:string,size:number,bold=false){const widths=bold?HELVETICA_BOLD:HELVETICA;return [...v].reduce((acc,c)=>acc+(widths[c.charCodeAt(0)-32]??556)*size/1000,0);}
function wrap(v:unknown,max:number,size:number,bold=false){let line="",out:string[]=[];for(let word of ascii(v).split(" ").filter(Boolean)){if(measure(word,size,bold)>max*.92){let rest=word;while(measure(rest,size,bold)>max*.92){let i=1;while(i<rest.length&&measure(rest.slice(0,i+1),size,bold)<=max*.92)i++;if(line){out.push(line);line=""}out.push(rest.slice(0,i));rest=rest.slice(i)}word=rest;}let next=line?line+" "+word:word;if(line&&measure(next,size,bold)>max*.92){out.push(line);line=word;}else line=next;}if(line)out.push(line);return out.length?out:[""];}
type LogoImage={width:number;height:number;hex:string};
type InvoiceArtwork={qr?:LogoImage;signature?:LogoImage};
export interface InvoiceLayoutOptions {design?:string;accentColor?:string;showLogo?:boolean;showBankQr?:boolean;showBank?:boolean;showTerms?:boolean;showLedger?:boolean;logoSize?:string;terms?:string;showAddress?:boolean;showPhone?:boolean;showEmail?:boolean;showLicences?:boolean;showSignature?:boolean;showGstin?:boolean;showHsn?:boolean;showTaxBreakdown?:boolean;showReceived?:boolean;showBalance?:boolean;showPaymentMode?:boolean;showDescription?:boolean;showQuantityTotal?:boolean;showPageNumbers?:boolean;copies?:string;companyTextSize?:string;signatureText?:string;demoBank?:boolean;waBalanceSummary?:boolean;orientation?:"portrait"|"landscape";collectionShowBatch?:boolean;collectionShowMfg?:boolean;collectionShowExpiry?:boolean;collectionShowCompany?:boolean;collectionShowUnit?:boolean;reportShowFirm?:boolean;reportShowDueDate?:boolean;receiptLanguage?:"en"|"te"|"hi"|"kn"|"ta"|"mr"|"en-te";}
type RGB=[number,number,number];
type PrintTone={accent:RGB;fill:RGB;stripe:RGB;ruled:boolean;weight:number;framed:boolean;};
const TONES:PrintTone[]=[
 {accent:[.12,.32,.28],fill:[.93,.95,.94],stripe:[.98,.98,.98],ruled:true,weight:.55,framed:true},
 {accent:[.10,.11,.13],fill:[.96,.97,.97],stripe:[1,1,1],ruled:false,weight:.35,framed:false},
 {accent:[.32,.34,.38],fill:[.9,.91,.92],stripe:[.98,.98,.98],ruled:false,weight:.6,framed:true},
 {accent:[.18,.16,.13],fill:[.94,.93,.89],stripe:[.99,.98,.95],ruled:true,weight:.8,framed:true},
 {accent:[.10,.42,.28],fill:[.87,.95,.89],stripe:[.97,.99,.96],ruled:false,weight:.45,framed:false},
 {accent:[.12,.22,.43],fill:[.89,.92,.98],stripe:[.97,.98,1],ruled:true,weight:.45,framed:true},
 {accent:[.09,.09,.09],fill:[.96,.96,.96],stripe:[1,1,1],ruled:false,weight:.3,framed:false},
 {accent:[.13,.31,.51],fill:[.88,.93,.98],stripe:[.97,.98,1],ruled:true,weight:.85,framed:true},
 {accent:[.24,.34,.14],fill:[.93,.95,.88],stripe:[.98,.99,.95],ruled:true,weight:.65,framed:true},
 {accent:[.66,.32,.07],fill:[.99,.93,.82],stripe:[1,.98,.94],ruled:false,weight:.4,framed:false},
 {accent:[.22,.27,.36],fill:[.91,.93,.95],stripe:[.97,.98,.99],ruled:false,weight:.42,framed:false},
 {accent:[.07,.35,.55],fill:[.89,.95,.99],stripe:[.96,.98,1],ruled:true,weight:.45,framed:false},
 {accent:[.49,.24,.18],fill:[.97,.91,.87],stripe:[.99,.97,.96],ruled:true,weight:.7,framed:true},
 {accent:[.12,.14,.15],fill:[.98,.98,.98],stripe:[1,1,1],ruled:false,weight:.26,framed:false},
 {accent:[.08,.29,.23],fill:[.87,.94,.90],stripe:[.95,.98,.96],ruled:false,weight:.5,framed:true},
];
const xml=(value:unknown)=>String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&apos;"}[c]!));
const rgb=(r:number,g:number,b:number)=>"rgb("+[r,g,b].map(v=>Math.round(v*255)).join(",")+")";
const imageData=(image?:LogoImage)=>image?"data:image/jpeg;base64,"+btoa(image.hex.match(/../g)!.map(h=>String.fromCharCode(parseInt(h,16))).join("")):"";
class Page{
  ops:string[];
  private svg:string[]=[];
  readonly height:number;
  readonly tone:PrintTone;
  constructor(height=H,tone=TONES[0]){this.height=height;this.tone=tone;this.ops=[`0 G 0 g ${tone.weight} w`];}
  rect(x:number,y:number,w:number,h:number,grey?:number){if(grey!==undefined)this.ops.push(`${grey} g ${n(x)} ${n(this.height-y-h)} ${n(w)} ${n(h)} re f 0 g`);this.ops.push(`${n(x)} ${n(this.height-y-h)} ${n(w)} ${n(h)} re S`);this.svg.push(`<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" fill="${grey===undefined?"none":rgb(grey,grey,grey)}" stroke="#000" stroke-width="${this.tone.weight}"/>`);}
  fill(x:number,y:number,w:number,h:number,r=this.tone.fill[0],g=this.tone.fill[1],b=this.tone.fill[2]){this.ops.push(`${r} ${g} ${b} rg ${n(x)} ${n(this.height-y-h)} ${n(w)} ${n(h)} re f 0 g`);this.svg.push(`<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" fill="${rgb(r,g,b)}"/>`);}
  image(x:number,y:number,w:number,h:number,name:"Logo"|"QR"|"Signature"="Logo"){this.ops.push(`q ${n(w)} 0 0 ${n(h)} ${n(x)} ${n(this.height-y-h)} cm /${name} Do Q`);this.svg.push(`<image x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" href="__AGRI_${name}__" preserveAspectRatio="none"/>`);}
  line(x:number,y:number,x2:number,y2:number){this.ops.push(`${n(x)} ${n(this.height-y)} m ${n(x2)} ${n(this.height-y2)} l S`);this.svg.push(`<line x1="${n(x)}" y1="${n(y)}" x2="${n(x2)}" y2="${n(y2)}" stroke="#000" stroke-width="${this.tone.weight}"/>`);}
  txt(v:unknown,x:number,y:number,size=9,bold=false,align:"left"|"right"|"center"="left",_grey=0){const value=ascii(v);const width=measure(value,size,bold)*1.04;const left=align==="right"?x-width:align==="center"?x-width/2:x;this.ops.push(`0 g BT /F${bold?2:1} ${size} Tf 1 0 0 1 ${n(left)} ${n(this.height-y)} Tm (${safe(value)}) Tj ET 0 g`);if(value)this.svg.push(`<text x="${n(left)}" y="${n(y)}" font-family="Arial, Helvetica, sans-serif" font-size="${n(size)}" font-weight="${bold?700:400}" fill="#000" textLength="${n(measure(value,size,bold))}" lengthAdjust="spacingAndGlyphs">${xml(value)}</text>`);}
  block(v:unknown,x:number,y:number,w:number,size=9,bold=false,maxLines=8,grey=0){const arr=wrap(v,w,size,bold);arr.slice(0,maxLines).forEach((line,i)=>this.txt(line,x,y+i*(size+3),size,bold,"left",grey));return Math.min(arr.length,maxLines)*(size+3);}
  preview(width:number,logo?:LogoImage,art:InvoiceArtwork={}):string{const data=this.svg.join("").replaceAll("__AGRI_Logo__",imageData(logo)).replaceAll("__AGRI_QR__",imageData(art.qr)).replaceAll("__AGRI_Signature__",imageData(art.signature));return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${this.height}" viewBox="0 0 ${width} ${this.height}"><rect width="100%" height="100%" fill="white"/>${data}</svg>`;}
}
type PageArtwork={logo?:LogoImage;art:InvoiceArtwork};
function serializePdf(pages:Page[],width:number,height:number,logo?:LogoImage,art:InvoiceArtwork={},pageArtwork?:PageArtwork[]):Blob {
  const obj:string[]=["","<< /Type /Catalog /Pages 2 0 R >>","", "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>","<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>"];
  // Per-page resources keep each firm's own uploaded QR and logo on its own document.
  // Reuse identical image objects without placing one shop's image on another shop's page.
  const resourceIds=new Map<LogoImage,number>();
  const resourceFor=(entry:PageArtwork)=>{const resources:string[]=[];for(const [name,img] of [["Logo",entry.logo],["QR",entry.art.qr],["Signature",entry.art.signature]] as const){if(!img)continue;let id=resourceIds.get(img);if(id===undefined){id=obj.length;const data=img.hex+">";obj.push(`<< /Type /XObject /Subtype /Image /Width ${img.width} /Height ${img.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter [/ASCIIHexDecode /DCTDecode] /Length ${data.length} >>\nstream\n${data}\nendstream`);resourceIds.set(img,id);}resources.push(`/${name} ${id} 0 R`);}return resources;};
  const kids:number[]=[];pages.forEach((page,index)=>{const resources=resourceFor(pageArtwork?.[index]??{logo,art}),id=obj.length,k=id+1;const content=page.ops.join("\n")+"\n";kids.push(id);obj.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> ${resources.length?`/XObject << ${resources.join(" ")} >>`:""} >> /Contents ${k} 0 R >>`,`<< /Length ${content.length} >>\nstream\n${content}endstream`);});
  obj[2]=`<< /Type /Pages /Kids [${kids.map(i=>i+" 0 R").join(" ")}] /Count ${pages.length} >>`;
  let pdf="%PDF-1.4\n% AgriLedger\n";const offsets=[0];for(let i=1;i<obj.length;i++){offsets.push(pdf.length);pdf+=`${i} 0 obj\n${obj[i]}\nendobj\n`;}
  const xref=pdf.length;pdf+=`xref\n0 ${obj.length}\n0000000000 65535 f \n`+offsets.slice(1).map(o=>String(o).padStart(10,"0")+" 00000 n \n").join("")+`trailer\n<< /Size ${obj.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new Blob([pdf],{type:"application/pdf"});
}

export type InvoicePaper="A4"|"A5";
export function invoicePaper(store:Store):InvoicePaper {const settings=(store.settings??[])[0],shop=(store.shop??[])[0];return text(settings?.printPaperSize||shop?.invoiceSize).startsWith("A5")?"A5":"A4";}
type RenderedInvoice={pages:Page[];width:number;height:number};

/** Related transaction documents are read-only snapshots of the selected source.
 * A challan lists goods only; a G-invoice and credit note are never payment requests. */
type RelatedKind="challan"|"g-invoice"|"credit-note";
function relatedKind(row:Row):RelatedKind|undefined {
 const kind=text(row.__printKind);return kind==="challan"||kind==="g-invoice"||kind==="credit-note"?kind:undefined;
}
function renderRelatedDocument(row:Row,store:Store,logo:LogoImage|undefined,paper:InvoicePaper,art:InvoiceArtwork,options:InvoiceLayoutOptions,kind:RelatedKind):RenderedInvoice|null{
 const copySelection=options.copies||text(row.copies||row.copy)||"Original"; const copyLabels=copySelection==="Triplicate"?["ORIGINAL FOR RECIPIENT","DUPLICATE FOR TRANSPORTER","TRIPLICATE FOR SUPPLIER"]:copySelection==="Original + Duplicate"?["ORIGINAL FOR RECIPIENT","DUPLICATE FOR TRANSPORTER"]:copySelection==="Duplicate"?["DUPLICATE FOR TRANSPORTER"]:["ORIGINAL FOR RECIPIENT"];
 if(!row.__printCopyLabel&&copyLabels.length>1){const docs=copyLabels.map(label=>renderRelatedDocument({...row,__printCopyLabel:label},store,logo,paper,art,{...options,copies:"Original"},kind));if(docs.some(d=>!d))return null;const results=docs as RenderedInvoice[];return {pages:results.flatMap(d=>d.pages),width:results[0].width,height:results[0].height};}
 const copyLabel=row.sourceImport===true?"HISTORICAL PREVIEW":text(row.__printCopyLabel)||copyLabels[0];
 const shop=(store.shop??[])[0]??{} as Row,cfg=(store.settings??[])[0]??{} as Row,buyer=(store.customers??[]).find(c=>c.name===row.customer);
 const isA5=paper==="A5",landscape=(options.orientation??cfg.printOrientation)==="landscape",width=isA5?(landscape?595.28:419.53):(landscape?841.89:595.28),height=isA5?(landscape?419.53:595.28):(landscape?595.28:841.89);
 const m=isA5?19:29,r=width-m,w=r-m,limit=height-(isA5?37:47),size=isA5?8:9.5,lineH=size+2.5;
 const dn=invoiceDesignNumber(options.design||shop.printDesign),base=TONES[dn-1]??TONES[0];
 const colors:Record<string,RGB>={teal:[.10,.40,.37],navy:[.10,.20,.42],black:[.12,.12,.12],maroon:[.44,.13,.20],green:[.10,.42,.25],slate:[.36,.40,.47]};
 const accent=colors[text(options.accentColor??cfg.printAccentColor)],tone:PrintTone=accent?{...base,accent,fill:accent.map(v=>.88+.12*v) as RGB}:base;
 const premium=[6,11,15].includes(dn),strong=[5,6,8,10,11,12,15].includes(dn),minimal=[2,7,14].includes(dn),rightMark=[5,10,12,14].includes(dn);
 const show=(opt:keyof InvoiceLayoutOptions,setting:string)=>options[opt]===undefined?cfg[setting]!==false:options[opt]!==false;
 const cancelled=row.status==="Cancelled",reversed=row.status==="Reversed",isChallan=kind==="challan",isG=kind==="g-invoice",isReturn=kind==="credit-note";const recorded=isG&&row.status==="Portal reference recorded"&&gReferenceSyntax(row);
 const title=isChallan?row.sourceImport===true?"DELIVERY CHALLAN - HISTORICAL":"DELIVERY CHALLAN":isG?(recorded?"G-INVOICE":"G-INVOICE DRAFT"):reversed?"CREDIT NOTE - REVERSED":"CREDIT NOTE",ref=text(isChallan?row.no:row.invoiceNo||row.againstInvoice),number=text(row.no)||ref,shopName=text(isG?row.sellerName||shop.shopName||shop.name:shop.shopName||shop.name)||"Shop";
 const address=show("showAddress","printShowAddress")?(text((isG?row.sellerAddress:undefined)||shop.gstAddress||shop.registeredAddress)||[shop.address,shop.town,shop.district,shop.state,shop.pin].map(text).filter(Boolean).join(", ")):"";
 const partyName=text(row.buyerName||row.billTo||row.customer)||"Walk-in customer",partyAddress=text(row.deliveryAddress||row.shippingAddress||row.shipToAddress||row.buyerAddress||row.buyerAddr1)||[buyer?.village,buyer?.mandal||buyer?.taluka,buyer?.district,buyer?.state,buyer?.pin].map(text).filter(Boolean).join(", "),partyPhone=text(row.phone||buyer?.phone);
 const gst=!isChallan&&row.gstEnabled!==false;
 const gstVisible=gst&&(isG||show("showGstin","printShowGstin"));
 const showHsn=!isChallan&&(isG||show("showHsn","printShowHsn"));
 const notice=reversed?"REVERSED - HISTORY ONLY. NO ACTIVE CREDIT, REFUND OR STOCK MOVEMENT.":cancelled?"CANCELLED - NOT VALID FOR DISPATCH OR SETTLEMENT":isChallan?row.sourceImport===true?"Historical goods list only. Not a valid dispatch authorization or payment request.":"Goods list from the original invoice - preview only; not a payment request":isG?(recorded?"Portal reference recorded locally; verify registration before official use.":"DRAFT / NOT REGISTERED - no valid external IRN has been recorded"):row.historicalReturn===true?"Imported test-data return - not an issued GST credit note":"Credit note for the linked sale - not a new invoice or payment request";
 const details:[string,string][]=(isChallan?[["Against invoice",ref],["Invoice date",isoDate(row.date)],["Delivery date",row.deliveryDate?isoDate(row.deliveryDate):""],["Transporter",text(row.transporter)],["Vehicle",text(row.vehicleNo)],["Delivery location",text(row.deliveryLocation)],["Reference",text(row.deliveryReference)],["Status",cancelled?"Cancelled":row.sourceImport===true?"Historical preview":"Preview"],...(row.sourceImport===true?[["Source firm",text(row.sourceFirm)],["Payment status",invoicePaymentStatus(row)],["Source status",text(row.sourceStatus||row.status)]]:[])]:isG?[["Against invoice",ref],["Invoice date",isoDate(row.date)],["Supply type",text(row.supplyType)],["Place of supply",text(row.placeOfSupply)],["Seller GSTIN",gstVisible?text(row.sellerGstin||shop.gstin):""],["Buyer GSTIN",gstVisible?text(row.buyerGstin||buyer?.gstin):""],["Reverse charge",row.reverseCharge?"Yes":"No"],["Transporter",text(row.transporter)],["Vehicle",text(row.vehicleNo)],["e-Way bill",text(row.ewayBillNo)],["IRN",recorded?text(row.irn):"Not recorded"],["Ack number",recorded?text(row.ackNo):""],["Ack date",recorded?isoDate(row.ackDate):""],["Status",text(row.status)||"Draft"]]:[["Against invoice",ref],["Return date",isoDate(row.date)],["Reason",text(row.reason)],["Settlement mode",text(row.refundMode)],["Refund reference",text(row.refundReference)],[reversed?"Original restock":"Restock",row.restock===undefined?"":row.restock?"Yes - saleable stock":"No"],["Status",text(row.status)]]).filter(([,value])=>Boolean(value)) as [string,string][];
 if(isReturn&&reversed&&row.reversedAt)details.push(["Reversed at",text(row.reversedAt)]);
 if(isReturn){for(const [key,label] of [["dueReduction","Invoice due reduced"],["creditAmount","Credit carried to ledger"],["refundAmount","Refund recorded"],["dueAfter","Original invoice due after"]] as const){if(row[key]!==undefined&&row[key]!==null)details.push([reversed?(label.startsWith("Original ")?label:"Original "+label.toLowerCase()):label,rs(row[key])]);}}
 const items=linesOf(row),product=(name:string)=>(store.products??[]).find(p=>p.name===name),batchFor=(l:ReturnType<typeof linesOf>[number])=>(store.batches??[]).find(b=>b.product===l.product&&b.batchNo===l.batch);
 const licenceKeys=[["Fertilizer licence","fertilizerLicence"],["Insecticide licence","insecticideLicence"],["Seed licence","seedLicence"]];
 const licences=show("showLicences","printShowLicences")?licenceKeys.map(([label,key])=>[label,text(shop[key])]).filter(([,value])=>value):[];
 const shopFields=[address,show("showPhone","printShowPhone")&&shop.phone?"Tel "+text(shop.phone):"",show("showEmail","printShowEmail")?text(shop.email):"",gstVisible&&(isG?row.sellerGstin||shop.gstin:shop.gstin)?"GSTIN: "+text(isG?row.sellerGstin||shop.gstin:shop.gstin):"",...licences.map(([label,value])=>label+": "+value)].filter(Boolean);
 const candidates=[shopName,...shopFields,partyName,partyAddress,partyPhone,ref,number,row.notes,row.reason,row.refundMode,...details.flat(),...items.flatMap(l=>[l.product,l.company,l.batch,l.lot,l.unit,l.mfg,l.expiry,product(l.product)?.brand,product(l.product)?.hsn,batchFor(l)?.company])];
 if(!couldPrint(candidates))return null;
 const labels=isChallan?["#","ITEM / BATCH / LOT","COMPANY","MFG. DATE","EXP. DATE","QTY"]:["#","PRODUCT / BATCH"+(showHsn?" / HSN":""),"QTY / UNIT","RATE","AMOUNT"];
 const widths=isChallan?[w*.05,w*.37,w*.20,w*.12,w*.12,w*.14]:[w*.055,w*.51,w*.13,w*.15,w*.155];
 const xs=[m];widths.forEach(v=>xs.push(xs[xs.length-1]+v));
 const fit=(page:Page,value:unknown,x:number,y:number,space:number,fs=size,bold=false,align:"left"|"right"|"center"="left",grey=0)=>page.txt(value,x,y,Math.max(6,Math.min(fs,space/Math.max(1,measure(ascii(value),1,bold))*.96)),bold,align,grey);
 const write=(page:Page,value:unknown,x:number,y:number,space:number,fs=size,bold=false,grey=0)=>{const ls=wrap(value,space,fs,bold);ls.forEach((v,i)=>page.txt(v,x,y+i*(fs+2.5),fs,bold,"left",grey));return y+ls.length*(fs+2.5);};
 const drawArt=(page:Page,img:LogoImage|undefined,x:number,y:number,maxW:number,maxH:number,name:"Logo"|"Signature")=>{if(!img)return;const k=Math.min(maxW/img.width,maxH/img.height);page.image(x+(maxW-img.width*k)/2,y+(maxH-img.height*k)/2,img.width*k,img.height*k,name);};
 const startHeader=(page:Page,continuation=false)=>{
  let y=m;
  if(premium){page.fill(m,y,w,isA5?23:30,...tone.fill);fit(page,title,m+7,y+(isA5?15:20),w*.58,isA5?13:17,true,"left",1);fit(page,continuation?"CONTINUED":isChallan?"GOODS ONLY":isG?(recorded?"LOCAL RECORD":"DRAFT"):"RETURN OF GOODS",r-7,y+(isA5?15:20),w*.38,size,true,"right",1);y+=isA5?29:36;}
  else{if(!minimal)page.fill(m,y,w,strong?5:3,...tone.fill);else page.line(m,y,r,y);y+=9;fit(page,title,m,y+12,w*.67,isA5?14:18,true);fit(page,continuation?"CONTINUED":isChallan?"PREVIEW":isG?(recorded?"IRN RECORDED":"DRAFT"):"RETURN",r,y+11,w*.31,size,true,"right",.25);y+=19;}
  if(continuation){fit(page,shopName,m,y+10,w*.55,size+1,true);fit(page,number||ref,r,y+10,w*.42,size,true,"right");page.line(m,y+15,r,y+15);return y+21;}
  const margin=6,logoOn=show("showLogo","printShowLogo"),mark=isA5?Number(options.logoSize||72)<=48?28:Number(options.logoSize||72)>=96?43:36:Number(options.logoSize||72)<=48?42:Number(options.logoSize||72)>=96?62:50;
  const companySize=text(options.companyTextSize??cfg.printCompanyNameTextSize);const compSize=isA5?(companySize==="Small"?10.5:companySize==="Large"?14:12):(companySize==="Small"?13:companySize==="Large"?18:16);
  const docLabel=isChallan?"SOURCE INVOICE":isG?"ORIGINAL INVOICE":"RETURN NUMBER";
  const identity=[(isG?ref||number:number||ref)||"-",copyLabel,isoDate(row.date),invoiceDisplayTime(row),ref&&ref!==number?(isG?"Record: "+number:"Against: "+ref):""].filter(Boolean);
  // Same five header structures as the sale invoice. Only document data differs.
  const sellerBox=(x:number,top:number,bw:number,center=false,markRight=false)=>{
    const markX=markRight?x+bw-mark-margin:x+margin,nameX=logoOn&&!markRight?x+mark+margin*2:x+margin,nameW=bw-2*margin-(logoOn?mark+margin:0);
    if(logoOn){if(logo)drawArt(page,logo,markX,top+margin,mark,mark,"Logo");else{page.fill(markX,top+margin,mark,mark);page.rect(markX,top+margin,mark,mark);page.txt(shopName.split(/\s+/).slice(0,2).map(v=>v[0]).join("").toUpperCase(),markX+mark/2,top+margin+mark*.64,mark*.35,true,"center");}}
    let yy=top+margin+compSize;
    const writePart=(value:string,fs:number,bold=false,grey=0)=>{if(center){for(const l of wrap(value,nameW,fs,bold)){page.txt(l,nameX+nameW/2,yy,fs,bold,"center",grey);yy+=fs+2.5;}}else yy=write(page,value,nameX,yy,nameW,fs,bold,grey);};
    writePart(shopName,compSize,true);for(const v of shopFields)writePart(v,isA5?7.2:8.5,false,.2);
    return Math.max(yy,logoOn?top+mark+margin*2:top)+6;
  };
  const identityBox=(x:number,top:number,bw:number,center=false)=>{
    let yy=top+14;
    const emit=(value:string,fs:number,bold=false,grey=0)=>{const ls=wrap(value,bw-14,fs,bold);for(const l of ls){page.txt(l,center?x+bw/2:x+7,yy,fs,bold,center?"center":"left",grey);yy+=fs+2.5;}};
    emit(docLabel,size-1,true,.3);identity.forEach((v,i)=>{if(v===copyLabel){fit(page,v,center?x+bw/2:x+7,yy,bw-14,Math.min(size,8),false,center?"center":"left",.25);yy+=size+2.5;}else emit(v,i===0?size+1:size,i===0);});return yy+3;
  };
  if(dn===2){y=sellerBox(m,y,w,true);page.line(m,y,r,y);y=identityBox(m,y+2,w,true);page.line(m,y,r,y);y+=7;}
  else if(dn===3){const left=w*.38, gap=7;const top=y;const a=identityBox(m,top,left),b=sellerBox(m+left+gap,top,w-left-gap);const bottom=Math.max(a,b);page.rect(m,top,left,bottom-top);page.line(m,bottom,r,bottom);y=bottom+7;}
  else if(dn===4){const top=y;y=identityBox(m,y,w,true);page.rect(m,top,w,y-top);const sellerTop=y;y=sellerBox(m,y,w);page.rect(m,sellerTop,w,y-sellerTop);y+=7;}
  else {const gap=dn===5?8:0,left=w*(dn===5?.55:.61),top=y;const a=sellerBox(m,top,left,false,dn===5),b=identityBox(m+left+gap,top,w-left-gap);let bottom=Math.max(a,b);if(dn===5){page.rect(m,top,left,bottom-top);page.rect(m+left+gap,top,w-left-gap,bottom-top);}else{page.rect(m,top,w,bottom-top);page.line(m+left,top,m+left,bottom);}y=bottom+7;}
  const partyLabel=isChallan?"DELIVER TO":isG?"BUYER":"RETURNED BY",partyLines=[[partyAddress,partyPhone?"Phone: "+partyPhone:""].filter(Boolean).join(" | "),gstVisible&&(isG?row.buyerGstin||buyer?.gstin:buyer?.gstin)?"GSTIN: "+text(isG?row.buyerGstin||buyer?.gstin:buyer?.gstin):""].filter(Boolean);
  const nameLines=wrap(partyName,w-14,size+1,true),dataLines=partyLines.flatMap(v=>wrap(v,w-14,size));
  const ph=20+nameLines.length*(size+3.5)+dataLines.length*lineH;
  if(!minimal)page.fill(m,y,w,ph,...tone.fill);
  if(tone.framed||tone.ruled)page.rect(m,y,w,ph);else page.line(m,y+ph,r,y+ph);
  page.txt(partyLabel,m+7,y+12,size,true,"left",.3);
  let py=y+25;nameLines.forEach(v=>{page.txt(v,m+7,py,size+1,true);py+=size+3.5;});dataLines.forEach(v=>{page.txt(v,m+7,py,size);py+=lineH;});
  return y+ph+7;
 };
 const pages:Page[]=[];let page=new Page(height,tone),y=startHeader(page);
 const advance=()=>{pages.push(page);page=new Page(height,tone);y=startHeader(page,true);};
 const ensure=(h:number)=>{if(y+h>limit)advance();};
 // Metadata is laid out as paired compact cells. Add only recorded values,
 // never invent vehicle, IRN, transport, or dispatch numbers.
 const printableDetails=details.filter(([key])=>!["Against invoice","Invoice date","Return date"].includes(key)&&!(recorded&&key==="IRN")&&!(isG&&key==="Seller GSTIN"&&gstVisible)&&!(isG&&key==="Buyer GSTIN"&&gstVisible));if(printableDetails.length){const columns=printableDetails.length>4?3:2,cellW=w/columns;for(let i=0;i<printableDetails.length;i+=columns){const pair=printableDetails.slice(i,i+columns);const lines=pair.map(([k,v])=>[k,wrap(v,cellW-12,size)] as const);const h=16+Math.max(...lines.map(x=>x[1].length))*lineH;ensure(h);
  for(let j=0;j<lines.length;j++){const [key,vals]=lines[j];const x=m+j*cellW;if(tone.ruled)page.rect(x,y,cellW,h);else page.line(x,y+h,x+cellW,y+h);fit(page,key.toUpperCase(),x+6,y+9,cellW-12,size-1,true,"left",.35);vals.forEach((v,k)=>page.txt(v,x+6,y+19+k*lineH,size,true));}y+=h;
 }y+=7;}
 if(recorded){const irn=text(row.irn),irnLines=wrap(irn,w-12,size);const h=18+irnLines.length*lineH;ensure(h);page.fill(m,y,w,h,...tone.fill);page.txt("EXTERNAL IRN (RECORDED, NOT VERIFIED)",m+6,y+11,size-1,true);irnLines.forEach((v,k)=>page.txt(v,m+6,y+23+k*lineH,size));y+=h+6;}
 const tableHead=()=>{const h=isA5?18:22;if(strong)page.fill(m,y,w,h,...tone.fill);else page.fill(m,y,w,h,...tone.fill);if(tone.ruled){page.rect(m,y,w,h);for(let c=1;c<xs.length-1;c++)page.line(xs[c],y,xs[c],y+h);}else page.line(m,y+h,r,y+h);labels.forEach((v,i)=>fit(page,v,xs[i]+4,y+h*.68,widths[i]-8,isA5?7.1:8.5,true,"left",strong?1:0));y+=h;};
 ensure(40);tableHead();
 items.forEach((l,index)=>{const pr=product(l.product),b=batchFor(l),hsn=text((l as unknown as Row).hsn||pr?.hsn);
  const titleLines=wrap(l.product,widths[1]-10,size+1,true),d=[isChallan?"":text(l.company||pr?.brand||b?.company),showHsn&&hsn?"HSN "+hsn:"",gst?"GST "+num(l.gst)+"%":"",l.batch?"Batch "+text(l.batch):"",l.lot?"Lot "+text(l.lot):"",!isChallan&&(l.mfg||b?.mfgDate)?"Mfg "+monthYear(l.mfg||b?.mfgDate):"",!isChallan&&(l.expiry||b?.expiryDate)?"Exp "+monthYear(l.expiry||b?.expiryDate):""].filter(Boolean);
  const desc=wrap(d.join(" | "),widths[1]-10,size-0.8),qty=text(num(l.qty)),unit=text(l.unit||pr?.unit),amount=lineTaxable(l)+(gst?lineTax(l):0);
  const entries=[...titleLines.map(v=>({v,bold:true,fs:size+1})),...desc.filter(Boolean).map(v=>({v,bold:false,fs:size-.8}))];
  const companyLines=isChallan?wrap(text(l.company||pr?.brand||b?.company)||"Not recorded",widths[2]-8,size-.8):[];while(entries.length<companyLines.length)entries.push({v:"",bold:false,fs:size-.8});const rowStep=isA5?size+1.8:size+3;let offset=0;while(offset<entries.length){if(y+25>limit){advance();tableHead();}const count=Math.max(1,Math.min(entries.length-offset,Math.floor((limit-y-12)/rowStep)));const chunk=entries.slice(offset,offset+count),h=Math.max(isA5?24:27,chunk.length*rowStep+8);
   if(y+h>limit){advance();tableHead();continue;}
   if(index%2)page.fill(m,y,w,h,...tone.stripe);if(tone.ruled){page.rect(m,y,w,h);for(let c=1;c<xs.length-1;c++)page.line(xs[c],y,xs[c],y+h);}else page.line(m,y+h,r,y+h);
   if(offset===0){page.txt(index+1,m+4,y+size+5,size);if(isChallan){fit(page,l.mfg||b?.mfgDate?monthYear(l.mfg||b?.mfgDate):"Not recorded",xs[3]+4,y+size+5,widths[3]-8,size-.5);fit(page,l.expiry||b?.expiryDate?monthYear(l.expiry||b?.expiryDate):"Not recorded",xs[4]+4,y+size+5,widths[4]-8,size-.5);fit(page,qty+" "+unit,r-4,y+size+5,widths[5]-8,size,true,"right");}else{fit(page,qty+" "+unit,xs[2]+4,y+size+5,widths[2]-8,size,true);fit(page,rs(num(l.rate)),xs[4]-5,y+size+5,widths[3]-9,size,false,"right");fit(page,rs(amount),r-5,y+size+5,widths[4]-9,size,true,"right");}}
   let yy=y+size+5;chunk.forEach(({v,bold,fs},j)=>{if(v)page.txt(v,xs[1]+5,yy,fs,bold,"left",bold?0:.25);if(isChallan&&companyLines[offset+j])page.txt(companyLines[offset+j],xs[2]+4,yy,size-.8);yy+=rowStep;});
   y+=h;offset+=count;
  }
 });
 y+=7;const quantities=new Map<string,number>();for(const l of items){const unit=text(l.unit||product(l.product)?.unit)||"unit";quantities.set(unit,(quantities.get(unit)??0)+num(l.qty));}
 const qtyText=items.length+" line item"+(items.length===1?"":"s")+" | "+[...quantities].map(([u,q])=>Number(q.toFixed(3))+" "+u).join(" + ");
 const qtyLines=wrap(qtyText,w-14,size,true);const qh=12+qtyLines.length*lineH;ensure(qh);page.fill(m,y,w,qh,...tone.fill);qtyLines.forEach((v,i)=>page.txt(v,m+7,y+12+i*lineH,size,true));y+=qh+7;
 if(!isChallan){const gTaxes=isG?gTaxBreakdown(row):undefined,totals=gTaxes??totalsOf(row);const sellerCode=text(row.sellerStateCode||text(row.sellerGstin||shop.gstin).slice(0,2)),supplyCode=text(row.placeOfSupplyCode||row.buyerStateCode),sameState=/^\d{2}$/.test(sellerCode)&&/^\d{2}$/.test(supplyCode)?sellerCode===supplyCode:text(row.placeOfSupply)&&text(shop.state)?text(row.placeOfSupply).trim().toLowerCase()===text(shop.state).trim().toLowerCase():undefined;
 const half=gTaxes?.cgst??Math.round(totals.tax*50)/100,other=gTaxes?.sgst??Math.round((totals.tax-half)*100)/100;
 const taxRows:[string,string][]=gst?(sameState===true?[["CGST",rs(half)],["SGST",rs(other)]]:sameState===false?[["IGST",rs(gTaxes?.igst??totals.tax)]]:[["GST",rs(totals.tax)]]):[];
 const charges=gTaxes?.charges??num(row.freight),roundOff=gTaxes?.roundOff??Math.round((totals.total-totals.taxable-(gst?totals.tax:0)+num(row.discount)-charges)*100)/100;
 const values:[string,string][]=[["Subtotal",rs(totals.taxable)],...taxRows,...(num(row.discount)?[["Discount",rs(-num(row.discount))] as [string,string]]:[]),...(charges?[["Other charges",rs(charges)] as [string,string]]:[]),...(roundOff?[["Round off",rs(roundOff)] as [string,string]]:[]),[isReturn?(reversed?"Original credit note total":"Credit note total"):"G-Invoice total",rs(totals.total)]];
   const summaryW=w*.54,summaryX=r-summaryW,sh=values.length*(size+6)+6;ensure(sh);if(tone.framed)page.rect(summaryX,y,summaryW,sh);let yy=y;values.forEach(([key,val],i)=>{const last=i===values.length-1;if(last)page.fill(summaryX,yy,summaryW,size+6,...tone.fill);fit(page,key,summaryX+5,yy+size+2,summaryW*.54,size,last);fit(page,val,r-5,yy+size+2,summaryW*.43,size,last,"right");yy+=size+6;});page.line(summaryX,y+sh,r,y+sh);y+=sh+8;}
 const notes=[notice,show("showDescription","printDescription")?text(row.notes):""].filter(Boolean);
 for(const info of notes){let remaining=wrap(info,w-14,size-0.3);while(remaining.length){ensure(25);const max=Math.max(1,Math.floor((limit-y-12)/lineH));const chunk=remaining.splice(0,max),h=12+chunk.length*lineH;page.fill(m,y,w,h,.97,.97,.95);chunk.forEach((v,i)=>page.txt(v,m+7,y+12+i*lineH,size-.3,info===notice,"left",.2));y+=h+5;}}
 if(isChallan){
 const signH=isA5?66:82;ensure(signH);const cw=w/3;page.rect(m,y,w,signH);page.line(m+cw,y,m+cw,y+signH);page.line(m+2*cw,y,m+2*cw,y+signH);
 ["RECEIVED BY","DELIVERED BY"].forEach((heading,i)=>{const x=m+i*cw;fit(page,heading,x+5,y+11,cw-10,size,true);["Name:","Comment:","Date:","Signature:"].forEach((label,j)=>{const yy=y+23+j*(isA5?9:12);fit(page,label,x+5,yy,cw*.35,size-.7);page.line(x+cw*.40,yy,x+cw-5,yy);});});
 fit(page,"For "+shopName,m+2*cw+5,y+11,cw-10,size,true);
 if(row.sourceImport!==true&&show("showSignature","printShowSignature"))drawArt(page,art.signature,m+2*cw+8,y+17,cw-16,signH-32,"Signature");
 fit(page,row.sourceImport===true?"Historical reference only":"Authorised signatory",r-5,y+signH-8,cw-10,size-.6,true,"right");
}else{const signOn=show("showSignature","printShowSignature"),signH=isA5?42:58;ensure(signH);
 page.rect(m,y,w,signH);page.line(m+w/2,y,m+w/2,y+signH);page.txt(isChallan?"RECEIVED BY":isG?"BUYER ACKNOWLEDGEMENT":"CUSTOMER ACKNOWLEDGEMENT",m+6,y+13,size,true);page.txt("Signature: __________________",m+6,y+signH-8,size-1);fit(page,"For "+shopName,r-6,y+13,w*.46,size,true,"right");
 if(signOn)drawArt(page,art.signature,m+w/2+8,y+16,w/2-16,Math.max(0,signH-33),"Signature");
 fit(page,text(options.signatureText??cfg.printSignatureText)||"Authorised signatory",r-6,y+signH-8,w*.45,size,true,"right");}
 pages.push(page);pages.forEach((p,i)=>{p.line(m,height-27,r,height-27);fit(p,shopName,m,height-17,w*.4,size-.8);fit(p,(reversed?"REVERSED | ":cancelled?"CANCELLED | ":"")+(number||ref)+(show("showPageNumbers","printPageNumbers")?" | Page "+(i+1)+" of "+pages.length:""),r,height-17,w*.6,size-.8,false,"right");});
 return {pages,width,height};
}
/** Archived invoices may use saved bank details only from their exact source firm. */
function sourcePrintShop(row:Row,store:Store):Row|undefined{
 const source=text(row.sourceFirm).trim().toLowerCase();
 if(!source)return;
 const matches=(store.shop??[]).filter(shop=>text(shop.sourceFirm).trim().toLowerCase()===source||text(shop.shopName||shop.name).trim().toLowerCase()===source);
 return matches.length===1?matches[0]:undefined;
}
function renderInvoice(row:Row,store:Store,logo:LogoImage|undefined,paper:InvoicePaper,art:InvoiceArtwork,options:InvoiceLayoutOptions={}):RenderedInvoice|null {
  if(row.historicalReturn===true){
    const source=text(row.sourceFirm)||"Source firm not recorded";
    const farmer=(store.customers??[]).filter(c=>c.sourceImport===true&&c.name===row.customer);
    store={...store,shop:[{id:"historical-return",shopName:source}],customers:farmer.length===1?farmer:[],products:[],batches:[],licences:[]};
    row={...row,sellerGstin:undefined,buyerGstin:undefined,notes:[text(row.notes),"Imported test-data return - source invoice remains unchanged; not an issued GST credit note."].filter(Boolean).join(" | ")};
    logo=undefined;art={};options={...options,demoBank:false,showBank:false,showBankQr:false,showSignature:false,showGstin:false,showTerms:false,showDescription:true,signatureText:"Test return reference"};
  }

  const historical=row.sourceImport===true,cancellation=historicalCancellationOf(row);
  const sourceParty=historical?(store.customers??[]).filter(c=>c.sourceImport===true&&c.name===row.customer&&(text(c.firmId)||"main")===(text(row.firmId)||"main")):[];
  const sourceOpenDue=sourceParty.length===1?historicalSourceOpenBillDue(store,sourceParty[0],text(row.sourceFirm)):null;
  
  if(historical){
    // Same invoice renderer and five layouts, without borrowing another firm's details or issuing a fresh invoice.
    const sourceFirm=text(row.sourceFirm)||"Source firm not recorded";
    const matched=sourceParty;
    const farmer=matched.length===1?matched[0]:undefined;
    const mapped=sourcePrintShop(row,store);
    row={...row,status:invoicePaymentStatus(row),payMode:invoicePaymentStatus(row)==="Partial"?"Part-paid":invoicePaymentStatus(row),gstEnabled:false,notes:[text(row.notes),cancellation?"Cancelled in working copy - "+isoDate(cancellation.date)+". Reason: "+cancellation.reason+". Settlement: "+cancellation.mode+(cancellation.refundReference?". Test refund reference: "+cancellation.refundReference:""):"", "Bill balance includes this firm only. Old Balance is the total of other unpaid bills. Invoice copy; not a newly issued tax invoice."].filter(Boolean).join(" | ")};
    store={...store,shop:[mapped?{...mapped,shopName:sourceFirm}:{id:"historical-source",shopName:sourceFirm}],customers:farmer?[farmer]:[],products:[],batches:[],licences:[],receipts:[]};
    logo=mapped?logo:undefined;art=mapped?{qr:art.qr}:{};options={...options,demoBank:false,showBank:!!mapped&&options.showBank!==false,showBankQr:!!mapped&&options.showBankQr!==false,showLedger:true,waBalanceSummary:false,showTaxBreakdown:false,showDescription:true,showSignature:false,showGstin:false,showTerms:false,terms:"",signatureText:"Historical reference"};
  }
  const cropAmount=historical?0:cropAllocationIndex([row],store.receipts??[]).get(row.id)?.amount??0;
  const monetaryReceived=historical?(cancellation?.settledBefore??ledgerBill(row).settled):Math.max(0,invoiceCashReceived(row)-cropAmount);
  const historicalMixedSettlement=historical&&monetaryReceived>invoiceCashReceived(row)+.005;
  const kind=relatedKind(row);if(kind)return renderRelatedDocument(row,store,logo,paper,{signature:art.signature},options,kind);
  const original=(store.shop??[])[0]??{} as Row, cfg:Record<string,unknown>=(store.settings??[])[0]??{}, buyer=(store.customers??[]).find(c=>c.name===row.customer);
  const show=(opt:keyof InvoiceLayoutOptions,setting:string)=>options[opt]===undefined?cfg[setting]!==false:options[opt]!==false;
  const landscape=(options.orientation??cfg.printOrientation)==="landscape"; const designNo=invoiceDesignNumber(options.design||original.printDesign); const selectedTone=TONES[designNo-1]??TONES[0]; const compact=[3,7,14].includes(designNo), premium=[6,11,15].includes(designNo), ruledTitle=[4,8,9,13].includes(designNo), minimal=[2,7,14].includes(designNo), rightLogo=[5,10,12,14].includes(designNo), strongTable=[5,6,8,10,11,12,15].includes(designNo); const sellerShare=[.65,.62,.70,.58,.68,.60,.73,.56,.67,.65,.62,.55,.63,.72,.59][designNo-1];
  const accentColors:Record<string,RGB>={teal:[.10,.40,.37],navy:[.10,.20,.42],black:[.12,.12,.12],maroon:[.44,.13,.20],green:[.10,.42,.25],slate:[.36,.40,.47]};
  const selectedAccent=accentColors[text(options.accentColor??cfg.printAccentColor)];
  const tone:PrintTone=selectedAccent?{...selectedTone,accent:selectedAccent,fill:selectedAccent.map(v=>.88+.12*v) as RGB}:selectedTone;
  const showLogo=show("showLogo","printShowLogo");
  const shop:Row={...original,...(options.demoBank?DEMO_BANK:{}),phone:show("showPhone","printShowPhone")?original.phone:undefined,email:show("showEmail","printShowEmail")?original.email:undefined,terms:show("showTerms","printShowTerms")?(options.terms??original.terms):undefined,...(options.showBank===false?{bankName:undefined,bankBranch:undefined,accountName:undefined,accountNo:undefined,ifsc:undefined,upiId:undefined}:{})};
  if(!showLogo)logo=undefined;
  if(options.showBankQr===false)art={...art,qr:undefined};
  if(!show("showSignature","printShowSignature"))art={...art,signature:undefined};
  const logoChoice=Number(options.logoSize||72),a5Mark=logoChoice<=48?29:logoChoice>=96?46:37,a4Mark=logoChoice<=48?42:logoChoice>=96?69:56;
  const showLedger=show("showLedger","printCurrentPartyBalance"),showGstin=show("showGstin","printShowGstin"),showHsn=show("showHsn","printShowHsn"),showTaxBreakdown=show("showTaxBreakdown","printShowTax"),showReceived=show("showReceived","printShowReceived"),showBalance=show("showBalance","printShowBalance"),showPayment=show("showPaymentMode","printPaymentMode"),showDescription=show("showDescription","printDescription"),showPageNumbers=show("showPageNumbers","printPageNumbers"),showQuantityTotal=options.showQuantityTotal??cfg.printTotalItemQuantity===true; const companySize=text(options.companyTextSize??cfg.printCompanyNameTextSize)||"Medium",signatureText=text(options.signatureText??cfg.printSignatureText)||"Authorised signatory"; const copySelection=options.copies||text(row.copies||row.copy)||(cfg.printTriplicate===true?"Triplicate":cfg.printDuplicate===true?"Original + Duplicate":"Original");
  const items=linesOf(row), product=(name:string)=>(store.products??[]).find(p=>p.name===name);
  const batchFor=(l:ReturnType<typeof linesOf>[number])=>(store.batches??[]).find(b=>b.product===l.product&&b.batchNo===l.batch);
  const shopName=text(shop.shopName||shop.name)||"Shop";
  const address=show("showAddress","printShowAddress")?(text(shop.gstAddress||shop.registeredAddress)||[shop.address,shop.town,shop.district,shop.state,shop.pin].map(text).filter(Boolean).join(", ")):"";
  const buyerAddress=[buyer?.village,buyer?.taluka||buyer?.mandal,buyer?.district,buyer?.state,buyer?.pin].map(text).filter(Boolean).join(", ");
  const licence=(key:string,word:string)=>text(shop[key])||text((store.licences??[]).find(r=>text(r.name).toLowerCase().includes(word))?.number);
  const licences=[["Fertilizer licence",licence("fertilizerLicence","fertilizer")],["Insecticide licence",licence("insecticideLicence","insecticide")],["Seed licence",licence("seedLicence","seed")]].filter(x=>x[1]&&show("showLicences","printShowLicences"));
  const name=text(row.billTo||row.customer), cancelled=row.status==="Cancelled", gst=row.gstEnabled!==false, totals=totalsOf(row), unpaid=dueOf(row);
  const prev=showLedger?(row.previousBalance!=null?num(row.previousBalance):Math.max(0,num(buyer?.balance)-unpaid)):0;
  const collectionView=row.__collectionBillPrint&&typeof row.__collectionBillPrint==="object"?row.__collectionBillPrint as {accountSummary:[string,string][];interestDue:number;interestAdded:number;payable:number}:undefined;
  const collectionRows:[string,string,boolean?][]=collectionView?[...collectionView.accountSummary.map(([label,value])=>[label,text(value).replace("₹","Rs."),label==="Current Balance"] as [string,string,boolean]),...(collectionView.interestDue>0?[["Interest due",rs(collectionView.interestDue)] as [string,string]]:[]),...(collectionView.interestAdded>0?[["Interest added (preview)",rs(collectionView.interestAdded)] as [string,string]]:[]),["To pay this bill",rs(collectionView.payable),true]]:[];
  const sourceAccountRows:[string,string,boolean?][]=historical?[["Old Balance",sourceOpenDue===null?"Not recorded":rs(Math.max(0,sourceOpenDue-(cancelled?0:unpaid)))],["Current Balance",sourceOpenDue===null?"Not recorded":rs(sourceOpenDue),true]]:[];
  const cancellationTotals:[string,string,boolean?][]=cancellation?[["Balance removed",rs(cancellation.dueBefore)],["Account credit added",rs(cancellation.creditAmount)],["Test refund recorded",rs(cancellation.refundAmount)],["Account after cancellation",rs(Math.abs(cancellation.balanceAfter))+(cancellation.balanceAfter<0?" Cr":" due"),true]]:[];
  const waPrev=row.previousBalance==null||text(row.previousBalance).trim()===""?null:num(row.previousBalance);
  const waLedger:[string,string,boolean?][]=cancelled?[]:[["Previous at billing",waPrev===null?"Not recorded":rs(waPrev)],[(invoiceAccountAfter(row)??0)<0?"Advance credit (snapshot)":"Total due (snapshot)",waPrev===null?"Not available":rs(Math.abs(invoiceAccountAfter(row)??0)),true]];
  const docTitle=collectionView?"BILL DETAILS":historical?"SALE BILL":gst?"TAX INVOICE":hasActiveRateCorrections(row)?"CORRECTED BILL OF SUPPLY":"BILL OF SUPPLY";
  const allText=[shopName,shop.accountName,shop.gstLegalName,address,shop.phone,shop.email,shop.owner,shop.gstin,shop.terms,shop.bankName,shop.bankBranch,shop.accountNo,shop.ifsc,shop.upiId,name,buyerAddress,buyer?.gstin,buyer?.phone,row.phone,row.no,row.saleType,row.placeOfSupply,row.payMode,row.notes,correctionText(row),row.biller,...licences.map(x=>x[1]),...items.flatMap(l=>[l.product,l.company,l.batch,l.unit,product(l.product)?.brand,product(l.product)?.hsn,product(l.product)?.unit,batchFor(l)?.company])];
  if(row.billKind==="g-invoice"||!couldPrint(allText))return null;
  if(cancelled||unpaid<=0)art={...art,qr:undefined};
  const drawArt=(page:Page,image:LogoImage|undefined,x:number,y:number,maxW:number,maxH:number,name:"Logo"|"QR"|"Signature")=>{if(!image)return;const scale=Math.min(maxW/image.width,maxH/image.height);page.image(x+(maxW-image.width*scale)/2,y+(maxH-image.height*scale)/2,image.width*scale,image.height*scale,name);};
  const brandMark=(page:Page,x:number,y:number,mark:number)=>{if(!showLogo)return;if(logo){drawArt(page,logo,x,y,mark,mark,"Logo");return;}page.fill(x,y,mark,mark);page.rect(x,y,mark,mark);page.txt(shopName.split(/\s+/).filter(Boolean).slice(0,2).map(v=>v[0]).join("").toUpperCase(),x+mark/2,y+mark*.63,mark*.34,true,"center");};
  // Each design uses a different information hierarchy and block arrangement.
  // The document data, totals, item rows, page continuation and settings stay shared.
  const alternateHeader=(p:Page,m:number,w:number,label:string,small:boolean)=>{
    const fs=small?7.4:8.5, big=small?11.5:15, pad=small?5:8, gap=small?5:8;
    const shopText=[shopName,shop.gstLegalName&&shop.gstLegalName!==shopName?"Registered: "+text(shop.gstLegalName):"",address,shop.gstin&&showGstin?"GSTIN: "+text(shop.gstin):"",[shop.phone?"Tel "+text(shop.phone):"",text(shop.email)].filter(Boolean).join(" | "),...licences.map(([key,value])=>key+": "+value)].map(text).filter(Boolean);
    const buyerText=[name||"Walk-in customer",buyerAddress,row.phone||buyer?.phone?"Phone: "+text(row.phone||buyer?.phone):"",buyer?.gstin&&showGstin?"GSTIN: "+text(buyer.gstin):""].filter(Boolean);
    const invoiceText=[docTitle,"Invoice No.: "+text(row.no),label,["Date: "+isoDate(row.date),"Time: "+invoiceDisplayTime(row)].filter(Boolean).join(" | "),[text(row.saleType),text(row.placeOfSupply||row.place||buyer?.state)].filter(Boolean).join(" | "),cancelled?"CANCELLED - NOT DUE":text(row.status)].filter(Boolean);
    const make=(values:string[],width:number,headSize=big)=>values.flatMap((v,i)=>wrap(v,width,i===0?headSize:fs,i===0).map(t=>({t,sz:i===0?headSize:fs,bold:i===0})));
    const measureBlock=(values:string[],width:number,headSize=big)=>make(values,width,headSize).reduce((sum,x)=>sum+x.sz+2,0);
    const block=(values:string[],x:number,y:number,width:number,headSize=big,align:"left"|"center"|"right"="left")=>{
      let yy=y;for(const e of make(values,width,headSize)){yy+=e.sz;p.txt(e.t,align==="center"?x+width/2:align==="right"?x+width:x,yy,e.sz,e.bold,align);yy+=2;}return yy;
    };
    const seller=(x:number,y:number,width:number,align:"left"|"center"="left")=>{
      const mark=small?29:40,offset=showLogo?mark+gap:0;
      if(showLogo)brandMark(p,x,y,mark);
      return Math.max(block(shopText,x+offset,y,width-offset,big,align),y+(showLogo?mark:0));
    };
    const field=(caption:string,values:string[],x:number,y:number,width:number,headSize=big)=>{
      p.txt(caption,x,y+fs,fs-0.5,true,"left",.35);
      return block(values,x,y+fs+3,width,headSize);
    };
    let y=m;
    if(designNo===2){
      // Letterhead: full-width centered business masthead, horizontal invoice strip,
      // and separate full-width bill-to information below.
      y=seller(m,y,w,"center")+gap;
      p.line(m,y,m+w,y);y+=pad;
      const metaLeft=[docTitle,"Invoice No.: "+text(row.no),label].filter(Boolean),metaRight=[["Date: "+isoDate(row.date),"Time: "+invoiceDisplayTime(row)].filter(Boolean).join(" | "),[text(row.saleType),text(row.placeOfSupply||row.place||buyer?.state)].filter(Boolean).join(" | "),cancelled?"CANCELLED - NOT DUE":text(row.status)].filter(Boolean);
      y=Math.max(block(metaLeft,m,y,w*.52,big/1.1),block(metaRight,m+w*.54,y,w*.46,fs+1,"right"))+pad;
      p.line(m,y,m+w,y);y+=pad;
      y=field("BILL TO",buyerText,m,y,w,big/1.15)+gap;
    }else if(designNo===3){
      // Compact voucher: invoice number and date lead on the left; seller
      // information is to the right, with a slim address band underneath.
      const left=w*.38,right=w-left-gap;
      const a=measureBlock(invoiceText,left-pad*2,fs+2),b=measureBlock(shopText,right-pad*2-(showLogo?(small?29:40)+gap:0),big);
      const h=Math.max(a,b,showLogo?(small?29:40):0)+pad*2;
      p.rect(m,y,left,h);block(invoiceText,m+pad,y+pad,left-2*pad,fs+2);
      seller(m+left+gap,y+pad,right-pad);y+=h+gap;
      p.line(m,y,m+w,y);y+=pad;
      y=field("BILL TO",buyerText,m,y,w,fs+1)+gap;
    }else if(designNo===4){
      // Ledger register: invoice identity first, then seller and buyer in
      // two equally sized ruled account blocks, like a register statement.
      p.line(m,y,m+w,y);y+=pad;
      y=block(invoiceText,m,y,w,fs+2,"center")+pad;
      const half=w/2,inner=half-pad*2;
      const h=Math.max(measureBlock(shopText,inner-(showLogo?(small?29:40)+gap:0),big),measureBlock(buyerText,inner,fs+2),showLogo?(small?29:40):0)+2*pad+fs+4;
      p.rect(m,y,w,h);p.line(m+half,y,m+half,y+h);
      p.txt("SELLER",m+pad,y+fs+pad,fs-0.5,true,"left",.35);
      seller(m+pad,y+fs+pad+3,inner);
      field("BILL TO",buyerText,m+half+pad,y+pad,inner,fs+2);y+=h+gap;
    }else{
      // Split card: full-width shop header, then independent farmer and
      // invoice cards side-by-side, with the customer given more room.
      y=seller(m,y,w)+gap;
      const left=(w-gap)*.57,right=w-gap-left;
      const h=Math.max(measureBlock(buyerText,left-pad*2,big/1.1),measureBlock(invoiceText,right-pad*2,fs+2))+2*pad+fs+3;
      p.fill(m,y,left,h);p.rect(m,y,left,h);p.rect(m+left+gap,y,right,h);
      field("BILL TO",buyerText,m+pad,y+pad,left-2*pad,big/1.1);
      field("INVOICE DETAILS",invoiceText,m+left+gap+pad,y+pad,right-2*pad,fs+2);y+=h+gap;
    }
    return y;
  };
  if(paper==="A5"){
    // Native ISO A5: compact 148 x 210 mm, not A4 scaled to half size.
    const width=landscape?595.28:419.53,height=landscape?419.53:595.28,m=19,r=width-m,w=width-m*2,limit=height-(options.demoBank?50:36);
    const pages:Page[]=[];
    const copies=copySelection;
    const labels=historical?(copies==="Triplicate"?["COPY 1 OF 3","COPY 2 OF 3","COPY 3 OF 3"]:copies==="Original + Duplicate"?["COPY 1 OF 2","COPY 2 OF 2"]:copies==="Duplicate"?["DUPLICATE COPY"]:["HISTORICAL COPY"]):copies==="Original + Duplicate"?["ORIGINAL FOR RECIPIENT","DUPLICATE FOR TRANSPORTER"]:copies==="Triplicate"?["ORIGINAL FOR RECIPIENT","DUPLICATE FOR TRANSPORTER","TRIPLICATE FOR SUPPLIER"]:copies==="Duplicate"?["DUPLICATE FOR TRANSPORTER"]:[historical?"HISTORICAL COPY":"ORIGINAL FOR RECIPIENT"];
    const write=(page:Page,value:unknown,xx:number,yy:number,ww:number,size=8,bold=false,grey=0)=>{
      const values=wrap(value,ww,size,bold);values.forEach((v,i)=>page.txt(v,xx,yy+i*(size+1.5),size,bold,"left",grey));return yy+values.length*(size+1.5);
    };
    const fit=(page:Page,value:unknown,xx:number,yy:number,ww:number,size=8,bold=false,align:"left"|"right"|"center"="left",grey=0)=>page.txt(value,xx,yy,Math.max(6.5,Math.min(size,ww/Math.max(1,measure(ascii(value),1,bold))*0.97)),bold,align,grey);
    const header=(page:Page,copyLabel:string,continued=false)=>{
      if(!continued&&designNo!==1)return alternateHeader(page,m,w,copyLabel,true);
      let y=m;if(minimal){page.line(m,y+1,r,y+1);y+=8;}else if(premium){page.fill(m,y,w,23,...tone.fill);page.txt(docTitle,m+8,y+16,13,true,"left",1);page.txt(copyLabel,r-7,y+15,6.8,false,"right",1);y+=28;}else if(ruledTitle){page.fill(m,y,w,15);page.rect(m,y,w,15);page.txt(docTitle,m+w/2,y+10.5,9,true,"center");y+=19;}else{page.fill(m,y,w,rightLogo?6:3.5,...tone.fill);y+=11;}
      if(continued){fit(page,shopName,m,y+10,w*.58,11,true);fit(page,docTitle,r,y+10,w*.4,9.5,true,"right");fit(page,text(row.no)+" | "+copyLabel,m,y+23,w*.78,7.6);page.txt(cancelled?"CANCELLED":"CONTINUED",r,y+23,7.6,true,"right");page.line(m,y+28,r,y+28);return y+34;}
      const mark=historical?Math.min(a5Mark,27):compact?Math.min(a5Mark,31):a5Mark, sellerWidth=w*sellerShare, nx=showLogo&&!rightLogo?m+mark+6:m, nw=m+sellerWidth-nx-5-(showLogo&&rightLogo?mark+6:0);
      brandMark(page,rightLogo?m+sellerWidth-mark-4:m,y+1,mark);
      let left=write(page,shopName,nx,y+12,nw,companySize==="Small"?10.5:companySize==="Large"?14:12.2,true);
      if(shop.gstLegalName&&shop.gstLegalName!==shop.shopName)left=write(page,"Registered: "+text(shop.gstLegalName),nx,left,nw,7.6,true);
      left=write(page,address,nx,left,nw,7.6,false,.22);
      if(shop.gstin&&showGstin)left=write(page,"GSTIN: "+text(shop.gstin),nx,left,nw,8,true);
      const contact=[shop.phone?"Tel "+text(shop.phone):"",text(shop.email)].filter(Boolean).join(" | ");
      if(contact)left=write(page,contact,nx,left,nw,7.3,false,.25);
      for(const [key,value] of licences)left=write(page,key+": "+value,nx,left,nw,7.2,false,.25);
      const rx=m+sellerWidth+4,rw=r-rx;
      if(ruledTitle||premium){page.txt("INVOICE DETAILS",rx+4,y+11,7.6,true);page.line(rx,y+16,r,y+16);}else{page.fill(rx,y,rw,17);fit(page,docTitle,r-5,y+11.5,rw-10,10,true,"right");}
      let right=write(page,text(row.no),rx+4,y+(historical?24:27),rw-8,9,true);
      fit(page,copyLabel,rx+4,right,rw-8,6.8);right+=historical?7:9;
      right=write(page,["Date: "+isoDate(row.date),"Time: "+invoiceDisplayTime(row)].filter(Boolean).join(" | "),rx+4,right+1,rw-8,7.6);
      const saleMeta=[text(row.saleType),text(row.placeOfSupply||row.place||buyer?.state)].filter(Boolean).join(" | ");if(saleMeta)right=write(page,saleMeta,rx+4,right,rw-8,7.4);
      right=write(page,cancelled?"CANCELLED - NOT DUE":text(row.status),rx+4,right,rw-8,8,true);
      const bottom=Math.max(left,right,y+mark)+(historical?2:5);if(tone.framed){page.rect(m,y-3,w,bottom-y+3);page.line(rx-4,y-3,rx-4,bottom);}else page.line(m,bottom,r,bottom);y=bottom+6;
      // Compact two-column customer block: name, address, GSTIN and phone.
      const buyerName=wrap(name||"Walk-in customer",w*.58-12,9.5,true), details=wrap([buyerAddress,row.phone||buyer?.phone?"Phone "+text(row.phone||buyer?.phone):""].filter(Boolean).join(" | "),w*.58-12,7.6);
      const buyerGst=buyer?.gstin&&showGstin?wrap("GSTIN: "+text(buyer.gstin),w*.4-12,7.6,true):[];
      const h=Math.max(historical?26:32,13+buyerName.length*11+details.length*9,13+buyerGst.length*9);
      if(minimal){page.line(m,y+h,r,y+h);}else{page.fill(m,y,w,h,...tone.fill);page.rect(m,y,w,h);}
      page.txt("BILL TO",m+6,y+10,7,true,"left",.35);
      let yy=y+20;buyerName.forEach(v=>{page.txt(v,m+6,yy,9.5,true);yy+=11;});details.forEach(v=>{page.txt(v,m+6,yy,7.6);yy+=9;});
      buyerGst.forEach((v,i)=>page.txt(v,m+w*.59,y+16+i*9,7.6,true));
      return y+h+(historical?4:6);
    };
    const col=landscape?[17,w*.485,w*.105,w*.17,w-17-w*.76]:[17,185,43,65,w-310],xs=[m];col.forEach(v=>xs.push(xs[xs.length-1]+v));
    const tableHead=(page:Page,y:number)=>{if(strongTable)page.fill(m,y,w,18,...tone.fill);else page.fill(m,y,w,18);if(tone.ruled){page.rect(m,y,w,18);for(let i=1;i<xs.length-1;i++)page.line(xs[i],y,xs[i],y+18);}else page.line(m,y+18,r,y+18);
      ["#",gst?"PRODUCT / BATCH / GST":"PRODUCT / BATCH","QTY","UNIT PRICE","AMOUNT"].forEach((v,i)=>fit(page,v,xs[i]+3,y+12,col[i]-6,7.3,true,"left",strongTable?1:0));return y+18;};
    const itemData=(item:ReturnType<typeof linesOf>[number])=>{
      const pr=product(item.product),b=batchFor(item),hsn=text((item as unknown as Row).hsn||pr?.hsn),title=wrap(item.product,col[1]-8,8.5,true);
      const d1=[collectionView&&options.collectionShowCompany===false?"":text(item.company||pr?.brand||b?.company),hsn&&showHsn?"HSN "+hsn:"",gst?"GST "+num(item.gst)+"%":""].filter(Boolean).join(" | ");
      const d2=[item.batch&&(!collectionView||options.collectionShowBatch!==false)?"Batch "+item.batch:"",item.lot&&(!collectionView||options.collectionShowBatch!==false)?"Lot "+item.lot:"",(item.mfg||b?.mfgDate)&&(!collectionView||options.collectionShowMfg!==false)?"Mfg "+monthYear(item.mfg||b?.mfgDate):"",(item.expiry||b?.expiryDate)&&(!collectionView||options.collectionShowExpiry!==false)?"Exp "+monthYear(item.expiry||b?.expiryDate):""].filter(Boolean).join(" | ");
      const details=[d1,d2].filter(Boolean).flatMap(v=>wrap(v,col[1]-8,7.2));const qty=wrap(num(item.qty)+(collectionView&&options.collectionShowUnit===false?"":" "+text(item.unit||pr?.unit)),col[2]-6,7.5);
      const ht=Math.max(25,8+title.length*10+details.length*8.5,8+qty.length*9);return {title,details,qty,ht};
    };
    const itemRow=(page:Page,y:number,item:ReturnType<typeof linesOf>[number],i:number,d:ReturnType<typeof itemData>)=>{
      if(i%2)page.fill(m,y,w,d.ht,...tone.stripe);if(tone.ruled){page.rect(m,y,w,d.ht);for(let c=1;c<xs.length-1;c++)page.line(xs[c],y,xs[c],y+d.ht);}else page.line(m,y+d.ht,r,y+d.ht);
      page.txt(i+1,m+3,y+11,8);let iy=y+11;d.title.forEach(v=>{page.txt(v,xs[1]+4,iy,8.5,true);iy+=10;});d.details.forEach(v=>{page.txt(v,xs[1]+4,iy,7.2,false,"left",.27);iy+=8.5;});
      d.qty.forEach((v,x)=>page.txt(v,xs[2]+3,y+11+x*9,7.5));
      const amount=lineTaxable(item)+lineTax(item);fit(page,historical?(item.rate==null?"-":rs(item.rate)):rs(num(item.qty)?amount/num(item.qty):0),xs[4]-4,y+11,col[3]-8,8,false,"right");fit(page,rs(amount),r-4,y+11,col[4]-8,8.3,true,"right");return y+d.ht;
    };
    for(const copyLabel of labels){
      let p=new Page(height,tone),y=header(p,copyLabel),index=0;
      const next=()=>{pages.push(p);p=new Page(height,tone);y=header(p,copyLabel,true);};
      const ensure=(h:number)=>{if(y+h>limit)next();};
      y=tableHead(p,y);
      for(const item of items){const d=itemData(item);if(y+d.ht>limit){next();y=tableHead(p,y);}y=itemRow(p,y,item,index++,d);}
      y+=6;
      const igst=!!row.placeOfSupply&&!!shop.state&&row.placeOfSupply!==shop.state;
      const slabs=[...new Set(items.map(l=>num(l.gst)))].sort((a,b)=>a-b).map(rate=>({rate,taxable:items.filter(l=>num(l.gst)===rate).reduce((s,l)=>s+lineTaxable(l),0),tax:items.filter(l=>num(l.gst)===rate).reduce((s,l)=>s+lineTax(l),0)}));
      const ro=historical?0:Math.round((totals.total-totals.taxable-totals.tax+num(row.discount)-num(row.freight)-(row.interestIncluded===true?num(row.interest):0))*100)/100;
      const sums:[string,string,boolean?][]=[[gst?"Taxable":"Subtotal",(historical&&!items.length?"Not recorded":rs(totals.taxable))],...(gst||historical&&items.length?[["GST",rs(totals.tax)] as [string,string]]:[]),...(num(row.discount)?[["Discount",rs(-num(row.discount))] as [string,string]]:[]),...(num(row.freight)?[["Delivery",rs(row.freight)] as [string,string]]:[]),...(row.interestIncluded===true&&num(row.interest)?[["Interest",rs(row.interest)] as [string,string]]:[]),...(ro?[["Round off",rs(ro)] as [string,string]]:[]),[cancellation?"Bill before cancellation":options.waBalanceSummary?"Current bill amount":"Bill Amount",rs(totals.total),true],...(historical&&num(row.historicalAmountDelta)?[["Previous bill amount",rs(row.sourceTotal)] as [string,string],["Amount changed",rs(num(row.historicalAmountDelta))] as [string,string]]:[]),...(num(row.returnedAmount)?[[historical?"Return Amount":"Credit note",rs(row.returnedAmount)] as [string,string]]:[]),...(showReceived?[[cancellation?"Settled before cancel":historicalMixedSettlement?"Received / adjusted":"Received",rs(monetaryReceived)] as [string,string],...(cropAmount?[["Crop adjustment",rs(cropAmount)] as [string,string]]:[]),]:[]),...(num(row.advanceApplied)?[[historical&&num(row.sourceCreditApplied)>0?"Of which source credit":"Advance applied",rs(row.advanceApplied)] as [string,string]]:[]),...(num(row.settlementDiscount)?[["Settlement discount",rs(row.settlementDiscount)] as [string,string]]:[]),...(num(row.settlementWriteOff)?[["Written off",rs(row.settlementWriteOff)] as [string,string]]:[]),...(showBalance?[[options.waBalanceSummary?"Current bill due":"Balance",cancelled?"NOT DUE":rs(unpaid),true] as [string,string,boolean]]:[]),...cancellationTotals,...(collectionView?collectionRows:historical?sourceAccountRows:options.waBalanceSummary?waLedger:showLedger?[["Old Balance",rs(prev)] as [string,string],[(invoiceAccountAfter(row)??(prev+unpaid))<0?"Account credit":"Current Balance",cancelled?"NOT DUE":rs(Math.abs(invoiceAccountAfter(row)??(prev+unpaid))),true] as [string,string,boolean]]:[])];
      const mid=m+w*([.495,.52,.50,.49,.53,.48,.57,.54,.45,.55,.49,.52,.44,.58,.47][designNo-1]),lw=mid-m,rw=r-mid;
      const modeLines=wrap(row.payMode||"-",lw-12,7.5),words=wrap(inWords(totals.total),lw-12,7.5);
      const leftH=(gst&&showTaxBreakdown?28+slabs.length*12:0)+23+(showPayment?modeLines.length*9:0)+words.length*9+(showQuantityTotal?11:0);
      const h=Math.max(sums.length*12.5,leftH)+(historical?1:5);ensure(h);if(minimal||rightLogo){p.line(m,y,r,y);p.line(m,y+h,r,y+h);if(rightLogo)p.line(mid,y,mid,y+h);}else{p.rect(m,y,w,h);p.line(mid,y,mid,y+h);}
      let a=y+10;
      if(gst&&showTaxBreakdown){p.txt("GST BREAKDOWN",m+5,a,7.8,true);a+=12;
        p.txt("Rate",m+5,a,6.9,true);p.txt("Taxable",m+lw*.50,a,6.9,true,"right");p.txt(igst?"IGST":"CGST",m+lw*.75,a,6.9,true,"right");if(!igst)p.txt("SGST",mid-5,a,6.9,true,"right");a+=11;
        for(const v of slabs){p.txt(v.rate+"%",m+5,a,7.2);fit(p,rs(v.taxable),m+lw*.50,a,lw*.34,7.2,false,"right");fit(p,rs(igst?v.tax:v.tax/2),m+lw*.75,a,lw*.25-4,7.1,false,"right");if(!igst)fit(p,rs(v.tax/2),mid-5,a,lw*.25-4,7.1,false,"right");a+=12;}a+=3;}
      if(showPayment){p.txt(historical?"PAYMENT STATUS":"PAYMENT AT BILLING",m+5,a,7.2,true,"left",.35);a+=10;modeLines.forEach(v=>{p.txt(v,m+5,a,7.5);a+=9;});}if(showQuantityTotal){p.txt("Total quantity: "+items.reduce((s,l)=>s+num(l.qty),0),m+5,a,7.5,true);a+=11;}
      p.txt("AMOUNT IN WORDS",m+5,a,7.2,true,"left",.35);a+=10;words.forEach(v=>{p.txt(v,m+5,a,7.5);a+=9;});
      let sy=y;for(const [k,v,bold] of sums){if(bold)p.fill(mid,sy,rw,12.5);p.line(mid,sy+12.5,r,sy+12.5);fit(p,k,mid+5,sy+9,rw*.52,7.6,!!bold);fit(p,v,r-5,sy+9,rw*.45,7.9,!!bold,"right");sy+=12.5;}
      y+=h+5;
      for(const [title,value] of [["PRICE CORRECTION",correctionText(row)],["REMARKS",showDescription?[text(row.notes),collectionView?"Bill payment preview only. This is not a payment receipt. Other bill balances are for reference; added interest is not yet saved.":""].filter(Boolean).join(" | "):""],["TERMS",text(shop.terms)]]){
        if(!value)continue;const wrapped=wrap(title+": "+value,w-12,7.4);
        if(wrapped.length<=4)ensure(8+wrapped.length*9);
        while(wrapped.length){ensure(25);const chunk=wrapped.splice(0,Math.max(1,Math.floor((limit-y-7)/9)));const hh=7+chunk.length*9;p.fill(m,y,w,hh,.97,.98,.97);chunk.forEach((v,i)=>p.txt(v,m+5,y+10+i*9,7.4,false,"left",.24));y+=hh+4;}
      }
      const qrSpace=art.qr?48:0;const banking=[[shop.bankName,shop.bankBranch].map(text).filter(Boolean).join(", "),shop.accountName?"Name "+text(shop.accountName):"",shop.accountNo?"A/c "+text(shop.accountNo):"",shop.ifsc?"IFSC "+text(shop.ifsc):"",shop.upiId?"UPI "+text(shop.upiId):""].filter(Boolean).flatMap(v=>wrap(v,w*.48-10-qrSpace,7.3));
      const signH=Math.max(34,18+banking.length*9,art.qr?65:0,art.signature?49:0);ensure(signH);if(minimal||rightLogo){p.line(m,y,r,y);}else{p.rect(m,y,w,signH);p.line(m+w*.5,y,m+w*.5,y+signH);}
      if(banking.length||art.qr){p.txt(options.demoBank?"DEMO BANK / TEST QR":"BANK / UPI",m+5,y+10,7.2,true);drawArt(p,art.qr,m+5,y+14,43,43,"QR");banking.forEach((v,i)=>p.txt(v,m+5+qrSpace,y+20+i*9,7.3,false,"left",.25));}
      else{p.txt(historical?"BANK DETAILS NOT RECORDED":"CUSTOMER SIGNATURE",m+5,y+10,7.2,true);p.txt("____________________",m+5,y+signH-7,7.4);}
      fit(p,"For "+shopName,r-5,y+10,w*.48-8,8,true,"right");drawArt(p,art.signature,m+w*.5+8,y+14,w*.5-16,Math.max(0,signH-27),"Signature");fit(p,signatureText,r-5,y+signH-7,w*.48-8,7.5,true,"right");y+=signH;
      // Keep the bank/authorised-signature footer together; no orphan signature-only page on A5.
      pages.push(p);
    }
    pages.forEach((p,i)=>{if(options.demoBank){p.fill(m,height-43,w,12,.98,.93,.84);p.txt(DEMO_PAYMENT_LABEL,m+w/2,height-34,7.6,true,"center");}p.line(m,height-28,r,height-28);fit(p,shopName,m,height-18,w*.48,7.3);fit(p,text(row.no)+(cancelled?" | CANCELLED":showPageNumbers?" | Page "+(i+1)+" of "+pages.length:""),r,height-18,w*.52,7.3,false,"right");});
    return {pages,width,height};
  }
  const W=landscape?841.89:595.28,H=landscape?595.28:841.89,M=29,R=W-M,WIDTH=W-2*M; const scale=WIDTH/(595.28-58);const colW=[20,155,68,65,48,77,(595.28-58)-433].map(v=>v*scale), labels=["#",gst?(showHsn?"PRODUCT / HSN / GST":"PRODUCT / GST"):(showHsn?"PRODUCT / HSN":"PRODUCT"),"BATCH / LOT","MFG / EXP","QTY / UNIT","UNIT PRICE","AMOUNT"];
  const x=[M];colW.forEach(w=>x.push(x[x.length-1]+w));
  const pages:Page[]=[]; const limit=H-63, lineH=11;
  const copy=copySelection;
  const copyLabels=historical?(copy==="Triplicate"?["COPY 1 OF 3","COPY 2 OF 3","COPY 3 OF 3"]:copy==="Original + Duplicate"?["COPY 1 OF 2","COPY 2 OF 2"]:copy==="Duplicate"?["DUPLICATE COPY"]:["HISTORICAL COPY"]):copy==="Original + Duplicate"?["ORIGINAL FOR RECIPIENT","DUPLICATE FOR TRANSPORTER"]:copy==="Triplicate"?["ORIGINAL FOR RECIPIENT","DUPLICATE FOR TRANSPORTER","TRIPLICATE FOR SUPPLIER"]:copy==="Duplicate"?["DUPLICATE FOR TRANSPORTER"]:[historical?"HISTORICAL COPY":"ORIGINAL FOR RECIPIENT"];
  const lines=(value:unknown,width:number,size=9,bold=false)=>wrap(value,width,size,bold);
  function writeLines(p:Page,values:string[],xx:number,yy:number,size=9,bold=false,grey=0){values.forEach((l,i)=>p.txt(l,xx,yy+i*(size+3),size,bold,"left",grey));return yy+values.length*(size+3);}
  function header(p:Page,label:string,continued=false){
    if(!continued&&designNo!==1)return alternateHeader(p,M,WIDTH,label,false);
    let y=M;
    if(minimal){p.line(M,y+1,R,y+1);y+=11;}else if(premium){p.fill(M,y,WIDTH,34,...tone.fill);p.txt(docTitle,M+11,y+23,18,true,"left",1);p.txt(label,R-10,y+22,8,false,"right",1);y+=40;}else if(ruledTitle){p.fill(M,y,WIDTH,20);p.rect(M,y,WIDTH,20);p.txt(docTitle,M+WIDTH/2,y+14,12,true,"center");y+=25;}else{p.fill(M,y,WIDTH,rightLogo?8:5,...tone.fill);y+=14;}
    if(continued){
      p.txt(shopName,M,y+12,12,true);p.txt(docTitle,R,y+12,11,true,"right");p.txt(text(row.no)+" - "+label,M,y+27,8.4,false,"left",.32);p.txt(cancelled?"CANCELLED":"CONTINUED",R,y+27,8.4,true,"right",.32);p.line(M,y+34,R,y+34);return y+43;
    }
    const lw=WIDTH*sellerShare, sx=M+lw+12, rightW=R-sx;
    const mark=historical?Math.min(a4Mark,34):compact?Math.min(a4Mark,43):a4Mark, nameX=showLogo&&!rightLogo?M+mark+10:M, nameW=M+lw-nameX-(showLogo&&rightLogo?mark+10:0);
    brandMark(p,rightLogo?M+lw-mark:M,y+3,mark);
    let sy=y+15;sy=writeLines(p,lines(shopName,nameW,companySize==="Small"?13:companySize==="Large"?18:16,true),nameX,sy,companySize==="Small"?13:companySize==="Large"?18:16,true);
    if(shop.gstLegalName&&shop.gstLegalName!==shop.shopName)sy=writeLines(p,lines("Registered name: "+text(shop.gstLegalName),nameW,8.4,true),nameX,sy,8.4,true);
    sy=writeLines(p,lines(address,nameW,8.8),nameX,sy+1,8.8,false,.25);
    if(shop.gstin&&showGstin)sy=writeLines(p,lines("GSTIN: "+text(shop.gstin),nameW,9,true),nameX,sy+2,9,true);
    for(const value of [[shop.phone?"Phone "+text(shop.phone):"",shop.email?text(shop.email):""].filter(Boolean).join("  |  "),...licences.map(([l,v])=>l+": "+v)].filter(Boolean))sy=writeLines(p,lines(value,nameW,8.2),nameX,sy,8.2,false,.25);
    if(ruledTitle||premium){p.txt("INVOICE DETAILS",sx+6,y+18,9,true);p.line(sx,y+25,R,y+25);}else{p.fill(sx,y,rightW,28);p.txt(docTitle,R-10,y+18,Math.max(6.5,Math.min(12,(rightW-20)/Math.max(1,measure(ascii(docTitle),1,true))*.97)),true,"right");}
    let ry=y+(historical?34:43);
    ry=writeLines(p,lines(text(row.no),rightW-12,11,true),sx+6,ry,11,true);
    ry=writeLines(p,lines(label,rightW-12,7.8),sx+6,ry,7.8,false,.3);
    for(const [k,v] of [["DATE",isoDate(row.date)],["TIME",invoiceDisplayTime(row)],["SALE TYPE",text(row.saleType)],["SUPPLY STATE",text(row.placeOfSupply||row.place||buyer?.state)],["STATUS",cancelled?"CANCELLED":text(row.status)]])if(v){p.txt(k,sx+6,ry,7.4,true,"left",.35);const info=lines(v,rightW-83,8.8,true);info.forEach((line,i)=>p.txt(line,R-6,ry+i*11,8.8,true,"right"));ry+=Math.max(14,info.length*11+3);}
    const bottom=Math.max(sy,ry,y+mark)+(historical?3:8);if(tone.framed){p.rect(M,y-4,WIDTH,bottom-y+4);p.line(sx-6,y-4,sx-6,bottom);}else p.line(M,bottom,R,bottom);y=bottom+10;
    const details=[buyerAddress,buyer?.gstin&&showGstin?"GSTIN: "+text(buyer.gstin):"",row.phone||buyer?.phone?"Phone: "+text(row.phone||buyer?.phone):""].filter(Boolean);
    const partyName=lines(name||"Walk-in customer",WIDTH-24,12,true);
    const partyLines=details.flatMap(d=>lines(d,WIDTH-24,8.8));
    const ph=29+partyName.length*14+partyLines.length*11;
    if(minimal){p.line(M,y+ph,R,y+ph);}else{p.fill(M,y,WIDTH,ph,...tone.fill);p.rect(M,y,WIDTH,ph);}
    p.txt("BILL TO",M+12,y+15,8.3,true,"left",.35);
    let by=writeLines(p,partyName,M+12,y+29,12,true);
    writeLines(p,partyLines,M+12,by+1,8.8,false,.25);
    return y+ph+12;
  }
  function tableHead(p:Page,y:number){if(strongTable)p.fill(M,y,WIDTH,24,...tone.fill);else p.fill(M,y,WIDTH,24);if(tone.ruled){p.rect(M,y,WIDTH,24);for(let i=1;i<x.length-1;i++)p.line(x[i],y,x[i],y+24);}else p.line(M,y+24,R,y+24);labels.forEach((title,i)=>p.txt(title,x[i]+4,y+15,i===1?8:7.2,true,"left",strongTable?1:0));return y+24;}
  function rowData(l:ReturnType<typeof linesOf>[number]){
    const prod=product(l.product),b=batchFor(l), hsn=text((l as unknown as Row).hsn||prod?.hsn);
    const title=lines(l.product,colW[1]-10,9,true), details=lines([collectionView&&options.collectionShowCompany===false?"":l.company||prod?.brand||b?.company,hsn&&showHsn?"HSN "+hsn:"",gst?"GST "+num(l.gst)+"%":""].map(text).filter(Boolean).join(" | "),colW[1]-10,7.8);
    const batch=lines(collectionView&&options.collectionShowBatch===false?"-":[l.batch,l.lot?"Lot "+l.lot:""].filter(Boolean).join(" / ")||"-",colW[2]-8,8.2);
    const dates=[(l.mfg||b?.mfgDate)&&(!collectionView||options.collectionShowMfg!==false)?"Mfg "+monthYear(l.mfg||b?.mfgDate):"",(l.expiry||b?.expiryDate)&&(!collectionView||options.collectionShowExpiry!==false)?"Exp "+monthYear(l.expiry||b?.expiryDate):""].filter(Boolean);
    const qty=lines(String(num(l.qty))+(collectionView&&options.collectionShowUnit===false?"":" "+text(l.unit||prod?.unit)),colW[4]-9,8.4);
    const h=Math.max(34,title.length*12+details.length*10.8+13,batch.length*11.2+12,dates.length*11.2+12,qty.length*11.4+12);
    return {title,details,batch,dates,qty,h};
  }
  function renderRow(p:Page,y:number,l:ReturnType<typeof linesOf>[number],i:number,d:ReturnType<typeof rowData>){
    if(i%2)p.fill(M,y,WIDTH,d.h,...tone.stripe);if(tone.ruled){p.rect(M,y,WIDTH,d.h);for(let c=1;c<x.length-1;c++)p.line(x[c],y,x[c],y+d.h);}else p.line(M,y+d.h,R,y+d.h);
    p.txt(i+1,M+5,y+15,8.5);let iy=writeLines(p,d.title,x[1]+5,y+15,9,true);writeLines(p,d.details,x[1]+5,iy,7.8,false,.35);
    writeLines(p,d.batch,x[2]+4,y+15,8.2);writeLines(p,d.dates,x[3]+4,y+15,8.2);writeLines(p,d.qty,x[4]+4,y+15,8.4);
    const value=lineTaxable(l)+lineTax(l);p.txt(historical?(l.rate==null?"-":rs(l.rate)):rs(num(l.qty)?value/num(l.qty):0),x[6]-4,y+15,8.5,false,"right");p.txt(rs(value),R-4,y+15,8.8,true,"right");return y+d.h;
  }
  for(const label of copyLabels){
    let p=new Page(H,tone),y=header(p,label),index=0;
    const nextPage=()=>{pages.push(p);p=new Page(H,tone);y=header(p,label,true);};
    const ensure=(h:number)=>{if(y+h>limit)nextPage();};
    y=tableHead(p,y);
    for(const l of items){const d=rowData(l);if(y+d.h>limit){nextPage();y=tableHead(p,y);}y=renderRow(p,y,l,index++,d);}
    y+=13;
    const igst=!!row.placeOfSupply&&!!shop.state&&row.placeOfSupply!==shop.state;
    const slabs=[...new Set(items.map(l=>num(l.gst)))].sort((a,b)=>a-b).map(rate=>({rate,taxable:items.filter(l=>num(l.gst)===rate).reduce((s,l)=>s+lineTaxable(l),0),tax:items.filter(l=>num(l.gst)===rate).reduce((s,l)=>s+lineTax(l),0)}));
    const ro=historical?0:Math.round((totals.total-totals.taxable-totals.tax+num(row.discount)-num(row.freight)-(row.interestIncluded===true?num(row.interest):0))*100)/100;
    const totalsRows:[string,string,boolean?][]=[[gst?"Taxable value":"Subtotal",(historical&&!items.length?"Not recorded":rs(totals.taxable))],...(gst||historical&&items.length?[["GST",rs(totals.tax)] as [string,string]]:[]),...(num(row.discount)?[["Discount",rs(-num(row.discount))] as [string,string]]:[]),...(num(row.freight)?[["Transport / delivery",rs(row.freight)] as [string,string]]:[]),...(row.interestIncluded===true&&num(row.interest)?[["Interest",rs(row.interest)] as [string,string]]:[]),...(ro?[["Round off",rs(ro)] as [string,string]]:[]),[cancellation?"Bill before cancellation":options.waBalanceSummary?"Current bill amount":"Bill Amount",rs(totals.total),true],...(historical&&num(row.historicalAmountDelta)?[["Previous bill amount",rs(row.sourceTotal)] as [string,string],["Amount changed",rs(num(row.historicalAmountDelta))] as [string,string]]:[]),...(num(row.returnedAmount)?[[historical?"Return Amount":"Credit note / returns",rs(row.returnedAmount)] as [string,string]]:[]),...(showReceived?[[cancellation?"Settled before cancel":historicalMixedSettlement?"Received / adjusted":"Received",rs(monetaryReceived)] as [string,string],...(cropAmount?[["Crop adjustment",rs(cropAmount)] as [string,string]]:[]),]:[]),...(num(row.advanceApplied)?[[historical&&num(row.sourceCreditApplied)>0?"Of which source credit":"Advance applied",rs(row.advanceApplied)] as [string,string]]:[]),...(num(row.settlementDiscount)?[["Settlement discount",rs(row.settlementDiscount)] as [string,string]]:[]),...(num(row.settlementWriteOff)?[["Written off",rs(row.settlementWriteOff)] as [string,string]]:[]),...(showBalance?[[options.waBalanceSummary?"Current bill due":"Balance",cancelled?"CANCELLED - NOT DUE":rs(unpaid),true] as [string,string,boolean]]:[]),...cancellationTotals,...(collectionView?collectionRows:historical?sourceAccountRows:options.waBalanceSummary?waLedger:showLedger?[["Old Balance",rs(prev)] as [string,string],[(invoiceAccountAfter(row)??(prev+unpaid))<0?"Account credit":"Current Balance",cancelled?"NOT DUE":rs(Math.abs(invoiceAccountAfter(row)??(prev+unpaid))),true] as [string,string,boolean]]:[])];
    const mid=M+WIDTH*([.49,.52,.50,.49,.53,.48,.57,.54,.45,.55,.49,.52,.44,.58,.47][designNo-1]), lw=mid-M-12, rw=R-mid;
    const modeLines=lines(row.payMode||"-",lw-15,8.6), words=lines(inWords(totals.total),lw-15,8.6);
    const leftH=(gst&&showTaxBreakdown?30+slabs.length*17:0)+55+(showPayment?modeLines.length*12:0)+words.length*12+(showQuantityTotal?15:0);
    const sumsH=Math.max(totalsRows.length*16,leftH)+(historical?2:10);
    ensure(sumsH);
    p.rect(M,y,WIDTH,sumsH);p.line(mid,y,mid,y+sumsH);
    let a=y+15;
    if(gst&&showTaxBreakdown){
      p.txt("GST BREAKDOWN",M+8,a,9,true);a+=17;
      p.txt("Rate",M+8,a,7.8,true);p.txt("Taxable",M+lw*.56,a,7.8,true,"right");p.txt(igst?"IGST":"CGST",M+lw*.78,a,7.8,true,"right");if(!igst)p.txt("SGST",mid-9,a,7.8,true,"right");a+=14;
      for(const v of slabs){p.txt(v.rate+"%",M+8,a,8);p.txt(rs(v.taxable),M+lw*.56,a,8,false,"right");p.txt(rs(igst?v.tax:v.tax/2),M+lw*.78,a,8,false,"right");if(!igst)p.txt(rs(v.tax/2),mid-9,a,8,false,"right");a+=17;}a+=8;
    }
    if(showPayment){p.txt(historical?"PAYMENT STATUS":"PAYMENT AT BILLING",M+8,a,8.5,true,"left",.35);a=writeLines(p,modeLines,M+8,a+13,8.6);}if(showQuantityTotal){p.txt("Total quantity: "+items.reduce((s,l)=>s+num(l.qty),0),M+8,a,8.5,true);a+=15;}
    p.txt("AMOUNT IN WORDS",M+8,a+3,8.5,true,"left",.35);writeLines(p,words,M+8,a+16,8.6);
    let sy=y;
    for(const [k,v,bold] of totalsRows){if(bold)p.fill(mid,sy,rw,16);p.line(mid,sy+16,R,sy+16);p.txt(k,mid+7,sy+11,8.4,!!bold);p.txt(v,R-7,sy+11,8.5,!!bold,"right");sy+=16;}
    y+=sumsH+13;
    for(const [title,value] of [["PRICE CORRECTION",correctionText(row)],["REMARKS",showDescription?[text(row.notes),collectionView?"Bill payment preview only. This is not a payment receipt. Other bill balances are for reference; added interest is not yet saved.":""].filter(Boolean).join(" | "):""],["TERMS & CONDITIONS",text(shop.terms)]]){
      if(!value)continue;
      let paragraphs=lines(value,WIDTH-20,8.6);
      if(paragraphs.length<=5)ensure(24+paragraphs.length*12);
      while(paragraphs.length){ensure(40);const capacity=Math.max(1,Math.floor((limit-y-27)/12));const chunk=paragraphs.splice(0,capacity);const h=24+chunk.length*12;p.fill(M,y,WIDTH,h,.97,.98,.97);p.txt(title,M+8,y+13,8.5,true);writeLines(p,chunk,M+8,y+26,8.6,false,.25);y+=h+6;}
    }
    const qrSpace=art.qr?65:0;const banking=[[shop.bankName,shop.bankBranch].map(text).filter(Boolean).join(", "),shop.accountName?"Name "+text(shop.accountName):"",shop.accountNo?"Account no. "+text(shop.accountNo):"",shop.ifsc?"IFSC "+text(shop.ifsc):"",shop.upiId?"UPI "+text(shop.upiId):""].filter(Boolean).flatMap(v=>lines(v,WIDTH*.47-20-qrSpace,8.5));
    const signatureH=Math.max(56,28+banking.length*11,art.qr?86:0,art.signature?68:0);
    ensure(signatureH);p.rect(M,y,WIDTH,signatureH);p.line(M+WIDTH*.5,y,M+WIDTH*.5,y+signatureH);
    if(banking.length||art.qr){p.txt(options.demoBank?"DEMO BANK / TEST QR":"BANK DETAILS",M+9,y+14,8.6,true);drawArt(p,art.qr,M+9,y+22,60,60,"QR");writeLines(p,banking,M+9+qrSpace,y+29,8.5,false,.25);}else{p.txt(historical?"BANK DETAILS NOT RECORDED":"CUSTOMER ACKNOWLEDGEMENT",M+9,y+14,8.6,true);p.txt("Signature: __________________",M+9,y+signatureH-11,8.5);}
    p.txt("For "+shopName,R-9,y+15,Math.min(9,(WIDTH*.5-18)/Math.max(1,measure("For "+shopName,1,true))),true,"right");
    drawArt(p,art.signature,M+WIDTH*.5+10,y+18,WIDTH*.5-20,Math.max(0,signatureH-34),"Signature");p.txt(signatureText,R-9,y+signatureH-11,Math.min(8.5,(WIDTH*.5-18)/Math.max(1,measure(signatureText,1,true))),true,"right");y+=signatureH;
    if(banking.length||art.qr){ensure(20);p.txt("Customer signature: __________________",M,y+15,8.5);}pages.push(p);
  }
  pages.forEach((p,i)=>{if(options.demoBank){p.fill(M,H-61,WIDTH,12,.98,.93,.84);p.txt(DEMO_PAYMENT_LABEL,M+WIDTH/2,H-52,8,true,"center");}p.line(M,H-47,R,H-47);p.txt(shopName,M,H-33,8,false,"left",.35);p.txt(text(row.no)+" | "+(cancelled?"CANCELLED":"Thank you"),R,H-33,8,false,"right",.35);if(showPageNumbers)p.txt("Page "+(i+1)+" of "+pages.length,R,H-21,8,false,"right",.35);});
  return {pages,width:W,height:H};
}

export function invoicePdf(row:Row,store:Store,logo?:LogoImage,paper:InvoicePaper=invoicePaper(store),art:InvoiceArtwork={},options:InvoiceLayoutOptions={}):Blob|null {
  const cfg=(store.settings??[])[0]??{};if(row.sourceImport===true||row.historicalReturn===true){const mapped=row.sourceImport===true&&sourcePrintShop(row,store);if(!mapped||mapped!==(store.shop??[])[0]){logo=undefined;art={};}else art={qr:art.qr};options={...options,demoBank:false,showBankQr:!!mapped&&options.showBankQr!==false,showSignature:false};}if(options.demoBank)art={...art,qr:DEMO_QR};if(options.showLogo===false||(options.showLogo===undefined&&cfg.printShowLogo===false))logo=undefined;
  if(relatedKind(row)||options.showBankQr===false||row.status==="Cancelled")art={...art,qr:undefined};if(options.showSignature===false||(options.showSignature===undefined&&cfg.printShowSignature===false))art={...art,signature:undefined};
  const rendered=renderInvoice(row,store,logo,paper,art,options);
  return rendered?serializePdf(rendered.pages,rendered.width,rendered.height,logo,art):null;
}
/** Read the locally stored shop photo, preserve its aspect ratio and embed it in the PDF. */
export async function invoiceBatchPreview(rows:Row[],store:Store,paper:InvoicePaper=invoicePaper(store),options:InvoiceLayoutOptions={}):Promise<{blob:Blob;pages:string[];width:number;height:number}|null>{
  const scopedOptions=(row:Row):InvoiceLayoutOptions=>row.sourceImport===true||row.historicalReturn===true?{...options,demoBank:false,showSignature:false}:options;
  if(typeof document==="undefined"){
    const docs=rows.map(row=>{const opts=scopedOptions(row),art:InvoiceArtwork={qr:opts.demoBank&&opts.showBankQr!==false&&row.status!=="Cancelled"&&!relatedKind(row)?DEMO_QR:undefined};return {doc:renderInvoice(row,store,undefined,paper,art,opts),art};});
    if(!docs.length||docs.some(r=>!r.doc))return null;const pages=docs.flatMap(r=>r.doc!.pages),pageArtwork=docs.flatMap(r=>r.doc!.pages.map(()=>({art:r.art}))),width=docs[0].doc!.width,height=docs[0].doc!.height;return {blob:serializePdf(pages,width,height,undefined,{},pageArtwork),pages:pages.map((page,i)=>page.preview(width,undefined,pageArtwork[i].art)),width,height};
  }
  const encode=async(value:unknown):Promise<LogoImage|undefined>=>{
    const source=text(value);if(!source.startsWith("data:image/"))return;
    try{const image=new Image();image.src=source;await image.decode();const scale=Math.min(1,500/Math.max(image.naturalWidth,image.naturalHeight));
      const canvas=document.createElement("canvas");canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));const ctx=canvas.getContext("2d");if(!ctx)return;
      ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0,canvas.width,canvas.height);
      const jpeg=atob(canvas.toDataURL("image/jpeg",.98).split(",")[1]);const hex=Array.from(jpeg,b=>b.charCodeAt(0).toString(16).padStart(2,"0")).join("");
      return {width:canvas.width,height:canvas.height,hex};}catch{return undefined;}
  };
  const cfg=(store.settings??[])[0]??{};
  const imageCache=new Map<string,Promise<LogoImage|undefined>>();
  const cached=(value:unknown)=>{const key=text(value);if(!key)return Promise.resolve(undefined);let hit=imageCache.get(key);if(!hit){hit=encode(value);imageCache.set(key,hit);}return hit;};
  const rendered=await Promise.all(rows.map(async row=>{
    const opts=scopedOptions(row),shop=row.historicalReturn===true?undefined:row.sourceImport===true?sourcePrintShop(row,store):(store.shop??[])[0];
    const allowQr=row.status!=="Cancelled"&&!relatedKind(row)&&opts.showBankQr!==false&&(row.sourceImport===true?ledgerBill(row).due>0:dueOf(row)>0);
    const [logo,qr,signature]=await Promise.all([cached(opts.showLogo===false||(opts.showLogo===undefined&&cfg.printShowLogo===false)?undefined:shop?.logo),allowQr?(opts.demoBank?Promise.resolve(DEMO_QR):cached(shop?.bankQr)):Promise.resolve(undefined),cached(opts.showSignature===false||(opts.showSignature===undefined&&cfg.printShowSignature===false)?undefined:shop?.signature)]);
    const art={qr,signature},doc=renderInvoice(row,store,logo,paper,art,opts);return {doc,logo,art};
  }));
  if(!rendered.length||rendered.some(r=>!r.doc))return null;
  const pages=rendered.flatMap(r=>r.doc!.pages),pageArtwork=rendered.flatMap(r=>r.doc!.pages.map(()=>({logo:r.logo,art:r.art}))),width=rendered[0].doc!.width,height=rendered[0].doc!.height;
  return {blob:serializePdf(pages,width,height,undefined,{},pageArtwork),pages:pages.map((page,i)=>page.preview(width,pageArtwork[i].logo,pageArtwork[i].art)),width,height};
}
export async function invoiceBatchPdf(rows:Row[],store:Store,paper:InvoicePaper=invoicePaper(store),options:InvoiceLayoutOptions={}):Promise<Blob|null>{return (await invoiceBatchPreview(rows,store,paper,options))?.blob??null;}
export async function invoicePdfWithLogo(row:Row,store:Store,paper:InvoicePaper=invoicePaper(store),options:InvoiceLayoutOptions={}):Promise<Blob|null>{return invoiceBatchPdf([row],store,paper,options);}
export function openInvoicePdf(row:Row,store:Store,download=true,open=true):boolean{
  // Same default paper, layout and shop print preferences as the shared invoice preview.
  const paper="A5" as const,cfg=(store.settings??[])[0]??{},active=(store.shop??[])[0];
  const options:InvoiceLayoutOptions={design:PRINT_DESIGNS[invoiceDesignNumber(active?.printDesign)-1],orientation:"portrait",logoSize:"72",companyTextSize:text(cfg.printCompanyNameTextSize)||"Medium",signatureText:text(cfg.printSignatureText)||"Authorised signatory",accentColor:text(cfg.printAccentColor)||"default",showBank:true,showBankQr:true,terms:text(active?.terms)};
  const base=invoicePdf(row,store,undefined,paper,{},options);if(!base)return false;
  const filename=`${text(row.no).replace(/[^\w-]+/g,"-")||"invoice"}.pdf`;
  const shop=row.historicalReturn===true?undefined:row.sourceImport===true?sourcePrintShop(row,store):(store.shop??[])[0];const hasImages=[shop?.logo,shop?.bankQr,shop?.signature].some(v=>text(v).startsWith("data:image/"));
  const deliver=(blob:Blob,tab?:Window|null)=>{const url=URL.createObjectURL(blob);if(download){const a=document.createElement("a");a.href=url;a.download=filename;a.click();}if(open){if(tab){tab.location.href=url;}else window.open(url,"_blank","noopener");}window.setTimeout(()=>URL.revokeObjectURL(url),60000);};
  if(hasImages){const tab=open?window.open("about:blank","_blank"):null;if(tab)tab.opener=null;void invoicePdfWithLogo(row,store,paper,options).then(blob=>deliver(blob??base,tab));}
  else deliver(base);
  return true;
}

/** Receipt-specific PDF: the same vector pages drive preview, Open PDF and printing.
 * If a non-Latin value or special acknowledgement is present, use the Unicode
 * browser print instead of corrupting or silently dropping the text. */
export async function paymentReceiptPreview(doc:import("./print").PrintDoc,paper:InvoicePaper="A5",options:InvoiceLayoutOptions={}):Promise<{blob:Blob;pages:string[];width:number;height:number}|null>{
 const d=doc.paymentReceipt;if(!d||doc.farmerAcknowledgement||options.receiptLanguage&&options.receiptLanguage!=="en"||options.demoBank||options.showBankQr)return null;
 const shop=doc.receiptShop??{id:"not-recorded",shopName:"Firm not recorded"};
 const amount=(v:number|undefined)=>v===undefined?"Not recorded":v<0?rs(-v)+" credit":rs(v);
 const company=text(shop.shopName)||"Firm not recorded";
 const info=[options.showAddress!==false?text(shop.gstAddress||shop.registeredAddress)||[shop.address,shop.town,shop.district,shop.state,shop.pin].map(text).filter(Boolean).join(", "):"",options.showPhone!==false&&shop.phone?"Phone: "+text(shop.phone):"",options.showEmail!==false&&shop.email?"Email: "+text(shop.email):"",options.showGstin!==false&&shop.gstin?"GSTIN: "+text(shop.gstin):"",options.showLicences!==false?[["Fertilizer",shop.fertilizerLicence],["Insecticide",shop.insecticideLicence],["Seed",shop.seedLicence]].filter(([,v])=>v).map(([label,v])=>label+" licence: "+text(v)).join(" | "):""].filter(Boolean);
 const scope=d.sourceFirmBalance?"Recorded bills and interest: "+d.sourceFirmBalance+(d.sourceCreditAvailable?" | Separate credit "+rs(d.sourceCreditAvailable):""):d.combinedHistoricalSnapshot?"Recorded account balance includes all firms.":d.backdatedAccountSnapshot?"Balance recorded when this receipt was entered, not as of the earlier payment date.":"";
 const bank=options.showBank!==false&&(text(shop.firmId)||"main")===d.firmId?[["Bank / branch",[shop.bankName,shop.bankBranch].map(text).filter(Boolean).join(" / ")],["Account holder",text(shop.accountName)],["Account no.",text(shop.accountNo)],["IFSC",text(shop.ifsc)],["UPI ID",text(shop.upiId)]].filter(([,v])=>v):[];
 const notes=options.showDescription!==false?text(doc.note):"";
 const allocations=d.allocations.map(a=>[a.kind==="other"?"Other account dues":a.kind==="advance"?"Advance credit":a.no,a.principal===null?"-":rs(a.principal),a.interest===null?"-":rs(a.interest),rs(a.total)]);
 const adjustments=(d.seasonDiscountAllocations??[]).map(a=>[a.no,rs(a.amount),rs(a.dueAfter)]);
 const values=[company,...info,doc.title,doc.number,doc.partyName,...doc.partyLines??[],d.mode,d.reference,d.invoiceReference,d.time,d.loanNo,scope,notes,...bank.flat(),...allocations.flat(),...adjustments.flat(),d.seasonPromiseDate];
 if(!couldPrint(values))return null;
 const encode=async(value:unknown):Promise<LogoImage|undefined>=>{
  if(typeof document==="undefined"||!text(value).startsWith("data:image/"))return;
  try{const img=new Image();img.src=text(value);await img.decode();const k=Math.min(1,500/Math.max(img.naturalWidth,img.naturalHeight));
  const canvas=document.createElement("canvas");canvas.width=Math.max(1,Math.round(img.naturalWidth*k));canvas.height=Math.max(1,Math.round(img.naturalHeight*k));const ctx=canvas.getContext("2d");if(!ctx)return;ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height);const jpeg=atob(canvas.toDataURL("image/jpeg",.96).split(",")[1]);return {width:canvas.width,height:canvas.height,hex:Array.from(jpeg,b=>b.charCodeAt(0).toString(16).padStart(2,"0")).join("")};}catch{return undefined;}
 };
 const [logo,signature]=await Promise.all([encode(options.showLogo!==false?shop.logo:undefined),encode(options.showSignature!==false?shop.signature:undefined)]);
 const art={signature};let width=paper==="A5"?419.53:595.28,height=paper==="A5"?595.28:841.89;if(options.orientation==="landscape")[width,height]=[height,width];
 const margin=paper==="A5"?20:30,right=width-margin,w=width-2*margin,fs=paper==="A5"?9.8:11,lh=fs+3;
 const tone=TONES[invoiceDesignNumber(options.design)-1];const pages:Page[]=[];let p=new Page(height,tone),y=margin;
 const draw=(img:LogoImage|undefined,x:number,top:number,maxW:number,maxH:number,name:"Logo"|"Signature")=>{if(!img)return;const k=Math.min(maxW/img.width,maxH/img.height);p.image(x+(maxW-img.width*k)/2,top+(maxH-img.height*k)/2,img.width*k,img.height*k,name);};
 const next=()=>{pages.push(p);p=new Page(height,tone);y=margin;p.txt("PAYMENT RECEIPT  |  "+text(doc.number),margin,y+fs,fs,true);p.line(margin,y+lh,right,y+lh);y+=lh+10;};
 const ensure=(h:number)=>{if(y+h>height-margin-29)next();};
 const section=(label:string)=>{ensure(lh+10);p.fill(margin,y,w,lh+5,...tone.fill);p.txt(label,margin+7,y+fs+3,fs,true);y+=lh+7;};
 const line=(label:string,value:unknown,bold=false)=>{const left=w*.50;const content=wrap(value,w-left-12,fs,bold);const labelLines=wrap(label,left-12,fs,bold);const h=Math.max(content.length,labelLines.length)*lh+4;ensure(h);labelLines.forEach((v,i)=>p.txt(v,margin+6,y+fs+i*lh,fs,bold));content.forEach((v,i)=>p.txt(v,right-6,y+fs+i*lh,fs,bold,"right"));y+=h;p.line(margin,y,right,y);y+=3;};
 const paragraph=(value:unknown)=>{for(const v of wrap(value,w-14,fs)){ensure(lh);p.txt(v,margin+7,y+fs,fs);y+=lh;}y+=3;};
 const title=d.reversed?"PAYMENT RECEIPT - REVERSED":d.historicalTest?"PAYMENT RECEIPT - TEST ONLY":d.loanNo?"CASH LOAN REPAYMENT RECEIPT":"PAYMENT RECEIPT";
 // Strong, monochrome receipt hierarchy. No empty side boxes, no ink-heavy
 // banner. The three amounts are the first thing the farmer can read.
 p.rect(margin,y,w,26);p.txt(title,margin+w/2,y+17,fs+4,true,"center");y+=32;
 const brandW=logo?46:0,metaW=w*.33,brandTextW=w-metaW-brandW-15,headerTop=y;
 draw(logo,margin+3,y+3,42,48,"Logo");const nameLines=wrap(company,brandTextW,fs+2.2,true);let top=y+2;
 nameLines.forEach(v=>{p.txt(v,margin+6+brandW,top+fs+2,fs+2,true);top+=fs+5;});
 for(const v of info)for(const ln of wrap(v,brandTextW,fs-1)){p.txt(ln,margin+6+brandW,top+fs-1,fs-1);top+=fs+2;}
 let metaY=y+3;for(const [k,v] of [["Receipt No.",text(doc.number)||"Not recorded"],["Date",isoDate(doc.date)||"Not recorded"],["Time",(d.recordedDate&&d.recordedDate!==doc.date?isoDate(d.recordedDate)+" ":"")+d.time]]){p.txt(k,right-metaW+7,metaY+fs-1,fs-1);metaY+=fs+1;for(const ln of wrap(v==="—"||v==="-"?"Not recorded":v,metaW-13,fs,true)){p.txt(ln,right-metaW+7,metaY+fs-1,fs,true);metaY+=lh;}metaY+=2;}
 y=Math.max(top,metaY,y+brandW)+5;p.rect(margin,headerTop,w,y-headerTop);p.line(right-metaW,headerTop,right-metaW,y);y+=6;
 const customerTop=y,partyW=w*.54,partyName=wrap(doc.partyName||"Name not recorded",partyW-14,fs+1,true);
 p.txt("RECEIVED FROM",margin+7,y+fs,fs-1,true);y+=lh+2;
 partyName.forEach(v=>{p.txt(v,margin+7,y+fs,fs+1,true);y+=lh;});
 for(const v of doc.partyLines??[])for(const ln of wrap(v,partyW-14,fs-1)){p.txt(ln,margin+7,y+fs,fs-1);y+=lh;}
 let paymentY=customerTop+4;p.txt("PAYMENT MODE",margin+partyW+7,paymentY+fs-1,fs-1,true);paymentY+=lh;
 for(const ln of wrap(d.mode||"Not recorded",w-partyW-13,fs,true)){p.txt(ln,margin+partyW+7,paymentY+fs,fs,true);paymentY+=lh;}
 if(d.reference){p.txt("Reference",margin+partyW+7,paymentY+fs,fs-1);paymentY+=lh;for(const ln of wrap(d.reference,w-partyW-13,fs)){p.txt(ln,margin+partyW+7,paymentY+fs,fs);paymentY+=lh;}}
 y=Math.max(y,paymentY)+4;p.rect(margin,customerTop,w,y-customerTop);p.line(margin+partyW,customerTop,margin+partyW,y);y+=7;
 const balanceH=43;ensure(balanceH+28);const col=w/3;
 const cells=[["Previous balance",amount(d.previous)],[d.reversed?"Original received (reversed)":"Received",rs(d.amount)],["Current balance",amount(d.remaining)]];
 cells.forEach(([label,val],i)=>{const x=margin+i*col;if(i===1)p.fill(x,y,col,balanceH,.92,.93,.94);p.rect(x,y,col,balanceH);p.txt(label,x+col/2,y+13,Math.min(fs-0.5,(col-12)/Math.max(1,measure(label,1,true))),true,"center");const preferred=i===1?fs+5:fs+3;p.txt(val,x+col/2,y+32,Math.min(preferred,(col-14)/Math.max(1,measure(ascii(val),1,true))),true,"center");});y+=balanceH+5;
 const words=inWordsExact(d.amount);p.txt("Amount in words",margin+3,y+fs,fs-1,true);y+=lh;paragraph(words);
 if(scope)paragraph(scope);
 if(d.snapshot&&(d.interestCharged||d.interestPaid||d.otherPaid||d.advance||d.remainingInterest||d.totalPayable!==undefined&&d.totalPayable!==d.previous||d.principalPaid!==undefined&&d.principalPaid!==d.amount)){
 section("PAYMENT BREAKDOWN");if(d.interestCharged!==undefined)line("Interest added",amount(d.interestCharged));if(d.totalPayable!==undefined)line("Total payable",amount(d.totalPayable),true);if(d.principalPaid!==undefined)line("Principal paid",amount(d.principalPaid));if(d.interestPaid!==undefined)line("Interest paid",amount(d.interestPaid));if(d.otherPaid)line("Other dues paid",amount(d.otherPaid));if(d.advance)line("Advance credit",amount(d.advance));if(d.remainingInterest!==undefined&&d.remaining!==undefined){line("Remaining non-interest",amount(d.remaining-d.remainingInterest));line("Remaining interest",amount(d.remainingInterest));}}
 if(allocations.length){section(d.loanNo?"Loan allocation | "+d.loanNo:"BILL-WISE ALLOCATION");const headers=()=>{p.fill(margin,y,w,lh+4,...tone.fill);p.txt("Invoice",margin+5,y+fs,fs,true);p.txt("Principal",margin+w*.64,y+fs,fs,true,"right");p.txt("Interest",margin+w*.81,y+fs,fs,true,"right");p.txt("Total",right-5,y+fs,fs,true,"right");y+=lh+5;};headers();for(const a of allocations){const names=wrap(a[0],w*.42,fs-1);const h=Math.max(lh,names.length*lh)+5;if(y+h>height-margin-29){next();headers();}names.forEach((v,i)=>p.txt(v,margin+5,y+fs+i*lh,fs-1));p.txt(a[1],margin+w*.64,y+fs,fs-1,false,"right");p.txt(a[2],margin+w*.81,y+fs,fs-1,false,"right");p.txt(a[3],right-5,y+fs,fs-1,true,"right");y+=h;p.line(margin,y,right,y);y+=3;}line("Total allocated",rs(d.allocations.reduce((n,a)=>n+a.total,0)),true);}
 else{if(d.invoiceReference)line("Invoice reference",d.invoiceReference);if(!d.snapshot)paragraph("Bill allocation not recorded.");}
 if(d.seasonSelectedDueBefore!==undefined||d.seasonDiscount||d.seasonWriteOff||d.seasonPromiseDate){section("SEASON SETTLEMENT");if(d.seasonSelectedDueBefore!==undefined)line("Selected bills payable",amount(d.seasonSelectedDueBefore));if(d.seasonSelectedRemainingAfter!==undefined)line("Selected bills remaining",amount(d.seasonSelectedRemainingAfter));if(d.seasonDiscount)line("Non-cash discount",rs(d.seasonDiscount));if(d.seasonWriteOff)line("Non-cash write-off",rs(d.seasonWriteOff));if(d.seasonPromiseDate)line("Promised payment date",d.seasonPromiseDate);for(const a of adjustments)line(a[0],"Adjusted "+a[1]+" | Due "+a[2]);}
 if(d.documents)line("Supporting documents",String(d.documents));
 if(notes){section("REMARKS");paragraph(notes);}
 if(bank.length){section("BANK DETAILS (CURRENT)");for(const [k,v] of bank)line(k,v);}
 ensure(55);y=Math.max(y+8,height-margin-85);draw(signature,margin+w*.57,y,w*.4,30,"Signature");p.line(margin+8,y+32,margin+w*.43,y+32);p.line(margin+w*.57,y+32,right-8,y+32);p.txt("Farmer's signature",margin+w*.22,y+44,fs,false,"center");p.txt("Authorised signatory",margin+w*.78,y+44,fs,false,"center");pages.push(p);
 pages.forEach((pg,i)=>{pg.line(margin,height-margin-19,right,height-margin-19);pg.txt(text(doc.number)+" | "+(d.reversed?"REVERSED":"Payment receipt"),margin,height-margin-7,fs-1);if(options.showPageNumbers!==false)pg.txt("Page "+(i+1)+" of "+pages.length,right,height-margin-7,fs-1,false,"right");});
 return{blob:serializePdf(pages,width,height,logo,art),pages:pages.map(pg=>pg.preview(width,logo,art)),width,height};
}
