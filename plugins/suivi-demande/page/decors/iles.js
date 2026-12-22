/* Un plateau brisé qui flotte au-dessus d'une mer de nuages, au couchant : braise au fond, bleu canard partout ailleurs. */
DECORS.iles = { nom:'Îles brisées', dresser({ T, O3, scene, groupe, a3, calme, petit }) {
  const { cuire, greffer, texBruit, ambiance, fusion, poseG, semer, lisse, garder, FIN } = O3, bruits = { value:texBruit() }, t = { value:0 };
  const AIR = `uniform sampler2D bruits;uniform float t;const vec3 S=vec3(.4597,.1299,-.8785);
    vec3 horizon(vec3 d){float az=max(dot(normalize(d.xz+1e-4),normalize(S.xz)),0.);return mix(vec3(.026,.105,.140),vec3(.74,.27,.10),pow(az,5.)*.9)+vec3(.9,.42,.14)*pow(az,60.)*.3;}
    vec3 ciel(vec3 d){float y=max(d.y,0.);vec3 h=horizon(d),c=mix(h,vec3(.016,.078,.115),smoothstep(0.,.17,y));c=mix(c,vec3(.004,.018,.036),smoothstep(.12,.75,y));
      float s=max(dot(d,S),0.);c+=vec3(1.,.46,.15)*(pow(s,14.)*.20+pow(s,260.)*.8);
      vec2 p=d.xz/(y+.11)*.13;float n=texture2D(bruits,p+vec2(t*.0011,0.)).r*.62+texture2D(bruits,p*2.7+.3).g*.38,m=texture2D(bruits,p+vec2(t*.0011,0.)+S.xz*.02).r*.62+texture2D(bruits,p*2.7+.3+S.xz*.05).g*.38;
      float k=smoothstep(.47,.66,n)*smoothstep(.015,.10,y)*(1.-smoothstep(.45,.9,y)),l=clamp(.45+(n-m)*7.,0.,1.);
      c=mix(c,mix(vec3(.010,.040,.060),h*1.15+vec3(.10,.035,.01),l),k*.85);return c+(1.-k*.85)*(vec3(1.,.66,.34)*smoothstep(.99966,.99990,s)*4.5+vec3(1.,.44,.16)*pow(s,1400.)*.8);}`;
  const dome = new T.Mesh(new T.SphereGeometry(900, 48, 32), new T.ShaderMaterial({ side:T.BackSide, depthWrite:false, uniforms:{ bruits, t }, vertexShader:'varying vec3 vD;void main(){vD=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader:'varying vec3 vD;' + AIR + `void main(){gl_FragColor=vec4(ciel(normalize(vD)),1.);${FIN}}` })); dome.renderOrder = -10; dome.frustumCulled = false;
  const salle = new T.Scene(); salle.add(dome); scene.environment = ambiance(salle, .015); groupe.add(dome);

  // la mer de nuages
  const mer = new T.Mesh(new T.CircleGeometry(880, 64).rotateX(-Math.PI / 2), new T.ShaderMaterial({ defines:{ PAS:petit ? '16.' : '56.' }, uniforms:{ bruits, t }, vertexShader:'varying vec3 vM;void main(){vec4 m=modelMatrix*vec4(position,1.);vM=m.xyz;gl_Position=projectionMatrix*viewMatrix*m;}', fragmentShader:'varying vec3 vM;' + O3.BRUIT + AIR + `
    float fin;
    float nue(vec2 p){float a=textureLod(bruits,p+t*vec2(.0016,.0006),fin).r,b=textureLod(bruits,p*2.3-t*vec2(.0021,.0008)+a*.14,fin+1.2).g,c=textureLod(bruits,p*5.7+b*.12+t*.0026,fin+2.5).r;return a*.50+b*.33+c*.17;}
    float H(vec2 m){return smoothstep(.36,.66,nue(m*.0098));}
    void main(){vec3 d=normalize(vM-cameraPosition),p=vM,q=vM;float E=11.,L0=length(vM-cameraPosition),L=L0,av=1.;fin=max(0.,log2(L0*.011));float h=H(p.xz);
      for(float i=0.;i<PAS;i++){float y=(p.y-vM.y+E)/E,ec=y-h;if(ec<=0.){p=mix(q,p,av/(av-ec+1e-4));break;}av=ec;q=p;float s=clamp(ec*E*.62,.10+L*.0022,14.);p+=d*s;L+=s;h=H(p.xz);}
      h=H(p.xz);vec2 e=vec2(1.5,0.);vec3 n=normalize(vec3((H(p.xz-e.xy)-H(p.xz+e.xy))*E,2.4*e.x,(H(p.xz-e.yx)-H(p.xz+e.yx))*E));vec2 s2=normalize(S.xz);
      float l=clamp(dot(n,normalize(S+vec3(0.,.22,0.)))*.62+.38,0.,1.)*(1.-.65*smoothstep(-.05,.45,H(p.xz+s2*6.)-h));float loin=length(p.xz-cameraPosition.xz);vec3 hz=ciel(d);
      vec3 c=mix(vec3(.002,.012,.019),mix(vec3(.010,.046,.066),mix(vec3(.10,.19,.22),vec3(.60,.27,.125),.62),l*l),smoothstep(-.05,.55,h));c+=vec3(.9,.42,.16)*pow(max(dot(d,normalize(vec3(S.x,0.,S.z))),0.),12.)*l*.22;
      gl_FragColor=vec4(mix(c,hz,1.-exp(-loin*loin*1.5e-5)),1.);${FIN}}` })); mer.position.y = -13; mer.renderOrder = -9; mer.material.depthWrite = false; groupe.add(mer);
  const bouffee = cuire(256, `void main(){vec2 p=vUv*2.-1.;float r=length(p*vec2(1.,1.35)),n=fbm(vUv*3.+1.3,64.,6);float a=smoothstep(1.,.15,r+(n-.5)*1.15);float l=clamp(.5+.5*p.x+(n-.5)*1.2,0.,1.);a*=smoothstep(1.,.62,r);gl_FragColor=vec4(vec3(l),a*a);}`);
  const g1 = semer(71), nues = Array.from({ length:petit ? 16 : 34 }, (_, i) => { const m = new T.SpriteMaterial({ map:bouffee, transparent:true, depthWrite:false, opacity:.16 + g1() * .2, color:new T.Color().setHSL(g1() < .3 ? .06 : .53, g1() < .3 ? .5 : .4, .26 + g1() * .16) }), s = new T.Sprite(m); const k = 9 + g1() * 20; s.scale.set(k * 1.7, k * .8, 1); s.position.set((g1() - .5) * 90, -5.5 - g1() * 8, -30 + g1() * 60); s.userData.v = .12 + g1() * .3; s.renderOrder = -5; groupe.add(s); return s; });

  // la roche et l'herbe
  const roche = { value:cuire(1024, `void main(){vec2 p=vUv;float w=fbm(p*4.,4.,5);vec2 q=p+(w-.5)*.07;float n=fbm(q*9.,9.,8),s=crete(q*6.,6.,7);vec3 c=cellule(q*8.,8.);float f=smoothstep(0.,.07,c.x);
    float h=(.5*n+.38*s+.12*c.z)*mix(.5,1.,f);vec3 a=mix(vec3(.030,.034,.042),vec3(.215,.200,.185),smoothstep(.18,.72,h));a=mix(a,vec3(.15,.095,.065),smoothstep(.52,.75,w)*.45);gl_FragColor=vec4(a,h);}`, { srgb:true }) };
  const AIRS = { bruits, t, roche }, TETE = 'uniform sampler2D roche;' + AIR;
  const pierre = (mousse, clair, loin) => { const m = garder(new T.MeshStandardMaterial({ color:0xffffff, roughness:1, metalness:0 }));
    return greffer(m, `vec3 N=normalize(vN);vec4 r=trois(roche,vL*${loin ? '.05' : '.21'},N);vec4 r2=trois(roche,vL*${loin ? '.19' : '.9'}+.37,N);float h=r.a*.7+r2.a*.3;vec4 b=texture2D(bruits,vL.xz*.09);
      float lit=.72+.5*smoothstep(-.2,.9,sin(vL.y*${loin ? '1.1' : '4.4'}+h*7.));vec3 roc=(r.rgb*.7+r2.rgb*.5)*lit*${clair.toFixed(2)};
      float dessus=${mousse ? 'smoothstep(.50,.78,N.y+(h-.5)*.7)' : '0.'};vec3 herbe=mix(vec3(.012,.036,.026),vec3(.070,.082,.024),smoothstep(.38,.64,b.r*.6+r2.a*.4));
      diffuseColor.rgb=mix(roc,herbe,dessus);normal=bosser(-vViewPosition,normal,vL,N,${loin ? '1.6' : '.42'}*(1.-dessus*.55));
      diffuseColor.rgb*=mix(.30,1.,smoothstep(${loin ? '-26.,-1.' : '-5.5,-.25'},vL.y));
      ${loin ? '' : ''}`, { uniforms:AIRS, entete:TETE, relief:`return trois(roche,p*${loin ? '.05' : '.21'},n).a*.7+trois(roche,p*${loin ? '.19' : '.9'}+.37,n).a*.3;` }); };
  const mIle = pierre(true, 1), mRuine = pierre(false, 1.9), mLoin = pierre(true, .8, true);
  // l'air épaissit au loin, teinté selon le côté du soleil
  const poudrer = m => { const f = m.onBeforeCompile; m.onBeforeCompile = s => { f(s); s.fragmentShader = s.fragmentShader.replace('#include <tonemapping_fragment>', 'vec3 aD=vM-cameraPosition;float aL=length(aD);gl_FragColor.rgb=mix(gl_FragColor.rgb,horizon(aD/aL)*mix(.8,1.,smoothstep(-20.,10.,vM.y)),1.-exp(-aL*.0088));\n#include <tonemapping_fragment>'); }; const k = m.customProgramCacheKey; m.customProgramCacheKey = () => k() + 'air'; return m; }; poudrer(mLoin);

  /** Un morceau de plateau : dessus presque plat, dessous qui s'effile en pointes. */
  function ile(lx, z0, z1, prof, g, tours = 96, etages = 22) {
    const cz = (z0 + z1) / 2, rz = (z1 - z0) / 2, s = g() * 90, HAUT = 8, pos = [], idx = [], k0 = Math.max(lx, rz);
    const bord = a => { const c = Math.cos(a), i = Math.sin(a), n = 4.4; return Math.pow(Math.pow(Math.abs(c) / lx, n) + Math.pow(Math.abs(i) / rz, n), -1 / n) + ((lisse(c * 2.2 + s, i * 2.2, 3.1) - .5) * .17 + (lisse(c * 6 + s, i * 6, 8.2) - .5) * .10) * Math.min(4.2, k0 * .55); };
    const B = Array.from({ length:tours }, (_, i) => bord(i / tours * Math.PI * 2));
    pos.push(0, -.03, cz);
    for (let j = 1; j <= HAUT; j++) for (let i = 0; i < tours; i++) { const f = 1 - Math.pow(1 - j / HAUT, 1.7), a = i / tours * Math.PI * 2, r = B[i] * f, x = Math.cos(a) * r, z = Math.sin(a) * r, chute = Math.max(0, (f - .88) / .12); pos.push(x, -.03 - lisse(x * 1.3 + s, z * 1.3, 1) * .06 - chute * chute * .30 * k0 / 4, z + cz); }
    for (let j = 1; j <= etages; j++) for (let i = 0; i < tours; i++) { const u = j / etages, a = i / tours * Math.PI * 2, c = Math.cos(a), q = Math.sin(a);
      const arete = 1 - Math.abs(lisse(c * 3.4 + s, q * 3.4, u * 1.4) * 2 - 1), fin = 1 - Math.abs(lisse(c * 8 + s, q * 8, u * 3.2) * 2 - 1);
      const r = B[i] * (Math.pow(1 - u, .82) * (1.03 - .16 * Math.sin(u * 9 + s)) + .03) * (.80 + .30 * arete + .10 * fin * (1 - u)), y = -.30 * k0 / 4 - prof * (Math.pow(u, 1.12) * (.72 + .50 * arete) + .05 * fin * u); pos.push(c * r, y, q * r * (1 - u * .15) + cz + u * .3); }
    for (let i = 0; i < tours; i++) idx.push(0, 1 + (i + 1) % tours, 1 + i);
    for (let j = 0; j < HAUT + etages - 1; j++) for (let i = 0; i < tours; i++) { const a = 1 + j * tours + i, b = 1 + j * tours + (i + 1) % tours; idx.push(a, b, a + tours, b, b + tours, a + tours); }
    const go = new T.BufferGeometry(); go.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); go.setIndex(idx); go.computeVertexNormals(); go.userData.bord = B; go.userData.cz = cz; return go;
  }

  // l'herbe : des touffes couchées par le vent
  const brin = (() => { const p = [], n = []; for (let i = 0; i < 6; i++) { const a = i / 6 * 6.28 + .4, r = .035 + (i % 3) * .02, x = Math.cos(a) * r, z = Math.sin(a) * r, h = .75 + (i % 3) * .16, px = -Math.sin(a) * .022, pz = Math.cos(a) * .022, ox = x + Math.cos(a) * .17, oz = z + Math.sin(a) * .17; p.push(x - px, 0, z - pz, x + px, 0, z + pz, ox, h, oz); for (let k = 0; k < 3; k++) n.push(Math.cos(a) * .4, .9, Math.sin(a) * .4); } const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(n, 3)); return garder(g); })();
  const mHerbe = garder(greffer(new T.MeshStandardMaterial({ roughness:.9, side:T.DoubleSide }), `float k=smoothstep(0.,.9,vL.y);vec4 b=texture2D(bruits,vM.xz*.09);vec3 c=mix(vec3(.012,.034,.024),mix(vec3(.050,.100,.045),vec3(.17,.14,.040),smoothstep(.42,.60,b.r)),k);diffuseColor.rgb=c;totalEmissiveRadiance+=c*vec3(1.1,.62,.25)*k*.55;`,
    { uniforms:AIRS, avant:'uniform float t;', entete:'uniform sampler2D bruits;', sommet:'transformed.x+=sin(t*1.7+instanceMatrix[3].x*.8+instanceMatrix[3].z*1.1)*.10*position.y*position.y;' }));
  const colonne = (h, g) => { const c = new T.CylinderGeometry(.27, .31, h, 28, 6), p = c.attributes.position; for (let i = 0; i < p.count; i++) { const a = Math.atan2(p.getZ(i), p.getX(i)), k = 1 - .055 * Math.abs(Math.sin(a * 7)); p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); if (p.getY(i) > h / 2 - .01) p.setY(i, p.getY(i) - lisse(p.getX(i) * 5 + 9, p.getZ(i) * 5, h) * .55); } c.computeVertexNormals(); return c.translate(0, h / 2, 0); };
  const socle = ({ e, w, d, solide }) => {
    let q = 0; for (const c of e.id) q = q * 31 + c.charCodeAt(0) | 0; const g = semer(q), lx = w / 2 + .78, z0 = -d / 2 - .85, z1 = d / 2 + 2.45, go = ile(lx, z0, z1, 3.4 + w * .42, g); solide(go, mIle, 0, 0, 0); e.vague = g() * 6.28;
    const n = petit ? 60 : 170, im = new T.InstancedMesh(brin, mHerbe, n), M = new T.Matrix4(), Q = new T.Quaternion(), Y = new T.Vector3(0, 1, 0); let k = 0, garde = 0;
    while (k < n && garde++ < 6000) { const a = g() * 6.28, B = go.userData.bord, r = B[Math.floor(a / 6.2832 * B.length) % B.length] * Math.sqrt(g()) * .95, x = Math.cos(a) * r, z = Math.sin(a) * r + go.userData.cz; if (Math.abs(x) < w / 2 + .12 && z > -d / 2 - .12 && z < d / 2 + .12) continue; if (lisse(x * .9 + q % 97, z * .9, 4) < .42) continue; const h = .16 + g() * .26; im.setMatrixAt(k++, M.compose(new T.Vector3(x, -.05, z), Q.setFromAxisAngle(Y, g() * 6.28), new T.Vector3(h * 1.5, h, h * 1.5))); }
    im.count = k; im.receiveShadow = true; e.grp.add(im);
    if (g() < .62) { const c = g() < .5 ? -1 : 1, h = 1.1 + g() * 1.7, liste = [colonne(h, g).translate(c * (lx - .42), -.05, z0 + .42), new T.BoxGeometry(.78, .16, .78).translate(c * (lx - .42), .02, z0 + .42)]; if (g() < .6) liste.push(poseG(colonne(.9, g), c * (lx - 1.5), .22, z0 + .36, 0, .3 * c, 1.57)); solide(fusion(liste), mRuine, 0, 0, 0); }
  };

  // éclats en suspension et grandes îles au loin
  const g2 = semer(5), eclat = (() => { const x = new T.IcosahedronGeometry(1, 3), p = x.attributes.position; for (let i = 0; i < p.count; i++) { const k = .62 + .55 * lisse(p.getX(i) * 1.3 + 4, p.getY(i) * 1.3 + 9, p.getZ(i) * 1.3); p.setXYZ(i, p.getX(i) * k * 1.25, p.getY(i) * k * .8, p.getZ(i) * k); } x.computeVertexNormals(); return x; })();
  const NE = petit ? 36 : 90, eclats = new T.InstancedMesh(eclat, mIle, NE), E = Array.from({ length:NE }, () => ({ u:g2(), v:g2(), y:-6.5 + g2() * 8, k:.12 + Math.pow(g2(), 3) * 1.5, p:g2() * 6.28, a:new T.Vector3(g2() - .5, g2() - .5, g2() - .5).normalize(), w:(g2() - .5) * .16 })); eclats.castShadow = eclats.receiveShadow = true; eclats.frustumCulled = false; groupe.add(eclats);
  let cadre = { lw:26, z0:-9.6, z1:6 };
  const placer = s => { const M = new T.Matrix4(), Q = new T.Quaternion(), P = new T.Vector3(); E.forEach((e, i) => { const L = cadre.lw / 2 + 2.4, tour = e.u * 4; let x, z; if (tour < 1.6) { x = (e.v - .5) * 2 * (L + 22); z = cadre.z0 - 3 - (tour / 1.6) * 20; } else if (tour < 3.2) { x = (tour < 2.4 ? -1 : 1) * (L + 1 + ((tour * 1.25) % 1) * 18); z = cadre.z0 - 2 + e.v * (cadre.z1 - cadre.z0 + 10); } else { x = (e.v - .5) * 2 * (L + 8); z = cadre.z1 + 2.5 + (tour - 3.2) * 9; e.bas = true; } eclats.setMatrixAt(i, M.compose(P.set(x, (e.bas ? -4.5 - e.k * 2 : e.y) + Math.sin(s * .5 + e.p) * .22, z), Q.setFromAxisAngle(e.a, e.p + s * e.w), new T.Vector3(e.k, e.k, e.k))); }); eclats.instanceMatrix.needsUpdate = true; };
  const sapin = fusion([0, 1, 2, 3].map(i => poseG(new T.ConeGeometry(.62 - i * .13, .95, 7), 0, .75 + i * .52, 0, 0, i))), chute = new T.ShaderMaterial({ transparent:true, depthWrite:false, side:T.DoubleSide, uniforms:{ bruits, t }, vertexShader:'varying vec2 vU;varying vec3 vM;void main(){vU=uv;vec4 m=modelMatrix*vec4(position,1.);vM=m.xyz;gl_Position=projectionMatrix*viewMatrix*m;}', fragmentShader:'varying vec2 vU;varying vec3 vM;' + AIR + `void main(){float n=texture2D(bruits,vec2(vU.x*.35,vU.y*.22+t*.035)).r*.6+texture2D(bruits,vec2(vU.x*.9,vU.y*.4+t*.06)).g*.4;float a=smoothstep(.36,.62,n)*smoothstep(0.,.25,vU.x)*smoothstep(1.,.75,vU.x)*smoothstep(0.,.45,vU.y);gl_FragColor=vec4(horizon(normalize(vM-cameraPosition))*1.25+vec3(.05,.10,.12),a*.65);${FIN}}` });
  [[-58, -2, -92, 15, 11, 1], [52, 5, -120, 19, 13, 1], [-6, -13, -140, 20, 12, 0], [-120, 14, -170, 24, 15, 0], [118, -8, -180, 27, 17, 1], [12, 26, -215, 17, 10, 0], [-34, 20, -230, 13, 8, 0], [92, 34, -260, 20, 11, 0], [-170, -4, -120, 22, 15, 0], [175, 12, -110, 22, 14, 0]].forEach(([x, y, z, r, p, eau], i) => {
    const g = semer(300 + i), go = ile(r, -r * .62, r * .62, r * 1.05 + p, g, 84, 20), m = a3(new T.Mesh(go, mLoin), x, y, z); groupe.add(m);
    const n = petit ? 40 : 120, im = new T.InstancedMesh(sapin, poudrer(greffer(new T.MeshStandardMaterial({ roughness:1 }), 'diffuseColor.rgb=vec3(.010,.030,.026)*(.6+vL.y*.35);', { uniforms:AIRS, entete:TETE })), n), M = new T.Matrix4(), Q = new T.Quaternion(); for (let k = 0; k < n; k++) { const a = g() * 6.28, q = Math.sqrt(g()) * .9, h = r * (.032 + g() * g() * .058); im.setMatrixAt(k, M.compose(new T.Vector3(x + Math.cos(a) * r * q, y - .2, z + Math.sin(a) * r * .6 * q), Q, new T.Vector3(h, h, h))); } groupe.add(im);
    if (eau) { const f = new T.Mesh(new T.PlaneGeometry(r * .13, r * 1.9), chute); f.position.set(x + r * (.2 - .4 * (i % 2)), y - r * .95 - .4, z + r * .60); groupe.add(f); }
  });
  // une tour en ruine sur la plus proche : le point que l'œil trouve à hauteur d'androïde
  const tour = fusion([poseG(new T.CylinderGeometry(1.7, 2.1, 13, 20), 0, 6.5, 0), poseG(new T.CylinderGeometry(2.3, 1.8, 1.4, 20), 0, 13.4, 0), poseG(new T.ConeGeometry(2.5, 5.4, 20), 0, 16.8, 0), poseG(new T.CylinderGeometry(1.1, 1.3, 8.5, 16), 3.4, 4.2, .6), poseG(new T.ConeGeometry(1.55, 3.6, 16), 3.4, 10.2, .6), poseG(new T.CylinderGeometry(.9, 1.1, 6.4, 14), -3, 3.2, -.4), new T.BoxGeometry(8.6, 3.2, 2.6).translate(.4, 1.6, 0)]);
  const mTour = poudrer(pierre(false, 1.1, true)), chateau = a3(new T.Mesh(tour, mTour), -61, -2.4, -92); chateau.scale.setScalar(1.15); groupe.add(chateau);
  [[-61, 11, -89.6], [-61.4, 7, -89.7], [-57.2, 5.2, -90]].forEach(p => { const l = new T.Mesh(new T.PlaneGeometry(.32, .7), new T.MeshBasicMaterial({ color:0xffc27a })); l.position.set(...p); groupe.add(l); });

  // lumière : le soleil derrière, à droite ; l'air bleu devant
  const soleil = new T.DirectionalLight(0xffa261, 3.4); soleil.position.set(24, 11, -44); soleil.target.position.set(0, 0, -2); soleil.castShadow = true; const c = soleil.shadow; c.mapSize.set(petit ? 1024 : 2048, petit ? 1024 : 2048); Object.assign(c.camera, { left:-34, right:34, top:26, bottom:-26, near:1, far:120 }); c.bias = -.0006; c.normalBias = .05; c.radius = 4;
  groupe.add(soleil, soleil.target, new T.HemisphereLight(0x6fb0c4, 0x3b2a2c, 1.0), a3(new T.DirectionalLight(0x9fd0e6, 1.15), -9, 15, 18));
  // poussière d'or
  const NP = petit ? 60 : 160, pp = new Float32Array(NP * 3), g3 = semer(12), gp = new T.BufferGeometry(); for (let i = 0; i < NP; i++) pp.set([(g3() - .5) * 60, -3 + g3() * 10, -18 + g3() * 44], i * 3); gp.setAttribute('position', new T.BufferAttribute(pp, 3)); const or = new T.Points(gp, new T.PointsMaterial({ color:0xffc88a, size:.055, transparent:true, opacity:.75, depthWrite:false, blending:T.AdditiveBlending })); or.frustumCulled = false; groupe.add(or);

  const mDalle = garder(greffer(new T.MeshStandardMaterial({ roughness:.7, metalness:.05 }), `vec4 r=trois(roche,vL*.33,normalize(vN));vec2 q=abs(fract(vL.xz/1.18+.5)-.5);float j=smoothstep(.470,.485,max(q.x,q.y))*step(.5,vN.y);diffuseColor.rgb=mix(r.rgb*.50+vec3(.010,.016,.022),vec3(.006,.010,.014),j);roughnessFactor=.62+.3*r.a;normal=bosser(-vViewPosition,normal,vL,normalize(vN),1.);`, { uniforms:AIRS, entete:'uniform sampler2D roche;', relief:'vec2 q=abs(fract(p.xz/1.18+.5)-.5);return trois(roche,p*.33,n).a*.16-smoothstep(.462,.488,max(q.x,q.y))*step(.5,n.y)*.05;' }));
  const gDisque = garder(ile(.62, -.62, .62, .55, semer(4), 26, 7));
  return { exposition:1.08, ambiance:.75, allee:2.9, rue:4.3, neon:garder(new T.MeshBasicMaterial({ color:0x9fe6ff, toneMapped:false, transparent:true, opacity:.8 })), dalle:mDalle, sombre:garder(new T.MeshStandardMaterial({ color:0x1d2630, metalness:.1, roughness:.78 })), socle, feux:.85, enseigne:{ pleine:true, halo:'#04161e', flou:20, encre:'#fbf6ea' },
    disque:() => { const m = new T.Mesh(gDisque, mIle); m.receiveShadow = true; m.position.y = .02; return m; },
    flotte:(e, s) => Math.sin(s * .55 + e.vague) * .09, cadre(g) { cadre = g; placer(t.value); },
    animer(s, dt) { t.value = s; placer(s); nues.forEach(n => { n.position.x += n.userData.v * dt; if (n.position.x > 52) n.position.x = -52; }); } };
} };
