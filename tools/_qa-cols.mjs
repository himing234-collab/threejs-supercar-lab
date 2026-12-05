import sharp from "sharp";
const files=[["430x860","4.4"],["430x860","3"],["430x860","1.8"],["1024x768","5.3"],["1440x900","5.3"]];
for(const [vp,t] of files){
 const {data,info}=await sharp(`public/_cmp/qa-visual/${vp}/${t}.png`).removeAlpha().raw().toBuffer({resolveWithObject:true});
 const {width:W,height:H,channels:C}=info;
 const lum=(x,y)=>{const i=(y*W+x)*C;return (data[i]*0.3+data[i+1]*0.59+data[i+2]*0.11)/255;};
 const colMean=(x,y0,y1)=>{let s=0,n=0;for(let y=y0;y<y1;y++){s+=lum(x,y);n++;}return s/n;};
 const range=[Math.round(H*0.3),Math.round(H*0.62)];
 const xs=[0,2,5,10,20,30, W-31,W-21,W-11,W-6,W-3,W-2,W-1];
 console.log(vp,t,"rows",range.join("-"));
 console.log(xs.map(x=>`x${x}:${colMean(x,...range).toFixed(3)}`).join(" "));
}
