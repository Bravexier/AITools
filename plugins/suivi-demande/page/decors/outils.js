/* ---------- Décors de la vue 3D ----------
   Chaque fichier de ce dossier inscrit un décor dans DECORS : `{ nom, dresser(outils) }`. `dresser` meuble `groupe` et rend, au besoin :
   - `exposition`, `ambiance`, `reflets` (les lumières se mirent dans le sol), `rue` et `allee` (écarts entre les estrades) ;
   - `neon`, `dalle`, `sombre`, `feux`, `enseigne`, `sansDalle` : les matières et les lumières d'une estrade ;
   - `cadre(disposition)` : ranger le décor autour des estrades ; `socle(estrade)`, `disque(androïde)` : ce qui les porte ; `flotte(estrade, secondes)` : leur hauteur ;
   - `animer(secondes, dt, camera)` à chaque image, `cibles` (images intermédiaires, à préparer aussi), `fermer()`.
   Rien n'y est jaune, rouge, vert ou bleu comme l'est un état : seules les tâches ont ces couleurs.
   `outils3d` donne de quoi faire de la matière : bruit, textures cuites une fois sur la carte graphique, reflets d'ambiance, géométries fondues. */
const DECORS = {};
const outils3d = (T, renderer) => {
  // Ce que le décor en place a créé et qu'aucun objet de la scène ne rendrait à la carte graphique : images cuites, ambiance, matières partagées.
  const panier = new Set(), tenir = x => { panier.add(x); return x; };
  const vider = () => { panier.forEach(x => { if (x.isMaterial) for (const k in x) if (x[k]?.isTexture) x[k].dispose(); x.dispose(); }); panier.clear(); };
  /** Une image qui sert à tous les décors : cuite une fois, gardée. */
  const communes = [], commune = f => { const c = { t:null }; communes.push(c); return () => { if (!c.t) { c.t = f(); panier.delete(c.t.userData.cible); } return c.t; }; }, oublier = () => communes.forEach(c => { c.t = null; });
  const BRUIT = `
    float h21(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
    vec2 h22(vec2 p){vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));q+=dot(q,q.yzx+33.33);return fract((q.xx+q.yz)*q.zy);}
    float vn(vec2 p,float per){vec2 i=floor(p),f=fract(p);f=f*f*f*(f*(f*6.-15.)+10.);
      return mix(mix(h21(mod(i,per)),h21(mod(i+vec2(1,0),per)),f.x),mix(h21(mod(i+vec2(0,1),per)),h21(mod(i+vec2(1,1),per)),f.x),f.y);}
    float fbm(vec2 p,float per,int o){float s=0.,a=.5,t=0.;for(int i=0;i<9;i++){if(i>=o)break;s+=a*vn(p,per);t+=a;p=p*2.+vec2(37.,17.);per*=2.;a*=.5;}return s/t;}
    float crete(vec2 p,float per,int o){float s=0.,a=.5,t=0.;for(int i=0;i<9;i++){if(i>=o)break;float n=1.-abs(vn(p,per)*2.-1.);s+=a*n*n;t+=a;p=p*2.+vec2(37.,17.);per*=2.;a*=.5;}return s/t;}
    /* x : distance au bord de la cellule, y : distance à son centre, z : son numéro (0..1) */
    vec3 cellule(vec2 p,float per){vec2 n=floor(p),f=fract(p),mg=vec2(0),mr=vec2(0);float md=8.,id=0.;
      for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){vec2 g=vec2(i,j),c=mod(n+g,per),r=g+.15+.7*h22(c)-f;float d=dot(r,r);if(d<md){md=d;mr=r;mg=g;id=h21(c+9.);}}
      float b=8.;for(int j=-2;j<=2;j++)for(int i=-2;i<=2;i++){vec2 g=mg+vec2(i,j),r=g+.15+.7*h22(mod(n+g,per))-f;if(dot(mr-r,mr-r)>.00001)b=min(b,dot(.5*(mr+r),normalize(r-mr)));}
      return vec3(b,sqrt(md),id);}`;
  const toile = new T.Mesh(new T.PlaneGeometry(2, 2)), nue = new T.Scene(), oeil = new T.Camera(); toile.frustumCulled = false; nue.add(toile);
  /** Rend `corps` (GLSL, `vUv` de 0 à 1) une seule fois dans une texture répétable, avec ses réductions. */
  function cuire(cote, corps, { srgb = false, demi = false, lisse = true, uniforms = {}, haut = cote } = {}) {
    const rt = tenir(new T.WebGLRenderTarget(cote, haut, { generateMipmaps:lisse, minFilter:lisse ? T.LinearMipmapLinearFilter : T.LinearFilter, magFilter:T.LinearFilter, wrapS:T.RepeatWrapping, wrapT:T.RepeatWrapping, depthBuffer:false, colorSpace:srgb ? T.SRGBColorSpace : T.NoColorSpace, type:demi ? T.HalfFloatType : T.UnsignedByteType, anisotropy:8 }));
    const m = toile.material = new T.ShaderMaterial({ uniforms, vertexShader:'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}', fragmentShader:'varying vec2 vUv;' + BRUIT + corps, depthTest:false, depthWrite:false });
    const la = renderer.getRenderTarget(); renderer.setRenderTarget(rt); renderer.render(nue, oeil); renderer.setRenderTarget(la); m.dispose(); rt.texture.userData.cible = rt; return rt.texture;
  }
  /** Une matière complète à partir d'une fonction `void surf(vec2 u,out vec3 teinte,out vec3 orm,out float h)` ; orm : occlusion, rugosité, métal. */
  function matiere(cote, surf, { force = 6, ...reste } = {}) {
    // la fonction ne se compile que deux fois : la teinte, puis hauteur et état de surface, dont tout le reste se déduit
    const map = cuire(cote, surf + 'void main(){vec3 a,o;float h;surf(vUv,a,o,h);gl_FragColor=vec4(a,1.);}', { srgb:true }), brut = cuire(cote, surf + 'void main(){vec3 a,o;float h;surf(vUv,a,o,h);gl_FragColor=vec4(o,h);}', { demi:true, lisse:false }), b = { b:{ value:brut } };
    const orm = cuire(cote, 'uniform sampler2D b;void main(){gl_FragColor=vec4(texture2D(b,vUv).rgb,1.);}', { uniforms:b }), normalMap = cuire(cote, `uniform sampler2D b;void main(){float e=1./${cote.toFixed(1)};vec3 n=normalize(vec3((texture2D(b,vUv-vec2(e,0)).a-texture2D(b,vUv+vec2(e,0)).a)*${force.toFixed(2)},(texture2D(b,vUv-vec2(0,e)).a-texture2D(b,vUv+vec2(0,e)).a)*${force.toFixed(2)},1.));gl_FragColor=vec4(n*.5+.5,1.);}`, { uniforms:b }); brut.userData.cible.dispose();
    return new T.MeshStandardMaterial({ map, normalMap, roughnessMap:orm, metalnessMap:orm, aoMap:orm, roughness:1, metalness:1, ...reste });
  }
  /** Glisse du GLSL dans une matière éclairée : `corps` peut changer diffuseColor, roughnessFactor, metalnessFactor, normal et totalEmissiveRadiance. `vM` : place dans le monde, `vN` : sens de la face, `vL` : place dans l'objet. */
  const TROIS = 'vec4 trois(sampler2D t,vec3 p,vec3 n){vec3 w=pow(abs(n),vec3(4.));w/=w.x+w.y+w.z;return texture2D(t,p.zy)*w.x+texture2D(t,p.xz)*w.y+texture2D(t,p.xy)*w.z;}\n';
  const FIN = '\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n', garder = x => { x.userData.garde = true; return tenir(x); };
  function greffer(mat, corps, { uniforms = {}, avant = '', entete = '', sommet = '', relief = '' } = {}) {
    // `relief` : corps d'une fonction (vec3 p, vec3 n) qui rend une hauteur ; `bosser(k)` en tire la normale
    const corpsRelief = relief ? `float relief(vec3 p,vec3 n){${relief}}vec3 bosser(vec3 pos,vec3 n,vec3 l,vec3 N,float k){k/=1.+length(fwidth(l))*9.;vec3 dx=dFdx(pos),dy=dFdy(pos);float h=relief(l,N),hx=relief(l+dFdx(l),N)-h,hy=relief(l+dFdy(l),N)-h;vec3 r1=cross(dy,n),r2=cross(n,dx);float d=dot(dx,r1);return normalize(abs(d)*n-sign(d)*k*(hx*r1+hy*r2));}\n` : '';
    for (const u of Object.values(uniforms)) if (u.value?.isTexture) tenir(u.value);
    mat.onBeforeCompile = s => { Object.assign(s.uniforms, uniforms);
      s.vertexShader = 'varying vec3 vM,vN,vL;' + avant + '\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vL=position;' + sommet).replace('#include <project_vertex>', `#include <project_vertex>
        vec4 mP=vec4(transformed,1.);vec3 mN=objectNormal;
        #ifdef USE_INSTANCING
          mP=instanceMatrix*mP;mN=mat3(instanceMatrix)*mN;
        #endif
        vM=(modelMatrix*mP).xyz;vN=normalize(mat3(modelMatrix)*mN);`);
      s.fragmentShader = 'varying vec3 vM,vN,vL;' + entete + BRUIT + `
        vec3 bosse(vec3 p,vec3 n,float h){vec3 dx=dFdx(p),dy=dFdy(p),r1=cross(dy,n),r2=cross(n,dx);float d=dot(dx,r1);return normalize(abs(d)*n-sign(d)*(dFdx(h)*r1+dFdy(h)*r2));}
        ` + TROIS + corpsRelief + s.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n{' + corps + '}'); };
    mat.customProgramCacheKey = () => corps + sommet + relief + entete; return mat;
  }
  /** Quatre bruits répétables dans une image : nuage, nuage décalé, crêtes, cellules. */
  const texBruit = commune(() => cuire(1024, `void main(){vec2 p=vUv;gl_FragColor=vec4(fbm(p*6.,6.,8),fbm(p*7.+3.7,7.,8),crete(p*5.,5.,7),cellule(p*12.,12.).x*1.6);}`));
  const ambiance = (sc, flou = .02) => { const g = new T.PMREMGenerator(renderer), t = tenir(g.fromScene(sc, flou, .1, 2000)).texture; g.dispose(); sc.traverse(o => { o.geometry?.dispose(); [].concat(o.material ?? []).forEach(m => m.dispose()); }); return t; };
  /** Fond des géométries (déjà placées) en une seule, avec leurs repères de texture et, au besoin, une teinte par pièce. */
  function fusion(liste) {
    const l = liste.map(x => x.g ? x : { g:x }).map(x => ({ ...x, g:x.g.index ? x.g.toNonIndexed() : x.g })), n = l.reduce((s, x) => s + x.g.attributes.position.count, 0), aTeinte = l.some(x => x.c !== undefined);
    const p = new Float32Array(n * 3), no = new Float32Array(n * 3), uv = new Float32Array(n * 2), co = aTeinte ? new Float32Array(n * 3) : null, c = new T.Color(); let o = 0;
    l.forEach(({ g, c:teinte }) => { const k = g.attributes.position.count; p.set(g.attributes.position.array, o * 3); no.set(g.attributes.normal.array, o * 3); if (g.attributes.uv) uv.set(g.attributes.uv.array, o * 2); if (co) { c.set(teinte ?? 0xffffff); for (let i = 0; i < k; i++) co.set([c.r, c.g, c.b], (o + i) * 3); } o += k; });
    const r = new T.BufferGeometry(); r.setAttribute('position', new T.BufferAttribute(p, 3)); r.setAttribute('normal', new T.BufferAttribute(no, 3)); r.setAttribute('uv', new T.BufferAttribute(uv, 2)); if (co) r.setAttribute('color', new T.BufferAttribute(co, 3)); return r;
  }
  const poseG = (g, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, k = 1) => { if (k !== 1) g.scale(k, k, k); if (rx) g.rotateX(rx); if (rz) g.rotateZ(rz); if (ry) g.rotateY(ry); return g.translate(x, y, z); };
  /** Repères de texture à l'échelle du monde, selon la face : la matière garde partout la même taille. */
  function uvMonde(g, pas) { if (g.index) g = g.toNonIndexed(); const p = g.attributes.position, n = g.attributes.normal, uv = new Float32Array(p.count * 2);
    for (let i = 0; i < p.count; i++) { const x = Math.abs(n.getX(i)), y = Math.abs(n.getY(i)), z = Math.abs(n.getZ(i)); uv.set(y > x && y > z ? [p.getX(i) / pas, -p.getZ(i) / pas] : x > z ? [p.getZ(i) / pas, p.getY(i) / pas] : [p.getX(i) / pas, p.getY(i) / pas], i * 2); }
    g.setAttribute('uv', new T.BufferAttribute(uv, 2)); return g; }
  const semer = g => () => { g |= 0; g = g + 0x6D2B79F5 | 0; let x = Math.imul(g ^ g >>> 15, 1 | g); x = x + Math.imul(x ^ x >>> 7, 61 | x) ^ x; return ((x ^ x >>> 14) >>> 0) / 4294967296; };
  /** Bruit doux côté programme, pour déformer des géométries. */
  const lisse = (x, y, z) => { const h = (i, j, k) => { let n = Math.imul(i, 374761393) + Math.imul(j, 668265263) + Math.imul(k, 1274126177) | 0; n = Math.imul(n ^ n >>> 13, 1274126177); return ((n ^ n >>> 16) >>> 0) / 4294967296; }, i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), f = t => t * t * (3 - 2 * t), a = f(x - i), b = f(y - j), c = f(z - k), m = (p, q, t) => p + (q - p) * t;
    return m(m(m(h(i, j, k), h(i + 1, j, k), a), m(h(i, j + 1, k), h(i + 1, j + 1, k), a), b), m(m(h(i, j, k + 1), h(i + 1, j, k + 1), a), m(h(i, j + 1, k + 1), h(i + 1, j + 1, k + 1), a), b), c); };
  const ombreDouce = commune(() => cuire(256, `void main(){vec2 p=abs(vUv*2.-1.);float d=length(max(p-.55,0.))/.45;gl_FragColor=vec4(0.,0.,0.,pow(1.-clamp(d,0.,1.),1.6));}`));
  /** Reflet vrai dans une nappe d'eau à la hauteur `y` : la scène, vue de l'autre côté du miroir. */
  function nappe(y, cote) {
    const rt = new T.WebGLRenderTarget(cote, cote, { samples:4, type:T.HalfFloatType }), cam = new T.PerspectiveCamera(), matrice = new T.Matrix4(), n = new T.Vector3(0, 1, 0), p = new T.Vector3(), vise = new T.Vector3(), R = new T.Matrix4(), plan = new T.Plane(), c = new T.Vector4(), q = new T.Vector4(), biais = new T.Matrix4().set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1);
    return { cible:rt, tex:{ value:rt.texture }, matrice:{ value:matrice }, jeter() { rt.dispose(); }, rendre(sc, camera, cacher) {
      camera.updateMatrixWorld(); p.setFromMatrixPosition(camera.matrixWorld); R.extractRotation(camera.matrixWorld); vise.set(0, 0, -1).applyMatrix4(R).add(p); p.y = 2 * y - p.y; vise.y = 2 * y - vise.y;
      cam.position.copy(p); cam.up.set(0, 1, 0).applyMatrix4(R).reflect(n); cam.lookAt(vise); cam.updateMatrixWorld(); cam.projectionMatrix.copy(camera.projectionMatrix); matrice.copy(biais).multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);
      plan.setFromNormalAndCoplanarPoint(n, new T.Vector3(0, y, 0)).applyMatrix4(cam.matrixWorldInverse); c.set(plan.normal.x, plan.normal.y, plan.normal.z, plan.constant); const m = cam.projectionMatrix.elements;
      q.set((Math.sign(c.x) + m[8]) / m[0], (Math.sign(c.y) + m[9]) / m[5], -1, (1 + m[10]) / m[14]); c.multiplyScalar(2 / c.dot(q)); m[2] = c.x; m[6] = c.y; m[10] = c.z + 1 - .003; m[14] = c.w;
      const la = renderer.getRenderTarget(), auto = renderer.shadowMap.autoUpdate, vus = cacher.map(o => o.visible); cacher.forEach(o => o.visible = false); renderer.shadowMap.autoUpdate = false; renderer.setRenderTarget(rt); renderer.clear(); renderer.render(sc, cam); renderer.setRenderTarget(la); renderer.shadowMap.autoUpdate = auto; cacher.forEach((o, i) => o.visible = vus[i]);
    } };
  }
  /** Matière projetée sur les trois axes : `tex` porte la teinte et, en alpha, la hauteur. `lieu` : vM (monde) ou vL (objet). */
  function projetee(tex, { pas = .25, fin = 0, bosse = .3, lieu = 'vM', corps = '', uniforms = {}, entete = '', avant = '', sommet = '', ...reste } = {}) {
    const h = `trois(tP,p*${pas.toFixed(3)},n).a` + (fin ? `*.65+trois(tP,p*${fin.toFixed(3)}+.37,n).a*.35` : '');
    return greffer(new T.MeshStandardMaterial({ roughness:.92, metalness:0, ...reste }), `vec3 N=normalize(vN),Q=${lieu};vec4 r=trois(tP,Q*${pas.toFixed(3)},N);${fin ? `vec4 r2=trois(tP,Q*${fin.toFixed(3)}+.37,N);r=vec4(r.rgb*(.55+r2.a*.9),r.a*.65+r2.a*.35);` : ''}diffuseColor.rgb*=r.rgb;float force=${bosse.toFixed(3)};${corps}normal=bosser(-vViewPosition,normal,Q,N,force);`, { uniforms:{ tP:{ value:tex }, ...uniforms }, entete:'uniform sampler2D tP;' + entete, avant, sommet, relief:`return ${h};` });
  }
  const BOIS = (lames, a, b, c, brillant) => `void surf(vec2 u,out vec3 t,out vec3 o,out float h){float nb=${lames}.;float l=floor(u.x*nb),f=fract(u.x*nb);vec2 p=vec2(u.x*nb*1.,u.y)+vec2(h21(vec2(l,3.))*7.,h21(vec2(l,9.)));float per=nb;
    float d=fbm(vec2(p.x*2.,p.y*3.)+l*5.,999.,5);vec2 q=vec2(p.x*9.+d*5.,p.y*2.);float v=.5+.5*sin((q.x+fbm(vec2(p.x*4.,p.y*2.)+l,999.,4)*9.)*3.1);float fi=fbm(vec2(p.x*90.,p.y*5.)+l*11.,999.,5),pores=smoothstep(.62,.80,fbm(vec2(p.x*170.,p.y*9.),999.,3));
    float j=smoothstep(.0,.012,min(f,1.-f));vec3 k=mix(vec3(${a}),vec3(${b}),smoothstep(.15,.9,v*.55+fi*.45));k=mix(k,vec3(${c}),pores*.75);k*=.78+.42*h21(vec2(l,1.));t=k*mix(.25,1.,j);h=j*(.7+.12*fi-.22*pores+.05*v);o=vec3(j,${brillant}+.22*pores+.10*(1.-fi),0.);}`;
  return { vider, oublier, BOIS, FIN, garder, nappe, projetee, BRUIT, cuire, matiere, greffer, texBruit, ambiance, fusion, poseG, uvMonde, semer, lisse, ombreDouce };
};
