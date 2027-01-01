import {shopFarmerIdValue} from "./shop-farmer-id";
/** Do not load user-supplied remote media on financial screens. Images must be
 * packaged assets or uploaded raster data, never tracking URLs or active SVG. */
export function privateRasterImage(value:unknown):string{
 if(typeof value!=="string"||value.length>5_600_000)return "";
 if(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/i.test(value))return value;
 if(/^\/assets\/[A-Za-z0-9._/-]+\.(png|jpe?g|webp)$/i.test(value)&&!value.includes(".."))return value;
 return "";
}
export function canUploadPrivateRaster(file:{type:string;size:number}){
 return ["image/jpeg","image/png","image/webp"].includes(file.type)&&Number.isSafeInteger(file.size)&&file.size>0&&file.size<=2*1024*1024;
}
/** Only the optional last four digits may enter a new browser-local profile. */
export function aadhaarLastFour(value:unknown):string{
 return typeof value==="string"&&/^\d{4}$/.test(value)?value:"";
}
/** Historical sensitive identity fields are retained as-is for migration, but
 * new drafts must not carry raw government ID numbers or government ID images. */
export function privateFarmerDraft<T extends Record<string,unknown>>(form:T):T{
 return {...form,aadhaarNo:"",aadhaarPhoto:"",...("shopFarmerId" in form?{shopFarmerId:shopFarmerIdValue(form.shopFarmerId)}:{}),...("aadhaarLast4" in form?{aadhaarLast4:aadhaarLastFour(form.aadhaarLast4)}:{})};
}
