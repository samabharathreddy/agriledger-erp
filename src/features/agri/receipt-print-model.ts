import {invoiceDisplayTime} from "./invoice-time";
import {sourceReceiptBalance} from "./historical-receipt-scope";
import {privateRasterImage} from "./private-media";
import {loanPostingOf} from "./loan-repayment";
import {money,num,text} from "./format";
import type {Row} from "./types";

export const RECEIPT_LANGUAGES=[["en","English"],["te","తెలుగు · Telugu"],["hi","हिन्दी · Hindi"],["kn","ಕನ್ನಡ · Kannada"],["ta","தமிழ் · Tamil"],["mr","मराठी · Marathi"],["en-te","English + తెలుగు"]] as const;
export type ReceiptLanguage=typeof RECEIPT_LANGUAGES[number][0];
const keys=["title","date","time","recordedTime","receiptNo","receivedFrom","received","mode","reference","account","previous","interestCharged","payable","payment","principalPaid","interestPaid","otherPaid","advance","remainingPrincipal","remainingInterest","remaining","allocation","invoice","principal","interest","total","other","unrecorded","noAllocation","reversed","farmerSign","shopSign","signed","paperPending","phone","email","fertilizer","insecticide","seed","registered","credit","cash","bank","card","cheque","documents","bankDetails","bankName","holder","accountNo","ifsc","upi","thumbSign","thumbPending"] as const;
type Key=typeof keys[number];
const translations:Record<Exclude<ReceiptLanguage,"en-te">,readonly string[]>={
 en:["Payment receipt","Payment date","Time","Recorded time","Receipt no.","Received from","Amount received","Payment mode","Reference","Account summary","Previous balance","Interest added","Total payable","Payment allocation","Principal paid","Interest paid","Other dues paid","Advance credit","Remaining non-interest","Remaining interest","Remaining balance","Bill-wise allocation","Invoice no.","Principal","Interest","Total","Other account dues","Not recorded","Bill allocation not recorded","REVERSED","Farmer signature","Authorised signatory","Signature captured","Paper signature pending","Phone","Email","Fertilizer licence","Insecticide licence","Seed licence","Registered name","Credit","Cash","Bank transfer","Card","Cheque","Documents","Shop bank details (current)","Bank / branch","Account holder","Account no.","IFSC","UPI ID","Farmer thumb impression","Ink thumbprint pending"],
 te:["చెల్లింపు రసీదు","చెల్లింపు తేదీ","సమయం","నమోదు సమయం","రసీదు నంబర్","చెల్లించిన వారు","అందుకున్న మొత్తం","చెల్లింపు విధానం","లావాదేవీ నంబర్","ఖాతా సారాంశం","మునుపటి బాకీ","జోడించిన వడ్డీ","మొత్తం చెల్లించాల్సింది","చెల్లింపు వివరాలు","అసలు చెల్లింపు","చెల్లించిన వడ్డీ","ఇతర బాకీల చెల్లింపు","ముందస్తు జమ","మిగిలిన అసలు మరియు ఇతర బాకీ","మిగిలిన వడ్డీ","మిగిలిన బాకీ","బిల్లు వారీ చెల్లింపు","బిల్లు నంబర్","అసలు","వడ్డీ","మొత్తం","ఇతర ఖాతా బాకీలు","నమోదు కాలేదు","బిల్లు వారీ చెల్లింపు నమోదు కాలేదు","రద్దు చేయబడింది","రైతు సంతకం","అధీకృత సంతకం","సంతకం తీసుకున్నారు","కాగితంపై సంతకం పెండింగ్","ఫోన్","ఈమెయిల్","ఎరువుల లైసెన్స్","పురుగుమందుల లైసెన్స్","విత్తన లైసెన్స్","నమోదిత పేరు","జమ","నగదు","బ్యాంకు బదిలీ","కార్డు","చెక్కు","పత్రాలు","దుకాణ బ్యాంకు వివరాలు (ప్రస్తుత)","బ్యాంకు / శాఖ","ఖాతాదారు","ఖాతా నంబర్","IFSC","UPI ID","రైతు బొటనవేలు ముద్ర","బొటనవేలు ముద్ర పెండింగ్"],
 hi:["भुगतान रसीद","भुगतान दिनांक","समय","दर्ज करने का समय","रसीद संख्या","भुगतानकर्ता","प्राप्त राशि","भुगतान का तरीका","संदर्भ संख्या","खाते का सारांश","पिछला बकाया","जोड़ा गया ब्याज","कुल देय राशि","भुगतान विवरण","मूलधन भुगतान","ब्याज भुगतान","अन्य बकाया भुगतान","अग्रिम जमा","शेष मूलधन व अन्य बकाया","शेष ब्याज","शेष बकाया","बिलवार भुगतान","बिल संख्या","मूलधन","ब्याज","कुल","अन्य खाता बकाया","दर्ज नहीं","बिलवार भुगतान दर्ज नहीं","निरस्त","किसान के हस्ताक्षर","अधिकृत हस्ताक्षर","हस्ताक्षर दर्ज","कागज़ पर हस्ताक्षर लंबित","फोन","ईमेल","उर्वरक लाइसेंस","कीटनाशक लाइसेंस","बीज लाइसेंस","पंजीकृत नाम","जमा","नकद","बैंक हस्तांतरण","कार्ड","चेक","दस्तावेज़","दुकान के बैंक विवरण (वर्तमान)","बैंक / शाखा","खाताधारक","खाता संख्या","IFSC","UPI ID","किसान का अंगूठा निशान","अंगूठा निशान लंबित"],
 kn:["ಪಾವತಿ ರಸೀದಿ","ಪಾವತಿ ದಿನಾಂಕ","ಸಮಯ","ದಾಖಲಿಸಿದ ಸಮಯ","ರಸೀದಿ ಸಂಖ್ಯೆ","ಪಾವತಿಸಿದವರು","ಸ್ವೀಕರಿಸಿದ ಮೊತ್ತ","ಪಾವತಿ ವಿಧಾನ","ಉಲ್ಲೇಖ ಸಂಖ್ಯೆ","ಖಾತೆ ಸಾರಾಂಶ","ಹಿಂದಿನ ಬಾಕಿ","ಸೇರಿಸಿದ ಬಡ್ಡಿ","ಒಟ್ಟು ಪಾವತಿಸಬೇಕಾದ ಮೊತ್ತ","ಪಾವತಿ ವಿವರಗಳು","ಮೂಲಧನ ಪಾವತಿ","ಬಡ್ಡಿ ಪಾವತಿ","ಇತರ ಬಾಕಿ ಪಾವತಿ","ಮುಂಗಡ ಜಮಾ","ಉಳಿದ ಮೂಲಧನ ಮತ್ತು ಇತರ ಬಾಕಿ","ಉಳಿದ ಬಡ್ಡಿ","ಉಳಿದ ಬಾಕಿ","ಬಿಲ್‌ವಾರು ಪಾವತಿ","ಬಿಲ್ ಸಂಖ್ಯೆ","ಮೂಲಧನ","ಬಡ್ಡಿ","ಒಟ್ಟು","ಇತರ ಖಾತೆ ಬಾಕಿ","ದಾಖಲಾಗಿಲ್ಲ","ಬಿಲ್‌ವಾರು ಪಾವತಿ ದಾಖಲಾಗಿಲ್ಲ","ರದ್ದುಪಡಿಸಲಾಗಿದೆ","ರೈತರ ಸಹಿ","ಅಧಿಕೃತ ಸಹಿ","ಸಹಿ ದಾಖಲಿಸಲಾಗಿದೆ","ಕಾಗದದ ಸಹಿ ಬಾಕಿ","ಫೋನ್","ಇಮೇಲ್","ರಸಗೊಬ್ಬರ ಪರವಾನಗಿ","ಕೀಟನಾಶಕ ಪರವಾನಗಿ","ಬೀಜ ಪರವಾನಗಿ","ನೋಂದಾಯಿತ ಹೆಸರು","ಜಮಾ","ನಗದು","ಬ್ಯಾಂಕ್ ವರ್ಗಾವಣೆ","ಕಾರ್ಡ್","ಚೆಕ್","ದಾಖಲೆಗಳು","ಅಂಗಡಿಯ ಬ್ಯಾಂಕ್ ವಿವರಗಳು (ಪ್ರಸ್ತುತ)","ಬ್ಯಾಂಕ್ / ಶಾಖೆ","ಖಾತೆದಾರ","ಖಾತೆ ಸಂಖ್ಯೆ","IFSC","UPI ID","ರೈತರ ಹೆಬ್ಬೆರಳ ಗುರುತು","ಹೆಬ್ಬೆರಳ ಗುರುತು ಬಾಕಿ"],
 ta:["பணம் செலுத்திய ரசீது","பணம் செலுத்திய தேதி","நேரம்","பதிவு நேரம்","ரசீது எண்","பணம் செலுத்தியவர்","பெற்ற தொகை","பணம் செலுத்தும் முறை","குறிப்பு எண்","கணக்கு சுருக்கம்","முந்தைய நிலுவை","சேர்க்கப்பட்ட வட்டி","செலுத்த வேண்டிய மொத்தம்","பணம் செலுத்திய விவரங்கள்","செலுத்திய அசல்","செலுத்திய வட்டி","பிற நிலுவை செலுத்தியது","முன்பணம்","மீதமுள்ள அசல் மற்றும் பிற நிலுவை","மீதமுள்ள வட்டி","மீதமுள்ள நிலுவை","பில் வாரியான செலுத்துதல்","பில் எண்","அசல்","வட்டி","மொத்தம்","பிற கணக்கு நிலுவை","பதிவு செய்யப்படவில்லை","பில் வாரியான விவரம் பதிவு செய்யப்படவில்லை","ரத்து செய்யப்பட்டது","விவசாயியின் கையொப்பம்","அங்கீகரிக்கப்பட்ட கையொப்பம்","கையொப்பம் பதிவு செய்யப்பட்டது","காகித கையொப்பம் நிலுவையில்","தொலைபேசி","மின்னஞ்சல்","உர உரிமம்","பூச்சிக்கொல்லி உரிமம்","விதை உரிமம்","பதிவு செய்யப்பட்ட பெயர்","வரவு","ரொக்கம்","வங்கி பரிமாற்றம்","அட்டை","காசோலை","ஆவணங்கள்","கடையின் வங்கி விவரங்கள் (தற்போதைய)","வங்கி / கிளை","கணக்குதாரர்","கணக்கு எண்","IFSC","UPI ID","விவசாயியின் கைரேகை","மை கைரேகை நிலுவையில்"],
 mr:["भरणा पावती","भरणा दिनांक","वेळ","नोंदणीची वेळ","पावती क्रमांक","भरणा करणारे","प्राप्त रक्कम","भरणा पद्धत","संदर्भ क्रमांक","खाते सारांश","मागील थकबाकी","जोडलेले व्याज","एकूण देय","भरणा तपशील","मुद्दल भरले","व्याज भरले","इतर थकबाकी भरली","आगाऊ जमा","शिल्लक मुद्दल व इतर थकबाकी","शिल्लक व्याज","शिल्लक थकबाकी","बिलनिहाय भरणा","बिल क्रमांक","मुद्दल","व्याज","एकूण","इतर खात्याची थकबाकी","नोंद नाही","बिलनिहाय भरण्याची नोंद नाही","रद्द","शेतकऱ्याची सही","अधिकृत सही","सही नोंदवली","कागदी सही प्रलंबित","फोन","ईमेल","खत परवाना","कीटकनाशक परवाना","बियाणे परवाना","नोंदणीकृत नाव","जमा","रोख","बँक हस्तांतरण","कार्ड","धनादेश","कागदपत्रे","दुकानचे बँक तपशील (सध्याचे)","बँक / शाखा","खातेदार","खाते क्रमांक","IFSC","UPI ID","शेतकऱ्याचा अंगठा ठसा","अंगठा ठसा प्रलंबित"]
};
export function receiptLabel(key:Key,language:ReceiptLanguage="en"){
 const i=keys.indexOf(key),english=translations.en[i];
 return language==="en-te"?english+" / "+translations.te[i]:(translations[language]?.[i]??english);
}
export function receiptMode(mode:string,lang:ReceiptLanguage){const map:Record<string,Key>={"Cash":"cash","Bank transfer":"bank","Card":"card","Cheque":"cheque"};return map[mode]?receiptLabel(map[mode],lang):mode;}
const round=(n:number)=>Math.round(n*100)/100;
export function receiptPrintTime(row:Row){
 const raw=text(row.postedAt);if(!raw||!Number.isFinite(Date.parse(raw))){const recorded=invoiceDisplayTime(row);return recorded==="Not recorded"?"—":recorded;}
 return new Intl.DateTimeFormat("en-IN",{timeZone:"Asia/Kolkata",hour:"2-digit",minute:"2-digit",second:"2-digit",hour12:true}).format(new Date(raw))+" IST";
}
export function receiptPostedDate(row:Row){
 const raw=text(row.postedAt);if(!raw||!Number.isFinite(Date.parse(raw)))return "";
 return new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(raw));
}
export type ReceiptPrintData={
 firmId:string;amount:number;mode:string;reference:string;invoiceReference?:string;time:string;recordedDate:string;backdatedAccountSnapshot?:boolean;reversed:boolean;documents:number;snapshot:boolean;loanNo?:string;historicalTest?:boolean;
 ledgerCalculated?:boolean;ledgerDateOrderUncertain?:boolean;sourceFirmBalance?:string;sourceCreditAvailable?:number;combinedHistoricalSnapshot?:boolean;previous?:number;interestCharged?:number;totalPayable?:number;principalPaid?:number;interestPaid?:number;otherPaid?:number;advance?:number;remaining?:number;remainingInterest?:number;seasonDiscount?:number;seasonWriteOff?:number;seasonPromiseDate?:string;seasonSelectedDueBefore?:number;seasonSelectedRemainingAfter?:number;seasonDiscountAllocations?:{no:string;amount:number;dueAfter:number}[];
 allocations:{no:string;principal:number|null;interest:number|null;total:number;kind?:"other"|"advance"}[];
};
export function historicalReceiptSourceLabel(row:Row):string|undefined{
 if(row.historicalTest!==true)return undefined;
 const selected=text(row.historicalSourceFirm).trim();
 if(selected)return selected;
 const firms=new Set<string>();
 for(const group of [row.postedAllocations,row.postedInterestAllocations])if(Array.isArray(group))for(const allocation of group){
  const source=text(allocation?.sourceFirm).trim();if(source)firms.add(source);
 }
 if(firms.size===1)return [...firms][0];
 return firms.size>1?"Multiple source firms":"Imported working copy";
}
export function receiptPrintData(row:Row):ReceiptPrintData{
 const loan=loanPostingOf(row);
 if(loan)return {historicalTest:row.historicalTest===true,loanNo:loan.loanNo,firmId:text(row.firmId)||"main",amount:num(row.amount),mode:text(row.mode)||text(row.sourcePaymentType),reference:text(row.reference)||text(row.sourceReferenceNo),time:receiptPrintTime(row),recordedDate:receiptPostedDate(row),reversed:row.status==="Reversed",documents:Array.isArray(row.attachments)?row.attachments.length:0,snapshot:true,previous:round(loan.principalBefore+loan.interestBefore),interestCharged:loan.newInterest,totalPayable:round(loan.principalBefore+loan.interestBefore+loan.newInterest),principalPaid:loan.principalPaid,interestPaid:loan.interestPaid,otherPaid:0,advance:0,remaining:loan.loanBalanceAfter,remainingInterest:loan.interestAfter,allocations:[{no:"Loan "+loan.loanNo,principal:loan.principalPaid,interest:loan.interestPaid,total:num(row.amount)}]};

 const season=row.seasonSettlement as {discount?:number;writtenOff?:number;promiseDate?:string;selectedDueBefore?:number;selectedRemainingAfter?:number}|undefined;
 const source=sourceReceiptBalance(row);
 const known=typeof row.balanceBefore==="number"&&typeof row.balanceAfter==="number";
 const exact=(key:string)=>typeof row[key]==="number"?num(row[key]):undefined;
 const indexed=new Map<string,ReceiptPrintData["allocations"][number]>();
 const add=(value:unknown,kind:"principal"|"interest")=>{if(!Array.isArray(value))return;for(const a of value){if(!a||!text(a.invoiceId)||num(a.amount)<=0)continue;const k=text(a.invoiceId),prior=indexed.get(k)??{no:(text(a.no)||k)+(row.historicalTest===true&&text(a.sourceFirm)?" · "+text(a.sourceFirm):""),principal:0,interest:0,total:0};prior[kind]=round((prior[kind]??0)+num(a.amount));prior.total=round((prior.principal??0)+(prior.interest??0));indexed.set(k,prior);}};
 add(row.postedAllocations,"principal");add(row.postedInterestAllocations,"interest");
 const allocations=[...indexed.values()];
 if(!known&&!allocations.length&&Array.isArray(row.ledgerAllocation))for(const a of row.ledgerAllocation){if(a&&num(a.amount)>0)allocations.push({no:text(a.no)||"—",principal:null,interest:null,total:num(a.amount)});}
 if(known&&num(row.otherDuePaid)>0)allocations.push({no:"",kind:"other",principal:null,interest:null,total:num(row.otherDuePaid)});
 if(known&&num(row.unappliedAdvance)>0)allocations.push({no:"",kind:"advance",principal:null,interest:null,total:num(row.unappliedAdvance)});
 return {historicalTest:row.historicalTest===true,backdatedAccountSnapshot:row.historicalTest===true&&known&&!!receiptPostedDate(row)&&receiptPostedDate(row)>text(row.date),firmId:text(row.firmId)||"main",amount:num(row.amount),mode:text(row.mode)||text(row.sourcePaymentType),reference:text(row.reference)||text(row.sourceReferenceNo),time:receiptPrintTime(row),recordedDate:receiptPostedDate(row),reversed:row.status==="Reversed",documents:Array.isArray(row.attachments)?row.attachments.length:0,snapshot:known,sourceFirmBalance:source?.sourceFirm,sourceCreditAvailable:source?.creditAvailable,combinedHistoricalSnapshot:row.historicalTest===true&&!source&&!!text(row.historicalSourceFirm),invoiceReference:text(row.againstInvoice)||undefined,...(season?{seasonDiscount:num(season.discount),seasonWriteOff:num(season.writtenOff),seasonPromiseDate:text(season.promiseDate),seasonSelectedDueBefore:typeof season.selectedDueBefore==="number"?num(season.selectedDueBefore):undefined,seasonSelectedRemainingAfter:typeof season.selectedRemainingAfter==="number"?num(season.selectedRemainingAfter):undefined,seasonDiscountAllocations:Array.isArray(row.seasonDiscountAllocations)?row.seasonDiscountAllocations.map(a=>({no:text(a.no)+(text(a.sourceFirm)?" · "+text(a.sourceFirm):""),amount:num(a.amount),dueAfter:num(a.dueAfter)})):[]} : {}),...(known?{previous:source?.previous??num(row.balanceBefore),interestCharged:exact("assessmentInterest"),totalPayable:source?.payable??exact("totalDueBefore"),principalPaid:exact("principalPaid"),interestPaid:exact("interestPaid"),otherPaid:exact("otherDuePaid"),advance:exact("unappliedAdvance"),remaining:source?.after??num(row.balanceAfter),...(source?{remainingInterest:source.interestAfter}:typeof row.interestDueAfter==="number"?{remainingInterest:num(row.interestDueAfter)}:{})}:{}),allocations};
}
export function receiptSignedAmount(value:number|undefined,lang:ReceiptLanguage){return value===undefined?"—":value<0?money(-value)+" "+receiptLabel("credit",lang):money(value);}

/** Only print the bank details for the same firm as the receipt. No QR or payment request. */
export function receiptBankFields(shop:Row|undefined,firmId:string,language:ReceiptLanguage="en"):[string,string][] {
 if(!shop||(text(shop.firmId)||"main")!==firmId)return [];
 const values: [Key,string][]= [
  ["bankName",[text(shop.bankName),text(shop.bankBranch)].filter(Boolean).join(" · ")],
  ["holder",text(shop.accountName)],["accountNo",text(shop.accountNo)],["ifsc",text(shop.ifsc)],["upi",text(shop.upiId)]
 ];
 return values.filter(([,value])=>value.trim()).map(([key,value])=>[receiptLabel(key,language),value]);
}

/** A demo QR is explicitly non-payable. Real QR is opt-in, and can only
 * use the issuing firm's configured QR for a genuinely outstanding balance.
 * Never use a third-party generated QR for receipt or historical bill-list prints. */
export function receiptPrintQr(shop:Row|undefined,firmId:string,options:{show:boolean;demo:boolean;demoQr:string;outstanding:number;allowReal:boolean}):string{
 if(!options.show)return "";
 if(options.demo)return options.demoQr;
 if(!options.allowReal||!(options.outstanding>0)||!shop||(text(shop.firmId)||"main")!==firmId)return "";
 return privateRasterImage(shop.bankQr);
}

export function receiptBalanceContext(lang:ReceiptLanguage){
 const notes={en:"Account balances are as recorded when this receipt was entered, not as of the earlier payment date.",te:"ఖాతా బాకీలు ఈ రసీదు నమోదు చేసిన సమయానికి సంబంధించినవి; పాత చెల్లింపు తేదీకి సంబంధించినవి కావు.",hi:"खाते की शेष राशि इस रसीद को दर्ज करने के समय की है, पिछली भुगतान तिथि की नहीं।",kn:"ಖಾತೆಯ ಬಾಕಿ ಈ ರಸೀದಿಯನ್ನು ದಾಖಲಿಸಿದ ಸಮಯದ್ದಾಗಿದೆ, ಹಿಂದಿನ ಪಾವತಿ ದಿನಾಂಕದ್ದಲ್ಲ.",ta:"கணக்கு நிலுவைகள் இந்த ரசீது பதிவு செய்யப்பட்ட நேரத்திற்கானவை, முந்தைய பணம் செலுத்திய தேதிக்கானவை அல்ல.",mr:"खात्याची शिल्लक ही पावती नोंदवली तेव्हाची आहे, आधीच्या भरणा तारखेची नाही."};
 return lang==="en-te"?notes.en+" / "+notes.te:notes[lang];
}
