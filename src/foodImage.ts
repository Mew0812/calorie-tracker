export async function foodImage(file:File){
  const url=URL.createObjectURL(file)
  try{
    const img=new Image()
    img.src=url
    await img.decode()
    const canvas=document.createElement('canvas')
    const scale=Math.min(1,512/Math.max(img.naturalWidth,img.naturalHeight))
    canvas.width=Math.max(1,Math.round(img.naturalWidth*scale))
    canvas.height=Math.max(1,Math.round(img.naturalHeight*scale))
    const ctx=canvas.getContext('2d')
    if(!ctx)throw Error()
    ctx.drawImage(img,0,0,canvas.width,canvas.height)
    const result=canvas.toDataURL('image/webp',0.83)
    if(!result.startsWith('data:image/'))throw Error()
    return result
  }finally{URL.revokeObjectURL(url)}
}
