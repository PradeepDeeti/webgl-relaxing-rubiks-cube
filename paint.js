// Brightness variation sampled from clean blue, yellow and red stickers in reference.png.
// Each 24 × 24 patch is stored inline so file:// play needs no image fetch.
const photoSamples = atob("gYGBgYCAgHp6ent7e3uBgYGAf39/gH+AgYGBgYGBenp7e4GBgYGBgYCAgH9/gIGBgYGBgYGBgIGBgYGBgYGAgICAgICAgIGBgYGBgYGBgYGAgICAgYGAgICAgICAgIGBgYGBgYCAgICAgICAgYGAgICAgICAgIGBgYGBgYCAgICAgICAgICAgICAgICAgIGBgYGBgYCAgICAf39/gH+AgICAgICAgIGBgYGBgYCAgIB/f39/f3+AgICAgICAgIGBgYGBgYCAgIB/f39/f3+AgICAgICAgIGBgYGBgYCAgIB/f3+AgICAgICAgICAgIGBgYGBgYCAgICAgICAgICAgICAgICAgIGBgYGBgYGBgICAgICAgICAgICAgICAgIGBgYGBgYGBgICAgICAgICAgICAgICAgIGBgYGBgYCAgICAgICAgICAgICAgICAgIGBgYGAgICAgICAgICAgICAgICAgICAgICBgYCAf39/gICAgICAgICAgICAgICAgICBgICAf39/gICAgICAgICAgICAgICAhoWAgICAf39/gICAgICAgICAgICAgICGhqGggICAf39/gICAgICAgICAgICAgIaGioaEgICAf4CAgICAgICAgICAgICAgICGhoWFgICAgICAgICAgICAgICAgICAgICAgICFf39/gYGBgICAgICAgICAgICAgICAgICEfn+AgYGBgYGAgICAgICAgICAgICAgICGgIGCgoGBgYCAgICAgICAgICAgICAgIB6dnd4fXp6fYKCgoSEhISEhISEhISFh4aDdXh4enp6goKCgoSEhISEhIWFhoSEhoaGd3h3fn5+goKCgoSEhIWGhISEhISEhoaGdXd3fn5+goKCg4aEhISEhISEhISEhoeGdXd3fn5+g4ODg4aEhISEhISEhISEhISGdXd6fn5+g4ODg4aEhISEhISEhISEhISGd3p6fn5+g4ODg4aEhISEhISEhISEhISEd3p6fn5+g4ODg4aEhISEhISEhISEhISEd3p6fn5+g4ODg4aEhISEhISEhISEhISEd3p+fn5+g4ODg4aEhISEhISEhISEhISEd3p+fn5+g4ODg4aEhISEhISEhISEhISEd3p+fn5+g4ODg4aEhISEhISEhISEhISGd3p+fn5+g4ODg4aEhISEhISEhIKDg4OCd3p+fn5+g4ODg4aEhISEgoODg4ODg4OCd3p+fn5+g4ODg4aCgoODg4ODg4ODg4OCd3p+fn5+g319fn+Dg4ODg4ODg4ODg4OCd3p+fn5+fn5+fn+Dg4ODg4ODg4N/f3+Cd3p+fn5+fn5+fn+Dg4ODg39/f39/f399d3p+fHx8fn5+fn+Df39/f39/f3p6fn59d3p9fX18fHx8en9/f39/enp8enp+fn59d3p9fX19fHx8enp6enp6enp8fH19fn59eH19fX19fHx8ent3enx8fHx8fX19fX19eH18fH19fHx8fHx6fHx8fHx8fX19fX19c3l6en19fHx8fHx8fHx8fH19fX18fH19jo6Ojo6Ojo6Ojo6Ojo6Ojo6Ojo6Ojo2Njo6Ojo6Ojo6Ojo6Ojo6Ojo6NjY6Ojo2NiIeIiI6Ojo6Ojo2NjY2NjY2NjY6Ojo2NiIiIiIiIiImOjo2NjY2NjY2NjY6Ojo2NiIiIiIiIiImJiY6Ojo2NjY2NjY6Ojo2Nh4eIiIiIiIiJiY6Ojo6Ojo6NjY6Ojo6NiIeIh4iIiIiIiY6Ojo6Ojo6Ojo6Ojo6NgoOGh4eHh4iIiI6Ojo6Ojo6Ojo6NjY2Nfn+CgoKChoeIiIiIiI6Ojo6Ojo6NjY2Nf39+fYCAgYOCh4OIiIiIiIiOjo6NjY2NeXp6fX97eX1+f3+Dg4ODiIiIiIiJjY2Nenh4eXt1dXt6ent/f39/g4ODiIiJiYmJeXh4dXV1dXV2dnV5e3p6f39/g4ODg4mJf356e3l1dXV0dHB0dHZ2fX5+f39/f4ODf396e3t1dXV0dG1tb3BwdXV6fX5+fn9/f39+f397eXV2dHRtbW9vcHB1dXV1en1+g4OCf397e3t7e3V1bm1tbW9wcHBwdXV1g4ODg4N+fXt7e3V1dXR0bWlob29vcHBwfn9+hIR/f35/f3l2dXV1bW9tb2hoaGlvfn9/f397en5/f3l5enl1dXVvbW1nZ2lqdHt9e3t5e3t7enl5ent7dXV0dHRvaWlpaGltb3V1dXZ5eHl5eXp6eHt7dnRwcGlpY2RpaWlqb3R0dHl4fXx9eXl6ent7e3VwX19jY2RjY2pqbnV4eXx8eX9/fYN+fn56");

function makeStickerAtlas(palette) {
  const sheet=document.createElement("canvas");
  sheet.width=sheet.height=2048;
  const ctx=sheet.getContext("2d"), image=ctx.createImageData(2048,2048);
  const finishes=[2,2,0,0,1,1];
  for(let id=0;id<54;id++){
    const face=Math.floor(id/9),hex=palette.flat()[face];
    const rgb=[1,3,5].map(k=>parseInt(hex.slice(k,k+2),16));
    const sample=(i,j)=>photoSamples.charCodeAt(finishes[face]*576+j*24+i);
    for(let y=0;y<256;y++)for(let x=0;x<256;x++){
      const u=(id%2 ? 255-x : x)*23/255, v=(id%3 ? y : 255-y)*23/255;
      const i=Math.floor(u),j=Math.floor(v),a=Math.min(i+1,23),b=Math.min(j+1,23);
      const d=(1-v+j)*((1-u+i)*sample(i,j)+(u-i)*sample(a,j))
        +(v-j)*((1-u+i)*sample(i,b)+(u-i)*sample(a,b));
      const offset=((Math.floor(id/8)*256+y)*2048+id%8*256+x)*4;
      for(let k=0;k<3;k++)image.data[offset+k]=rgb[k]+(d-128)*.20;
      image.data[offset+3]=255;
    }
  }
  ctx.putImageData(image,0,0);
  return sheet;
}
function stickerIndex(origin,axis,sign){
  return (axis*2+(sign+1)/2)*9+(origin[(axis+1)%3]+1)*3+origin[(axis+2)%3]+1;
}
