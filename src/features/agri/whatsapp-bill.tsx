import {useEffect,useMemo,useRef,useState} from "react";
import {Camera,Check,ChevronDown,Clipboard,Download,FileText,MessageCircle,ReceiptText,Share2,Wallet,AlertCircle} from "lucide-react";
import {Modal} from "./ui";
import {invoiceBatchPreview,invoicePaper} from "./invoice-pdf";
import {money,whatsappLink} from "./format";
import type {Row,Store} from "./types";
import {buildWaBill,waArtwork,waBillFilename,waCaption,waMessage,WA_FORMATS,waSvgData,type WaArtworkPage,type WaFormat,type WaImageFormat} from "./whatsapp-bill-model";
import "./whatsapp-bill.css";

const icons={photo:Camera,pdf:FileText,ledger:Wallet,receipt:ReceiptText,message:MessageCircle};
type Printed={blob:Blob;pages:string[];width:number;height:number};
type PreparedFiles={format:WaFormat;bill:ReturnType<typeof buildWaBill>;files:File[];fallback:boolean};
function saveFile(file:File){
  const url=URL.createObjectURL(file),a=document.createElement("a");a.download=file.name;a.href=url;a.click();window.setTimeout(()=>URL.revokeObjectURL(url),60000);
}
async function artworkCanvas(page:WaArtworkPage,paper?:{width:number;height:number}):Promise<HTMLCanvasElement>{
  const img=new window.Image();img.src=waSvgData(page.svg);await img.decode();
  const canvas=document.createElement("canvas");
  // Retain crisp labels and QR images; cap pixel count rather than cropping.
  const target=paper||{width:page.width,height:page.height};
  const scale=Math.min(paper?2:1.7,5500/Math.max(target.width,target.height));
  canvas.width=Math.ceil(target.width*scale);canvas.height=Math.ceil(target.height*scale);
  const ctx=canvas.getContext("2d");if(!ctx)throw new Error("Image rendering is unavailable.");
  ctx.fillStyle="#ffffff";ctx.fillRect(0,0,canvas.width,canvas.height);
  const margin=paper?22:0,fit=Math.min((target.width-margin*2)/page.width,(target.height-margin*2)/page.height);
  const w=page.width*fit*scale,h=page.height*fit*scale;
  ctx.drawImage(img,(canvas.width-w)/2,(canvas.height-h)/2,w,h);return canvas;
}
const canvasBlob=(canvas:HTMLCanvasElement,mime:string):Promise<Blob>=>new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error("Could not generate bill image.")),mime,.97));
async function artworkPng(page:WaArtworkPage){return new File([await canvasBlob(await artworkCanvas(page),"image/png")],page.filename,{type:"image/png"});}
const hexOf=(bytes:Uint8Array)=>Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("").toUpperCase();
// Unicode/unsupported vector text is rendered as a lossless-layout image PDF,
// not a differently formatted or partially legible invoice.
async function photoPdf(pages:WaArtworkPage[],width:number,height:number):Promise<Blob>{
  const objects:string[]=["<< /Type /Catalog /Pages 2 0 R >>",""];
  const refs:number[]=[];
  for(const page of pages){
    const canvas=await artworkCanvas(page,{width,height});
    const jpeg=hexOf(new Uint8Array(await (await canvasBlob(canvas,"image/jpeg")).arrayBuffer()))+">";
    const pageId=objects.length+1,contentId=pageId+1,imageId=pageId+2;
    const draw=`q ${width} 0 0 ${height} 0 0 cm /Im0 Do Q\n`;
    refs.push(pageId);
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Resources << /XObject << /Im0 ${imageId} 0 R >> >> /Contents ${contentId} 0 R >>`,
      `<< /Length ${draw.length} >>\nstream\n${draw}endstream`,`<< /Type /XObject /Subtype /Image /Width ${canvas.width} /Height ${canvas.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter [/ASCIIHexDecode /DCTDecode] /Length ${jpeg.length} >>\nstream\n${jpeg}endstream`);
  }
  objects[1]=`<< /Type /Pages /Kids [${refs.map(n=>n+" 0 R").join(" ")}] /Count ${refs.length} >>`;
  let pdf="%PDF-1.4\n";const positions=[0];
  objects.forEach((object,i)=>{positions.push(pdf.length);pdf+=`${i+1} 0 obj\n${object}\nendobj\n`;});
  const xref=pdf.length;
  pdf+=`xref\n0 ${positions.length}\n0000000000 65535 f \n${positions.slice(1).map(n=>String(n).padStart(10,"0")+" 00000 n ").join("\n")}\ntrailer\n<< /Size ${positions.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new Blob([pdf],{type:"application/pdf"});
}
interface Props {previewOnly?:boolean;row:Row;store:Store;format:WaFormat;choose:(format:WaFormat)=>void;ask:boolean;setAsk:(ask:boolean)=>void;onClose:()=>void;notify:(message:string)=>void}
export function WhatsAppBill({previewOnly=false,row,store,format,choose,ask,setAsk,onClose,notify}:Props){
  const bill=useMemo(()=>buildWaBill(row,store),[row,store]);
  const paper=invoicePaper(store);
  const [expanded,setExpanded]=useState(ask);
  const [pdfResult,setPdfResult]=useState<{row:Row;store:Store;value:Printed|null}|undefined>(undefined);
  const pdf=pdfResult?.row===row&&pdfResult?.store===store?pdfResult.value:undefined;
  const [prepared,setPrepared]=useState<PreparedFiles|null>(null);
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const active=useRef(true);
  useEffect(()=>{active.current=true;return()=>{active.current=false}},[]);
  const photoPages=useMemo(()=>waArtwork(bill,"Photo Bill"),[bill]);
  const ledgerPages=useMemo(()=>waArtwork(bill,"Ledger Bill"),[bill]);
  const compactPages=useMemo(()=>waArtwork(bill,"Compact Receipt"),[bill]);
  const pagesFor=(f:WaImageFormat)=>f==="Photo Bill"?photoPages:f==="Ledger Bill"?ledgerPages:compactPages;
  const normalPdf=pdf!=null?pdf:null;
  const fallbackWidth=paper==="A5"?419.53:595.28,fallbackHeight=paper==="A5"?595.28:841.89;
  useEffect(()=>{let done=false;invoiceBatchPreview([row],store,paper,{waBalanceSummary:true,showLedger:true,showReceived:true,showBalance:true,showBank:!previewOnly&&!bill.cancelled&&bill.due>0,showBankQr:!previewOnly&&!bill.cancelled&&bill.due>0}).then(value=>{if(!done)setPdfResult({row,store,value})}).catch(()=>{if(!done)setPdfResult({row,store,value:null})});return()=>{done=true}},[row,store,paper,bill.cancelled,bill.due]);
  useEffect(()=>{
    let cancelled=false;setPrepared(null);setError("");
    async function prepare(){
      if(format==="Message Only")return;
      let files:File[],fallback=false;
      if(format==="Tax Invoice PDF"){
        if(pdf===undefined)return;
        if(pdf){files=[new File([pdf.blob],waBillFilename(bill,format),{type:"application/pdf"})];}
        else{fallback=true;const blob=await photoPdf(photoPages,fallbackWidth,fallbackHeight);files=[new File([blob],waBillFilename(bill,format),{type:"application/pdf"})];}
      } else {
        files=await Promise.all((format==="Photo Bill"?photoPages:format==="Ledger Bill"?ledgerPages:compactPages).map(artworkPng));
      }
      if(!cancelled)setPrepared({format,bill,files,fallback});
    }
    prepare().catch(e=>{if(!cancelled)setError(e instanceof Error?e.message:"Could not prepare the bill file.");});return()=>{cancelled=true};
  },[format,pdf,bill,photoPages,ledgerPages,compactPages,fallbackWidth,fallbackHeight]);
  const selectedFiles=prepared?.format===format&&prepared.bill===bill?prepared.files:null;
  const ready=format==="Message Only"||Boolean(selectedFiles);
  const fullMessage=waMessage(bill,format);
  const caption=waCaption(bill,format);
  const destination=previewOnly?"Test preview · no recipient contacted":bill.phone? "+"+bill.phone:"No valid mobile number";
  const copy=async(message=fullMessage)=>{try{if(!navigator.clipboard?.writeText)throw new Error("Clipboard unavailable");await navigator.clipboard.writeText(message);notify("Bill message copied");return true;}catch{notify("Clipboard unavailable. Select and copy the text from the preview.");return false;}};
  const download=()=>{if(format==="Message Only"){void copy();return;}if(!selectedFiles)return;for(const file of selectedFiles)saveFile(file);notify(selectedFiles.length===1?"Bill file downloaded":`${selectedFiles.length} bill images requested. If the browser blocks multiple downloads, use the individual page buttons.`);};
  const openChat=()=>{
    if(previewOnly)return;
    if(!bill.phone||!ready||busy)return;
    if(format==="Message Only"){
      if(encodeURIComponent(fullMessage).length>7200){window.open(whatsappLink(bill.phone,""),"_blank","noopener");void copy(fullMessage).then(ok=>{if(ok)notify("Long bill message copied. Paste it into the opened chat.");});}
      else window.open(whatsappLink(bill.phone,fullMessage),"_blank","noopener");
      return;
    }
    if(!selectedFiles)return;
    // No automatic send: mobile opens a native share sheet, desktop downloads
    // the exact previewed file(s) and opens a WhatsApp draft for the named party.
    if(navigator.canShare?.({files:selectedFiles})&&navigator.share){
      setBusy(true);
      void navigator.share({files:selectedFiles,title:`${format} ${bill.number}`,text:caption}).then(()=>notify("Bill handed to share sheet. Confirm recipient in WhatsApp.")).catch(e=>{
        if((e as DOMException)?.name!=="AbortError")notify("File sharing unavailable. Use Download, then attach in WhatsApp.");
      }).finally(()=>{if(active.current)setBusy(false)});return;
    }
    for(const file of selectedFiles)saveFile(file);
    window.open(whatsappLink(bill.phone,caption),"_blank","noopener");
    notify("WhatsApp draft opened. Attach the downloaded bill file(s) before sending.");
  };
  const summary=WA_FORMATS.find(f=>f.name===format)??WA_FORMATS[0];
  const displayFormat=(value:WaFormat)=>previewOnly&&value==="Tax Invoice PDF"?"Imported bill PDF":value==="Tax Invoice PDF"&&!bill.gst?"Bill of Supply PDF":value;
  const preview=()=>{
    if(format==="Message Only")return <div className="ag-wabill-chat"><div className="ag-wabill-chat-head"><MessageCircle size={18}/><strong>{bill.customerName}</strong><span>WhatsApp draft</span></div><div className="ag-wabill-bubble">{fullMessage}</div><div className="ag-wabill-chat-note">Preview only · nothing sent</div></div>;
    if(format==="Tax Invoice PDF"){
      if(pdf===undefined)return <div className="ag-wabill-loading">Preparing {paper} document…</div>;
      if(normalPdf)return normalPdf.pages.map((svg,i)=><article className="ag-wabill-page" key={i}><div className="ag-wabill-page-label">Page {i+1} of {normalPdf.pages.length} <span>{paper} PDF</span></div><img src={waSvgData(svg)} alt={`Invoice PDF page ${i+1} of ${normalPdf.pages.length}`} /></article>);
      return <><p className="ag-wabill-info"><AlertCircle size={16}/> A photo-backed PDF keeps every script and item readable for this invoice. The document preview and PDF use the same image layout.</p>{photoPages.map((p,i)=><article className="ag-wabill-page" key={i}><div className="ag-wabill-page-label">Page {i+1} of {photoPages.length}<span>{paper} image PDF</span></div><div className="ag-wabill-fallback-sheet" style={{aspectRatio:`${fallbackWidth} / ${fallbackHeight}`,padding:`${22/fallbackWidth*100}%`}}><img src={waSvgData(p.svg)} alt={`Printable bill page ${i+1}`} /></div></article>)}</>;
    }
    const art=pagesFor(format);
    return art.map((p,i)=><article className={`ag-wabill-page${format==="Compact Receipt"?" ag-wabill-narrow":""}`} key={p.filename}><div className="ag-wabill-page-label">Page {i+1} of {art.length}{selectedFiles&&selectedFiles.length>1?<button type="button" onClick={()=>saveFile(selectedFiles[i])}><Download size={14}/> Save page</button>:<span>PNG image</span>}</div><img src={waSvgData(p.svg)} alt={`${format} page ${i+1}`}/></article>);
  };
  const tiny=(f:WaFormat)=>f==="Message Only"?<div className="ag-wabill-mini-chat"><span>{bill.customerName}</span><span>{bill.number}</span><b>{money(bill.total)}</b></div>:f==="Tax Invoice PDF"?normalPdf?<img src={waSvgData(normalPdf.pages[0])} alt="PDF layout"/>:<span className="ag-wabill-tiny-placeholder"><FileText size={28}/>{paper}</span>:<img src={waSvgData(pagesFor(f)[0].svg)} alt={f+" layout"}/>;
  return <Modal title={previewOnly?"WhatsApp bill studio · TEST PREVIEW":"WhatsApp bill studio"} onClose={onClose} footer={
    <div className="ag-wabill-footer">
      <label className="ag-wabill-ask"><input type="checkbox" checked={ask} onChange={e=>setAsk(e.target.checked)}/> Show all formats every time</label>
      <div className="ag-wabill-actions"><button type="button" className="ag-btn ag-btn-soft" onClick={onClose}>Close</button><button type="button" className="ag-btn ag-btn-outline" disabled={!ready||busy} onClick={download}>{format==="Message Only"?<Clipboard size={16}/>:<Download size={16}/>} {format==="Message Only"?"Copy message":format==="Tax Invoice PDF"?"Download PDF":selectedFiles&&selectedFiles.length>1?"Download images":"Download photo"}</button><button type="button" className="ag-btn ag-wabill-send" disabled={previewOnly||!bill.phone||!ready||busy} onClick={openChat}><MessageCircle size={17}/>{previewOnly?"Sending disabled in test":busy?"Opening…":format==="Message Only"?"Open WhatsApp":"Share / open WhatsApp"}</button></div>
    </div>}>
    <div className="ag-wabill-shell">
      <div className="ag-wabill-identity">
        <div className="ag-wabill-badge"><ReceiptText size={23}/></div>
        <div className="ag-wabill-party"><b>{bill.customer}</b><span>{bill.number} · {bill.date}</span><small className={!bill.phone?"ag-wabill-missing":""}>{destination}{bill.phone?" · recipient":""}</small></div>
        <div className="ag-wabill-summary"><span>CURRENT BILL</span><strong>{money(bill.total)}</strong></div>
        {!bill.cancelled&&<><div className="ag-wabill-summary"><span>{previewOnly?"PREVIOUS BILL PRINCIPAL":"PREVIOUS AT BILLING"}</span>  <strong>{bill.previous===null?"Not recorded":money(bill.previous)}</strong></div><div className="ag-wabill-summary"><span>{previewOnly?"RECORDED SETTLED":"RECEIVED"}</span><strong>{money(bill.moneyReceived)}</strong></div>{bill.sourceCredit>0&&<div className="ag-wabill-summary"><span>OF WHICH FIRM CREDIT</span><strong>{money(bill.sourceCredit)}</strong></div>}{bill.cropAdjusted>0&&<div className="ag-wabill-summary"><span>CROP ADJUSTMENT</span><strong>{money(bill.cropAdjusted)}</strong></div>}{bill.advanceApplied>0&&<div className="ag-wabill-summary"><span>ADVANCE APPLIED</span><strong>{money(bill.advanceApplied)}</strong></div>}{bill.settlementDiscount+bill.settlementWriteOff>0&&<div className="ag-wabill-summary"><span>OTHER ADJUSTMENTS</span><strong>{money(bill.settlementDiscount+bill.settlementWriteOff)}</strong></div>}<div className="ag-wabill-summary"><span>CURRENT BILL DUE</span><strong>{money(bill.due)}</strong></div>{previewOnly&&bill.sourceOpenDue!==null&&<div className="ag-wabill-summary"><span>RECORDED UNPAID BILLS · THIS FIRM</span><strong>{money(bill.sourceOpenDue)}</strong></div>}</>}
        <div className={`ag-wabill-summary ag-wabill-due ${bill.cancelled?"cancelled":(bill.totalDue??bill.due)>0?"due":"settled"}`}><span>{bill.cancelled?"STATUS":bill.totalDue!==null&&bill.totalDue<0?"ADVANCE CREDIT":previewOnly?"BILL PRINCIPAL SNAPSHOT":"TOTAL DUE"}</span><strong>{bill.cancelled?"Cancelled":bill.totalDue===null?"Not available":money(Math.abs(bill.totalDue))}</strong></div>
      </div>
      <div className="ag-wabill-studio">
        <aside className="ag-wabill-selector">
          <div className="ag-wabill-selector-title"><div><b>Choose a format</b><small>5 ready-to-share layouts</small></div><button type="button" onClick={()=>setExpanded(x=>!x)} aria-expanded={expanded}><ChevronDown size={16}/>{expanded?"Collapse":"Expand"}</button></div>
          {(expanded?WA_FORMATS:[summary]).map(f=>{const Icon=icons[f.icon];return <button type="button" className={`ag-wabill-option ag-wabill-${f.tone}${format===f.name?" ag-wabill-active":""}`} aria-pressed={format===f.name} key={f.name} onClick={()=>choose(f.name)}>
            <span className="ag-wabill-option-icon"><Icon size={19}/></span><span className="ag-wabill-option-copy"><b>{displayFormat(f.name)}</b><small>{f.sub}</small><em>{previewOnly?"Local review only":f.best}</em></span><span className="ag-wabill-thumbnail">{tiny(f.name)}</span><span className="ag-wabill-check">{format===f.name?<Check size={15}/>:null}</span>
          </button>})}
          {!expanded&&<button className="ag-wabill-change" type="button" onClick={()=>setExpanded(true)}>Change format <ChevronDown size={16}/></button>}
          <div className="ag-wabill-tip"><Share2 size={17}/><p><strong>Review before sharing</strong><br/>{previewOnly?"Formats can be previewed and downloaded locally. Sending is unavailable in the imported test workspace.":"Files and messages are prepared locally. The recipient is shown above. Nothing is sent automatically."}</p></div>
        </aside>
        <section className="ag-wabill-workspace">
          <header className="ag-wabill-work-head"><div><strong>{displayFormat(format)}</strong><span>{format==="Message Only"?"Exact chat message":format==="Tax Invoice PDF"?`${paper} document preview`:"Exact image preview"} · {format==="Message Only"?bill.details.length+" items":normalPdf&&format==="Tax Invoice PDF"?normalPdf.pages.length+" pages":format==="Tax Invoice PDF"?photoPages.length+" pages":pagesFor(format).length+" pages"}</span></div><span className={`ag-wabill-state${error?" error":ready?" ready":""}`}>{error?"Could not prepare":ready?<><Check size={14}/> Ready</>:"Preparing…"}</span></header>
          {error&&<p className="ag-wabill-info"><AlertCircle size={16}/>{error} Choose another format.</p>}
          <div className="ag-wabill-document-scroll" aria-label={format+" preview"}>{preview()}</div>
          {format!=="Message Only"&&<div className="ag-wabill-caption"><b>WhatsApp caption</b><span>{caption}</span><p>{previewOnly?"Preview only. No chat is opened or message sent.":"On desktop, attach the downloaded file(s) in the opened chat. On mobile, choose the correct contact in the share sheet."}</p></div>}
        </section>
      </div>
    </div>
  </Modal>;
}
