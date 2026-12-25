import { useState } from "react";
import { Building2, MapPin, BadgeCheck, Landmark, ImagePlus, Plus, ReceiptText } from "lucide-react";
import { Modal } from "./ui";

const states=["Andhra Pradesh","Arunachal Pradesh","Assam","Bihar","Chhattisgarh","Delhi","Goa","Gujarat","Haryana","Himachal Pradesh","Jammu and Kashmir","Jharkhand","Karnataka","Kerala","Ladakh","Lakshadweep","Madhya Pradesh","Maharashtra","Manipur","Meghalaya","Mizoram","Nagaland","Odisha","Puducherry","Punjab","Rajasthan","Sikkim","Tamil Nadu","Telangana","Tripura","Uttar Pradesh","Uttarakhand","West Bengal","Chandigarh","Andaman and Nicobar Islands","Dadra and Nagar Haveli and Daman and Diu"];
export function FirmSetupDialog({existingNames,onClose,onSave}:{existingNames:string[];onClose:()=>void;onSave:(profile:Record<string,string>)=>void}){
  const [values,setValues]=useState<Record<string,string>>({invoiceSize:"A5",state:""});
  const [error,setError]=useState("");
  const [uploading,setUploading]=useState(false);
  const set=(key:string,value:string)=>{setValues(v=>({...v,[key]:value}));setError("");};
  const field=(key:string,label:string,placeholder="",required=false,transform?:(v:string)=>string)=><label key={key}><span>{label}{required&&<b> *</b>}</span><input value={values[key]??""} placeholder={placeholder} required={required} onChange={e=>set(key,transform?transform(e.target.value):e.target.value)} /></label>;
  const upper=(v:string)=>v.toUpperCase();
  const imageField=(key:string,label:string)=><label className="ag-firm-upload"><span>{label}</span><span>{values[key]?<img src={values[key]} alt={label}/>:<ImagePlus size={22}/>}<b>{values[key]?"Change image":"Upload image"}</b><input aria-label={label} type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>{
      const file=e.target.files?.[0]; if(!file)return;
      if(file.size>2_000_000||!/^image\/(png|jpeg|webp)$/.test(file.type)){setError("Choose an image under 2 MB (PNG, JPEG or WebP).");return;}
      setUploading(true);const reader=new FileReader();reader.onload=()=>{if(typeof reader.result==="string"){const img=new Image();img.onload=()=>{const scale=Math.min(1,600/Math.max(img.width,img.height)),canvas=document.createElement("canvas");canvas.width=Math.max(1,Math.round(img.width*scale));canvas.height=Math.max(1,Math.round(img.height*scale));const ctx=canvas.getContext("2d");if(ctx){ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height);set(key,canvas.toDataURL("image/png"));}setUploading(false);};img.onerror=()=>{setError("Could not read the image.");setUploading(false);};img.src=reader.result;}else setUploading(false);};reader.onerror=()=>{setUploading(false);setError("Could not read the image.");};reader.readAsDataURL(file);
    }}/></span></label>;
  const submit=()=>{
    const v=Object.fromEntries(Object.entries(values).map(([k,x])=>[k,x.trim()]));
    if(!v.shopName||!v.owner||!v.phone||!v.address||!v.town||!v.state||!v.pin){setError("Fill in all required shop and address fields.");return;}
    if(existingNames.some(n=>n.trim().toLowerCase()===v.shopName.toLowerCase())){setError("A firm with this shop name already exists.");return;}
    if(!/^\d{10,13}$/.test(v.phone.replace(/\D/g,""))){setError("Enter a valid phone number.");return;}
    if(!/^[1-9]\d{5}$/.test(v.pin)){setError("Enter a valid 6-digit PIN code.");return;}
    if(v.email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email)){setError("Enter a valid email address.");return;}
    if(v.gstin&&!/^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z0-9]Z[A-Z0-9]$/.test(v.gstin)){setError("GSTIN format is invalid. Leave it blank if not registered.");return;}
    if(v.ifsc&&!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(v.ifsc)){setError("IFSC must be 11 characters (e.g. ABCD0123456).");return;}
    onSave(v);
  };
  return <Modal title="Create new firm" onClose={onClose} footer={<><span className="ag-firm-footer-note">Separate shop, stock &amp; accounts</span><button className="ag-btn ag-btn-outline" type="button" onClick={onClose}>Cancel</button><button className="ag-btn ag-btn-primary" type="submit" form="ag-firm-setup" disabled={uploading}><Plus size={17}/> Create &amp; switch firm</button></>}>
    <form className="ag-firm-setup" id="ag-firm-setup" onSubmit={e=>{e.preventDefault();submit()}}>
      <div className="ag-firm-intro"><span><Building2 size={27}/></span><div><strong>Set up your shop</strong><p>These details appear on your bills, PDF and WhatsApp. Other firms remain separate.</p></div><em>NEW FIRM</em></div>
      <section><h3><Building2 size={18}/> Business information <small>Required details</small></h3><div className="ag-firm-form-grid">{field("shopName","Shop / firm name","e.g. Sri Agro Traders",true)}{field("owner","Owner name","Full name",true)}{field("phone","Billing mobile / phone","10 digit mobile",true)}{field("email","Email address","Optional")}</div></section>
      <section><h3><MapPin size={18}/> Shop address</h3><div className="ag-firm-form-grid"><label className="ag-firm-wide"><span>Street address <b>*</b></span><textarea rows={2} value={values.address??""} required placeholder="Shop no., street, village / area" onChange={e=>set("address",e.target.value)}/></label>{field("town","Town / village","e.g. Hanamkonda",true)}{field("district","District","e.g. Warangal")}<label><span>State <b>*</b></span><select value={values.state} required onChange={e=>set("state",e.target.value)}><option value="">Select state</option>{states.map(s=><option key={s}>{s}</option>)}</select></label>{field("pin","PIN code","6 digits",true)}</div></section>
      <section><h3><BadgeCheck size={18}/> GST &amp; agricultural licences <small>Optional</small></h3><div className="ag-firm-form-grid">{field("gstin","GSTIN","Only if registered",false,upper)}{field("gstLegalName","GST registered legal name","If different")}<label className="ag-firm-wide"><span>GST registered address</span><textarea rows={2} value={values.gstAddress??""} placeholder="If different from shop address" onChange={e=>set("gstAddress",e.target.value)}/></label>{field("fertilizerLicence","Fertilizer licence no.")}{field("insecticideLicence","Pesticide licence no.")}{field("seedLicence","Seed licence no.")}</div><p className="ag-firm-help">GST details are manually entered for now. Portal integration will be enabled later.</p></section>
      <section><h3><Landmark size={18}/> Bank &amp; UPI <small>Optional</small></h3><div className="ag-firm-form-grid">{field("bankName","Bank name")}{field("bankBranch","Branch")}{field("accountName","Account holder")}{field("accountNo","Account number")}{field("ifsc","IFSC code","11 characters",false,upper)}{field("upiId","UPI ID","name@bank")}{imageField("bankQr","Bank / UPI QR image")}</div></section>
      <section><h3><ReceiptText size={18}/> Bill branding &amp; printing <small>Optional</small></h3><div className="ag-firm-form-grid">{imageField("logo","Shop logo")}{imageField("signature","Authorised signature")}<label><span>Default paper size</span><select value={values.invoiceSize} onChange={e=>set("invoiceSize",e.target.value)}><option>A5</option><option>A4</option><option>Thermal 3 inch</option></select></label>{field("invoicePrefix","Invoice prefix (combined bills)","INV")}</div></section>
      {error&&<p className="ag-firm-error" role="alert">{error}</p>}
    </form>
  </Modal>;
}
