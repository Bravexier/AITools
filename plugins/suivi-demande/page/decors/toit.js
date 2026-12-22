/* Un toit la nuit, sol mouillé, ville au loin. Le plus léger : c'est lui qui s'affiche d'abord, et quand un autre ne peut pas. */
DECORS.toit = { nom:'Toit de nuit', dresser({ T, scene, groupe, reflet, hasard, a3, boite, lueur, mSombre, mNeon, NEON }) {
  scene.background = new T.Color(0x07060f); scene.fog = new T.FogExp2(0x0c0822, .0135);
  groupe.add(new T.HemisphereLight(0x9a90ff, 0x1a0f33, 2.3), a3(new T.DirectionalLight(0xff5fd0, 1.1), -7, 9, -14), a3(new T.DirectionalLight(0xbcc6ff, 2.1), 8, 16, 12));
  const sol = new T.Mesh(new T.PlaneGeometry(400, 120).rotateX(-Math.PI / 2), new T.MeshStandardMaterial({ color:0x0a0a16, roughness:.92, metalness:0, transparent:true, opacity:.8 })); sol.position.z = 46.8; groupe.add(sol);
  const trame = new T.GridHelper(120, 75, 0x6a3cd8, 0x3a2a78); trame.position.set(0, .012, 46.8); trame.material.transparent = true; trame.material.opacity = .15; trame.renderOrder = 1; groupe.add(trame);
  groupe.add(a3(new T.Mesh(boite(160, .9, .4), mSombre), 0, .45, -13)); [groupe, reflet].forEach(g => g.add(a3(new T.Mesh(boite(160, .04, .06), mNeon), 0, .93, -12.8)));
  const fenetres = [0, 1, 2].map(() => { const c = document.createElement('canvas'); c.width = 64; c.height = 128; const g = c.getContext('2d'); g.fillStyle = '#05050c'; g.fillRect(0, 0, 64, 128);
    const cs = ['#ffb86b', '#b99cff', '#ff7ad9', '#e8e4ff']; for (let y = 0; y < 16; y++) for (let x = 0; x < 8; x++) if (hasard() < .11) { g.globalAlpha = .15 + hasard() * .45; g.fillStyle = cs[Math.floor(hasard() * 4)]; g.fillRect(x * 8 + 2, y * 8 + 2, 4, 5); }
    const t = new T.CanvasTexture(c); t.wrapS = t.wrapT = T.RepeatWrapping; t.colorSpace = T.SRGBColorSpace; return t; });
  for (let i = 0; i < 90; i++) { const w = 4 + hasard() * 9, h = 9 + hasard() * hasard() * 52, d = 4 + hasard() * 9, g = boite(w, h, d), uv = g.attributes.uv;
    for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) * Math.max(1, Math.round(w / 2.5)), uv.getY(k) * Math.max(1, Math.round(h / 5)));
    groupe.add(a3(new T.Mesh(g, new T.MeshBasicMaterial({ map:fenetres[i % 3] })), (hasard() - .5) * 190, h / 2 - 6, -26 - hasard() * 70));
    if (i % 7 === 0) groupe.add(a3(new T.Mesh(new T.PlaneGeometry(1.2, 5 + hasard() * 8), new T.MeshBasicMaterial({ color:i % 14 ? 0xff4fd8 : NEON, toneMapped:false })), (hasard() - .5) * 150, 8 + hasard() * 14, -24 - hasard() * 20)); }
  const brume = lueur(0x6a1fd0, 1, .55, 0); brume.scale.set(320, 70, 1); brume.position.set(0, 6, -110); groupe.add(brume);
  return { reflets:true };
} };
