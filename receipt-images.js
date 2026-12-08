export async function receiptFileType(file){
 const bytes=new Uint8Array(await file.slice(0,12).arrayBuffer());
 const has=(...prefix)=>prefix.every((byte,index)=>bytes[index]===byte);
 if(has(255,216,255))return 'image/jpeg';
 if(has(137,80,78,71,13,10,26,10))return 'image/png';
 if(has(82,73,70,70)&&String.fromCharCode(...bytes.slice(8,12))==='WEBP')return 'image/webp';
 if(has(37,80,68,70,45))return 'application/pdf';
 return '';
}

export async function imageCanvas(file,max=3000){
 if(typeof createImageBitmap==='function'){
  try{
   const bitmap=await createImageBitmap(file,{imageOrientation:'from-image'});
   try{return drawImage(bitmap,bitmap.width,bitmap.height,max);}finally{bitmap.close();}
  }catch{}
 }
 const url=URL.createObjectURL(file);
 try{
  const image=new Image();
  await new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=()=>reject(Error('Fotografii nelze otevřít.'));image.src=url;});
  return drawImage(image,image.naturalWidth,image.naturalHeight,max);
 }finally{URL.revokeObjectURL(url);}
}

function drawImage(image,width,height,max){
 const scale=Math.min(1,max/Math.max(width,height));
 const canvas=document.createElement('canvas');
 canvas.width=Math.max(1,Math.round(width*scale));canvas.height=Math.max(1,Math.round(height*scale));
 const ctx=canvas.getContext('2d');
 ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
 ctx.drawImage(image,0,0,canvas.width,canvas.height);
 return canvas;
}

export function prepareReceiptImage(source,{top=0,right=0,bottom=0,left=0,rotation=0}={},contrast=false){
 const x=Math.floor(source.width*left/100),y=Math.floor(source.height*top/100);
 const width=Math.max(1,Math.floor(source.width*(100-left-right)/100));
 const height=Math.max(1,Math.floor(source.height*(100-top-bottom)/100));
 const canvas=document.createElement('canvas'),turned=rotation%180!==0;
 canvas.width=turned?height:width;canvas.height=turned?width:height;
 const ctx=canvas.getContext('2d');
 ctx.translate(canvas.width/2,canvas.height/2);ctx.rotate(rotation*Math.PI/180);
 ctx.drawImage(source,x,y,width,height,-width/2,-height/2,width,height);
 if(contrast){
  const image=ctx.getImageData(0,0,canvas.width,canvas.height),data=image.data;
  for(let offset=0;offset<data.length;offset+=4){
   const gray=.299*data[offset]+.587*data[offset+1]+.114*data[offset+2];
   data[offset]=data[offset+1]=data[offset+2]=(gray-128)*1.45+145;
  }
  ctx.putImageData(image,0,0);
 }
 return canvas;
}

export const canvasJpeg=canvas=>new Promise((resolve,reject)=>canvas.toBlob(blob=>
 blob?resolve(blob):reject(Error('Fotografii nelze připravit.')),'image/jpeg',.8));

export async function combineReceiptImages(parts){
 const canvas=document.createElement('canvas'),width=Math.min(1350,Math.max(...parts.map(part=>part.width)));
 const heights=parts.map(part=>Math.max(1,Math.round(part.height*width/part.width)));
 const scale=Math.min(1,10000/heights.reduce((sum,height)=>sum+height,0));
 canvas.width=Math.max(1,Math.floor(width*scale));
 const scaled=heights.map(height=>Math.max(1,Math.floor(height*scale)));
 canvas.height=scaled.reduce((sum,height)=>sum+height,0);
 const ctx=canvas.getContext('2d');
 let y=0;
 parts.forEach((part,index)=>{ctx.drawImage(part,0,y,canvas.width,scaled[index]);y+=scaled[index];});
 return new File([await canvasJpeg(canvas)],'uctenka-casti.jpg',{type:'image/jpeg'});
}
