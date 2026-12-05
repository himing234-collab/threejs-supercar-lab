import sharp from "sharp";
for (const [vp,f,x0,x1] of [["430x860","4.4",80,360],["430x860","5.3",80,360],["1024x768","4.4",250,800],["1024x768","5.3",250,800],["1440x900","4.4",450,900],["1440x900","5.3",450,900]]) {
  const {data,info}=await sharp(`public/_cmp/qa-visual/${vp}/${f}.png`).removeAlpha().raw().toBuffer({resolveWithObject:true});
  const {width:W,height:H,channels:C}=info;
  const rows=[];
  for(let y=0;y<H;y++){let s=0;for(let x=x0;x<x1;x++){const i=(y*W+x)*C;s+=(data[i]*0.3+data[i+1]*0.59+data[i+2]*0.11)/255;}rows.push(s/(x1-x0));}
  let bi=0;rows.forEach((v,i)=>{if(v>rows[bi])bi=i;});
  // 找最亮的“地面高光行”附近，以及最下方仍有明显亮度的行
  let last=0;for(let y=0;y<H;y++) if(rows[y]>0.12) last=y;
  console.log(vp,f,"brightRow",bi,`(y=${(100*bi/H).toFixed(1)}%)`,"lastBrightRow",last,`(${(100*last/H).toFixed(1)}%)`);
}
