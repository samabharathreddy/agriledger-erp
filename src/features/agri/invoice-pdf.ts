import { date, dueOf, inWords, lineTax, lineTaxable, linesOf, money, num, text, totalsOf } from "./format";
import type { Row, Store } from "./types";

/**
 * A4 vector tax invoice, matching the bordered counter-bill print format.
 * Uses built-in PDF fonts (no network assets or extra packages). For non-Latin
 * customer/item text the caller uses the normal Unicode browser print sheet.
 */
const W=595.28, H=841.89, M=29, R=W-M, WIDTH=W-2*M;
const rs=(value:unknown)=>money(value).replace("₹","Rs.");
const isoDate=(v:unknown)=>{const s=text(v).slice(0,10);return /^\d{4}-\d{2}-\d{2}$/.test(s)?s.split("-").reverse().join("/"):date(v)};
const clockTime=(v:unknown)=>{const s=text(v);const m=s.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);if(!m)return s;const h=Number(m[1]);return `${h%12||12}:${m[2]} ${h>=12?"PM":"AM"}`;};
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
class Page{
  ops:string[]=["0 G 0 g 0.65 w"];
  rect(x:number,y:number,w:number,h:number,grey?:number){if(grey!==undefined)this.ops.push(`${grey} g ${n(x)} ${n(H-y-h)} ${n(w)} ${n(h)} re f 0 g`);this.ops.push(`${n(x)} ${n(H-y-h)} ${n(w)} ${n(h)} re S`);}
  fill(x:number,y:number,w:number,h:number,r=.92,g=.96,b=.94){this.ops.push(`${r} ${g} ${b} rg ${n(x)} ${n(H-y-h)} ${n(w)} ${n(h)} re f 0 g`);}
  image(x:number,y:number,w:number,h:number){this.ops.push(`q ${n(w)} 0 0 ${n(h)} ${n(x)} ${n(H-y-h)} cm /Logo Do Q`);}
  line(x:number,y:number,x2:number,y2:number){this.ops.push(`${n(x)} ${n(H-y)} m ${n(x2)} ${n(H-y2)} l S`);}
  txt(v:unknown,x:number,y:number,size=9,bold=false,align:"left"|"right"|"center"="left",grey=0){const value=ascii(v);const width=measure(value,size,bold)*1.04;const left=align==="right"?x-width:align==="center"?x-width/2:x;this.ops.push(`${grey} g BT /F${bold?2:1} ${size} Tf 1 0 0 1 ${n(left)} ${n(H-y)} Tm (${safe(value)}) Tj ET 0 g`);}
  block(v:unknown,x:number,y:number,w:number,size=9,bold=false,maxLines=8,grey=0){const arr=wrap(v,w,size,bold);arr.slice(0,maxLines).forEach((line,i)=>this.txt(line,x,y+i*(size+3),size,bold,"left",grey));return Math.min(arr.length,maxLines)*(size+3);}
}
export function invoicePdf(row:Row,store:Store,logo?:LogoImage):Blob|null {
  const shop=(store.shop??[])[0]??{} as Row, buyer=(store.customers??[]).find(c=>c.name===row.customer);
  const items=linesOf(row), product=(name:string)=>(store.products??[]).find(p=>p.name===name);
  const batchFor=(l:ReturnType<typeof linesOf>[number])=>(store.batches??[]).find(b=>b.product===l.product&&b.batchNo===l.batch);
  const shopName=text(shop.shopName||shop.name)||"Shop";
  const address=text(shop.gstAddress||shop.registeredAddress)||[shop.address,shop.town,shop.district,shop.state,shop.pin].map(text).filter(Boolean).join(", ");
  const buyerAddress=[buyer?.village,buyer?.taluka||buyer?.mandal,buyer?.district,buyer?.state,buyer?.pin].map(text).filter(Boolean).join(", ");
  const licence=(key:string,word:string)=>text(shop[key])||text((store.licences??[]).find(r=>text(r.name).toLowerCase().includes(word))?.number);
  const licences=[["Fertilizer licence",licence("fertilizerLicence","fertilizer")],["Insecticide licence",licence("insecticideLicence","insecticide")],["Seed licence",licence("seedLicence","seed")]].filter(x=>x[1]);
  const name=text(row.billTo||row.customer), cancelled=row.status==="Cancelled", gst=row.gstEnabled!==false, totals=totalsOf(row), unpaid=dueOf(row);
  const prev=row.previousBalance!=null?num(row.previousBalance):Math.max(0,num(buyer?.balance)-unpaid);
  const docTitle=gst?"TAX INVOICE":"BILL OF SUPPLY";
  const allText=[shopName,shop.gstLegalName,address,shop.phone,shop.email,shop.owner,shop.gstin,shop.terms,shop.bankName,shop.bankBranch,shop.accountNo,shop.ifsc,shop.upiId,name,buyerAddress,buyer?.gstin,buyer?.phone,row.phone,row.no,row.saleType,row.placeOfSupply,row.payMode,row.notes,row.biller,...licences.map(x=>x[1]),...items.flatMap(l=>[l.product,l.company,l.batch,l.unit,product(l.product)?.brand,product(l.product)?.hsn,product(l.product)?.unit,batchFor(l)?.company])];
  if(row.billKind==="g-invoice"||!couldPrint(allText))return null;
  const colW=[20,155,68,65,48,77,WIDTH-433], labels=["#","PRODUCT / HSN / GST","BATCH / LOT","MFG / EXP","QTY / UNIT","UNIT PRICE","AMOUNT"];
  const x=[M];colW.forEach(w=>x.push(x[x.length-1]+w));
  const pages:Page[]=[]; const limit=H-63, lineH=11;
  const copy=text(row.copies||row.copy);
  const copyLabels=copy==="Original + Duplicate"?["ORIGINAL FOR RECIPIENT","DUPLICATE FOR TRANSPORTER"]:copy==="Triplicate"?["ORIGINAL FOR RECIPIENT","DUPLICATE FOR TRANSPORTER","TRIPLICATE FOR SUPPLIER"]:copy==="Duplicate"?["DUPLICATE FOR TRANSPORTER"]:["ORIGINAL FOR RECIPIENT"];
  const lines=(value:unknown,width:number,size=9,bold=false)=>wrap(value,width,size,bold);
  function writeLines(p:Page,values:string[],xx:number,yy:number,size=9,bold=false,grey=0){values.forEach((l,i)=>p.txt(l,xx,yy+i*(size+3),size,bold,"left",grey));return yy+values.length*(size+3);}
  function header(p:Page,label:string,continued=false){
    let y=M;
    p.fill(M,y,WIDTH,5,.13,.36,.31);y+=14;
    if(continued){
      p.txt(shopName,M,y+12,12,true);p.txt(docTitle,R,y+12,11,true,"right");p.txt(text(row.no)+" - "+label,M,y+27,8.4,false,"left",.32);p.txt(cancelled?"CANCELLED":"CONTINUED",R,y+27,8.4,true,"right",.32);p.line(M,y+34,R,y+34);return y+43;
    }
    const lw=WIDTH*.64, sx=M+lw+12, rightW=R-sx;
    const mark=56, nameX=logo?M+mark+10:M, nameW=M+lw-nameX;
    if(logo){const scale=Math.min(mark/logo.width,mark/logo.height);p.image(M+(mark-logo.width*scale)/2,y+3+(mark-logo.height*scale)/2,logo.width*scale,logo.height*scale);}
    let sy=y+15;sy=writeLines(p,lines(shopName,nameW,16,true),nameX,sy,16,true);
    if(shop.gstLegalName&&shop.gstLegalName!==shop.shopName)sy=writeLines(p,lines("Registered name: "+text(shop.gstLegalName),nameW,8.4,true),nameX,sy,8.4,true);
    sy=writeLines(p,lines(address,nameW,8.8),nameX,sy+1,8.8,false,.25);
    if(shop.gstin)sy=writeLines(p,lines("GSTIN: "+text(shop.gstin),nameW,9,true),nameX,sy+2,9,true);
    for(const value of [[shop.phone?"Phone "+text(shop.phone):"",shop.email?text(shop.email):""].filter(Boolean).join("  |  "),...licences.map(([l,v])=>l+": "+v)].filter(Boolean))sy=writeLines(p,lines(value,nameW,8.2),nameX,sy,8.2,false,.25);
    p.fill(sx,y,rightW,28);p.txt(docTitle,R-10,y+18,12,true,"right");
    let ry=y+43;
    ry=writeLines(p,lines(text(row.no),rightW-12,11,true),sx+6,ry,11,true);
    ry=writeLines(p,lines(label,rightW-12,7.8),sx+6,ry,7.8,false,.3);
    for(const [k,v] of [["DATE",isoDate(row.date)],["TIME",clockTime(row.time)],["SALE TYPE",text(row.saleType)],["SUPPLY STATE",text(row.placeOfSupply||row.place||buyer?.state)],["STATUS",cancelled?"CANCELLED":text(row.status)]])if(v){p.txt(k,sx+6,ry,7.4,true,"left",.35);const info=lines(v,rightW-83,8.8,true);info.forEach((line,i)=>p.txt(line,R-6,ry+i*11,8.8,true,"right"));ry+=Math.max(14,info.length*11+3);}
    y=Math.max(sy,ry,y+mark)+8;p.line(M,y,R,y);y+=10;
    const details=[buyerAddress,buyer?.gstin?"GSTIN: "+text(buyer.gstin):"",row.phone||buyer?.phone?"Phone: "+text(row.phone||buyer?.phone):""].filter(Boolean);
    const partyName=lines(name||"Walk-in customer",WIDTH-24,12,true);
    const partyLines=details.flatMap(d=>lines(d,WIDTH-24,8.8));
    const ph=29+partyName.length*14+partyLines.length*11;
    p.fill(M,y,WIDTH,ph,.96,.98,.97);p.rect(M,y,WIDTH,ph);
    p.txt("BILL TO",M+12,y+15,8.3,true,"left",.35);
    let by=writeLines(p,partyName,M+12,y+29,12,true);
    writeLines(p,partyLines,M+12,by+1,8.8,false,.25);
    return y+ph+12;
  }
  function tableHead(p:Page,y:number){p.fill(M,y,WIDTH,24);p.rect(M,y,WIDTH,24);for(let i=1;i<x.length-1;i++)p.line(x[i],y,x[i],y+24);labels.forEach((title,i)=>p.txt(title,x[i]+4,y+15,i===1?8:7.2,true));return y+24;}
  function rowData(l:ReturnType<typeof linesOf>[number]){
    const prod=product(l.product),b=batchFor(l), hsn=text((l as unknown as Row).hsn||prod?.hsn);
    const title=lines(l.product,colW[1]-10,9,true), details=lines([l.company||prod?.brand||b?.company,hsn?"HSN "+hsn:"",gst?"GST "+num(l.gst)+"%":""].map(text).filter(Boolean).join(" | "),colW[1]-10,7.8);
    const batch=lines([l.batch,l.lot?"Lot "+l.lot:""].filter(Boolean).join(" / ")||"-",colW[2]-8,8.2);
    const dates=[l.mfg||b?.mfgDate?"M "+monthYear(l.mfg||b?.mfgDate):"",l.expiry||b?.expiryDate?"E "+monthYear(l.expiry||b?.expiryDate):""].filter(Boolean);
    const qty=lines(String(num(l.qty))+" "+text(l.unit||prod?.unit),colW[4]-9,8.4);
    const h=Math.max(34,title.length*12+details.length*10.8+13,batch.length*11.2+12,dates.length*11.2+12,qty.length*11.4+12);
    return {title,details,batch,dates,qty,h};
  }
  function renderRow(p:Page,y:number,l:ReturnType<typeof linesOf>[number],i:number,d:ReturnType<typeof rowData>){
    if(i%2)p.fill(M,y,WIDTH,d.h,.975,.985,.98);p.rect(M,y,WIDTH,d.h);for(let c=1;c<x.length-1;c++)p.line(x[c],y,x[c],y+d.h);
    p.txt(i+1,M+5,y+15,8.5);let iy=writeLines(p,d.title,x[1]+5,y+15,9,true);writeLines(p,d.details,x[1]+5,iy,7.8,false,.35);
    writeLines(p,d.batch,x[2]+4,y+15,8.2);writeLines(p,d.dates,x[3]+4,y+15,8.2);writeLines(p,d.qty,x[4]+4,y+15,8.4);
    const value=lineTaxable(l)+lineTax(l);p.txt(rs(num(l.qty)?value/num(l.qty):0),x[6]-4,y+15,8.5,false,"right");p.txt(rs(value),R-4,y+15,8.8,true,"right");return y+d.h;
  }
  for(const label of copyLabels){
    let p=new Page(),y=header(p,label),index=0;
    const nextPage=()=>{pages.push(p);p=new Page();y=header(p,label,true);};
    const ensure=(h:number)=>{if(y+h>limit)nextPage();};
    y=tableHead(p,y);
    for(const l of items){const d=rowData(l);if(y+d.h>limit){nextPage();y=tableHead(p,y);}y=renderRow(p,y,l,index++,d);}
    y+=13;
    const igst=!!row.placeOfSupply&&!!shop.state&&row.placeOfSupply!==shop.state;
    const slabs=[...new Set(items.map(l=>num(l.gst)))].sort((a,b)=>a-b).map(rate=>({rate,taxable:items.filter(l=>num(l.gst)===rate).reduce((s,l)=>s+lineTaxable(l),0),tax:items.filter(l=>num(l.gst)===rate).reduce((s,l)=>s+lineTax(l),0)}));
    const ro=Math.round((totals.total-totals.taxable-totals.tax+num(row.discount)-num(row.freight)-(row.interestIncluded===true?num(row.interest):0))*100)/100;
    const totalsRows:[string,string,boolean?][]=[["Taxable value",rs(totals.taxable)],...(gst?[["GST",rs(totals.tax)] as [string,string]]:[]),...(num(row.discount)?[["Discount",rs(-num(row.discount))] as [string,string]]:[]),...(num(row.freight)?[["Transport / delivery",rs(row.freight)] as [string,string]]:[]),...(row.interestIncluded===true&&num(row.interest)?[["Interest",rs(row.interest)] as [string,string]]:[]),...(ro?[["Round off",rs(ro)] as [string,string]]:[]),["Invoice total",rs(totals.total),true],...(num(row.returnedAmount)?[["Credit note / returns",rs(row.returnedAmount)] as [string,string]]:[]),["Paid / received",rs(row.paid)],["Balance due",cancelled?"CANCELLED - NOT DUE":rs(unpaid),true],["Previous amount",rs(prev)],["Total including previous",rs(prev+totals.total)],["Total outstanding",cancelled?"NOT DUE":rs(prev+unpaid),true]];
    const mid=M+WIDTH*.49, lw=mid-M-12, rw=R-mid;
    const modeLines=lines(row.payMode||"-",lw-15,8.6), words=lines(inWords(totals.total),lw-15,8.6);
    const leftH=(gst?30+slabs.length*17:0)+55+modeLines.length*12+words.length*12;
    const sumsH=Math.max(totalsRows.length*16,leftH)+10;
    ensure(sumsH);
    p.rect(M,y,WIDTH,sumsH);p.line(mid,y,mid,y+sumsH);
    let a=y+15;
    if(gst){
      p.txt("GST BREAKDOWN",M+8,a,9,true);a+=17;
      p.txt("Rate",M+8,a,7.8,true);p.txt("Taxable",M+lw*.56,a,7.8,true,"right");p.txt(igst?"IGST":"CGST",M+lw*.78,a,7.8,true,"right");if(!igst)p.txt("SGST",mid-9,a,7.8,true,"right");a+=14;
      for(const v of slabs){p.txt(v.rate+"%",M+8,a,8);p.txt(rs(v.taxable),M+lw*.56,a,8,false,"right");p.txt(rs(igst?v.tax:v.tax/2),M+lw*.78,a,8,false,"right");if(!igst)p.txt(rs(v.tax/2),mid-9,a,8,false,"right");a+=17;}a+=8;
    }
    p.txt("PAYMENT AT BILLING",M+8,a,8.5,true,"left",.35);a=writeLines(p,modeLines,M+8,a+13,8.6);
    p.txt("AMOUNT IN WORDS",M+8,a+3,8.5,true,"left",.35);writeLines(p,words,M+8,a+16,8.6);
    let sy=y;
    for(const [k,v,bold] of totalsRows){if(bold)p.fill(mid,sy,rw,16);p.line(mid,sy+16,R,sy+16);p.txt(k,mid+7,sy+11,8.4,!!bold);p.txt(v,R-7,sy+11,8.5,!!bold,"right");sy+=16;}
    y+=sumsH+13;
    for(const [title,value] of [["REMARKS",text(row.notes)],["TERMS & CONDITIONS",text(shop.terms)]]){
      if(!value)continue;
      let paragraphs=lines(value,WIDTH-20,8.6);
      if(paragraphs.length<=5)ensure(24+paragraphs.length*12);
      while(paragraphs.length){ensure(40);const capacity=Math.max(1,Math.floor((limit-y-27)/12));const chunk=paragraphs.splice(0,capacity);const h=24+chunk.length*12;p.fill(M,y,WIDTH,h,.97,.98,.97);p.txt(title,M+8,y+13,8.5,true);writeLines(p,chunk,M+8,y+26,8.6,false,.25);y+=h+6;}
    }
    const banking=[[shop.bankName,shop.bankBranch].map(text).filter(Boolean).join(", "),shop.accountNo?"Account no. "+text(shop.accountNo):"",shop.ifsc?"IFSC "+text(shop.ifsc):"",shop.upiId?"UPI "+text(shop.upiId):""].filter(Boolean).flatMap(v=>lines(v,WIDTH*.47-20,8.5));
    const signatureH=Math.max(56,28+banking.length*11);
    ensure(signatureH);p.rect(M,y,WIDTH,signatureH);p.line(M+WIDTH*.5,y,M+WIDTH*.5,y+signatureH);
    if(banking.length){p.txt("BANK DETAILS",M+9,y+14,8.6,true);writeLines(p,banking,M+9,y+29,8.5,false,.25);}else{p.txt("CUSTOMER ACKNOWLEDGEMENT",M+9,y+14,8.6,true);p.txt("Signature: __________________",M+9,y+signatureH-11,8.5);}
    p.txt("For "+shopName,R-9,y+15,Math.min(9,(WIDTH*.5-18)/Math.max(1,measure("For "+shopName,1,true))),true,"right");
    p.txt("Authorised signatory",R-9,y+signatureH-11,8.5,true,"right");y+=signatureH;
    if(banking.length){ensure(20);p.txt("Customer signature: __________________",M,y+15,8.5);}pages.push(p);
  }
  pages.forEach((p,i)=>{p.line(M,H-47,R,H-47);p.txt(shopName,M,H-33,8,false,"left",.35);p.txt(text(row.no)+" | "+(cancelled?"CANCELLED":"Thank you"),R,H-33,8,false,"right",.35);p.txt("Page "+(i+1)+" of "+pages.length,R,H-21,8,false,"right",.35);});
  const obj:string[]=["","<< /Type /Catalog /Pages 2 0 R >>","", "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>","<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>"];
  const logoId=logo?obj.length:0;if(logo){const data=logo.hex+">";obj.push(`<< /Type /XObject /Subtype /Image /Width ${logo.width} /Height ${logo.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter [/ASCIIHexDecode /DCTDecode] /Length ${data.length} >>\nstream\n${data}\nendstream`);}
  const kids:number[]=[];pages.forEach(page=>{const id=obj.length,k=id+1;const content=page.ops.join("\n")+"\n";kids.push(id);obj.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> ${logoId?`/XObject << /Logo ${logoId} 0 R >>`:""} >> /Contents ${k} 0 R >>`,`<< /Length ${content.length} >>\nstream\n${content}endstream`);});
  obj[2]=`<< /Type /Pages /Kids [${kids.map(i=>i+" 0 R").join(" ")}] /Count ${pages.length} >>`;
  let pdf="%PDF-1.4\n% AgriLedger\n";const offsets=[0];for(let i=1;i<obj.length;i++){offsets.push(pdf.length);pdf+=`${i} 0 obj\n${obj[i]}\nendobj\n`;}
  const xref=pdf.length;pdf+=`xref\n0 ${obj.length}\n0000000000 65535 f \n`+offsets.slice(1).map(o=>String(o).padStart(10,"0")+" 00000 n \n").join("")+`trailer\n<< /Size ${obj.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new Blob([pdf],{type:"application/pdf"});
}

/** Read the locally stored shop photo, preserve its aspect ratio and embed it in the PDF. */
export async function invoicePdfWithLogo(row:Row,store:Store):Promise<Blob|null>{
  const source=text((store.shop??[])[0]?.logo);
  if(!source||!source.startsWith("data:image/")||typeof document==="undefined")return invoicePdf(row,store);
  try {
    const image=new Image();image.src=source;await image.decode();const scale=Math.min(1,500/Math.max(image.naturalWidth,image.naturalHeight));
    const canvas=document.createElement("canvas");canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));const ctx=canvas.getContext("2d");if(!ctx)return invoicePdf(row,store);
    ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0,canvas.width,canvas.height);
    const jpeg=atob(canvas.toDataURL("image/jpeg",.92).split(",")[1]);const hex=Array.from(jpeg,b=>b.charCodeAt(0).toString(16).padStart(2,"0")).join("");
    return invoicePdf(row,store,{width:canvas.width,height:canvas.height,hex});
  }catch{return invoicePdf(row,store);}
}
export function openInvoicePdf(row:Row,store:Store,download=true,open=true):boolean{
  const base=invoicePdf(row,store);if(!base)return false;
  const filename=`${text(row.no).replace(/[^\w-]+/g,"-")||"invoice"}.pdf`;
  const logo=text((store.shop??[])[0]?.logo);
  const deliver=(blob:Blob,tab?:Window|null)=>{const url=URL.createObjectURL(blob);if(download){const a=document.createElement("a");a.href=url;a.download=filename;a.click();}if(open){if(tab){tab.location.href=url;}else window.open(url,"_blank","noopener");}window.setTimeout(()=>URL.revokeObjectURL(url),60000);};
  if(logo.startsWith("data:image/")){const tab=open?window.open("about:blank","_blank"):null;if(tab)tab.opener=null;void invoicePdfWithLogo(row,store).then(blob=>deliver(blob??base,tab));}
  else deliver(base);
  return true;
}
