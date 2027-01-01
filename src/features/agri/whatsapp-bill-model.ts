import {historicalSourcePreviousBillDue,historicalSourceBillSnapshotDue,historicalSourceOpenBillDue} from "./historical-firm-balance";
import { cropAllocationIndex } from "./paddy-settlement";
import { invoiceCashReceived, invoiceAccountAfter, ledgerBill } from "./farmer-ledger-model";
import {hasActiveRateCorrections,invoiceRateSummary,date,dueOf,lineTax,lineTaxable,linesOf,money,num,text,totalsOf, displayPartyName } from "./format";
import type {Row,Store} from "./types";

export const WA_FORMATS = [
  {name:"Photo Bill",sub:"Full colour image",best:"Easy to read in chat",icon:"photo",tone:"green"},
  {name:"Tax Invoice PDF",sub:"Printable document",best:"Official bill / GST record",icon:"pdf",tone:"blue"},
  {name:"Ledger Bill",sub:"Previous and current balance",best:"Clear payment reconciliation",icon:"ledger",tone:"teal"},
  {name:"Compact Receipt",sub:"Narrow receipt image",best:"Quick counter-sale bill",icon:"receipt",tone:"amber"},
  {name:"Message Only",sub:"Full itemised text",best:"No attachment needed",icon:"message",tone:"grey"},
] as const;
export type WaFormat=typeof WA_FORMATS[number]["name"];
export type WaImageFormat=Exclude<WaFormat,"Tax Invoice PDF"|"Message Only">;
export const readWaFormat=(value:unknown):WaFormat=>WA_FORMATS.some(f=>f.name===value)?value as WaFormat:"Photo Bill";

export function normalizeWaPhone(value:unknown):string{
  const raw=text(value).trim();
  if(!raw||!/^\+?[0-9\s().-]+$/.test(raw))return "";
  const digits=raw.replace(/\D/g,"");
  const international=digits.length===10?"91"+digits:digits;
  return /^[1-9]\d{10,14}$/.test(international)?international:"";
}
export function waRecipient(row:Row,store:Store){
  // Prefer the saved invoice's phone, then the uniquely matching party. Never
  // guess a recipient from the currently selected/filtered invoice grid.
  const parties=(store.customers??[]).filter(c=>(!row.sourceImport||c.sourceImport===true)&&(text(c.firmId)||"main")===(text(row.firmId)||"main")&&(row.customerId?c.id===row.customerId:c.name===row.customer));
  const party=parties.length===1?parties[0]:undefined;
  return {party,phone:normalizeWaPhone(row.phone)||normalizeWaPhone(party?.phone)};
}
const round=(n:number)=>Math.round((n+1e-9)*100)/100;
const parts=(values:unknown[])=>values.map(text).map(s=>s.trim()).filter(Boolean);
const dataImage=(value:unknown)=>/^data:image\/(?:png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=\s]+$/.test(text(value))?text(value):"";

export function buildWaBill(row:Row,store:Store){
  const historical=row.sourceImport===true;
  const recipient=waRecipient(row,store),party=recipient.party,phone=historical?"":recipient.phone;
  const shop=historical?{id:"source",shopName:text(row.sourceFirm)||"Source firm not recorded"}:(store.shop??[])[0]??{} as Row;
  const config=(store.settings??[])[0]??{} as Row;
  const t=totalsOf(row);
  const cropAdjusted=historical?0:(cropAllocationIndex([row],store.receipts??[]).get(row.id)?.amount??0);
  const cancelled=row.status==="Cancelled",paid=historical?ledgerBill(row).settled:invoiceCashReceived(row),returns=Math.max(0,num(row.returnedAmount)),due=dueOf(row);
  // Previous balance is an invoice-time snapshot, not today's sum of other
  // invoices. For legacy records without that snapshot, report it as unknown.
  const previous=historical?historicalSourcePreviousBillDue(row):row.previousBalance==null||text(row.previousBalance).trim()===""?null:num(row.previousBalance);
  const sourceOpenDue=historical&&party?historicalSourceOpenBillDue(store,party,text(row.sourceFirm)):null;
  const gst=!historical&&(t.tax!==0||row.gstEnabled!==false&&linesOf(row).some(l=>num(l.gst)>0));
  const discount=num(row.discount),freight=num(row.freight),interest=row.interestIncluded===true?num(row.interest):0;
  const rounding=round(t.total-(t.taxable+t.tax-discount+freight+interest));
  const details=linesOf(row).map((l,i)=>({
    index:i+1,product:text(l.product)||"Item "+(i+1),quantity:num(l.qty),unit:text(l.unit),batch:text(l.batch),expiry:l.expiry?date(l.expiry):"",
    company:text(l.company),hsn:config.printShowHsn!==false&&gst?text((l as typeof l & {hsn?:unknown}).hsn):"",taxRate:num(l.gst),rate:round(num(l.qty)>0?(lineTaxable(l)+lineTax(l))/num(l.qty):num(l.rate)),
    amount:round(lineTaxable(l)+lineTax(l)),
  }));
  const breakdown=historical?[{label:"Recorded taxable value",amount:t.taxable},{label:"Recorded GST",amount:t.tax}]:[
    {label:gst?"Taxable value":"Subtotal",amount:t.taxable},
    ...(gst?[{label:"GST",amount:t.tax}]:[]),
    ...(discount?[{label:"Discount",amount:-discount}]:[]),...(freight?[{label:"Delivery / freight",amount:freight}]:[]),
    ...(interest?[{label:"Interest",amount:interest}]:[]),...(rounding?[{label:"Round-off",amount:rounding}]:[]),
  ];
  const bank=cancelled||due<=0?[]:parts([[shop.bankName,shop.bankBranch].filter(Boolean).join(" · "),shop.accountName&&"A/c name "+text(shop.accountName),shop.accountNo&&"A/c "+text(shop.accountNo),shop.ifsc&&"IFSC "+text(shop.ifsc),shop.upiId&&"UPI "+text(shop.upiId)]);
  return {
    id:row.id,number:text(row.no)||"invoice",date:date(row.date),time:text(row.time),type:historical?"Imported bill - TEST PREVIEW":row.billKind==="g-invoice"?"G-Invoice":gst?"Tax invoice":hasActiveRateCorrections(row)?"Corrected bill of supply":"Bill of supply",
    customer:displayPartyName(row.billTo||row.customer)||"Walk-in customer",customerName:displayPartyName(row.customer)||"Walk-in customer",phone,
    address:parts([row.village||party?.village,row.taluka||party?.taluka,row.district||party?.district]).join(" · "),
    shop:text(shop.shopName||shop.name)||"Your shop",shopPhone:config.printShowPhone!==false?text(shop.phone):"",shopGstin:gst&&config.printShowGstin!==false?text(shop.gstin):"",shopAddress:config.printShowAddress===false?"":text(shop.gstAddress||shop.address)||parts([shop.town,shop.district,shop.state,shop.pin]).join(", "),
    logo:config.printShowLogo===false?"":dataImage(shop.logo),bank,bankQr:cancelled||due<=0?"":dataImage(shop.bankQr),showHsn:config.printShowHsn!==false,
    status:cancelled?"CANCELLED":due>0?(paid>0||returns>0?"PARTIAL":"DUE"):"SETTLED",
    historical,cancelled,gst,details,breakdown,total:t.total,paid,cropAdjusted,moneyReceived:Math.max(0,round(paid-cropAdjusted)),returns,due,previous,previousPlusBill:previous===null?null:round(previous+t.total),advanceApplied:historical?0:num(row.advanceApplied),settlementDiscount:historical?0:num(row.settlementDiscount),settlementWriteOff:historical?0:num(row.settlementWriteOff),totalDue:cancelled?null:historical?historicalSourceBillSnapshotDue(row):invoiceAccountAfter(row),sourceOpenDue,sourceCredit:historical?num(row.sourceCreditApplied):0,
    paymentMode:historical?"":text(row.payMode),correctionNotice:invoiceRateSummary(row),note:[historical?"TEST PREVIEW - recorded settlement may include non-cash adjustments. Not sent.":"",invoiceRateSummary(row),text(row.notes)].filter(Boolean).join(" "),terms:config.printShowTerms!==false?text(shop.terms):"",
  };
}
export type WaBill=ReturnType<typeof buildWaBill>;
export const waBillFilename=(bill:WaBill,format:WaFormat,page?:number,count?:number)=>{
  const n=bill.number.replace(/[^a-z0-9_-]/gi,"-").replace(/-+/g,"-").slice(0,100)||"invoice";
  const kind=format==="Photo Bill"?"photo-bill":format==="Tax Invoice PDF"?"invoice":format==="Ledger Bill"?"ledger-bill":format==="Compact Receipt"?"compact-receipt":"bill-message";
  return n+"-"+kind+(bill.cancelled?"-CANCELLED":"")+(page&&count&&count>1?`-page-${page}-of-${count}`:"")+(format==="Tax Invoice PDF"?".pdf":format==="Message Only"?".txt":".png");
};
export function waMessage(b:WaBill,_format:WaFormat="Message Only"){
  const detail=b.details.map(l=>`${l.index}. ${l.product} × ${l.quantity}${l.unit?" "+l.unit:""}${l.batch?" · Batch "+l.batch:""} = ${money(l.amount)}`);
  const lines=[`*${b.shop}*`,`Namaste ${b.customerName},`,`${b.type} *${b.number}* · ${b.date}`,b.cancelled?"*CANCELLED — DO NOT PAY*":"",...detail,
    b.correctionNotice||"",
    ...b.breakdown.filter(x=>x.label!=="Subtotal"&&x.label!=="Taxable value").map(({label,amount})=>`${label}: ${money(amount)}`),
    `Current bill amount: *${money(b.total)}*`,
    ...(!b.cancelled?[b.historical?`Previous bill principal (this firm): ${b.previous===null?"Not recorded":money(b.previous)}`:b.previous!==null?`Previous balance at billing: ${money(b.previous)}`:"Previous balance: Not recorded"]:[]),
    `${b.historical?"Recorded settled":"Received"}: ${money(b.moneyReceived)}${b.paymentMode&&!b.cropAdjusted?` (${b.paymentMode})`:""}`,...(b.cropAdjusted?[`Crop purchase adjustment: ${money(b.cropAdjusted)}`]:[]),
    b.sourceCredit&&!b.cancelled?`Of which firm credit: ${money(b.sourceCredit)}`:"",
    b.advanceApplied?`Advance applied: ${money(b.advanceApplied)}`:"",
    b.settlementDiscount?`Settlement discount: ${money(b.settlementDiscount)}`:"",
    b.settlementWriteOff?`Written off: ${money(b.settlementWriteOff)}`:"",
    b.returns?`Returns / credit notes: ${money(b.returns)}`:"",
    b.cancelled?"Cancelled invoice — no payment due":`*Current invoice balance: ${money(b.due)}*`,
    b.historical&&!b.cancelled&&b.sourceOpenDue!==null?`Recorded unpaid bills now (this firm): ${money(b.sourceOpenDue)}`:"",
    !b.cancelled?(b.historical?`*Bill principal incl. previous: ${b.totalDue===null?"Not available":money(b.totalDue)}* (billing snapshot, not current account)`:b.totalDue===null?"Total due: Not available (previous balance not recorded)":`*${b.totalDue<0?"Advance credit":"Total due"}: ${money(Math.abs(b.totalDue))}* (includes previous balance at billing)`):"",
    b.shopPhone?`Shop contact: ${b.shopPhone}`:"","Thank you!"];
  return lines.filter(Boolean).join("\n");
}
export function waCaption(b:WaBill,format:WaFormat){
  return [`*${b.shop}*`,...(b.historical?["TEST PREVIEW - not sent"]:[]),`Namaste ${b.customerName},`,`${format} · ${b.number} · ${b.date}`,`Current bill amount: ${money(b.total)}`,...(b.cancelled?["CANCELLED — DO NOT PAY"]:[`${b.historical?"Previous bill principal (this firm)":"Previous balance at billing"}: ${b.previous===null?"Not recorded":money(b.previous)}`,`${b.historical?"Recorded settled":"Received"}: ${money(b.moneyReceived)}`,...(b.cropAdjusted?[`Crop purchase adjustment: ${money(b.cropAdjusted)}`]:[]),...(b.sourceCredit?[`Of which firm credit: ${money(b.sourceCredit)}`]:[]),...(b.advanceApplied?[`Advance applied: ${money(b.advanceApplied)}`]:[]),...(b.settlementDiscount?[`Settlement discount: ${money(b.settlementDiscount)}`]:[]),...(b.settlementWriteOff?[`Written off: ${money(b.settlementWriteOff)}`]:[]),...(b.returns?[`Returns / credit notes: ${money(b.returns)}`]:[]),`Current bill due: ${money(b.due)}`,...(b.historical&&b.sourceOpenDue!==null?[`Recorded unpaid bills now (this firm): ${money(b.sourceOpenDue)}`]:[]),b.historical?`*Bill principal incl. previous: ${b.totalDue===null?"Not available":money(b.totalDue)}* (billing snapshot, not current account)`:`*Total due: ${b.totalDue===null?"Not available":money(Math.abs(b.totalDue))}* (includes previous balance at billing)`]),"Please find your bill attached. Thank you!"].join("\n");
}
const escape=(s:unknown)=>text(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&apos;"}[c]??c));
const WIDE=/[\u0900-\u0dff\u2e80-\u9fff\uff00-\uffef]/u;
const widthOf=(s:string)=>Array.from(s).reduce((n,c)=>n+(WIDE.test(c)?1.2:/[MW@%&]/.test(c)?.92:/[il.,:!|]/.test(c)?.35:/\s/.test(c)?.35:.64),0);
function wrap(s:unknown,width:number,size:number):string[]{
  const str=text(s).replace(/\s+/g," ").trim();if(!str)return [];
  const cap=width/size;const result:string[]=[];let line="";
  for(const word of str.split(" ")){
    if(widthOf(line+(line?" ":"")+word)<=cap){line+=(line?" ":"")+word;continue;}
    if(line){result.push(line);line="";}
    for(const char of Array.from(word)){if(line&&widthOf(line+char)>cap){result.push(line);line="";}line+=char;}
  }
  if(line)result.push(line);return result;
}
const STYLES={
  "Photo Bill":{width:720,bg:"#eef5f0",paper:"#ffffff",hero:"#154f39",accent:"#208456",soft:"#e7f6ed",ink:"#163e32",muted:"#516b60",title:"FARMER BILL",radius:20,chunk:9,body:21,head:31},
  "Ledger Bill":{width:740,bg:"#edf4f6",paper:"#ffffff",hero:"#123c50",accent:"#25768a",soft:"#e4f1f4",ink:"#163946",muted:"#526e79",title:"LEDGER BILL",radius:12,chunk:8,body:20,head:30},
  "Compact Receipt":{width:460,bg:"#f3e9d8",paper:"#fffdf6",hero:"#543b25",accent:"#a25f20",soft:"#f5e6c8",ink:"#37271d",muted:"#7b6551",title:"COUNTER RECEIPT",radius:4,chunk:10,body:17,head:25},
};
export type WaArtworkPage={svg:string;width:number;height:number;filename:string};
export function waArtwork(b:WaBill,format:WaImageFormat):WaArtworkPage[]{
  const s=STYLES[format],w=s.width,compact=format==="Compact Receipt",ledger=format==="Ledger Bill",pad=compact?20:26,inner=w-pad*2,body=s.body;
  const itemDetails=b.details.length?b.details:[{index:0,product:"No items in this invoice",quantity:0,unit:"",batch:"",expiry:"",company:"",hsn:"",taxRate:0,rate:0,amount:0}];
  // Split at stable item boundaries so long invoices remain readable on phones.
  const groups:typeof itemDetails[]=[];
  for(let i=0;i<itemDetails.length;i+=s.chunk)groups.push(itemDetails.slice(i,i+s.chunk));
  return groups.map((group,index)=>{
    const nodes:string[]=[];let y=0;
    const box=(x:number,top:number,width:number,height:number,fill:string,rx=0,stroke="none")=>nodes.push(`<rect x="${x}" y="${top}" width="${width}" height="${height}" rx="${rx}" fill="${fill}" stroke="${stroke}"/>`);
    const line=(x:number,top:number,x2:number,color="#ccdcd2",dash=false)=>nodes.push(`<line x1="${x}" y1="${top}" x2="${x2}" y2="${top}" stroke="${color}"${dash?' stroke-dasharray="6 5"':""}/>`);
    const txt=(value:unknown,x:number,top:number,size:number,weight=400,fill=s.ink,anchor="start",max?:number)=>{
      const str=text(value);if(!str)return;
      const approx=widthOf(str)*size;
      nodes.push(`<text x="${x}" y="${top}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}"${max&&approx>max?` textLength="${max}" lengthAdjust="spacingAndGlyphs"`:""}>${escape(str)}</text>`);
    };
    const list=(values:string[],x:number,top:number,size:number,fill=s.muted,weight=400)=>{for(const v of values){txt(v,x,top,size,weight,fill);top+=Math.ceil(size*1.38);}return top;};
    const img=(src:string,x:number,top:number,side:number)=>{if(src)nodes.push(`<image x="${x}" y="${top}" width="${side}" height="${side}" href="${escape(src)}" preserveAspectRatio="xMidYMid meet"/>`);};
    // Composition differs across the three outputs: lush photo card, slate
    // statement, or a narrow warm thermal-style receipt.
    let hx=compact?pad+8:pad+14,logoSide=compact?46:58,logoSpace=b.logo?logoSide+14:0;
    const shopLines=wrap(b.shop,inner-logoSpace-32,s.head);
    const address=wrap(parts([b.shopAddress,b.shopGstin&&"GSTIN "+b.shopGstin]).join(" · "),inner-logoSpace-32,compact?14:16);
    const heroH=Math.max(compact?113:140,55+shopLines.length*(s.head+7)+address.length*(compact?20:23)+30);
    box(0,0,w,heroH,s.hero);
    if(b.logo){box(hx,18,logoSide,logoSide,"#ffffff",8);img(b.logo,hx+3,21,logoSide-6);}
    let hy=34;txt(s.title,hx+logoSpace,hy,compact?12:15,700,"#d8e8de");hy+=s.head+9;
    for(const a of shopLines){txt(a,hx+logoSpace,hy,s.head,700,"#ffffff");hy+=s.head+7;}
    hy=list(address,hx+logoSpace,hy-1,compact?14:16,"#dcece4");
    if(b.shopPhone)txt("Tel "+b.shopPhone,hx+logoSpace,hy-1,compact?13:15,500,"#ffffff");
    y=heroH+pad;
    const refText=b.type+" · "+b.number,refLines=wrap(refText,inner-22,compact?18:22);
    const hRef=(compact?18:22)*1.4*refLines.length+48;
    box(pad,y,inner,hRef,"#ffffff",s.radius);
    const refY=list(refLines,pad+12,y+26,compact?18:22,s.ink,700);
    txt(b.date+(b.time?" · "+b.time:""),pad+12,refY+4,compact?14:16,400,s.muted,"start",inner-25);
    y+=hRef+12;
    const cust=wrap(b.customer,inner-24,compact?21:26);
    const addr=wrap(b.address,inner-24,compact?14:16);
    const customerH=64+cust.length*(compact?27:34)+addr.length*(compact?20:23);
    box(pad,y,inner,customerH,s.soft,s.radius);
    txt("BILL TO",pad+12,y+23,compact?12:14,700,s.accent);
    let cy=list(cust,pad+12,y+51,compact?21:26,s.ink,700);
    cy=list(addr,pad+12,cy,compact?14:16);
    txt(b.status,pad+12,y+customerH-13,compact?13:15,700,b.cancelled?"#9e2828":b.due>0?"#9e4b1f":s.accent);
    y+=customerH+15;
    if(b.cancelled){box(pad,y,inner,38,"#fbe7e7",s.radius);txt("CANCELLED — DO NOT PAY",w/2,y+25,compact?16:20,700,"#a12626","middle");y+=50;}
    if(ledger&&!b.cancelled){
      const values=[[b.historical?"Prior bill principal":"Previous",b.previous===null?"Not recorded":money(b.previous)],["Current bill",money(b.total)],[b.totalDue!==null&&b.totalDue<0?"Advance credit":b.historical?"Bill principal":"Total due",b.totalDue===null?"Not available":money(Math.abs(b.totalDue))]];
      let bx=pad;
      for(const [label,v] of values){const bw=(inner-16)/3;box(bx,y,bw,74,"#ffffff",10,"#b9d5dd");txt(label.toUpperCase(),bx+10,y+25,13,700,s.muted);txt(v,bx+10,y+51,19,700,s.ink,"start",bw-20);bx+=bw+8;}
      txt("Balance at time of billing (not today’s running ledger)",pad,y+94,14,400,s.muted);y+=109;
    }
    box(pad,y,inner,38,s.hero,s.radius);
    txt("PRODUCT / QTY",pad+12,y+25,compact?13:15,700,"#ffffff");
    txt("AMOUNT",w-pad-12,y+25,compact?13:15,700,"#ffffff","end");
    y+=43;
    for(const item of group){
      const amountWidth=compact?125:165,nameWidth=inner-amountWidth-30;
      const nameLines=wrap(item.product,nameWidth,body);
      const qtyLabel=item.index?`${item.quantity}${item.unit?" "+item.unit:""} × ${money(item.rate)}`:"";
      const meta=wrap(parts([item.company,item.hsn&&"HSN "+item.hsn,item.batch&&"Batch "+item.batch,item.expiry&&"Exp "+item.expiry,b.gst&&item.taxRate>0?"GST "+item.taxRate+"%":""]).join(" · "),inner-24,compact?13:15);
      const qlines=wrap(qtyLabel,inner-24,compact?14:17);
      const rh=Math.max(52,22+nameLines.length*Math.ceil(body*1.3)+qlines.length*23+meta.length*20);
      box(pad,y,inner,rh,compact?s.paper:"#ffffff",s.radius);
      let ny=y+25;for(const name of nameLines){txt(name,pad+12,ny,body,700,s.ink,"start",nameWidth);ny+=Math.ceil(body*1.3);}
      if(item.index)txt(money(item.amount),w-pad-12,y+25,body,700,s.ink,"end",amountWidth-8);
      ny=list(qlines,pad+12,ny,compact?14:17,s.muted,500);
      list(meta,pad+12,ny,compact?13:15,s.muted);
      if(compact)line(pad+6,y+rh-1,w-pad-6,"#d9c5a2",true);
      y+=rh+6;
    }
    y+=11;
    // Totals repeated on every page for safe standalone photos.
    const moneyRow=(label:string,value:string,highlight=false)=>{
      const size=compact?15:19;box(pad,y,inner,39,highlight?s.soft:s.paper,highlight?s.radius:0);
      txt(label,pad+12,y+25,size,highlight?700:500,s.ink,"start",inner*.57);txt(value,w-pad-12,y+25,size,700,s.ink,"end",inner*.39);y+=40;
    };
    for(const row of b.breakdown)moneyRow(row.label,money(row.amount));
    moneyRow("Current bill amount",money(b.total),true);
    if(b.historical&&!b.cancelled&&b.sourceOpenDue!==null)moneyRow("Unpaid bills now (this firm)",money(b.sourceOpenDue));
    if(!b.cancelled)moneyRow(b.historical?"Previous bill principal":"Previous balance at billing",b.previous===null?"Not recorded":money(b.previous));
    moneyRow(b.historical?"Recorded settled":"Received",money(b.moneyReceived));if(b.cropAdjusted)moneyRow("Crop purchase adjustment",money(b.cropAdjusted));
    if(b.sourceCredit&&!b.cancelled)moneyRow("Of which firm credit",money(b.sourceCredit));
    if(b.advanceApplied)moneyRow("Advance applied",money(b.advanceApplied));
    if(b.settlementDiscount)moneyRow("Settlement discount",money(b.settlementDiscount));
    if(b.settlementWriteOff)moneyRow("Written off",money(b.settlementWriteOff));
    if(b.returns)moneyRow("Returns / credits",money(b.returns));
    if(b.paymentMode){const ml=wrap("Payment: "+b.paymentMode,inner-24,compact?13:16);box(pad,y,inner,15+ml.length*22,s.paper,s.radius);list(ml,pad+12,y+21,compact?13:16);y+=17+ml.length*22;}
    if(!b.cancelled)moneyRow("Current bill due",money(b.due));
    box(pad,y+4,inner,compact?82:96,b.cancelled?"#a52d2d":(b.totalDue??b.due)>0?s.hero:s.accent,s.radius);
    txt(b.cancelled?"CANCELLED":b.historical?"BILL PRINCIPAL SNAPSHOT":"TOTAL DUE",pad+14,y+26,compact?12:15,700,"#fff");
    txt(b.cancelled?"DO NOT PAY":b.totalDue===null?"Not available":money(Math.abs(b.totalDue)),pad+14,y+(compact?51:61),compact?23:30,700,"#fff","start",inner-28);
    if(!b.cancelled)txt(b.historical?"This firm only · excludes account adjustments":b.totalDue===null?"Previous balance was not recorded":"Includes previous balance at billing",pad+14,y+(compact?72:85),compact?11:13,500,"#fff","start",inner-28);
    y+=compact?101:116;
    if((b.bank.length||b.bankQr)&&index===groups.length-1){
      const qr=compact?84:104,shift=b.bankQr?qr+13:0;
      const bankLines=b.bank.flatMap(v=>wrap(v,inner-shift-26,compact?12:15));const bh=Math.max(b.bankQr?qr+44:0,46+bankLines.length*21);
      box(pad,y,inner,bh,s.paper,s.radius,"#cdded4");txt("BANK DETAILS",pad+12,y+21,compact?12:14,700,s.accent);
      if(b.bankQr)img(b.bankQr,pad+12,y+31,qr);list(bankLines,pad+12+shift,y+40,compact?12:15,s.muted);y+=bh+12;
    }
    if((b.note||b.terms)&&index===groups.length-1){const notes=parts([b.note&&"Note: "+b.note,b.terms&&"Terms: "+b.terms]).flatMap(t=>wrap(t,inner-24,compact?13:15));const nh=20+notes.length*(compact?19:21);box(pad,y,inner,nh,s.paper,s.radius);list(notes,pad+12,y+20,compact?13:15);y+=nh+10;}
    line(pad,y+5,w-pad,"#b9cfc4",compact);txt("Thank you!",pad,y+31,compact?14:17,700,s.muted);
    txt(`Page ${index+1} of ${groups.length}`,w-pad,y+31,compact?12:14,500,s.muted,"end");
    y+=51;
    const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${y}" viewBox="0 0 ${w} ${y}" font-family="Arial, Noto Sans, sans-serif"><rect width="${w}" height="${y}" fill="${s.bg}"/>${nodes.join("")}</svg>`;
    return {svg,width:w,height:y,filename:waBillFilename(b,format,index+1,groups.length)};
  });
}

export const waSvgData=(svg:string)=>"data:image/svg+xml;charset=utf-8,"+encodeURIComponent(svg);
