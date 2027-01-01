import {aadhaarReferenceProblem} from "./aadhaar-reference";
import type {Row} from "./types";
import {privateRasterImage} from "./private-media";
import {shopFarmerIdProblem,shopFarmerIdValue} from "./shop-farmer-id";
const textKeys=["aadhaarLast4","shopFarmerId","type","fatherName","gender","dob","phone","altPhone","email","language","photo","village","mandal","district","state","pin","address","gps","landUnit","soil","irrigation","ownership","crops","farmingType","interests","spouse","nominee","nomineeRelation","nomineeMobile","gstin","status"] as const;
const numberKeys=["landAcres","irrigated","rainfed","creditLimit","creditDays"] as const;
const boolKeys=["consentOffers","consentShare"] as const;
export const historicalProfileKeys=[...textKeys,...numberKeys,...boolKeys] as const;
const own=(o:object,k:string)=>Object.prototype.hasOwnProperty.call(o,k);
export function historicalProfileFieldProblem(patch:Row):string|null{
 const aadhaarIssue=aadhaarReferenceProblem(patch.aadhaarLast4);if(aadhaarIssue)return aadhaarIssue;
 const idError=shopFarmerIdProblem(patch.shopFarmerId);if(idError)return idError;
 for(const key of textKeys){if(!own(patch,key))continue;const v=patch[key];if(typeof v!=="string")return "Invalid profile field.";if(key==="photo"&&v&&!privateRasterImage(v))return "Choose a valid farmer photo.";}
 for(const key of numberKeys){if(!own(patch,key))continue;const v=patch[key];if(typeof v!=="number"||!Number.isFinite(v)||v<0)return "Enter a valid non-negative value.";}
 for(const key of boolKeys)if(own(patch,key)&&typeof patch[key]!=="boolean")return "Invalid profile choice.";
 return null;
}
/** A form can have defaults for new entries. Only fields changed by the user
 * may be persisted when editing an existing source profile. */
export function historicalFarmerPatch(customer:Row,baseline:Record<string,string>,form:Record<string,string>,prepared:Row):Row{
 const patch:Row={id:customer.id,firmId:customer.firmId};
 for(const k of historicalProfileKeys)if(form[k]!==baseline[k]&&own(prepared,k))patch[k]=prepared[k];
 return patch;
}
export function mergeHistoricalFarmerMetadata(before:Row,patch:Row):Row{
 const profile={...before};for(const k of historicalProfileKeys)if(own(patch,k))profile[k]=k==="shopFarmerId"?shopFarmerIdValue(patch[k]):patch[k];if(own(patch,"aadhaarLast4")&&patch.aadhaarLast4!==before.aadhaarLast4)profile.aadhaarVerified=false;return profile;
}
