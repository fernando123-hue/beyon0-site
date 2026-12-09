/* a caixa (x0, x1, y0, y1) de um caminho SVG, comandos absolutos e relativos, arcos amostrados. Usada pelos testes das pecas. */
export function caixa(d) {
  const t = d.match(/[MLHVCSQTAZmlhvcsqtaz]|-?\d*\.?\d+(?:e-?\d+)?/g);
  let i = 0, cmd = '', x = 0, y = 0, sx = 0, sy = 0;
  const ptsX = [], ptsY = [];
  const n = () => parseFloat(t[i++]);
  const pt = (px, py) => { ptsX.push(px); ptsY.push(py); };
  while (i < t.length) {
    if (/[A-Za-z]/.test(t[i])) cmd = t[i++];
    const rel = cmd === cmd.toLowerCase(), C = cmd.toUpperCase();
    if (C === 'Z') { x = sx; y = sy; continue; }
    if (C === 'M' || C === 'L' || C === 'T') { const a = n(), b = n(); x = rel ? x + a : a; y = rel ? y + b : b; pt(x, y); if (C === 'M') { sx = x; sy = y; cmd = rel ? 'l' : 'L'; } }
    else if (C === 'H') { const a = n(); x = rel ? x + a : a; pt(x, y); }
    else if (C === 'V') { const a = n(); y = rel ? y + a : a; pt(x, y); }
    else if (C === 'C') { const v = [n(), n(), n(), n(), n(), n()]; for (let k = 0; k < 6; k += 2) pt(rel ? x + v[k] : v[k], rel ? y + v[k + 1] : v[k + 1]); x = rel ? x + v[4] : v[4]; y = rel ? y + v[5] : v[5]; }
    else if (C === 'S' || C === 'Q') { const v = [n(), n(), n(), n()]; for (let k = 0; k < 4; k += 2) pt(rel ? x + v[k] : v[k], rel ? y + v[k + 1] : v[k + 1]); x = rel ? x + v[2] : v[2]; y = rel ? y + v[3] : v[3]; }
    else if (C === 'A') {
      const rx = Math.abs(n()), ry = Math.abs(n()), rot = n() * Math.PI / 180, grande = n(), varre = n(), a = n(), b = n();
      const x2 = rel ? x + a : a, y2 = rel ? y + b : b;
      /* centro do arco (parametrização SVG) e amostras ao longo dele */
      const dx = (x - x2) / 2, dy = (y - y2) / 2, cr = Math.cos(rot), sr = Math.sin(rot);
      const x1p = cr * dx + sr * dy, y1p = -sr * dx + cr * dy;
      let r1 = rx, r2 = ry; const lam = (x1p * x1p) / (r1 * r1) + (y1p * y1p) / (r2 * r2);
      if (lam > 1) { r1 *= Math.sqrt(lam); r2 *= Math.sqrt(lam); }
      const num = r1 * r1 * r2 * r2 - r1 * r1 * y1p * y1p - r2 * r2 * x1p * x1p, den = r1 * r1 * y1p * y1p + r2 * r2 * x1p * x1p;
      const co = (grande === varre ? -1 : 1) * Math.sqrt(Math.max(0, num / den));
      const cxp = co * (r1 * y1p / r2), cyp = co * -(r2 * x1p / r1);
      const cx = cr * cxp - sr * cyp + (x + x2) / 2, cy = sr * cxp + cr * cyp + (y + y2) / 2;
      const ang = (ux, uy) => Math.atan2(uy, ux);
      const t1 = ang((x1p - cxp) / r1, (y1p - cyp) / r2);
      let dt = ang((-x1p - cxp) / r1, (-y1p - cyp) / r2) - t1;
      if (!varre && dt > 0) dt -= 2 * Math.PI;
      if (varre && dt < 0) dt += 2 * Math.PI;
      for (let k = 0; k <= 24; k++) { const th = t1 + dt * k / 24; pt(cx + r1 * Math.cos(th) * cr - r2 * Math.sin(th) * sr, cy + r1 * Math.cos(th) * sr + r2 * Math.sin(th) * cr); }
      x = x2; y = y2;
    } else throw new Error('comando ' + cmd);
  }
  return { x0: Math.min(...ptsX), x1: Math.max(...ptsX), y0: Math.min(...ptsY), y1: Math.max(...ptsY) };
}
