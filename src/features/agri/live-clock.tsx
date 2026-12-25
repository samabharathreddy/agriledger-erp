import {memo,useEffect,useState} from "react";
import {istTime} from "./format";
function indiaClock(seconds:boolean){return seconds?new Date().toLocaleTimeString("en-IN",{timeZone:"Asia/Kolkata",hour:"2-digit",minute:"2-digit",second:"2-digit",hour12:true}):istTime();}
/** Clock updates are isolated from expensive grids, forms, stock and charts. */
export const LiveIstClock=memo(function LiveIstClock({seconds=false}:{seconds?:boolean}){
 const [value,setValue]=useState(()=>indiaClock(seconds));
 useEffect(()=>{const tick=()=>{if(!document.hidden)setValue(indiaClock(seconds));};tick();const id=window.setInterval(tick,seconds?1000:10000);document.addEventListener("visibilitychange",tick);return()=>{window.clearInterval(id);document.removeEventListener("visibilitychange",tick);};},[seconds]);
 return <time aria-label={`Live time ${value} IST`}>{value} IST</time>;
});
/** A controlled time input needs HH:mm, not a whole-screen rerender each second. */
export function useLiveIstMinute(){
 const [minute,setMinute]=useState(istTime);
 useEffect(()=>{let timer:number;const tick=()=>{if(!document.hidden)setMinute(istTime());window.clearTimeout(timer);timer=window.setTimeout(tick,Math.max(100,60000-Date.now()%60000+40));};tick();document.addEventListener("visibilitychange",tick);return()=>{window.clearTimeout(timer);document.removeEventListener("visibilitychange",tick);};},[]);
 return minute;
}
