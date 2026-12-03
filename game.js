(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const canvas = $('world');
  let gl = null;
  try {
    gl = canvas.getContext('webgl', { antialias: true, alpha: false, powerPreference: 'high-performance' })
      || canvas.getContext('experimental-webgl');
  } catch (error) {
    console.warn('Tidebound: WebGL context creation failed.', error);
  }
  let fallbackCanvas = null, fallbackCtx = null, fallbackTriangles = null;
  let rendererFallback = false, webglVerified = false, webglChecks = 0, fallbackLastDraw = 0;
  function activateFallback(reason) {
    if (rendererFallback) return;
    rendererFallback = true;
    console.warn('Tidebound: switching to software 3D renderer.', reason || '');
    fallbackCanvas = document.createElement('canvas');
    fallbackCanvas.setAttribute('aria-label', 'Rendered 3D view of Willow Lake fishing village');
    fallbackCanvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none;z-index:1;';
    $('game-shell').insertBefore(fallbackCanvas, $('game-shell').firstChild);
    try { fallbackCtx = fallbackCanvas.getContext('2d', { alpha: false }); } catch (_) { fallbackCtx = null; }
    canvas.style.display = 'none';
    if (typeof createFallbackTriangles === 'function') fallbackTriangles = createFallbackTriangles();
    if (!fallbackCtx) {
      const notice = document.createElement('div');
      notice.textContent = 'The graphics renderer could not start. Try opening this game in Safari or Chrome.';
      notice.style.cssText = 'position:absolute;inset:20% 8%;z-index:22;color:#fff;font:600 16px system-ui;text-align:center;';
      $('game-shell').appendChild(notice);
    }
  }
  canvas.addEventListener('webglcontextlost', event => {
    event.preventDefault();
    activateFallback('The browser lost the WebGL graphics context.');
  });
  const SAVE_KEY = 'tidebound_village_save_v2';
  const FISH = [
    { id:'bluegill', name:'Bluegill', emoji:'🐟', rarity:'Common', min:0.2, max:1.1, base:5, habitat:'Quiet lake edges', times:['Morning','Afternoon'] },
    { id:'perch', name:'Yellow Perch', emoji:'🐠', rarity:'Common', min:0.3, max:1.8, base:7, habitat:'Weedy lake shelves', times:['Morning','Evening'] },
    { id:'crappie', name:'Black Crappie', emoji:'🐟', rarity:'Uncommon', min:0.4, max:2.5, base:11, habitat:'Shaded water', times:['Morning','Evening'] },
    { id:'bass', name:'Largemouth Bass', emoji:'🐟', rarity:'Uncommon', min:0.7, max:8.5, base:15, habitat:'Reeds and dock pilings', times:['Morning','Afternoon'] },
    { id:'trout', name:'Rainbow Trout', emoji:'🐠', rarity:'Rare', min:0.5, max:7.0, base:25, habitat:'Cool, clear water', times:['Morning','Night'] },
    { id:'catfish', name:'Channel Catfish', emoji:'🐡', rarity:'Rare', min:1.0, max:18, base:32, habitat:'Deep lake bottom', times:['Evening','Night'] },
    { id:'koi', name:'Koi', emoji:'🐠', rarity:'Epic', min:1.2, max:14, base:70, habitat:'Quiet sheltered coves', times:['Afternoon'] },
    { id:'golden', name:'Golden Carp', emoji:'🐟', rarity:'Legendary', min:2, max:24, base:180, habitat:'A rare lake visitor', times:['Dawn','Night'] }
  ];
  const RARITY = { Common:1, Uncommon:1.4, Rare:2.3, Epic:4.4, Legendary:9 };
  const RARITY_COLORS = { Common:'#78958a', Uncommon:'#4f9b79', Rare:'#4989b8', Epic:'#9870bb', Legendary:'#c89438' };
  const UPGRADE_DEFS = [
    { id:'rod', name:'Fishing Rod', icon:'🎣', desc:'A better rod gives you more control when a fish pulls.', costs:[90,220,480,900], labels:['Fiberglass Rod','Carbon Rod','Pro Casting Rod','Tournament Rod'] },
    { id:'reel', name:'Reel', icon:'⚙️', desc:'A smoother reel makes it easier to bring fish in safely.', costs:[110,260,540,980], labels:['Smooth-Drag Reel','Spinning Reel','Precision Reel','Pro Reel'] },
    { id:'line', name:'Fishing Line', icon:'〰️', desc:'Stronger line gives you more room when a fish makes a run.', costs:[75,180,390,760], labels:['Braided Line','Fluorocarbon Line','Heavy-Duty Line','Tournament Line'] },
    { id:'lure', name:'Lures & Bait', icon:'🪱', desc:'Better bait attracts a wider mix of fish and improves bite chances.', costs:[65,160,350,700], labels:['Lure Kit','Spinner Kit','Species Bait Kit','Master Tackle Kit'] },
    { id:'market', name:'Market Expansion', icon:'🏪', desc:'Improve your market to earn a higher value from every fish you list.', costs:[150,380,850,1800], labels:['Fresh Display','Expanded Stall','Village Fish House','Premium Market'] }
  ];

  const freshSave = () => ({
    money:120, xp:0, level:1, fish:[], discovered:[], bestWeight:{}, bestLength:{}, catches:0,
    upgrades:{rod:0,reel:0,line:0,lure:0,market:0}, sales:0, earned:0, time:8.35,
    weather:'Clear', weatherClock:0, started:false, achievements:[], options:{sensitivity:1, quality:'high', audio:true}
  });
  let data = loadSave();
  function loadSave(){
    try { const parsed=JSON.parse(localStorage.getItem(SAVE_KEY)); return parsed ? {...freshSave(),...parsed,upgrades:{...freshSave().upgrades,...(parsed.upgrades||{})},options:{...freshSave().options,...(parsed.options||{})}} : freshSave(); }
    catch { return freshSave(); }
  }
  function save(){ try{ localStorage.setItem(SAVE_KEY,JSON.stringify(data)); }catch(e){toast('This browser could not save locally. Check available storage.');} }

  // Lightweight WebGL scene: no external 3D engine or network assets required.
  const vertexShader = `
    attribute vec3 aPosition; attribute vec3 aNormal; attribute vec3 aColor; attribute float aWave;
    uniform mat4 uVP; uniform float uTime;
    varying vec3 vColor; varying vec3 vNormal; varying vec3 vWorld; varying float vWave;
    void main(){ vec3 p=aPosition; vWave=aWave; if(aWave>0.5){ p.y += sin(p.x*0.75+uTime*1.15)*0.035 + cos(p.z*0.55+uTime*.8)*0.026; }
      vWorld=p; vColor=aColor; vNormal=aNormal; gl_Position=uVP*vec4(p,1.0); }
  `;
  const fragmentShader = `
    precision mediump float;
    varying vec3 vColor; varying vec3 vNormal; varying vec3 vWorld; varying float vWave;
    uniform vec3 uCamera; uniform vec3 uSky; uniform float uTime; uniform float uWeather; uniform float uAmbient;
    void main(){
      vec3 n=normalize(vNormal);
      vec3 light=normalize(vec3(-0.42,0.86,0.31));
      if(!gl_FrontFacing)n=-n; float diffuse=max(dot(n,light),0.0);
      float shade=uAmbient+diffuse*0.62;
      vec3 col=vColor*shade;
      float grain=sin(vWorld.x*5.7+sin(vWorld.z*3.1))*sin(vWorld.z*6.3-vWorld.x*1.8);
      col*=1.0+grain*0.018;
      if(vWave>0.5){
        float ripple=sin(vWorld.x*1.7+uTime*1.4)*cos(vWorld.z*1.3-uTime)*0.055;
        float longWave=sin(vWorld.x*.42+vWorld.z*.31+uTime*.8)*.025;
        vec3 viewDir=normalize(uCamera-vWorld);
        float highlight=pow(max(dot(reflect(-light,n),viewDir),0.0),22.0);
        col+=vec3(0.12,0.22,0.21)*ripple+vec3(0.025,0.05,0.045);
        col+=vec3(.035,.075,.07)*(longWave+highlight*.8);
      }
      float dist=length(vWorld-uCamera);
      float fog=smoothstep(42.0,92.0,dist);
      col=mix(col,uSky,fog*.72);
      col=pow(max(col,vec3(0.0)),vec3(.96));
      gl_FragColor=vec4(col,1.0);
    }
  `;
  let program, buffer, vertexCount=0, u={};
  const mesh=[];
  const rgb=(hex)=>{const h=hex.replace('#','');return [parseInt(h.slice(0,2),16)/255,parseInt(h.slice(2,4),16)/255,parseInt(h.slice(4,6),16)/255];};
  function addTri(a,b,c,color,wave=0){
    const ab=[b[0]-a[0],b[1]-a[1],b[2]-a[2]], ac=[c[0]-a[0],c[1]-a[1],c[2]-a[2]];
    let n=[ab[1]*ac[2]-ab[2]*ac[1],ab[2]*ac[0]-ab[0]*ac[2],ab[0]*ac[1]-ab[1]*ac[0]]; const l=Math.hypot(...n)||1;n=n.map(v=>v/l);
    const col=Array.isArray(color)?color:rgb(color);
    for(const p of [a,b,c]) mesh.push(p[0],p[1],p[2],n[0],n[1],n[2],col[0],col[1],col[2],wave);
  }
  function quad(a,b,c,d,color,wave=0){addTri(a,b,c,color,wave);addTri(a,c,d,color,wave);}
  function box(x,y,z,sx,sy,sz,color){
    const x0=x-sx/2,x1=x+sx/2,y0=y-sy/2,y1=y+sy/2,z0=z-sz/2,z1=z+sz/2;
    quad([x0,y1,z0],[x1,y1,z0],[x1,y1,z1],[x0,y1,z1],color);
    quad([x0,y0,z1],[x1,y0,z1],[x1,y0,z0],[x0,y0,z0],color);
    quad([x0,y0,z0],[x1,y0,z0],[x1,y1,z0],[x0,y1,z0],color);
    quad([x1,y0,z1],[x0,y0,z1],[x0,y1,z1],[x1,y1,z1],color);
    quad([x0,y0,z1],[x0,y0,z0],[x0,y1,z0],[x0,y1,z1],color);
    quad([x1,y0,z0],[x1,y0,z1],[x1,y1,z1],[x1,y1,z0],color);
  }
  function plane(x0,z0,x1,z1,y,color,wave=0){quad([x0,y,z0],[x1,y,z0],[x1,y,z1],[x0,y,z1],color,wave);}
  function gridPlane(x0,z0,x1,z1,y,color,cols,rows,wave=0){
    for(let iz=0;iz<rows;iz++)for(let ix=0;ix<cols;ix++){
      const xa=x0+(x1-x0)*ix/cols,xb=x0+(x1-x0)*(ix+1)/cols;
      const za=z0+(z1-z0)*iz/rows,zb=z0+(z1-z0)*(iz+1)/rows;
      const a=[xa,y,za],b=[xb,y,za],d=[xa,y,zb],e=[xb,y,zb];
      addTri(a,b,e,color,wave);addTri(a,e,d,color,wave);
    }
  }
  function terrainColor(ix,iz){
    const n=Math.abs(Math.sin(ix*127.1+iz*311.7)*43758.5453)%1;
    const m=Math.abs(Math.sin(ix*17.3-iz*71.9)*15731.743)%1;
    const palette=['#597c55','#5d8058','#62845b','#557650','#67885e','#5c7e55','#708d61'];
    return rgb(palette[Math.floor((n*.72+m*.28)*palette.length)%palette.length]);
  }
  function buildTerrain(){
    // A subdivided, gently rolling surface replaces the single featureless ground quad.
    const x0=-27,z0=-27,cols=54,rows=48,stepX=1,stepZ=1;
    for(let iz=0;iz<rows;iz++)for(let ix=0;ix<cols;ix++){
      const x=x0+ix*stepX,z=z0+iz*stepZ;
      // Leave the dock footprint open to the water below. The software
      // fallback uses painter ordering, so distant lakebed triangles can
      // otherwise appear in front of nearby dock planks.
      const underDock=(x<5.9&&x+stepX>.1&&z< -2.0&&z+stepZ> -14.0);
      if(underDock)continue;
      const h=(Math.sin(x*.23+z*.11)*.035+Math.cos(z*.29-x*.08)*.025);
      const h2=(Math.sin((x+1)*.23+z*.11)*.035+Math.cos(z*.29-(x+1)*.08)*.025);
      const h3=(Math.sin((x+1)*.23+(z+1)*.11)*.035+Math.cos((z+1)*.29-(x+1)*.08)*.025);
      const h4=(Math.sin(x*.23+(z+1)*.11)*.035+Math.cos((z+1)*.29-x*.08)*.025);
      const a=[x,-.105+h,z],b=[x+1,-.105+h2,z],e=[x+1,-.105+h3,z+1],d=[x,-.105+h4,z+1];
      const col=terrainColor(ix,iz);
      addTri(a,b,e,col);addTri(a,e,d,col);
    }
  }
  function sphere(x,y,z,r,color,seg=9,rings=6,scale=[1,1,1]){
    for(let j=0;j<rings;j++){const t1=Math.PI*j/rings,t2=Math.PI*(j+1)/rings;
      for(let i=0;i<seg;i++){const p1=2*Math.PI*i/seg,p2=2*Math.PI*(i+1)/seg;
        const v=(t,p)=>[x+Math.sin(t)*Math.cos(p)*r*scale[0],y+Math.cos(t)*r*scale[1],z+Math.sin(t)*Math.sin(p)*r*scale[2]];
        const a=v(t1,p1),b=v(t1,p2),c=v(t2,p2),d=v(t2,p1); if(j===0)addTri(a,c,d,color);else addTri(a,b,c,color);if(j!==rings-1)addTri(a,c,d,color); }
    }
  }
  function cylinder(x,y,z,r,h,color,seg=9){for(let i=0;i<seg;i++){const a=i*2*Math.PI/seg,b=(i+1)*2*Math.PI/seg;const p1=[x+Math.cos(a)*r,y,z+Math.sin(a)*r],p2=[x+Math.cos(b)*r,y,z+Math.sin(b)*r],p3=[p2[0],y+h,p2[2]],p4=[p1[0],y+h,p1[2]];quad(p1,p2,p3,p4,color);addTri([x,y+h,z],p3,p4,color);addTri([x,y,z],p2,p1,color);}}
  function cone(x,y,z,r,h,color,seg=8){for(let i=0;i<seg;i++){const a=i*2*Math.PI/seg,b=(i+1)*2*Math.PI/seg;addTri([x,y+h,z],[x+Math.cos(a)*r,y,z+Math.sin(a)*r],[x+Math.cos(b)*r,y,z+Math.sin(b)*r],color);}}
  function createFallbackTriangles(){
    const triangles=[];
    for(let i=0;i+29<mesh.length;i+=30){
      const a=[mesh[i],mesh[i+1],mesh[i+2]];
      const b=[mesh[i+10],mesh[i+11],mesh[i+12]];
      const c=[mesh[i+20],mesh[i+21],mesh[i+22]];
      const normal=[
        (mesh[i+3]+mesh[i+13]+mesh[i+23])/3,
        (mesh[i+4]+mesh[i+14]+mesh[i+24])/3,
        (mesh[i+5]+mesh[i+15]+mesh[i+25])/3
      ];
      const nl=Math.hypot(normal[0],normal[1],normal[2])||1;
      normal[0]/=nl;normal[1]/=nl;normal[2]/=nl;
      triangles.push({
        points:[a,b,c],
        color:[
          (mesh[i+6]+mesh[i+16]+mesh[i+26])/3,
          (mesh[i+7]+mesh[i+17]+mesh[i+27])/3,
          (mesh[i+8]+mesh[i+18]+mesh[i+28])/3
        ],
        normal,
        wave:mesh[i+9]>.5||mesh[i+19]>.5||mesh[i+29]>.5,
        center:[
          (a[0]+b[0]+c[0])/3,
          (a[1]+b[1]+c[1])/3,
          (a[2]+b[2]+c[2])/3
        ]
      });
    }
    return triangles;
  }
  function roofPanel(a,b,c,d,color){quad(a,b,c,d,color);}
  function addTree(x,z,s=1,tint=0){
    const greens=['#315f48','#3e7152','#4a7c57','#386b4c','#59885d'];
    const g=greens[tint%greens.length];
    // Low, soft shadow and tapered trunk give trees a clearer footing and scale.
    sphere(x,-.084,z,.94*s,'#405f48',10,4,[1.25,.035,.95]);
    cylinder(x,.04,z,.22*s,2.0*s,'#765039',11);
    cylinder(x,.02,z,.30*s,.25*s,'#896447',11);
    if(tint%3!==1){
      // Tiered fir canopy with offset layers rather than three identical spikes.
      cone(x,1.0*s,z,1.02*s,1.95*s,g,12);
      cone(x-.08*s,1.7*s,z+.03*s,.82*s,1.7*s,greens[(tint+1)%greens.length],12);
      cone(x+.05*s,2.35*s,z-.02*s,.60*s,1.38*s,greens[(tint+2)%greens.length],12);
      cone(x,2.88*s,z,.36*s,.95*s,'#6d9869',10);
    }else{
      // Broadleaf canopy made from interlocking clusters, with a shaded core.
      sphere(x,2.2*s,z,.89*s,g,14,9,[1.08,.92,1]);
      sphere(x-.54*s,2.0*s,z+.14*s,.57*s,greens[(tint+1)%greens.length],12,8);
      sphere(x+.53*s,2.08*s,z-.14*s,.62*s,greens[(tint+2)%greens.length],12,8);
      sphere(x,2.72*s,z,.56*s,'#70986a',12,7);
      sphere(x-.25*s,2.35*s,z+.54*s,.42*s,'#638f61',10,7);
    }
    for(let i=0;i<5;i++){
      const a=i*Math.PI*2/5;
      sphere(x+Math.cos(a)*.48*s,2.28*s+Math.sin(a*2)*.13*s,z+Math.sin(a)*.40*s,.23*s,'#759a69',8,5,[1,.72,.95]);
    }
  }
  function addGrass(x,z,scale=1,tint=0){
    const shades=['#76945d','#8aa36a','#638653','#9aaa70'];
    const color=shades[tint%shades.length];
    for(let i=0;i<3;i++){
      const ox=(i-1)*.11*scale,oz=((i%2)?-.07:.07)*scale;
      cone(x+ox,.02,z+oz,.055*scale,.28*scale+(i%2)*.09*scale,color,5);
    }
  }
  function addRock(x,z,s=1){sphere(x,.18*s,z,.46*s,'#89978a',8,5,[1.35,.56,1]);}
  function buildWorld(){
    // The terrain mesh itself is the ground. A giant overlapping ground quad caused painter-order overdraw in the software renderer.
    buildTerrain();
    // A layered far bank gives the lake a defined basin and a more natural horizon.
    for(let i=0;i<16;i++){
      const x=-31+i*4.1;
      sphere(x,.72,-29,4.4,'#78936c',11,7,[1.45,.62,.56]);
      sphere(x+.8,1.12,-29.8,2.45,'#819d73',10,6,[1.35,.58,.5]);
    }
    // Dense, subdivided water surface: the vertex shader can now animate real wave geometry.
    plane(-25,-32,25,-2,-.078,'#438d91',1);
    // Sandy, irregular shoreline lip with a narrow wet-sand edge.
    box(0,-.02,-2.12,50,.12,.68,'#b8a77d');
    box(0,-.012,-1.72,48,.06,.16,'#8da18a');
    // Pebbles and shoreline stones break up the clean edge.
    for(let i=0;i<64;i++){
      const x=-23+((i*37)%460)/10,z=-2.45+((i*19)%13)/10;
      const size=.08+(i%4)*.035;
      sphere(x,.025,z,size,i%3?'#9b9a78':'#7e8e7b',7,4,[1.55,.42,1]);
    }
    // Winding path from village down to dock
    box(-1.2,-.005,1.0,5.0,.04,5.5,'#b9ab86');
    box(.3,-.004,-1.0,2.2,.04,3.6,'#b9ab86');
    // Main fish market: scaled to the village street, with a proper gable, trim and porch.
    box(-8,1.34,3.05,5.15,2.68,4.05,'#d8d1b9');
    box(-8,2.70,3.05,5.28,.14,4.18,'#c8b995');
    roofPanel([-10.82,2.78,.94],[-8,4.08,.94],[-8,4.08,5.16],[-10.82,2.78,5.16],'#31554f');
    roofPanel([-8,4.08,.94],[-5.18,2.78,.94],[-5.18,2.78,5.16],[-8,4.08,5.16],'#3c6a60');
    // Gable end caps close the roof instead of leaving a flat box silhouette.
    addTri([-10.82,2.76,5.16],[-8,4.08,5.16],[-8,2.70,5.16],'#cfc7ad');
    addTri([-8,4.08,5.16],[-5.18,2.76,5.16],[-8,2.70,5.16],'#cfc7ad');
    addTri([-10.82,2.76,.94],[-8,2.70,.94],[-8,4.08,.94],'#cfc7ad');
    addTri([-8,2.70,.94],[-5.18,2.76,.94],[-8,4.08,.94],'#cfc7ad');
    // Eaves, roof ridge, fascia and subtle timber framing.
    box(-8,2.80,5.19,5.45,.16,.16,'#574d3b');
    box(-8,2.80,.91,5.45,.16,.16,'#574d3b');
    box(-8,4.10,3.05,.16,.16,4.55,'#665542');
    box(-8,1.35,5.13,5.08,.13,.12,'#80674d');
    box(-10.45,1.45,3.0,.13,2.4,.13,'#9b8060');
    box(-5.55,1.45,3.0,.13,2.4,.13,'#9b8060');
    // Recessed entrance, framed windows and visible glass panes.
    box(-8,1.0,5.13,1.02,1.95,.13,'#365b52');
    box(-8,1.0,5.22,.72,1.60,.05,'#8a6244');
    box(-9.72,1.55,5.14,1.16,1.02,.12,'#345d58');
    box(-6.28,1.55,5.14,1.16,1.02,.12,'#345d58');
    box(-9.72,1.55,5.22,.94,.80,.035,'#a8c8b7');
    box(-6.28,1.55,5.22,.94,.80,.035,'#a8c8b7');
    box(-9.72,1.55,5.25,.045,.8,.025,'#e1d8bd');
    box(-6.28,1.55,5.25,.045,.8,.025,'#e1d8bd');
    box(-8,2.51,5.24,2.35,.32,.14,'#28534d');
    box(-8,2.57,5.34,2.05,.18,.08,'#d5bd88');
    // A covered awning and two porch posts create a more readable storefront.
    box(-8,2.30,5.78,4.05,.13,.86,'#789d88');
    for(let i=0;i<6;i++)box(-9.88+i*.75,2.28,5.81,.54,.15,.82,i%2?'#e7dfc7':'#6d9984');
    for(const x of [-9.72,-6.28])box(x,1.48,6.13,.10,1.8,.10,'#80664a');
    box(-8,.52,6.13,4.7,.10,1.65,'#aa8b5d');
    for(let i=0;i<8;i++)box(-10.1+i*.6,.60,6.13,.53,.055,1.58,i%2?'#b89464':'#9f7c50');
    // Compact equipment hut moved to the far-right edge of the village so the lake remains the focal point.
    box(19.0,.78,1.0,2.25,1.56,2.35,'#c5c8b0');
    roofPanel([17.72,1.58,-.28],[19.0,2.30,-.28],[19.0,2.30,2.28],[17.72,1.58,2.28],'#80664d');
    roofPanel([19.0,2.30,-.28],[20.28,1.58,-.28],[20.28,1.58,2.28],[19.0,2.30,2.28],'#947451');
    addTri([17.72,1.58,2.28],[19.0,2.30,2.28],[19.0,1.56,2.28],'#b7bea9');
    addTri([19.0,2.30,2.28],[20.28,1.58,2.28],[19.0,1.56,2.28],'#b7bea9');
    // Door and two windows face the approach path, not a blank rear wall.
    box(19.0,.70,2.22,.62,1.20,.10,'#41645a');
    box(19.0,.70,2.29,.44,1.00,.05,'#967454');
    box(19.0,1.57,2.32,1.35,.15,.10,'#31584f');
    box(18.12,1.0,2.24,.38,.48,.10,'#44665b');
    box(18.12,1.0,2.30,.27,.36,.04,'#a9c8b7');
    box(19.88,1.0,2.24,.38,.48,.10,'#44665b');
    box(19.88,1.0,2.30,.27,.36,.04,'#a9c8b7');
    box(20.05,1.0,.25,.08,.55,.45,'#44665b');
    box(20.1,2.05,.0,.28,.78,.28,'#8c7252');
    // Wooden dock built as non-overlapping boards on a simple support frame.
    for(let z=-2.45;z>-11.0;z-=.58){
      box(3,.105,z,2.28,.12,.60,((Math.round(Math.abs(z)*10)%2)===0)?'#b08a5e':'#a47b52');
    }
    for(const x of [1.82,4.18])for(const z of [-3.0,-5.7,-8.4,-10.9]){
      cylinder(x,-.72,z,.13,1.75,'#76583e',8);
      box(x,.12,z,.20,.18,.20,'#79583d');
    }
    // Wider end platform uses individual boards rather than a coplanar overlay.
    for(let x=.58;x<5.42;x+=.62)box(x,.105,-12.0,.64,.12,3.05,'#b48e62');
    for(const x of [.48,5.52])for(const z of [-10.65,-13.35])cylinder(x,-.7,z,.14,1.7,'#76583e',8);
    // Cross-bracing beneath the deck.
    for(const z of [-3.0,-5.7,-8.4,-10.9])box(3,-.04,z,2.45,.14,.18,'#76583e');
    // dock posts and warm lanterns
    for(const x of [1.85,4.15])for(const z of [-3.3,-7.0,-10.5]){box(x,.72,z,.18,1.4,.18,'#79583d');sphere(x,1.5,z,.17,'#f0d18e',7,5);}
    // reeds / cattails at lake edge
    for(let i=0;i<20;i++){const x=-18+i*1.8; if(x>0&&x<6)continue; cylinder(x,-.04,-2.65,.035,.65+(i%3)*.16,'#648b63',5);sphere(x,.68+(i%3)*.16,-2.65,.07,'#795c43',5,4,[.6,1.4,.6]);}
    // trees framing village. Leave middle clearing and route free.
    const trees=[[-18,1,1.3],[-17,9,1.1],[-14,14,1.35],[-12,-1,1.0],[-15,-9,1.2],[-12,-17,1.2],[-9,13,1.1],[-3,15,1.25],[3,16,1.1],[10,13,1.3],[15,9,1.25],[17,1,1.25],[15,-8,1.1],[11,-17,1.2],[20,-18,1.4],[-21,-21,1.3],[21,18,1.4],[-24,5,1.5],[-22,-5,1.25],[-20,17,1.4],[-17,20,1.35],[-8,20,1.2],[0,21,1.3],[8,21,1.2],[17,19,1.45],[23,12,1.5],[23,-5,1.35],[19,-14,1.25],[-23,-17,1.35],[-18,-24,1.4],[14,-23,1.4],[23,-24,1.45]];
    trees.forEach((t,i)=>addTree(t[0],t[1],t[2],i));
    // Grove clusters behind the houses and around the outer shore, leaving paths open.
    const groves=[[-24,12],[-22,15],[-20,12],[-18,18],[-14,19],[-11,21],[-7,18],[-3,21],[2,19],[7,20],[12,18],[16,16],[20,16],[23,8],[22,2],[21,-9],[18,-20],[-22,-12],[-19,-20],[-15,-23],[16,-25],[22,-20]];
    groves.forEach((p,i)=>addTree(p[0],p[1],.78+(i%4)*.13,i+1));
    // small pines near the far bank
    for(let i=0;i<9;i++){const x=-20+i*5; cylinder(x,0,-25,.18,1.6,'#795c43',7);cone(x,1.1,-25,1.05,2.6,'#426d58',8);cone(x,2.2,-25,.78,2.0,'#4f8061',8);}
    [[-13,0,.8],[-11,-1,.6],[-2,0,.7],[6,-1,.8],[11,-2,.65],[13,5,.8],[-14,7,.8]].forEach(p=>addRock(p[0],p[1],p[2]));
    // fence near back of the village
    for(let x=-16;x<-11;x+=1.7){box(x,.52,10,.12,1,.12,'#987653');}box(-13.5,.72,10,5.2,.12,.12,'#b08b60');
    // Layered grass tufts and wildflowers break up the broad, flat ground.
    for(let i=0;i<260;i++){
      const x=-25+((i*73)%497)/10,z=-23+((i*137)%410)/10;
      if((x>-11.5&&x<-4.5&&z>.5&&z<6)||(x>5&&x<11&&z>.5&&z<6)||(x>1.5&&x<4.5&&z>-14&&z<-.8))continue;
      if(z<-2.3)continue;
      addGrass(x,z,.72+((i*19)%10)/10,i%4);
    }
    for(let i=0;i<34;i++){
      const x=-17+((i*29)%330)/10,z=1+((i*17)%145)/10;
      if(Math.abs(x)<4.8&&z<8)continue;
      sphere(x,.13,z,.075,i%3?'#e7d08b':'#e3b9a0',7,4,[1,.45,1]);
    }
    // Distant soft cloud banks give the horizon scale and atmosphere.
    for(let i=0;i<7;i++){
      const x=-25+i*8.2,y=8.8+(i%3)*.7,z=-31-(i%2)*2;
      sphere(x,y,z,2.5+(i%3)*.5,'#d5e1d5',10,6,[1.9,.38,.45]);
      sphere(x+1.5,y+.45,z-.15,1.8,'#e2e8d9',9,5,[1.5,.42,.5]);
    }
  }

  function compile(type,src){const sh=gl.createShader(type);gl.shaderSource(sh,src);gl.compileShader(sh);if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS))throw new Error(gl.getShaderInfoLog(sh));return sh;}
  function initGL(){
    if(!gl) { activateFallback('WebGL is unavailable'); return !!fallbackCtx; }
    try {
    program=gl.createProgram();gl.attachShader(program,compile(gl.VERTEX_SHADER,vertexShader));gl.attachShader(program,compile(gl.FRAGMENT_SHADER,fragmentShader));gl.linkProgram(program);
    if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(mesh),gl.STATIC_DRAW);vertexCount=mesh.length/10;
    const attrs=[['aPosition',3,0],['aNormal',3,3],['aColor',3,6],['aWave',1,9]];
    attrs.forEach(([name,size,offset])=>{const loc=gl.getAttribLocation(program,name);gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,size,gl.FLOAT,false,40,offset*4);});
    u.vp=gl.getUniformLocation(program,'uVP');u.time=gl.getUniformLocation(program,'uTime');u.camera=gl.getUniformLocation(program,'uCamera');u.sky=gl.getUniformLocation(program,'uSky');u.weather=gl.getUniformLocation(program,'uWeather');u.ambient=gl.getUniformLocation(program,'uAmbient');
    gl.enable(gl.DEPTH_TEST);gl.disable(gl.CULL_FACE);gl.clearDepth(1);return true;
    } catch (error) {
      console.error('Tidebound WebGL initialization failed:', error);
      activateFallback(error);
      return !!fallbackCtx;
    }
  }

  // Compact matrix helpers (column-major WebGL matrices).
  function perspective(fovy,aspect,near,far){const f=1/Math.tan(fovy/2),nf=1/(near-far),o=new Float32Array(16);o[0]=f/aspect;o[5]=f;o[10]=(far+near)*nf;o[11]=-1;o[14]=2*far*near*nf;return o;}
  function lookAt(eye,center,up){let zx=eye[0]-center[0],zy=eye[1]-center[1],zz=eye[2]-center[2];let l=Math.hypot(zx,zy,zz)||1;zx/=l;zy/=l;zz/=l;let xx=up[1]*zz-up[2]*zy,xy=up[2]*zx-up[0]*zz,xz=up[0]*zy-up[1]*zx;l=Math.hypot(xx,xy,xz)||1;xx/=l;xy/=l;xz/=l;const yx=zy*xz-zz*xy,yy=zz*xx-zx*xz,yz=zx*xy-zy*xx;const o=new Float32Array(16);o[0]=xx;o[1]=yx;o[2]=zx;o[4]=xy;o[5]=yy;o[6]=zy;o[8]=xz;o[9]=yz;o[10]=zz;o[12]=-(xx*eye[0]+xy*eye[1]+xz*eye[2]);o[13]=-(yx*eye[0]+yy*eye[1]+yz*eye[2]);o[14]=-(zx*eye[0]+zy*eye[1]+zz*eye[2]);o[15]=1;return o;}
  function multiply(a,b){const o=new Float32Array(16);for(let c=0;c<4;c++)for(let r=0;r<4;r++)o[c*4+r]=a[r]*b[c*4]+a[4+r]*b[c*4+1]+a[8+r]*b[c*4+2]+a[12+r]*b[c*4+3];return o;}

  const player={x:0,z:7,y:0,vy:0,yaw:0,pitch:-.035,grounded:true,crouch:false};
  const keys={}, touch={x:0,y:0,run:false}, cameraDrag={active:false,x:0,y:0,id:null};
  let playing=false, panelOpen=false, currentPanel=null, interaction=null, fishing=null, fishFightTimer=0, lastFrame=0, toastTimer=0, gameSeconds=0, frame=0;
  let audioCtx=null, ambientGain=null, ambientFilter=null, ambientOscGain=null;

  function resize(){const dpr=Math.min(window.devicePixelRatio||1,data.options.quality==='performance'?1:1.65);const w=Math.max(1,Math.floor(canvas.clientWidth*dpr)),h=Math.max(1,Math.floor(canvas.clientHeight*dpr));if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;if(gl)gl.viewport(0,0,w,h);}}
  function cameraForward(){const cp=Math.cos(player.pitch);return [Math.sin(player.yaw)*cp,Math.sin(player.pitch),-Math.cos(player.yaw)*cp];}
  function renderFallback(now) {
    if (!fallbackCtx) return;
    // A lightweight software perspective renderer draws the exact same 3D mesh as WebGL.
    // It is deliberately capped on mobile so a blocked GPU never leaves a blank screen.
    if (now-fallbackLastDraw < 38) return;
    fallbackLastDraw=now;
    const dpr=Math.min(window.devicePixelRatio||1,data.options.quality==='performance'?.8:1.05);
    const w=Math.max(1,Math.floor(fallbackCanvas.clientWidth*dpr));
    const h=Math.max(1,Math.floor(fallbackCanvas.clientHeight*dpr));
    if(fallbackCanvas.width!==w||fallbackCanvas.height!==h){fallbackCanvas.width=w;fallbackCanvas.height=h;}
    const c=fallbackCtx;c.setTransform(dpr,0,0,dpr,0,0);
    const W=w/dpr,H=h/dpr,t=now*.001;
    const hour=data.time,night=hour<5.5||hour>20.1;
    let sky=night?[.09,.16,.21]:hour<7||hour>18.2?[.48,.49,.39]:[.52,.72,.75];
    if(data.weather==='Cloudy')sky=sky.map(v=>v*.91);
    if(data.weather==='Rainy')sky=sky.map(v=>v*.78);
    if(data.weather==='Stormy')sky=sky.map(v=>v*.56);
    const grad=c.createLinearGradient(0,0,0,H);
    grad.addColorStop(0,night?'#172f40':data.weather==='Stormy'?'#687b7d':'#83bdc5');
    grad.addColorStop(.58,night?'#415b68':data.weather==='Stormy'?'#9da9a3':'#d8d7b8');
    grad.addColorStop(1,night?'#213c43':'#668b6c');
    c.fillStyle=grad;c.fillRect(0,0,W,H);
    const sunX=W*(.77+Math.sin(hour/24*Math.PI*2)*.06),sunY=H*(night?.20:.22);
    const halo=c.createRadialGradient(sunX,sunY,2,sunX,sunY,night?62:105);
    halo.addColorStop(0,night?'rgba(224,235,224,.22)':'rgba(255,232,175,.48)');
    halo.addColorStop(1,'rgba(255,232,175,0)');
    c.fillStyle=halo;c.fillRect(sunX-110,sunY-110,220,220);
    c.beginPath();c.arc(sunX,sunY,night?17:28,0,Math.PI*2);
    c.fillStyle=night?'#e2e8d7':'#f6dda1';c.fill();

    const triangles=fallbackTriangles||(fallbackTriangles=createFallbackTriangles());
    const sy=Math.sin(player.yaw),cy=Math.cos(player.yaw);
    const sp=Math.sin(player.pitch),cp=Math.cos(player.pitch);
    const eyeY=player.y+1.62-(player.crouch?.45:0);
    const focal=H*.82,nearPlane=.16;
    // Transform world vertices into camera space first. Clip triangles at the
    // near plane instead of discarding an entire triangle when one corner
    // passes behind the camera. This prevents terrain popping as the player
    // walks or turns close to the ground.
    function toCamera(point,wave){
      let py=point[1];
      if(wave)py+=Math.sin(point[0]*.75+t*1.15)*.035+Math.cos(point[2]*.55+t*.8)*.026;
      const dx=point[0]-player.x,dy=py-eyeY,dz=point[2]-player.z;
      return {
        x:dx*cy+dz*sy,
        y:-dx*sy*sp+dy*cp+dz*cy*sp,
        z:dx*sy*cp+dy*sp-dz*cy*cp
      };
    }
    function projectCamera(p){
      const scale=focal/p.z;
      return {x:W*.5+p.x*scale,y:H*.5-p.y*scale,z:p.z};
    }
    function clipNearPlane(poly){
      const out=[];
      for(let i=0;i<poly.length;i++){
        const curr=poly[i],prev=poly[(i+poly.length-1)%poly.length];
        const currIn=curr.z>=nearPlane,prevIn=prev.z>=nearPlane;
        if(currIn!==prevIn){
          const t=(nearPlane-prev.z)/(curr.z-prev.z);
          out.push({x:prev.x+(curr.x-prev.x)*t,y:prev.y+(curr.y-prev.y)*t,z:nearPlane});
        }
        if(currIn)out.push(curr);
      }
      return out;
    }
    const projected=[];
    for(let i=0;i<triangles.length;i++){
      const tri=triangles[i];
      const cameraPoly=clipNearPlane(tri.points.map(p=>toCamera(p,tri.wave)));
      if(cameraPoly.length<3)continue;
      const points=cameraPoly.map(projectCamera);
      const depth=points.reduce((sum,p)=>sum+p.z,0)/points.length;
      if(depth>105)continue;
      const minX=Math.min(...points.map(p=>p.x)),maxX=Math.max(...points.map(p=>p.x));
      const minY=Math.min(...points.map(p=>p.y)),maxY=Math.max(...points.map(p=>p.y));
      if(maxX< -W*.2||minX>W*1.2||maxY< -H*.3||minY>H*1.3)continue;
      projected.push({tri,points,depth});
    }
    projected.sort((a,b)=>b.depth-a.depth);
    const light=[-.42,.86,.31];
    let ambient=night?.24:hour<7||hour>18.2?.31:.37;
    if(data.weather==='Cloudy')ambient-=.07;
    if(data.weather==='Rainy')ambient-=.12;
    if(data.weather==='Stormy')ambient-=.19;
    for(const item of projected){
      const tri=item.tri,n=tri.normal;
      const vx=player.x-tri.center[0],vy=(player.y+1.62)-tri.center[1],vz=player.z-tri.center[2];
      const faceSign=(n[0]*vx+n[1]*vy+n[2]*vz)>=0?1:-1;
      const diffuse=Math.max(0,(n[0]*light[0]+n[1]*light[1]+n[2]*light[2])*faceSign);
      const shade=ambient+diffuse*.62;
      const fog=Math.max(0,Math.min(1,(item.depth-35)/43))*.8;
      let r=tri.color[0]*shade,g=tri.color[1]*shade,b=tri.color[2]*shade;
      if(tri.wave){
        const shimmer=Math.sin(tri.center[0]*1.7+t*1.4)*Math.cos(tri.center[2]*1.3-t)*.045;
        r+=.12*shimmer+.012;g+=.22*shimmer+.026;b+=.21*shimmer+.024;
      }
      r=r*(1-fog)+sky[0]*fog;g=g*(1-fog)+sky[1]*fog;b=b*(1-fog)+sky[2]*fog;
      const rr=Math.max(0,Math.min(255,Math.round(r*255)));
      const gg=Math.max(0,Math.min(255,Math.round(g*255)));
      const bb=Math.max(0,Math.min(255,Math.round(b*255)));
      c.fillStyle='rgb('+rr+','+gg+','+bb+')';
      c.beginPath();c.moveTo(item.points[0].x,item.points[0].y);
      for(let pi=1;pi<item.points.length;pi++)c.lineTo(item.points[pi].x,item.points[pi].y);
      c.closePath();c.fill();
    }
    if(data.weather==='Rainy'||data.weather==='Stormy'){
      c.strokeStyle='rgba(235,244,240,.28)';c.lineWidth=1;
      const count=data.weather==='Stormy'?90:54;
      for(let i=0;i<count;i++){
        const x=(i*97+t*145)%W,y=(i*53+t*255)%(H*.9);
        c.beginPath();c.moveTo(x,y);c.lineTo(x-5,y+14);c.stroke();
      }
    }
    const vignette=c.createRadialGradient(W*.5,H*.48,H*.18,W*.5,H*.48,H*.82);
    vignette.addColorStop(0,'rgba(10,30,32,0)');
    vignette.addColorStop(1,'rgba(9,29,32,.30)');
    c.fillStyle=vignette;c.fillRect(0,0,W,H);
  }
  function verifyWebGLFrame(sky){
    if(webglVerified||rendererFallback||!gl)return;
    try{
      if(gl.isContextLost&&gl.isContextLost()){activateFallback('WebGL context was lost before the scene appeared.');return;}
      const clear=sky.map(v=>Math.round(v*255));
      // Sample the lower and middle viewport as well as the horizon. Sky-only
      // samples can falsely classify a perfectly healthy WebGL scene as blank.
      const samples=[[.5,.12],[.5,.24],[.5,.38],[.5,.52],[.5,.68],[.25,.42],[.75,.42],[.22,.62],[.78,.62],[.38,.78],[.62,.78]];
      const pixel=new Uint8Array(4);let scenePixelFound=false;
      for(const sample of samples){
        const x=Math.max(0,Math.min(canvas.width-1,Math.floor(canvas.width*sample[0])));
        const y=Math.max(0,Math.min(canvas.height-1,Math.floor(canvas.height*sample[1])));
        gl.readPixels(x,y,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
        const difference=Math.abs(pixel[0]-clear[0])+Math.abs(pixel[1]-clear[1])+Math.abs(pixel[2]-clear[2]);
        if(difference>18){scenePixelFound=true;break;}
      }
      if(scenePixelFound){
        webglVerified=true;canvas.style.opacity='1';return;
      }
      webglChecks++;
      if(webglChecks>=5)activateFallback('WebGL initialized but did not produce visible scene pixels.');
    }catch(error){activateFallback('Could not verify the WebGL scene: '+error);}
  }
  function render(now){
    if(rendererFallback){renderFallback(now);return;}
    if(!gl||!program||(gl.isContextLost&&gl.isContextLost())){activateFallback('Renderer was not initialized or the WebGL context was lost');renderFallback(now);return;}
    resize();const time=now*.001;const f=cameraForward(),eye=[player.x,player.y+1.62-(player.crouch?.45:0),player.z],target=[eye[0]+f[0],eye[1]+f[1],eye[2]+f[2]];
    const proj=perspective(Math.PI/2.75,canvas.width/canvas.height,.08,110),view=lookAt(eye,target,[0,1,0]),vp=multiply(proj,view);
    const hour=data.time;let sky=hour<5.5||hour>20.1?[.15,.25,.30]:hour<7||hour>18.2?[.62,.53,.39]:[.57,.75,.77];
    if(data.weather==='Rainy'){sky=sky.map(v=>v*.82);} if(data.weather==='Stormy'){sky=sky.map(v=>v*.59);}
    gl.clearColor(...sky,1);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);gl.useProgram(program);gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
    gl.uniformMatrix4fv(u.vp,false,vp);gl.uniform1f(u.time,time);gl.uniform3fv(u.camera,eye);gl.uniform3fv(u.sky,sky);gl.uniform1f(u.weather,data.weather==='Stormy'?1:data.weather==='Rainy'?.5:0);let ambient=(hour<5.5||hour>20.1)?.24:(hour<7||hour>18.2)?.31:.37;if(data.weather==='Cloudy')ambient-=.07;if(data.weather==='Rainy')ambient-=.12;if(data.weather==='Stormy')ambient-=.19;gl.uniform1f(u.ambient,Math.max(.2,ambient));gl.drawArrays(gl.TRIANGLES,0,vertexCount);if(!webglVerified&&frame%3===0)verifyWebGLFrame(sky);
  }

  function toast(message){const el=$('toast');el.textContent=message;el.classList.add('visible');clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.remove('visible'),2300);}
  function setStatus(message){$('status-text').textContent=message;}
  function updateHUD(){
    syncWorldMood();
    $('money-value').textContent=Math.floor(data.money).toLocaleString();$('level-value').textContent=data.level;
    const need=levelNeed(data.level);$('xp-fill').style.width=Math.min(100,data.xp/need*100)+'%';
    const h=Math.floor(data.time),m=Math.floor((data.time-h)*60);const am=h<12;const hh=((h+11)%12)+1;$('time-value').textContent=`${String(hh).padStart(2,'0')}:${String(m).padStart(2,'0')} ${am?'AM':'PM'}`;
    const night=h<5.5||h>=20.1;$('time-icon').textContent=night?'☾':h<8||h>17?'◒':'☀';$('weather-icon').textContent=data.weather==='Rainy'?'☂':data.weather==='Stormy'?'ϟ':data.weather==='Cloudy'?'☁':'☀';$('weather-value').textContent=data.weather==='Clear'?'Clear skies':data.weather;
    const nearMarket=distance(player.x,player.z,-8,6.4)<7;$('location-value').textContent=nearMarket?'Willow Village':player.z<-1.5?'Willow Lake':'Market Road';
    if(data.catches===0)$('objective-value').textContent='Find the end of the fishing dock.';else if(data.fish.length)$('objective-value').textContent=`${data.fish.length} fish ready to list.`;else $('objective-value').textContent='Try for a bigger catch.';
  }
  function syncWorldMood(){const shell=$('game-shell');shell.classList.toggle('rainy',data.weather==='Rainy');shell.classList.toggle('stormy',data.weather==='Stormy');shell.classList.toggle('night',data.time<5.5||data.time>20.1);syncAmbientAudio();}
  function levelNeed(level){return 70+level*42;}
  function addXP(amount){data.xp+=amount;let leveled=false;while(data.xp>=levelNeed(data.level)){data.xp-=levelNeed(data.level);data.level++;leveled=true;}if(leveled)toast(`Level up! You're now level ${data.level}.`);}
  function distance(x,z,tx,tz){return Math.hypot(x-tx,z-tz);}
  function near(x,z,r=2.5){return distance(player.x,player.z,x,z)<r;}
  function getInteraction(){
    if(near(3,-11.5,3.2))return {type:'fish',label:'Fish from the dock'};
    if(near(-8,6.3,3.6))return {type:'market',label:'Open your fish market'};
    if(near(19.0,5.2,3.4))return {type:'gear',label:'Visit the equipment shop'};
    return null;
  }
  function updateInteraction(){interaction=getInteraction();const p=$('interaction-prompt');p.hidden=!playing||!!fishing||!interaction||panelOpen;if(interaction){$('prompt-text').textContent=interaction.label;} }
  function interact(){if(!playing||panelOpen)return;if(fishing){return;}interaction=getInteraction();if(!interaction){toast('There is nothing to interact with here.');return;}if(interaction.type==='fish')openFishing();else openPanel(interaction.type);}

  // Movement, collision, and basic first-person controls.
  function canStand(x,z){
    if(x<-24||x>24||z<-25||z>19)return false;
    // Water is not walkable, except the wooden dock and its end platform.
    if(z<-2.1&&x>-25&&x<25){const onDock=x>1.65&&x<4.35&&z>-11.6&&z<-2;const onPlatform=x>.35&&x<5.65&&z>-13.9&&z<-10.5;if(!onDock&&!onPlatform)return false;}
    // Building footprints and fence.
    if(x>-11.25&&x<-4.75&&z>.75&&z<5.55)return false;
    if(x>17.7&&x<20.3&&z>-.25&&z<2.35)return false;
    return true;
  }
  function updateMovement(dt){
    if(!playing||panelOpen||fishing)return;
    const f=[Math.sin(player.yaw),-Math.cos(player.yaw)],r=[Math.cos(player.yaw),Math.sin(player.yaw)];
    let forward=(keys.KeyW||keys.ArrowUp?1:0)-(keys.KeyS||keys.ArrowDown?1:0)-touch.y;
    let side=(keys.KeyD||keys.ArrowRight?1:0)-(keys.KeyA||keys.ArrowLeft?1:0)+touch.x;
    const len=Math.hypot(forward,side);if(len>1){forward/=len;side/=len;}
    const sprint=!!(keys.ShiftLeft||keys.ShiftRight||touch.run),speed=player.crouch?2.0:sprint?6.0:3.65;
    let nx=player.x+(f[0]*forward+r[0]*side)*speed*dt,nz=player.z+(f[1]*forward+r[1]*side)*speed*dt;
    if(canStand(nx,player.z))player.x=nx;if(canStand(player.x,nz))player.z=nz;
    if(player.vy!==0||!player.grounded){player.y+=player.vy*dt;player.vy-=17*dt;if(player.y<=0){player.y=0;player.vy=0;player.grounded=true;}}
    // Don't allow jumping off the world edge; crouch simply lowers the view.
  }
  function look(dx,dy){const sens=.0022*(data.options.sensitivity||1);player.yaw+=dx*sens;player.pitch-=dy*sens;player.pitch=Math.max(-1.12,Math.min(.9,player.pitch));}

  // Fishing loop: bite timing, hook, then controlled reel bursts.
  function openFishing(){
    if(data.level<1)return;fishFightTimer=0;$('held-rod').classList.add('visible');fishing={phase:'ready',timer:0,tension:25,progress:0,fish:null};$('fishing-panel').hidden=false;$('fishing-title').textContent='Ready to cast?';$('fishing-message').textContent='Find a quiet patch of water and cast your line.';$('fishing-indicator').classList.remove('biting');$('tension-wrap').hidden=true;$('fishing-action').innerHTML='Cast line <span>→</span>';$('fishing-tip').textContent='A good cast starts a new chance at a catch.';$('interaction-prompt').hidden=true;setStatus('Preparing your cast');}
  function closeFishing(){if(!fishing)return;fishing=null;$('held-rod').classList.remove('visible');$('fishing-panel').hidden=true;setStatus('Explore the village');updateInteraction();}
  function fishingAction(){if(!fishing)return;
    if(fishing.phase==='ready'){fishing.phase='waiting';const weatherBoost=data.weather==='Rainy'||data.weather==='Cloudy'?1.1:data.weather==='Stormy'?.45:0;fishing.timer=Math.max(1.8,3+Math.random()*3-weatherBoost*.55-data.upgrades.lure*.35);$('fishing-title').textContent='A little patience...';$('fishing-message').textContent='Your line settles on the lake. Watch the float for a bite.';$('fishing-action').disabled=true;$('fishing-action').textContent='Waiting for a bite';$('fishing-tip').textContent='Fish are more active at different times of day.';setStatus('Waiting for a bite');return;}
    if(fishing.phase==='bite'){fishing.phase='fight';fishing.progress=10;fishing.tension=16;$('fishing-title').textContent='You have a fish!';$('fishing-message').textContent='Tap Reel in steadily. Tension now drops faster between pulls, so you have more room to bring the fish in.';$('fishing-action').textContent='Reel in';$('fishing-action').disabled=false;$('tension-wrap').hidden=false;$('fishing-tip').textContent='Short, timed pulls are safer than holding the reel.';return;}
    if(fishing.phase==='fight'){
      const tension=fishing.tension;const reelBonus=1+data.upgrades.reel*.10+data.upgrades.rod*.06;
      // More forgiving reeling: meaningful progress on each pull, with a
      // smaller tension penalty and a safer response when the line is strained.
      if(tension>82){fishing.tension=Math.min(100,tension+6);fishing.progress+=8.5*reelBonus;}
      else if(tension<48){fishing.tension=Math.min(100,tension+13);fishing.progress+=15*reelBonus;}
      else {fishing.tension=Math.min(100,tension+10);fishing.progress+=12.5*reelBonus;}
      if(fishing.progress>=100){landFish();return;}updateFishingUI();
    }
  }
  function updateFishing(dt){if(!fishing)return;
    if(fishing.phase==='waiting'){fishing.timer-=dt;if(fishing.timer<=0){fishing.phase='bite';$('fishing-title').textContent='A bite!';$('fishing-message').textContent='The float dipped. Set the hook now!';$('fishing-action').disabled=false;$('fishing-action').textContent='Set the hook!';$('fishing-indicator').style.background='linear-gradient(90deg,rgba(215,170,94,.3),rgba(227,209,145,.35))';$('fishing-tip').textContent='React quickly before the fish gets away.';toast('A fish is biting!');playChime(650,.18);}}
    else if(fishing.phase==='fight'){
      fishFightTimer+=dt;fishing.tension=Math.max(6,fishing.tension-(14+data.upgrades.line*1.8)*dt);
      if(fishFightTimer>1.15){fishFightTimer=0;if(Math.random()<.48){fishing.tension=Math.min(96,fishing.tension+3+Math.random()*6);fishing.progress=Math.max(0,fishing.progress-(Math.random()*.7));}}
      if(fishing.tension>=99){fishing.phase='snapped';$('fishing-title').textContent='The line snapped';$('fishing-message').textContent='That fish made one final run. Try again with a stronger line or gentler reel.';$('fishing-action').textContent='Try again';$('fishing-action').disabled=false;$('tension-wrap').hidden=true;$('fishing-tip').textContent='Let the tension fall before your next reel burst.';toast('The fish got away.');return;}
      updateFishingUI();
    }
  }
  function updateFishingUI(){if(!fishing)return;$('tension-fill').style.width=fishing.tension+'%';$('tension-value').textContent=Math.round(fishing.tension)+'%';$('progress-fill').style.width=Math.min(100,fishing.progress)+'%';$('progress-value').textContent=Math.round(fishing.progress)+'%';}
  function chooseRarity(){const r=Math.random();return r<.55?'Common':r<.81?'Uncommon':r<.94?'Rare':r<.99?'Epic':'Legendary';}
  function landFish(){
    const rarity=chooseRarity();let pool=FISH;
    const timeHour=Math.floor(data.time);const night=timeHour<5.5||timeHour>=20;
    const period=timeHour<5.5?'Night':timeHour<7?'Dawn':timeHour<11?'Morning':timeHour<16?'Afternoon':timeHour<20?'Evening':'Night';
    const weights=pool.map(f=>f.times.includes(period)?2.1:f.rarity==='Common'?1:.65);let pick=Math.random()*weights.reduce((a,b)=>a+b,0),species=pool[0];for(let i=0;i<pool.length;i++){pick-=weights[i];if(pick<=0){species=pool[i];break;}}if(rarity==='Legendary')species=FISH[7];else if(rarity==='Epic'&&Math.random()<.55)species=FISH[6];else if(rarity==='Rare'&&Math.random()<.5)species=FISH[4+Math.floor(Math.random()*2)];
    const scale=0.72+Math.random()*.72;let weight=+(species.min+(species.max-species.min)*Math.random()*scale).toFixed(2);let length=+(Math.pow(weight,1/3)*8.4+Math.random()*2.1).toFixed(1);
    let variant='Normal';if(Math.random()<.045){variant=Math.random()<.55?'Golden':'Albino';}
    const value=Math.max(2,Math.round(species.base*(weight/Math.max(.3,(species.min+species.max)/2))*.64*RARITY[rarity]*(variant==='Normal'?1:3)*(1+data.upgrades.market*.12)));
    const caught={id:Date.now()+Math.random(),species:species.id,name:species.name,emoji:species.emoji,rarity,variant,weight,length,value,location:'Willow Lake',date:new Date().toISOString()};
    fishing.phase='caught';data.fish.push(caught);data.catches++;playChime(780,.28);if(!data.discovered.includes(species.id))data.discovered.push(species.id);
    if(!data.bestWeight[species.id]||weight>data.bestWeight[species.id])data.bestWeight[species.id]=weight;
    if(!data.bestLength[species.id]||length>data.bestLength[species.id])data.bestLength[species.id]=length;
    addXP(12+Math.round(RARITY[rarity]*5)+(variant!=='Normal'?15:0));checkAchievements();save();updateHUD();
    $('fishing-panel').hidden=true;$('held-rod').classList.remove('visible');$('catch-card').hidden=false;$('catch-name').textContent=variant==='Normal'?species.name:`${variant} ${species.name}`;$('catch-art').textContent=species.emoji;$('catch-rarity').textContent=`${variant==='Normal'?'':variant.toUpperCase()+' · '}${rarity.toUpperCase()}`;$('catch-rarity').style.color=RARITY_COLORS[rarity];$('catch-weight').textContent=weight+' lb';$('catch-length').textContent=length+' in';$('catch-price').textContent='$'+value;setStatus('A new fish for your market');
  }
  function checkAchievements(){
    const list=[['first_catch','First Catch',data.catches>=1],['five_catches','Getting the Hang of It',data.catches>=5],['ten_species','Local Naturalist',data.discovered.length>=5],['first_sale','First Sale',data.sales>=1],['legendary','One in a Thousand',data.fish.some(f=>f.rarity==='Legendary')]];
    list.forEach(([id,name,ok])=>{if(ok&&!data.achievements.includes(id)){data.achievements.push(id);toast(`Achievement unlocked: ${name}`);addXP(15);}});
  }

  $('fishing-action').addEventListener('click',()=>{if(fishing&&fishing.phase==='snapped'){fishing.phase='ready';fishing.tension=25;fishing.progress=0;$('fishing-title').textContent='Try another cast';$('fishing-message').textContent='Take a breath and cast again.';$('fishing-action').textContent='Cast line →';$('fishing-action').disabled=false;$('fishing-indicator').style.background='';return;}fishingAction();});
  $('fishing-close').addEventListener('click',closeFishing);$('fishing-cancel').addEventListener('click',closeFishing);
  $('catch-continue').addEventListener('click',()=>{$('catch-card').hidden=true;closeFishing();toast('Fish added to your cooler. Visit the market to list it for sale.');save();});

  function openPanel(type){if(!playing)return;currentPanel=type;panelOpen=true;$('modal-layer').hidden=false;$('interaction-prompt').hidden=true;renderPanel(type);}
  function closePanel(){panelOpen=false;currentPanel=null;$('modal-layer').hidden=true;updateInteraction();}
  $('modal-close').addEventListener('click',closePanel);$('modal-backdrop').addEventListener('click',closePanel);$('menu-open').addEventListener('click',()=>openPanel('menu'));
  document.querySelectorAll('[data-panel]').forEach(btn=>btn.addEventListener('click',()=>{if(playing)openPanel(btn.dataset.panel);}));
  function renderPanel(type){
    const titles={market:'Your Fish Market',gear:'Equipment & Upgrades',journal:'Fishing Journal',map:'Village Map',menu:'Game Menu'};
    $('modal-eyebrow').textContent=type==='market'?'LIST YOUR CATCH':type==='gear'?'INVEST IN YOURSELF':type==='journal'?'FIELD NOTES':type==='map'?'WILLOW LAKE':'TIDEBOUND SETTINGS';$('modal-title').textContent=titles[type]||'Tidebound';
    const c=$('modal-content');c.innerHTML='';
    if(type==='market')renderMarket(c);else if(type==='gear')renderGear(c);else if(type==='journal')renderJournal(c);else if(type==='map')renderMap(c);else renderMenu(c);
  }
  function renderMarket(c){
    const inventory=data.fish;const total=inventory.reduce((s,f)=>s+f.value,0);
    c.innerHTML=`<div class="summary-grid"><div class="summary-tile"><span>FISH IN COOLER</span><strong>${inventory.length}</strong></div><div class="summary-tile"><span>READY TO EARN</span><strong>$${total.toLocaleString()}</strong></div><div class="summary-tile"><span>TOTAL SALES</span><strong>$${data.earned.toLocaleString()}</strong></div></div><p class="panel-intro">List a fish and it sells immediately. The money is added to your balance and the fish is recorded in your sales total.</p>`;
    const head=document.createElement('div');head.className='panel-tabs';head.innerHTML='<span class="panel-tab active">Ready to list</span><span class="panel-tab">Instant sale</span>';c.appendChild(head);
    const list=document.createElement('div');list.className='item-list';
    if(!inventory.length){list.innerHTML='<div class="empty-state"><div class="empty-icon">🧺</div><strong>Your cooler is empty</strong><p>Head down to the dock, catch a fish, and bring it back here to list it.</p></div>';}
    else inventory.forEach(f=>{const row=document.createElement('div');row.className='item-row';row.innerHTML=`<div class="item-emoji">${f.emoji}</div><div class="item-main"><strong>${f.variant==='Normal'?'':f.variant+' '}${f.name}</strong><span>${f.rarity} · ${f.weight} lb · ${f.length} in</span></div><div class="item-price">$${f.value}</div><button class="small-button">List fish</button>`;row.querySelector('button').addEventListener('click',()=>sellFish(f.id));list.appendChild(row);});c.appendChild(list);
    if(inventory.length>1){const foot=document.createElement('div');foot.style.cssText='display:flex;justify-content:flex-end;margin-top:13px';foot.innerHTML='<button class="small-button">List all fish · $'+total+'</button>';foot.querySelector('button').addEventListener('click',sellAll);c.appendChild(foot);}
  }
  function sellFish(id){const index=data.fish.findIndex(f=>f.id===id);if(index<0)return;const f=data.fish.splice(index,1)[0];data.money+=f.value;data.earned+=f.value;data.sales++;addXP(3+Math.round(f.value/30));checkAchievements();save();updateHUD();renderPanel('market');toast(`${f.name} sold for $${f.value}.`);playChime(580,.14);}
  function sellAll(){if(!data.fish.length)return;const amount=data.fish.reduce((s,f)=>s+f.value,0),count=data.fish.length;data.fish=[];data.money+=amount;data.earned+=amount;data.sales+=count;addXP(4+Math.round(amount/25));checkAchievements();save();updateHUD();renderPanel('market');toast(`${count} fish sold for $${amount}.`);playChime(610,.18);}
  function renderGear(c){
    c.innerHTML=`<p class="panel-intro">Invest in your fishing kit or make your little market more profitable. Upgrades are permanent and saved on this device.</p>`;
    UPGRADE_DEFS.forEach(def=>{const level=data.upgrades[def.id],cost=def.costs[level];const card=document.createElement('div');card.className='upgrade-card';const next=def.labels[level]||'MAX LEVEL';card.innerHTML=`<div class="upgrade-icon">${def.icon}</div><div class="upgrade-info"><strong>${def.name} <span style="color:#8b9e90;font-weight:500">· Lv ${level}/4</span></strong><p>${def.desc}</p><small>${level===4?'Fully upgraded':`Next: ${next}`}</small></div><button ${level>=4||data.money<cost?'disabled':''}>${level>=4?'MAXED':'$'+cost}</button>`;card.querySelector('button').addEventListener('click',()=>buyUpgrade(def.id));c.appendChild(card);});
  }
  function buyUpgrade(id){const def=UPGRADE_DEFS.find(d=>d.id===id),level=data.upgrades[id],cost=def.costs[level];if(level>=4||data.money<cost)return;data.money-=cost;data.upgrades[id]++;addXP(10+level*5);save();updateHUD();renderPanel('gear');toast(`${def.name} upgraded to level ${level+1}.`);}
  function renderJournal(c){
    const total=FISH.length,found=data.discovered.length;c.innerHTML=`<div class="summary-grid"><div class="summary-tile"><span>SPECIES FOUND</span><strong>${found}/${total}</strong></div><div class="summary-tile"><span>TOTAL CATCHES</span><strong>${data.catches}</strong></div><div class="summary-tile"><span>ACHIEVEMENTS</span><strong>${data.achievements.length}/5</strong></div></div><p class="panel-intro">Discover local species, collect unusual variants, and beat your personal records. New species are added automatically when caught.</p><div class="journal-grid" id="journal-grid"></div><h3 style="font:800 12px Manrope;margin:20px 0 10px">Personal bests</h3><div class="item-list" id="record-list"></div><h3 style="font:800 12px Manrope;margin:20px 0 10px">Achievements</h3><div class="item-list" id="achievement-list"></div>`;
    const grid=c.querySelector('#journal-grid');FISH.forEach(f=>{const foundIt=data.discovered.includes(f.id),card=document.createElement('div');card.className='journal-card'+(foundIt?' discovered':'');card.innerHTML=`<span class="fish-emoji">${foundIt?f.emoji:'?'}</span><strong>${foundIt?f.name:'Undiscovered'}</strong><span>${foundIt?f.rarity:'Keep fishing'}</span>`;grid.appendChild(card);});
    const records=c.querySelector('#record-list');const recorded=FISH.filter(f=>data.bestWeight[f.id]||data.bestLength[f.id]);if(!recorded.length)records.innerHTML='<div class="empty-state"><strong>No records yet</strong><p>Your biggest catches will be remembered here.</p></div>';else recorded.forEach(f=>{const row=document.createElement('div');row.className='item-row';row.innerHTML=`<div class="item-emoji">${f.emoji}</div><div class="item-main"><strong>${f.name}</strong><span>Best weight ${data.bestWeight[f.id]||'—'} lb · Best length ${data.bestLength[f.id]||'—'} in</span></div>`;records.appendChild(row);});
    const achievements=[['First Catch','Land your first fish.','first_catch'],['Getting the Hang of It','Catch five fish.','five_catches'],['Local Naturalist','Discover five species.','ten_species'],['First Sale','List your first fish.','first_sale'],['One in a Thousand','Catch a legendary fish.','legendary']];const al=c.querySelector('#achievement-list');achievements.forEach(([name,desc,id])=>{const done=data.achievements.includes(id),row=document.createElement('div');row.className='item-row';row.innerHTML=`<div class="item-emoji">${done?'🏅':'🔒'}</div><div class="item-main"><strong>${name}</strong><span>${desc}</span></div><div class="item-price">${done?'UNLOCKED':'—'}</div>`;al.appendChild(row);});
  }
  function renderMap(c){c.innerHTML='<p class="panel-intro">Your first patch of the coast is small by design. Distant regions will open as your fishing business grows.</p><div class="map-card"><div class="map-water"></div><div class="map-path"></div><div class="map-pin market" title="Fish Market">M</div><div class="map-pin lake" title="Willow Lake">F</div><div class="map-pin shop" title="Equipment Shed">G</div></div><div class="map-caption">M · YOUR FISH MARKET &nbsp;&nbsp; F · WILLOW LAKE / DOCK &nbsp;&nbsp; G · EQUIPMENT SHOP<br>Rivers, ocean coves, and deep-water locations are planned as future unlockable regions.</div>';
  }
  function renderMenu(c){c.innerHTML=`<p class="panel-intro">Your progress saves automatically in this browser. You can adjust a few presentation options here.</p><div class="upgrade-card"><div class="upgrade-icon">🖥️</div><div class="upgrade-info"><strong>Graphics quality</strong><p>Lower quality can help on older Chromebooks and phones.</p></div><button id="quality-toggle">${data.options.quality==='high'?'High':'Performance'}</button></div><div class="upgrade-card"><div class="upgrade-icon">☀️</div><div class="upgrade-info"><strong>Mouse sensitivity</strong><p>Adjust how quickly the camera turns when you move the mouse or drag.</p></div><button id="sensitivity-toggle">${data.options.sensitivity.toFixed(1)}×</button></div><div class="upgrade-card"><div class="upgrade-icon">🌿</div><div class="upgrade-info"><strong>Ambient sound</strong><p>Soft wind and shoreline ambience that shifts with the weather and time of day.</p></div><button id="audio-toggle">${data.options.audio?'On':'Off'}</button></div><div class="upgrade-card"><div class="upgrade-icon">💾</div><div class="upgrade-info"><strong>Local save</strong><p>Export a backup file or restore a previous Tidebound save.</p></div><button id="export-save">Export</button></div><div class="upgrade-card"><div class="upgrade-icon">↻</div><div class="upgrade-info"><strong>Reset game</strong><p>Start a new fishing business. This cannot be undone unless you exported a backup.</p></div><button id="reset-save">Reset</button></div><div class="panel-intro" style="margin-top:15px">Controls: WASD to move · Mouse to look · Shift to sprint · Space to jump · Ctrl to crouch · E to interact. On touch screens, drag to look and use the on-screen controls.</div>`;
    $('audio-toggle').addEventListener('click',()=>{data.options.audio=!data.options.audio;startAmbientAudio();syncAmbientAudio();save();renderPanel('menu');});$('quality-toggle').addEventListener('click',()=>{data.options.quality=data.options.quality==='high'?'performance':'high';save();renderPanel('menu');});$('sensitivity-toggle').addEventListener('click',()=>{data.options.sensitivity=data.options.sensitivity>=1.5?.6:Math.round((data.options.sensitivity+.3)*10)/10;save();renderPanel('menu');});$('export-save').addEventListener('click',exportSave);$('reset-save').addEventListener('click',()=>{if(confirm('Reset all Tidebound progress on this device? Export a backup first if you want to keep it.')){localStorage.removeItem(SAVE_KEY);data=freshSave();save();updateHUD();closePanel();toast('A fresh fishing business is ready.');}});
  }
  function exportSave(){const blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='tidebound-save.json';a.click();URL.revokeObjectURL(url);toast('Save backup exported.');}

  function startAmbientAudio(){
    if(audioCtx){syncAmbientAudio();return;}
    const AudioContext=window.AudioContext||window.webkitAudioContext;if(!AudioContext)return;
    try{
      audioCtx=new AudioContext();const sampleRate=audioCtx.sampleRate,buffer=audioCtx.createBuffer(1,sampleRate*2,sampleRate),channel=buffer.getChannelData(0);
      for(let i=0;i<channel.length;i++)channel[i]=(Math.random()*2-1)*.22;
      const source=audioCtx.createBufferSource();source.buffer=buffer;source.loop=true;
      ambientFilter=audioCtx.createBiquadFilter();ambientFilter.type='lowpass';ambientFilter.frequency.value=520;
      ambientGain=audioCtx.createGain();ambientGain.gain.value=0;source.connect(ambientFilter);ambientFilter.connect(ambientGain);ambientGain.connect(audioCtx.destination);source.start();
      const oscillator=audioCtx.createOscillator();oscillator.type='sine';oscillator.frequency.value=92;ambientOscGain=audioCtx.createGain();ambientOscGain.gain.value=0;oscillator.connect(ambientOscGain);ambientOscGain.connect(audioCtx.destination);oscillator.start();syncAmbientAudio();
    }catch(_){audioCtx=null;}
  }
  function syncAmbientAudio(){
    if(!audioCtx||!ambientGain)return;const now=audioCtx.currentTime;const enabled=data.options.audio!==false;const weather=data.weather;
    const volume=!enabled?0:weather==='Stormy'?.022:weather==='Rainy'?.014:weather==='Cloudy'?.009:(data.time<5.5||data.time>20.1)?.004:.008;
    ambientGain.gain.setTargetAtTime(volume,now,.8);ambientOscGain.gain.setTargetAtTime(enabled&&weather==='Clear'?.003:0,now,1.2);ambientFilter.frequency.setTargetAtTime(weather==='Stormy'?800:weather==='Rainy'?650:480,now,1);
  }
  function playChime(freq=520,duration=.16){if(!audioCtx||data.options.audio===false)return;try{const osc=audioCtx.createOscillator(),gain=audioCtx.createGain();osc.type='sine';osc.frequency.setValueAtTime(freq,audioCtx.currentTime);osc.frequency.exponentialRampToValueAtTime(freq*1.35,audioCtx.currentTime+duration);gain.gain.setValueAtTime(.0001,audioCtx.currentTime);gain.gain.exponentialRampToValueAtTime(.035,audioCtx.currentTime+.02);gain.gain.exponentialRampToValueAtTime(.0001,audioCtx.currentTime+duration);osc.connect(gain);gain.connect(audioCtx.destination);osc.start();osc.stop(audioCtx.currentTime+duration+.02);}catch(_){}}

  function startGame(){playing=true;data.started=true;startAmbientAudio();save();$('welcome-screen').hidden=true;setStatus('Explore the village');$('control-hint').innerHTML='<kbd>WASD</kbd> Move <kbd>Mouse</kbd> Look <kbd>Shift</kbd> Run <kbd>E</kbd> Interact';if(matchMedia('(pointer:coarse)').matches){$('touch-controls').style.display='block';}updateHUD();updateInteraction();}
  $('start-game').addEventListener('click',startGame);

  // Desktop keyboard and pointer; on touch, the left stick moves and dragging the view looks.
  window.addEventListener('keydown',e=>{keys[e.code]=true;if(['Space','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.code))e.preventDefault();if(e.code==='KeyE'&&!e.repeat)interact();if(e.code==='Space'&&!e.repeat&&playing&&!fishing&&!panelOpen&&player.grounded){player.vy=6.2;player.grounded=false;}if(e.code==='ControlLeft'||e.code==='ControlRight')player.crouch=true;if(e.code==='Escape'){if(panelOpen)closePanel();else if(fishing)closeFishing();}});
  window.addEventListener('keyup',e=>{keys[e.code]=false;if(e.code==='ControlLeft'||e.code==='ControlRight')player.crouch=false;});
  const gameSurface=$('game-shell');
  const isGameControl=target=>!!(target&&target.closest&&target.closest('.topbar,.left-rail,.right-rail,.touch-actions,.joystick,.activity-panel,.modal-layer,.welcome-screen,.interaction-prompt,button,a,input,select,textarea'));
  // Desktop: drag with a mouse when pointer lock is unavailable; otherwise use pointer lock.
  gameSurface.addEventListener('click',()=>{if(playing&&!matchMedia('(pointer:coarse)').matches&&!document.pointerLockElement&&!panelOpen&&!fishing){try{gameSurface.requestPointerLock();}catch(_){}}});
  document.addEventListener('mousemove',e=>{if(document.pointerLockElement===gameSurface&&playing&&!panelOpen&&!fishing)look(e.movementX,e.movementY);});
  let activeLookPointer=null;
  gameSurface.addEventListener('pointerdown',e=>{
    if(e.pointerType==='mouse'){if(playing&&!panelOpen&&!fishing&&!isGameControl(e.target)){activeLookPointer=e.pointerId;cameraDrag.active=true;cameraDrag.x=e.clientX;cameraDrag.y=e.clientY;}} 
    else if(playing&&!panelOpen&&!fishing&&!isGameControl(e.target)){activeLookPointer=e.pointerId;cameraDrag.active=true;cameraDrag.x=e.clientX;cameraDrag.y=e.clientY;try{gameSurface.setPointerCapture(e.pointerId);}catch(_){}}
  });
  gameSurface.addEventListener('pointermove',e=>{if(cameraDrag.active&&e.pointerId===activeLookPointer&&playing&&!panelOpen&&!fishing){const dx=e.clientX-cameraDrag.x,dy=e.clientY-cameraDrag.y;cameraDrag.x=e.clientX;cameraDrag.y=e.clientY;look(dx,dy);}});
  function endLookPointer(e){if(e.pointerId===activeLookPointer){cameraDrag.active=false;activeLookPointer=null;}}
  gameSurface.addEventListener('pointerup',endLookPointer);gameSurface.addEventListener('pointercancel',endLookPointer);gameSurface.addEventListener('lostpointercapture',endLookPointer);
  // iOS Safari fallback: native touch events are more reliable than pointer capture
  // when the game is embedded in a browser viewport with floating overlays.
  let activeTouchId=null,lastTouchX=0,lastTouchY=0;
  gameSurface.addEventListener('touchstart',e=>{
    if(!playing||panelOpen||fishing||isGameControl(e.target)||!e.changedTouches.length)return;
    const t=e.changedTouches[0];activeTouchId=t.identifier;lastTouchX=t.clientX;lastTouchY=t.clientY;
    cameraDrag.active=true;
  },{passive:false});
  gameSurface.addEventListener('touchmove',e=>{
    if(activeTouchId===null||!playing||panelOpen||fishing)return;
    const t=Array.from(e.changedTouches).find(x=>x.identifier===activeTouchId);if(!t)return;
    e.preventDefault();look(t.clientX-lastTouchX,t.clientY-lastTouchY);lastTouchX=t.clientX;lastTouchY=t.clientY;
  },{passive:false});
  function endLookTouch(e){if(activeTouchId===null)return;if(Array.from(e.changedTouches).some(x=>x.identifier===activeTouchId)){activeTouchId=null;cameraDrag.active=false;}}
  gameSurface.addEventListener('touchend',endLookTouch,{passive:true});gameSurface.addEventListener('touchcancel',endLookTouch,{passive:true});
  const joystick=$('joystick'),knob=$('joystick-knob');let stickId=null;
  joystick.addEventListener('pointerdown',e=>{stickId=e.pointerId;joystick.setPointerCapture(stickId);moveStick(e);});
  joystick.addEventListener('pointermove',e=>{if(e.pointerId===stickId)moveStick(e);});
  function moveStick(e){const r=joystick.getBoundingClientRect(),cx=r.left+r.width/2,cy=r.top+r.height/2,dx=e.clientX-cx,dy=e.clientY-cy,max=37,l=Math.hypot(dx,dy)||1,m=Math.min(max,l);touch.x=dx/l*m/max;touch.y=dy/l*m/max;knob.style.transform=`translate(${touch.x*max}px,${touch.y*max}px)`;}
  function resetStick(){stickId=null;touch.x=0;touch.y=0;knob.style.transform='translate(0,0)';}joystick.addEventListener('pointerup',resetStick);joystick.addEventListener('pointercancel',resetStick);
  $('touch-jump').addEventListener('pointerdown',e=>{e.preventDefault();if(playing&&player.grounded&&!fishing&&!panelOpen){player.vy=6.2;player.grounded=false;}});
  $('touch-run').addEventListener('pointerdown',()=>touch.run=true);$('touch-run').addEventListener('pointerup',()=>touch.run=false);$('touch-run').addEventListener('pointercancel',()=>touch.run=false);
  $('touch-crouch').addEventListener('pointerdown',e=>{e.preventDefault();player.crouch=true;});$('touch-crouch').addEventListener('pointerup',()=>player.crouch=false);$('touch-crouch').addEventListener('pointercancel',()=>player.crouch=false);
  $('touch-interact').addEventListener('click',()=>{if(fishing)fishingAction();else interact();});

  function tick(now){const dt=Math.min(.05,(now-lastFrame)/1000||0);lastFrame=now;frame++;
    if(playing){gameSeconds+=dt;updateMovement(dt);updateFishing(dt);data.time=(data.time+dt*.04)%24;data.weatherClock+=dt;if(data.weatherClock>115){data.weatherClock=0;const weathers=['Clear','Cloudy','Rainy','Clear','Stormy'];data.weather=weathers[Math.floor(Math.random()*weathers.length)];syncWorldMood();if(data.weather==='Stormy')toast('A storm is moving across the lake.');}if(frame%20===0){updateHUD();updateInteraction();if(data.time%1<.02)save();}}
    try { render(now); } catch (error) { console.error('Tidebound render error:', error); activateFallback(error); renderFallback(now); } requestAnimationFrame(tick);
  }

  try { buildWorld(); } catch(error) {
    console.error('Tidebound world construction failed:',error);
    activateFallback('The village geometry could not be completed.');
  }
  if(!rendererFallback){
    try { if(!initGL())activateFallback('The graphics renderer did not initialize.'); }
    catch(error){console.error('Tidebound renderer startup failed:',error);activateFallback(error);}
  }
  updateHUD();
  $('touch-controls').style.display=matchMedia('(pointer:coarse)').matches?'block':'none';
  if(data.started){$('welcome-screen').hidden=true;playing=true;updateInteraction();}
  requestAnimationFrame(tick);
  window.addEventListener('pointerdown',()=>{if(playing&&!audioCtx)startAmbientAudio();},{once:true});
  window.addEventListener('beforeunload',save);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)save();});
  window.addEventListener('resize',resize);
})();