import sharp from "sharp";
for (const f of ["02_solid_master.png","04_particle_state.png"]) {
  const {data,info}=await sharp(`public/intro/${f}`).removeAlpha().raw().toBuffer({resolveWithObject:true});
  const {width:W,height:H,channels:C}=info;
  const rows=[];
  for(let y=0;y<H;y++){let s=0;for(let x=0;x<W;x++){const i=(y*W+x)*C;s+=(data[i]*0.3+data[i+1]*0.59+data[i+2]*0.11)/255;}rows.push(s/W);}
  // 找最亮行（地面高光）与亮度骤降行
  let best=0,bi=0; rows.forEach((v,i)=>{if(v>best){best=v;bi=i;}});
  const out=[];
  for(let y=Math.round(H*0.75);y<H;y+=Math.round(H*0.01)) out.push(`${(y/H).toFixed(2)}:${rows[y].toFixed(3)}`);
  console.log(f,`${W}x${H}`,"brightestRow",bi,`uv=${(1-bi/H).toFixed(3)}`,"uv1=",(1-bi/H).toFixed(3));
  console.log("  profile(uvFromTop_val):",out.join(" "));
}
