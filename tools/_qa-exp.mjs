import sharp from "sharp";
import { readdirSync } from "node:fs";
const root="public/_cmp/qa-visual";
for(const vp of ["1440x900","430x860","1024x768"]){
 for(const f of readdirSync(`${root}/${vp}`).filter(n=>n.endsWith(".png")).sort((a,b)=>parseFloat(a)-parseFloat(b))){
  const {data,info}=await sharp(`${root}/${vp}/${f}`).removeAlpha().raw().toBuffer({resolveWithObject:true});
  const {width:W,height:H,channels:C}=info; let sum=0,clip=0,lit=0;
  for(let i=0;i<W*H;i++){const r=data[i*C],g=data[i*C+1],b=data[i*C+2];const l=(r*0.3+g*0.59+b*0.11)/255;sum+=l;if(l>0.02)lit++;if(l>0.92)clip++;}
  console.log(`${vp} ${f.padEnd(7)} mean=${(sum/(W*H)).toFixed(3)} lit%=${(lit/(W*H)*100).toFixed(1)} clip%=${(clip/(W*H)*100).toFixed(2)}`);
 }
}
