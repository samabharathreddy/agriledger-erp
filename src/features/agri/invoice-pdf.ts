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
class Page{
  ops:string[]=["0 G 0 g 0.65 w"];
  rect(x:number,y:number,w:number,h:number,grey?:number){if(grey!==undefined)this.ops.push(`${grey} g ${n(x)} ${n(H-y-h)} ${n(w)} ${n(h)} re f 0 g`);this.ops.push(`${n(x)} ${n(H-y-h)} ${n(w)} ${n(h)} re S`);}
  line(x:number,y:number,x2:number,y2:number){this.ops.push(`${n(x)} ${n(H-y)} m ${n(x2)} ${n(H-y2)} l S`);}
  txt(v:unknown,x:number,y:number,size=9,bold=false,align:"left"|"right"|"center"="left",grey=0){const value=ascii(v);const width=measure(value,size,bold)*1.04;const left=align==="right"?x-width:align==="center"?x-width/2:x;this.ops.push(`${grey} g BT /F${bold?2:1} ${size} Tf 1 0 0 1 ${n(left)} ${n(H-y)} Tm (${safe(value)}) Tj ET 0 g`);}
  block(v:unknown,x:number,y:number,w:number,size=9,bold=false,maxLines=8,grey=0){const arr=wrap(v,w,size,bold);arr.slice(0,maxLines).forEach((line,i)=>this.txt(line,x,y+i*(size+3),size,bold,"left",grey));return Math.min(arr.length,maxLines)*(size+3);}
}
export function invoicePdf(row:Row,store:Store):Blob|null {
  const shop=(store.shop??[])[0]??{} as Row, buyer=(store.customers??[]).find(c=>c.name===row.customer);
  const items=linesOf(row), product=(name:string)=>(store.products??[]).find(p=>p.name===name);
  const batchFor=(line:ReturnType<typeof linesOf>[number])=>(store.batches??[]).find(b=>b.product===line.product&&b.batchNo===line.batch);
  const shopName=text(shop.shopName||shop.name)||"Shop";
  const address=[shop.address,shop.town,shop.district,shop.state,shop.pin].map(text).filter(Boolean).join(", ");
  const buyerAddress=[buyer?.village,buyer?.taluka,buyer?.district,buyer?.state].map(text).filter(Boolean).join(", ");
  const licence=(key:string,word:string)=>text(shop[key])||text((store.licences??[]).find(r=>text(r.name).toLowerCase().includes(word.toLowerCase()))?.number);
  const licences=[["FERTILIZER LICENCE No.",licence("fertilizerLicence","fertilizer")],["INSECTICIDE LICENCE No.",licence("insecticideLicence","insecticide")],["SEED LICENCE No.",licence("seedLicence","seed")]];
  const buyerName=text(row.billTo||row.customer);
  const allText=[shopName,address,shop.phone,shop.email,shop.owner,shop.gstin,shop.terms,shop.bankName,shop.bankBranch,shop.accountNo,shop.ifsc,buyerName,buyerAddress,buyer?.gstin,buyer?.phone,row.phone,row.no,row.saleType,row.placeOfSupply||row.place||buyer?.state,row.payMode,row.notes,...licences.map(x=>x[1]),...items.flatMap(l=>[l.product,l.company,l.batch,l.unit,product(l.product)?.brand,product(l.product)?.hsn,product(l.product)?.unit])];
  if(row.billKind==="g-invoice"||!couldPrint(allText))return null;
  const totals=totalsOf(row), unpaid=dueOf(row), cancelled=row.status==="Cancelled";
  const prev=row.previousBalance!=null?num(row.previousBalance):Math.max(0,num(buyer?.balance)-unpaid);
  const colW=[20,118,62,45,44,54,39,27,58,WIDTH-467];
  const headers=["#","Item name","COMPANY","Mfg. Date","Exp. Date","Batch No.","Quantity","Unit","Price/Unit","Amount"];
  const starts=[M];colW.forEach((w,i)=>starts.push(starts[i]+w));
  const pages:Page[]=[];
  const copies=text(row.copies||row.copy);
  const copyLabels=copies==="Original + Duplicate"?["ORIGINAL FOR RECIPIENT","DUPLICATE FOR TRANSPORTER"]:copies==="Duplicate"?["DUPLICATE FOR TRANSPORTER"]:copies==="Triplicate"?["TRIPLICATE FOR SUPPLIER"]:["ORIGINAL FOR RECIPIENT"];
  function top(p:Page,copyLabel:string,continued:boolean){let y=M;if(continued){p.txt(`${shopName}  ${text(row.no)} (continued)`,M,y+13,10,true,"left",.35);return y+24;}
    p.rect(M,y,WIDTH,23);p.txt(cancelled?"Tax Invoice - CANCELLED":row.gstEnabled===false?"Bill of Supply":"Tax Invoice",M+WIDTH*.31,y+15,12,true,"center");p.txt(copyLabel,R-10,y+15,9,false,"right");y+=23;
    const leftW=WIDTH*.65, split=M+leftW;let topH=Math.max(138,38+wrap(address.toUpperCase(),leftW-26,8.8).length*12+(shop.phone?12:0)+(shop.email?12:0)+(shop.gstin?12:0)+licences.filter(x=>x[1]).length*11+9);
    p.rect(M,y,WIDTH,topH);p.line(split,y,split,y+topH);
    let yy=y+21;p.txt(shopName.toUpperCase(),M+13,yy,Math.min(15, (leftW-26)/Math.max(1,measure(shopName.toUpperCase(),1,true))*0.95),true);yy+=16;
    yy+=p.block(address.toUpperCase(),M+13,yy,leftW-26,8.8,false,3);
    if(shop.phone){p.txt("Phone: "+text(shop.phone),M+13,yy,9,true);yy+=12;}
    if(shop.email){p.txt("Email: "+text(shop.email),M+13,yy,9);yy+=12;}
    if(shop.gstin){p.txt("GSTIN: "+text(shop.gstin),M+13,yy,9);yy+=12;}
    licences.filter(x=>x[1]).forEach(([label,value])=>{p.txt(`${label}: ${value}`,M+13,yy,8.3,true);yy+=11;});
    const data=[["Invoice No.:",text(row.no)],["Date:",isoDate(row.date)],["Time:",clockTime(row.time)||"-"],["Sale type:",text(row.saleType)||"-"],["Place of supply:",text(row.placeOfSupply||row.place||buyer?.state)||"-"]];
    data.forEach(([label,value],i)=>{p.txt(label,split+11,y+22+i*16,9);p.txt(value,R-11,y+22+i*16,9,i<3,"right");});
    y+=topH;const partyH=81;p.rect(M,y,WIDTH,partyH);p.txt("Bill To:",M+12,y+15,9);p.txt(buyerName.toUpperCase(),M+12,y+30,12,true);
    let py=y+43;py+=p.block(buyerAddress,M+12,py,WIDTH-24,9,false,2);
    if(buyer?.gstin){p.txt("GSTIN "+text(buyer.gstin),M+12,py,9);py+=12;}if(row.phone||buyer?.phone)p.txt("Contact No.: "+text(row.phone||buyer?.phone),M+12,py,9);
    return y+partyH+8;
  }
  function tableHead(p:Page,y:number){p.rect(M,y,WIDTH,24,.94);for(let i=1;i<starts.length-1;i++)p.line(starts[i],y,starts[i],y+24);headers.forEach((title,i)=>p.txt(title,starts[i]+3,y+12,i===3||i===4?6.9:7.3,true));return y+24;}
  function itemRow(p:Page,y:number,l:ReturnType<typeof linesOf>[number],i:number){const prod=product(l.product),batch=batchFor(l);const itemLines=wrap(l.product,colW[1]-8,8.8,true);const extra=`HSN ${text((l as unknown as Row).hsn||prod?.hsn)||"-"} GST ${num(l.gst)}%`;const brandLines=wrap(l.company||prod?.brand||batch?.company,colW[2]-7,8.3);const batchLines=wrap(l.batch,colW[5]-5,7.7);const ht=Math.max(32,itemLines.length*11+15,brandLines.length*11+8,batchLines.length*11+8);p.rect(M,y,WIDTH,ht);for(let c=1;c<starts.length-1;c++)p.line(starts[c],y,starts[c],y+ht);p.txt(String(i+1),M+4,y+15,8.3);itemLines.forEach((line,j)=>p.txt(line,starts[1]+4,y+14+j*11,8.8,true));p.txt(extra,starts[1]+4,y+14+itemLines.length*11,7,false,"left",.35);brandLines.forEach((line,j)=>p.txt(line,starts[2]+4,y+14+j*11,8.3));p.txt(monthYear(l.mfg||batch?.mfgDate),starts[3]+3,y+14,8.1);p.txt(monthYear(l.expiry||batch?.expiryDate),starts[4]+3,y+14,8.1);batchLines.forEach((line,j)=>p.txt(line,starts[5]+3,y+14+j*11,7.7));p.txt(String(num(l.qty)),starts[7]-4,y+14,8.3,false,"right");p.txt(l.unit||prod?.unit||batch?.unit,starts[7]+3,y+14,8.1);p.txt(rs(num(l.qty)?(lineTaxable(l)+lineTax(l))/num(l.qty):0),starts[9]-3,y+14,8.1,false,"right");p.txt(rs(lineTaxable(l)+lineTax(l)),R-4,y+14,8.2,true,"right");return y+ht;}
  function summary(p:Page,y:number){const mid=M+WIDTH*.555;const terms=text(shop.terms);const sumFields:[string,string,boolean?][]=[["Sub Total",rs(totals.taxable+totals.tax)],...(num(row.discount)?[["Discount",rs(-num(row.discount))] as [string,string]]:[]),...(num(row.freight)?[["Transport / Delivery",rs(row.freight)] as [string,string]]:[]),...(row.interestIncluded===true&&num(row.interest)?[["Interest",rs(row.interest)] as [string,string]]:[]),["Previous amount",rs(prev)],["Current bill amount (Total)",rs(totals.total),true],["Total amount",rs(prev+totals.total),true]];
    const words=wrap(inWords(totals.total),R-mid-105,8);const wordsH=Math.max(30,words.length*10+10);const ht=sumFields.length*18+wordsH+3*18;
    p.rect(M,y,WIDTH,ht);p.line(mid,y,mid,y+ht);
    p.txt("Payment Mode:",M+12,y+16,9);p.txt(text(row.payMode)||"-",M+108,y+16,10,true);
    p.txt(`Taxable ${rs(totals.taxable)}   GST ${rs(totals.tax)}`,M+12,y+32,8,false,"left",.35);
    let ty=y+46;p.txt("Terms:",M+12,ty,9,true);ty+=12;ty+=p.block(terms,M+12,ty,mid-M-24,8,false,6,.25);
    if(row.notes){p.txt("Remarks:",M+12,ty+4,9,true);p.block(row.notes,M+12,ty+17,mid-M-24,8,false,4,.25);}
    let sy=y;sumFields.forEach(([label,value,bold])=>{p.rect(mid,sy,R-mid,18,bold?.94:undefined);p.txt(label,mid+9,sy+12,8.8,!!bold);p.txt(value,R-9,sy+12,9,true,"right");sy+=18;});
    p.rect(mid,sy,R-mid,wordsH);p.block("Invoice Amount in Words",mid+9,sy+12,90,7.6,false,2);words.forEach((w,i)=>p.txt(w,mid+100,sy+12+i*10,8));sy+=wordsH;
    for(const [label,value] of [["Received",rs(row.paid)],["Balance",cancelled?"Cancelled - not due":rs(unpaid)],["Current Balance",cancelled?"Not due":rs(prev+unpaid)]]){p.rect(mid,sy,R-mid,18,label!=="Received"?.94:undefined);p.txt(label,mid+9,sy+12,9,label!=="Received");p.txt(value,R-9,sy+12,9,true,"right");sy+=18;}
    y+=ht;const signH=92;p.rect(M,y,WIDTH,signH);p.line(mid,y,mid,y+signH);p.txt("Bank Details:",M+12,y+15,9,true);let by=y+29;for(const value of [[shop.bankName,shop.bankBranch].map(text).filter(Boolean).join(", "),shop.accountNo?"Account No.: "+text(shop.accountNo):"",shop.ifsc?"IFSC: "+text(shop.ifsc):"",shop.phone?"Phone: "+text(shop.phone):""].filter(Boolean)){p.txt(value,M+12,by,8.8);by+=12;}
    p.txt("For "+shopName.toUpperCase()+":",mid+12,y+15,10,true);p.txt("Authorized Signatory "+text(shop.owner),mid+12,y+signH-11,9,true);p.txt("Customer's signature: __________________",M,y+signH+18,9);
  }
  for(const copy of copyLabels){let index=0;do {const p=new Page();let y=tableHead(p,top(p,copy,index>0));const limit=index===0?6:12;let count=0;while(index<items.length&&count<limit){const estimated=Math.max(32,wrap(items[index].product,colW[1]-8,8.8,true).length*11+15,wrap(items[index].company||product(items[index].product)?.brand,colW[2]-7,8.3).length*11+8);if(count&&y+estimated>H-285)break;y=itemRow(p,y,items[index],index++);count++;}
      if(index===items.length){if(y>H-325){pages.push(p);const last=new Page();let topY=top(last,copy,true);summary(last,topY+8);pages.push(last);break;}summary(p,y);}
      pages.push(p);
    }while(index<items.length);}
  pages.forEach((p,i)=>{p.line(M,H-47,R,H-47);p.txt(shopName+"  Phone "+text(shop.phone),M,H-34,8,false,"left",.35);p.txt(text(row.no)+"  - Thank you for your business",R,H-34,8,false,"right",.35);p.txt(String(i+1)+" / "+pages.length,R,H-22,8,false,"right",.35);});
  const obj:string[]=["","<< /Type /Catalog /Pages 2 0 R >>","", "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>","<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>"];
  const kids:number[]=[];pages.forEach(page=>{const id=obj.length,k=id+1;const content=page.ops.join("\n")+"\n";kids.push(id);obj.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${k} 0 R >>`,`<< /Length ${content.length} >>\nstream\n${content}endstream`);});
  obj[2]=`<< /Type /Pages /Kids [${kids.map(i=>i+" 0 R").join(" ")}] /Count ${pages.length} >>`;
  let pdf="%PDF-1.4\n% AgriLedger\n";const offsets=[0];for(let i=1;i<obj.length;i++){offsets.push(pdf.length);pdf+=`${i} 0 obj\n${obj[i]}\nendobj\n`;}
  const xref=pdf.length;pdf+=`xref\n0 ${obj.length}\n0000000000 65535 f \n`+offsets.slice(1).map(o=>String(o).padStart(10,"0")+" 00000 n \n").join("")+`trailer\n<< /Size ${obj.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new Blob([pdf],{type:"application/pdf"});
}
export function openInvoicePdf(row:Row,store:Store,download=true,open=true):boolean{
  const blob=invoicePdf(row,store);if(!blob)return false;
  const url=URL.createObjectURL(blob);
  if(download){const a=document.createElement("a");a.href=url;a.download=`${text(row.no).replace(/[^\w-]+/g,"-")||"invoice"}.pdf`;a.click();}
  if(open)window.open(url,"_blank","noopener");
  window.setTimeout(()=>URL.revokeObjectURL(url),60000);
  return true;
}
