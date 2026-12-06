import {canvas,textureFrom} from "./art.js";
export const TYPE_PALETTES={
 church:["#766b58","#b6a88a","#d9c7a2","#263b48","#586f79"],
 shop:["#59473e","#af967a","#e4c99d","#344854","#b3d1d7"],
 pub:["#563e35","#b49a77","#ecd9ae","#243e37","#789d92"],
 school:["#635246","#ac7963","#dbcbb2","#354d62","#8eacbf"],
 office:["#59616b","#a6a7a3","#dedbd0","#293e53","#8faebe"],
 industrial:["#515a5d","#858f8c","#babeb1","#36444a","#6b858f"],
 hospital:["#72776e","#c9c7b5","#efecdc","#365165","#9ab5bd"],
 station:["#5a4a40","#ad896b","#e3c49b","#303d4a","#91a1aa"],
 garage:["#4e4943","#8d8677","#c7b99c","#40474c","#809598"],
 civic:["#6a6251","#b5a68b","#e6d5b2","#34424d","#8b9a9e"],
 hotel:["#685046","#b69a81","#ecdbba","#354958","#93a8ad"],
 sports:["#515b58","#929e8a","#d2d4be","#304e58","#749aa5"]
};
const label={shop:"SHOP",pub:"PUBLIC HOUSE",school:"SCHOOL",office:"OFFICES",hospital:"HOSPITAL",station:"STATION",civic:"PUBLIC BUILDING",hotel:"HOTEL"};
// Low resolution hand-drawn pixel facade tiles. Ground-floor tiles never
// repeat vertically. Upper windows differ by actual mapped building use.
export function architectureFacade(type,front=false){
 const c=canvas(96),e=canvas(96),ctx=c.getContext("2d"),glow=e.getContext("2d"),[dark,body,trim,glass,shine]=TYPE_PALETTES[type];
 const rect=(color,x,y,w,h)=>{ctx.fillStyle=color;ctx.fillRect(x,y,w,h);};
 rect(body,0,0,96,96);glow.fillStyle="#000";glow.fillRect(0,0,96,96);
 function window(x,y,w,h,arched=false,lit=false){
   rect(dark,x-2,y-2,w+4,h+4);
   rect(trim,x-1,y-1,w+2,h+2);
   if(arched){
     rect(body,x-2,y-2,w+4,8);
     for(let n=0;n<7;n++){const inset=Math.floor((6-n)*w/15);rect(dark,x+inset-1,y+n-1,w-2*inset+2,1);rect(glass,x+inset,y+n,w-2*inset,1);}
     rect(glass,x,y+7,w,h-7);
   }else rect(glass,x,y,w,h);
   rect(shine,x+2,y+(arched?9:2),Math.max(1,Math.floor(w*.25)),Math.floor(h*.6));
   rect(trim,x+Math.floor(w/2),y+(arched?7:0),1,h-(arched?7:0));
   rect(trim,x,y+Math.floor(h*.58),w,1);
   rect(dark,x-2,y+h+2,w+4,2);
   if(lit){glow.fillStyle="#c9a86b";glow.fillRect(x+1,y+3,w-2,h-5);}
 }
 for(let y=0;y<96;y+=type==="church"||type==="civic"?8:12){
   rect(dark,0,y,96,1);
   if(["church","civic","pub","station"].includes(type))for(let x=(y%16?0:12);x<96;x+=24)rect(dark,x,y,1,8);
 }
 if(front){
   rect(dark,0,10,96,23);rect(trim,0,10,96,2);rect(trim,0,31,96,3);
   ctx.fillStyle=trim;ctx.font="bold 10px monospace";ctx.textAlign="center";ctx.textBaseline="middle";ctx.fillText(label[type]||"ENTRANCE",48,22,90);
   if(type==="shop"||type==="pub"){
     rect(type==="pub"?"#324f43":"#735340",0,35,96,9);
     for(let x=0;x<96;x+=12)rect(type==="pub"?"#78927d":"#e6c491",x,35,6,9);
     window(7,49,28,32,false,true);window(60,49,28,32,false,true);
     rect(dark,39,46,18,50);rect(glass,41,50,14,27);rect(shine,42,52,3,23);rect(trim,51,79,2,4);
   }else{
     window(6,45,23,34,false,true);window(67,45,23,34,false,true);
     rect(dark,34,39,28,57);rect(trim,36,41,24,4);rect(glass,38,46,20,46);rect(shine,47,46,2,46);
     if(type==="hospital"){rect("#eee8df",41,13,14,15);rect("#a94946",46,15,4,11);rect("#a94946",43,19,10,4);}
   }
   rect(trim,0,88,96,3);
 }else if(type==="church"){
   for(let x=0;x<96;x+=32){rect(dark,x+1,0,4,96);rect(trim,x+2,0,2,96);window(x+10,12,17,68,true,false);rect("#a78962",x+11,40,14,2);rect("#6b8d94",x+16,20,3,20);}
 }else if(type==="industrial"||type==="garage"){
   for(let x=0;x<96;x+=8){rect(dark,x,0,1,96);rect(trim,x+1,0,1,96);}
   for(let x=5;x<96;x+=48){rect(dark,x,33,38,60);rect(glass,x+2,35,34,56);for(let y=39;y<91;y+=7)rect(shine,x+2,y,34,1);}
 }else{
   const wide=["office","hospital","school","sports"].includes(type);
   for(let y=0;y<96;y+=32){rect(dark,0,y+2,96,2);rect(trim,0,y+1,96,1);
    if(wide)for(let x=4;x<96;x+=24)window(x,y+9,17,15,false,(x+y)%3===0);
    else for(let x=10;x<96;x+=32)window(x,y+9,13,17,type==="civic"||type==="station",(x+y)%3===0);
   }
 }
 return {map:textureFrom(c,true),emissiveMap:textureFrom(e,true)};
}
export function architecturalRoof(type){
 const c=canvas(64),ctx=c.getContext("2d"),p=TYPE_PALETTES[type],rect=(color,x,y,w,h)=>{ctx.fillStyle=color;ctx.fillRect(x,y,w,h);};
 rect(p[1],0,0,64,64);
 if(type==="industrial"||type==="garage"||type==="sports"){
   for(let x=0;x<64;x+=8){rect(p[0],x,0,2,64);rect(p[2],x+2,0,1,64);}
   for(let y=8;y<64;y+=32){rect(p[0],9,y,46,9);rect(p[3],11,y+1,42,7);rect(p[4],11,y+1,42,2);}
 }else if(type==="school"||type==="hospital"||type==="office"||type==="shop"){
   rect("#646c6d",0,0,64,64);for(let y=0;y<64;y+=16)rect("#4c5359",0,y,64,1);
   for(let x=6;x<64;x+=32){rect("#39434a",x,12,14,22);rect("#7797a8",x+1,13,12,20);rect("#afc4c6",x+2,14,10,2);rect("#39434a",x+7,13,1,20);}
 }else{
   for(let y=0;y<64;y+=8)for(let x=-8;x<64;x+=16){const xx=x+(y%16?8:0);rect(p[0],xx,y,16,1);rect(p[2],xx,y+1,15,1);rect(p[0],xx+15,y,1,8);}
 }
 return textureFrom(c,true);
}

export function awningTexture(type){
 const c=canvas(32),ctx=c.getContext("2d");
 const colors=type==="pub"?["#384c3e","#7b9876"]:["#815044","#d8c39a"];
 for(let x=0;x<32;x+=4){ctx.fillStyle=colors[(x/4)%2];ctx.fillRect(x,0,4,32);}
 ctx.fillStyle="#312d2b";ctx.fillRect(0,28,32,4);return textureFrom(c,true);
}
