/** Estimate tabular-numeral width in em, with margin for the rupee and bold
 * font. The actual container, not full-screen width, sets the font size. */
export function amountWidthUnits(value:string):number{
 let units=0;
 for(const ch of value)units+=/[0-9]/.test(ch)?0.67:ch==="₹"?0.80:/[,.]/.test(ch)?0.34:/\s/.test(ch)?0.35:ch==="-"?0.43:0.85;
 return Math.max(3,Math.ceil(units*1.1*100)/100);
}
