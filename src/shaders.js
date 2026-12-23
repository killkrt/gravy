// Tutti gli shader. Convenzioni: colori lineari HDR, coordinate mondo in unità di simulazione.
const HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
`;
const HEAT = `
// colore di corpo nero stilizzato: brace -> arancio -> oro -> bianco
vec3 ember(float h){
  float t = clamp(h, 0., 2.);
  return vec3(smoothstep(.03,.6,t), .60*pow(smoothstep(.18,1.55,t),1.35), .62*pow(smoothstep(.85,2.,t),1.5)) * (t*t*2.3 + t*.35);
}
vec3 emission(vec3 tint, float heat, float flag){
  return flag > .5 ? tint * heat * heat * 3.4 : ember(heat);
}`;
const NOISE = `
float hash(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
float vnoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
float fbm(vec2 p){ float s=0., a=.5; for(int i=0;i<5;i++){ s+=a*vnoise(p); p=mat2(1.6,1.2,-1.2,1.6)*p+7.3; a*=.5; } return s; }`;

export const FULL_VS = HEAD + `
out vec2 vUv;
void main(){ vec2 p = vec2((gl_VertexID<<1)&2, gl_VertexID&2); vUv = p; gl_Position = vec4(p*2.-1., 0., 1.); }`;

const GRAIN_VS = (body, gas) => HEAD + HEAT + `
layout(location=0) in vec4 aA;   // x, y, raggio, calore; raggio negativo: vapore, e al posto del calore la vita che resta
layout(location=1) in vec4 aB;   // colore, flag stella
uniform vec2 uCam, uScale; uniform float uGrow, uMinR;
out vec2 vQ; flat out vec3 vCol; flat out float vHeat, vFlag, vAmp; out vec2 vUv, vWorld;
void main(){
  vec2 q = vec2(gl_VertexID&1, gl_VertexID>>1)*2.-1.;
  if(aA.z < 0.){ ${gas} }
  float r = aA.z*uGrow, rd = max(r, uMinR);
  vAmp = (r*r)/(rd*rd); vQ = q*${body}; vCol = aB.rgb; vHeat = aA.w; vFlag = aB.w > 0. ? 1. : 0.;
  vec2 c = (aA.xy + q*rd*${body} - uCam)*uScale;
  vUv = c*.5+.5; vWorld = aA.xy + q*rd; gl_Position = vec4(c, 0., 1.);
}`;

// --- mappa di emissione e densità, ingresso dell'illuminazione globale
export const SCENE_VS = GRAIN_VS('1.', 'gl_Position = vec4(2.,2.,2.,1.); return;');   // il vapore è trasparente: non fa ombra
export const SCENE_FS = HEAD + HEAT + `
in vec2 vQ; flat in vec3 vCol; flat in float vHeat, vFlag, vAmp; out vec4 o;
void main(){ float k = smoothstep(1., .25, length(vQ))*vAmp; if(k<=0.) discard; o = vec4(emission(vCol,vHeat,vFlag)*k, k); }`;

// --- granelli visibili
export const GRAIN_VS_MAIN = GRAIN_VS('1.12', `
    if(uGrow > 1.2){ gl_Position = vec4(2.,2.,2.,1.); return; }     // niente legante scuro
    float life = aA.w, R = -aA.z*(2.6 + 7.*(1.-life)), D = max(R, uMinR*2.);   // si allarga mentre si dirada
    vAmp = (R*R)/(D*D)*life*min(1., (1.-life)*12.+.25)*(14./(R*R)+.05); vQ = q; vCol = aB.rgb; vHeat = 0.; vFlag = -1.;
    vec2 g = (aA.xy + q*D - uCam)*uScale; vUv = g*.5+.5; vWorld = aA.xy; gl_Position = vec4(g, 0., 1.); return;`)
export const GRAIN_FS = HEAD + HEAT + NOISE + `
in vec2 vWorld; in vec2 vQ; in vec2 vUv; flat in vec3 vCol; flat in float vHeat, vFlag, vAmp; out vec4 o;
uniform sampler2D uLight, uDir; uniform vec2 uRcScale; uniform float uFill, uTime, uPx;
void main(){
  float d = length(vQ), aa = fwidth(d)*1.2;
  if(vFlag < -.5){   // vapore: luce diffusa della stella più una fluorescenza propria, sommate allo sfondo
    if(d>=1.) discard;
    float k = 1.-d*d; vec3 S = texture(uLight, (vUv-.5)*uRcScale+.5).rgb;
    o = vec4(vCol*(S*1.5+.38)*k*k*vAmp, 0.); return;
  }
  float a = (1.-smoothstep(1.-aa, 1.+aa*.2, d))*min(1., vAmp*1.3);
  if(a<=0.) discard;
  vec2 ruv = (vUv-.5)*uRcScale+.5;
  vec3 L = texture(uLight, ruv).rgb; vec2 D = texture(uDir, ruv).xy;
  vec3 n = vec3(vQ, sqrt(max(0., 1.-d*d)));
  float ndl = dot(n.xy, D);
  vec3 lit = L*(.72 + 1.5*max(0., ndl) - .35*max(0., -ndl))*2.5 + vec3(.010,.013,.017);
  vec3 h = normalize(vec3(D*1.3, 1.)); float sp = pow(max(0., dot(n,h)), 24.);
  vec3 c = vCol*lit + L*sp*.35;
  c *= mix(1., .32, uFill);
  vec3 e = emission(vCol, vHeat, vFlag);
  float shade = .55+.6*n.z;
  if(vFlag > .5){
    // fotosfera: celle convettive in lento movimento, bordo più scuro e più rosso
    vec2 q = vWorld*.022; float t = uTime*.22;
    float cell = fbm(q+vec2(fbm(q*1.7+t), fbm(q*1.7-t+4.))*1.6);
    float rim = clamp(length(D)*1.15, 0., 1.);
    vec3 hot = mix(vCol, vec3(1.), .25), cool = vCol*vCol*vec3(1.,.55,.38);
    e = mix(cool*.40, hot*1.02, smoothstep(.30,.70,cell)) * mix(1., .66, rim) * (.25+.75*vHeat*vHeat);
    e += ember(vHeat-1.)*.4;
    c *= .1;
  }
  o = vec4((c*(.8+.2*n.z) + e*shade*mix(1.,.7,uFill))*a, a);
}`;

// --- radiance cascades: ogni livello raddoppia la spaziatura delle sonde e quadruplica i raggi
export const RC_FS = HEAD + `
uniform sampler2D uScene, uUpper; uniform vec2 uSize; uniform int uLevel, uLast;
uniform float uSigma, uL0, uTexel; uniform vec2 uOrigin;
uniform vec4 uKey; uniform vec3 uKeyCol; uniform vec3 uAmb;
uniform vec4 uSun[4]; uniform vec4 uSunCol[4]; uniform int uSuns;
out vec4 o;
vec3 sky(vec2 d, vec2 wp){
  vec3 c = uAmb + uKeyCol*pow(max(0., dot(d, uKey.xy)), uKey.z);
  for(int i=0;i<uSuns;i++){
    vec2 v = uSun[i].xy-wp; float l = length(v); v /= l;
    float half_ = max(uSun[i].z/l, .035), ang = acos(clamp(dot(v,d),-1.,1.));
    c += uSunCol[i].rgb*uSunCol[i].a*(1.-smoothstep(half_*.6, half_*1.4, ang))*(uSun[i].z/l/half_);
  }
  return c;
}
void main(){
  int side = 2<<uLevel; float sp = float(side);
  vec2 probes = uSize/sp, coord = floor(gl_FragCoord.xy), tile = floor(coord/probes), probe = coord-tile*probes;
  int dir = int(tile.x)+int(tile.y)*side, nd = side*side;
  float ang = (float(dir)+.5)/float(nd)*6.2831853, p4 = pow(4., float(uLevel));
  vec2 rd = vec2(cos(ang), sin(ang)), ro = (probe+.5)*sp;
  float t0 = uL0*(p4-1.)/3., t1 = uL0*(p4*4.-1.)/3.;
  int N = uLevel==0 ? 4 : uLevel==1 ? 6 : uLevel==2 ? 10 : uLevel==3 ? 16 : 26;
  float ds = (t1-t0)/float(N), lod = max(0., log2(ds)-.7);
  vec3 rad = vec3(0.); float T = 1.;
  for(int i=0;i<N;i++){
    vec2 p = (ro+rd*(t0+(float(i)+.5)*ds))/uSize;
    if(p.x<0.||p.y<0.||p.x>1.||p.y>1.) break;
    vec4 s = textureLod(uScene, p, lod);
    float tau = s.a*uSigma*ds, tr = exp(-tau);
    rad += T*s.rgb/max(s.a,1e-3)*(1.-tr); T *= tr;
    if(T<.004) break;
  }
  if(T>.004){
    if(uLevel==uLast) rad += T*sky(rd, uOrigin+ro*uTexel);
    else {
      int us = side*2; vec2 up = uSize/float(us), pp = clamp(ro/float(us), vec2(.5), up-.5);
      vec3 s = vec3(0.);
      for(int k=0;k<4;k++){ int d2 = dir*4+k; s += textureLod(uUpper, (vec2(d2%us, d2/us)*up+pp)/uSize, 0.).rgb; }
      rad += T*s*.25;
    }
  }
  o = vec4(rad, 1.);
}`;
export const GATHER_FS = HEAD + `
uniform sampler2D uC0; uniform vec2 uSize; layout(location=0) out vec4 oL; layout(location=1) out vec4 oD;
void main(){
  vec2 pr = uSize*.5, pp = clamp(gl_FragCoord.xy*.5, vec2(.5), pr-.5);
  vec3 s = vec3(0.); vec2 D = vec2(0.); float w = 1e-5;
  for(int d=0;d<4;d++){
    vec3 c = textureLod(uC0, (vec2(d&1, d>>1)*pr+pp)/uSize, 0.).rgb;
    float a = (float(d)+.5)*1.5707963, l = dot(c, vec3(.3,.55,.15));
    s += c; D += vec2(cos(a), sin(a))*l; w += l;
  }
  oL = vec4(s*.25, 1.); oD = vec4(D/w, 0., 1.);
}`;

// --- campo gravitazionale: h_tt = c² ∇²h - γ h_t - κ h + sorgenti.   R = h, G = h_t
export const WAVE_FS = HEAD + `
in vec2 vUv; uniform sampler2D uState, uSrc; uniform float uC2, uDt, uImp, uDamp; out vec4 o;
void main(){
  vec2 e = 1./vec2(textureSize(uState,0)); vec4 c = texture(uState, vUv);
  float lap = (texture(uState,vUv+vec2(e.x,0)).r+texture(uState,vUv-vec2(e.x,0)).r+texture(uState,vUv+vec2(0,e.y)).r+texture(uState,vUv-vec2(0,e.y)).r)*.2*4.
            + (texture(uState,vUv+e).r+texture(uState,vUv-e).r+texture(uState,vUv+vec2(e.x,-e.y)).r+texture(uState,vUv+vec2(-e.x,e.y)).r)*.05*4.
            - c.r*4.;
  lap *= .8333;
  vec2 s = texture(uSrc, vUv).rg;
  vec2 b = min(vUv, 1.-vUv)/e; float edge = 1.-smoothstep(0., 58., min(b.x,b.y));   // assorbe le onde ai bordi
  float v = c.g + uDt*(uC2*lap - (uDamp+edge*9.)*c.g - 1.1*c.r + s.r) + s.g*uImp;
  float h = c.r + uDt*v;
  o = vec4(clamp(h,-8.,8.), clamp(v,-40.,40.), 0., 1.);
}`;
// ascolto: quanto oscilla lo spazio (con segno) e quanto si increspa, nei punti di una griglia rada stesa sull'inquadratura
export const EAR_FS = HEAD + `
in vec2 vUv; uniform sampler2D uWave; uniform vec2 uCam, uView; uniform float uWorld; out vec4 o;
void main(){
  vec2 u = (uCam+(vUv-.5)*uView)/(2.*uWorld)+.5, e = vec2(1.5/float(textureSize(uWave,0).x),0.);
  vec2 g = vec2(texture(uWave,u+e.xy).g-texture(uWave,u-e.xy).g, texture(uWave,u+e.yx).g-texture(uWave,u-e.yx).g);
  o = vec4(texture(uWave,u).g, length(g), 0., 1.);
}`;
// quad generico in coordinate mondo: aA = x, y, raggio, tipo    aB = rgb, parametro
export const QUAD_VS = HEAD + `
layout(location=0) in vec4 aA; layout(location=1) in vec4 aB;
uniform vec2 uCam, uScale; out vec2 vQ; flat out vec4 vB; flat out float vK; flat out float vR;
void main(){ vec2 q = vec2(gl_VertexID&1, gl_VertexID>>1)*2.-1.; vQ=q; vB=aB; vK=aA.w; vR=aA.z; gl_Position=vec4((aA.xy+q*aA.z-uCam)*uScale,0.,1.); }`;
export const SRC_FS = HEAD + `
in vec2 vQ; flat in vec4 vB; flat in float vK; out vec4 o;
void main(){ float d=length(vQ); if(d>1.) discard; float g = exp(-d*d*4.5)-.011;
  float ring = exp(-pow((d-.55)*6.,2.)); o = vec4(vB.r*g, vK>.5 ? vB.g*(ring-.35*g) : vB.g*g, 0., 0.); }`;

export const MASS_VS = HEAD + `
layout(location=0) in vec4 aA; layout(location=1) in vec4 aB; uniform vec2 uCam, uScale; out vec2 vQ; flat out float vA;
void main(){ vec2 q=vec2(gl_VertexID&1, gl_VertexID>>1)*2.-1.; vQ=q; const float R=62.; vA=min(abs(aB.w)*.21/(R*R), 9.); gl_Position=vec4((aA.xy+q*R-uCam)*uScale,0.,1.); }`;
export const MASS_FS = HEAD + `in vec2 vQ; flat in float vA; out vec4 o; void main(){ float d=dot(vQ,vQ); if(d>1.) discard; o=vec4(-vA*(exp(-d*4.5)-.011),0.,0.,0.); }`;

export const FX_FS = HEAD + NOISE + `
in vec2 vQ; flat in vec4 vB; flat in float vK, vR; uniform float uTime; out vec4 o;
void main(){
  float d = length(vQ); if(d>1.) discard;
  if(vK<.5){ float g = exp(-d*d*5.)+ .6*exp(-d*d*40.); o = vec4(vB.rgb*(g-.0067)*vB.a, 0.); return; }
  // fronte d'urto: lama sottile con coda interna sfrangiata
  float a = atan(vQ.y,vQ.x), n = fbm(vec2(cos(a),sin(a))*4.+vR*.004), e = .9 - n*.012;
  float x = d-e, wx = x*vR, blade = exp(-pow(wx/3.6,2.)), veil = exp(wx/42.)*step(x,0.)*pow(n,2.2);
  vec3 cool = mix(vB.rgb, vB.bgr, .55);
  o = vec4((vB.rgb*blade*(.25+1.3*n)+cool*veil*.55)*vB.a, 0.);
}`;

// --- getti dei buchi neri: un riquadro attorno al buco nero. uPath: angolo e potenza del plasma lungo il getto, dalla base alla punta;
// uWall: distanza del primo ostacolo in ognuno dei 12 settori della larghezza, prima di un lato e poi dell'altro
export const JET_VS = HEAD + `
uniform vec2 uCam, uScale; uniform vec4 uHole; out vec2 vP;
void main(){ vec2 q = vec2(gl_VertexID&1, gl_VertexID>>1)*2.-1.; vP = q*uHole.w; gl_Position = vec4((uHole.xy+vP-uCam)*uScale,0.,1.); }`;
export const JET_FS = HEAD + NOISE + `
in vec2 vP; uniform vec4 uHole; uniform vec2 uPath[16]; uniform vec4 uWall[6]; uniform float uTime, uSpeed, uWorld, uVeil; out vec4 o;
float wall(int i){ return uWall[i>>2][i&3]; }
void main(){
  float R = uHole.z, L = uHole.w, d = length(vP), x = d/L; if(x>=1.) discard;
  vec2 w = abs(uHole.xy+vP); if(max(w.x,w.y)>uWorld) discard;
  float f = x*15.; int k = min(int(f), 14); vec2 a = mix(uPath[k], uPath[k+1], f-float(k));
  if(a.y<.004) discard;
  vec2 ax = vec2(cos(a.x), sin(a.x)); float s = dot(vP,ax)>0. ? 1. : -1.;
  // la lente del buco nero sposta a distanza r ciò che sta a distanza d: la larghezza ne tiene conto, così il getto sembra partire dal suo bordo
  float r = .5*(d+sqrt(d*d+17.64*R*R)), W = (.45*R+.07*r)*d/r+1e-3;
  float q = (vP.y*ax.x-vP.x*ax.y)*s/W; if(abs(q)>1.15 || abs(dot(vP,ax))<d*.5) discard;
  // ombra degli ostacoli, sfumata fra un settore e l'altro
  float b = clamp((q*.5+.5)*12.-.5, 0., 11.); int i = int(b), base = s>0. ? 0 : 12;
  // si mescolano le ombre, non le distanze: fra un settore libero e uno chiuso la distanza farebbe una lunga scheggia
  vec2 hit = vec2(wall(base+i), wall(base+min(i+1,11))), burn = exp(-max(vec2(0.),hit-d)/(6.+.1*W))*step(hit, vec2(L*.995)), open = 1.-smoothstep(hit-2., hit+7., vec2(d));
  float edge = smoothstep(0., 1., b-float(i)), lit = mix(open.x, open.y, edge);
  float run = d-uTime*uSpeed, seed = s*17.+uHole.w*.01;                 // le trame viaggiano con il plasma
  float n = fbm(vec2(run/(R*2.2), q*2.2+seed)), fine = vnoise(vec2(run/(R*.55), q*6.+seed));
  float knot = pow(vnoise(vec2(run/(R*3.2), seed)), 3.)*2.6;             // nodi più densi, a intervalli irregolari
  float q2 = q*q, core = exp(-q2*38.)*(.55+knot), sheath = exp(-q2*4.5)*(.25+1.1*n*n+.25*fine), rim = exp(-pow((abs(q)-.72-.18*(n-.5))*7.,2.))*n*.5;
  float fade = pow(1.-x, 1.4)*(1.-smoothstep(.9,1.15,abs(q)));
  vec3 c = vec3(.78,.90,1.)*core*3.2/(1.+2.5*x) + mix(vec3(.20,.42,1.), vec3(.62,.22,.72), smoothstep(.1,.9,x+.35*n))*sheath*.85 + vec3(.25,.55,1.)*rim;
  c += vec3(1.,.62,.36)*mix(burn.x*open.x, burn.y*open.y, edge)/max(lit,.05)*exp(-q2*2.)*2.2;   // dove colpisce, brucia
  float p = a.y*fade*lit; o = vec4(c*p, 0.);
  // nella mappa della luce serve una densità minima, non nulla, o il getto non illuminerebbe ciò che ha attorno
  if(uVeil>0.) o = vec4(c*p*uVeil, .002);
}`;

export const SPARK_VS = HEAD + `
layout(location=0) in vec4 aA;  // p0, v
layout(location=1) in vec4 aB;  // nascita, durata, taglia, calore
uniform vec2 uCam, uScale; uniform float uTime, uPxWorld; out vec2 vQ; flat out float vH, vA;
void main(){
  float age = uTime-aB.x, u = age/aB.y;
  if(age<0.||u>=1.){ gl_Position=vec4(2.,2.,2.,1.); vQ=vec2(0.); vH=0.; vA=0.; return; }
  float k=.9, dec=exp(-k*age); vec2 p=aA.xy+aA.zw*(1.-dec)/k, v=aA.zw*dec;
  float s=length(v)+1e-3; vec2 d=v/s, n=vec2(-d.y,d.x), q=vec2(gl_VertexID&1, gl_VertexID>>1)*2.-1.;
  float w=max(aB.z, uPxWorld*.9), l=w+s*.035;
  vQ=q; vH=aB.w*(1.-u*.7); vA=(1.-u)*(1.-u)*min(1.,aB.z/w+.3);
  gl_Position=vec4((p+d*q.x*l+n*q.y*w-uCam)*uScale,0.,1.);
}`;
export const SPARK_FS = HEAD + HEAT + `
in vec2 vQ; flat in float vH, vA; out vec4 o;
void main(){ float g=exp(-dot(vQ,vQ)*4.)-.018; if(g<=0.) discard; o=vec4(ember(vH)*g*vA*1.6,0.); }`;

// --- nebulosa (bassa risoluzione)
export const NEBULA_FS = HEAD + NOISE + `
in vec2 vUv; uniform vec2 uCam, uView; uniform float uTime, uSeed; out vec4 o;
void main(){
  vec2 p = ((vUv-.5)*uView*.35 + uCam*.10)*.0016 + uSeed;
  vec2 q = vec2(fbm(p*1.3+uTime*.004), fbm(p*1.3+5.2-uTime*.003));
  float a = fbm(p*1.7+q*1.9), b = fbm(p*2.6-q*1.5+9.);
  vec3 deep = vec3(.0022,.0040,.0052), teal = vec3(.003,.040,.046), rose = vec3(.066,.012,.022), dust = vec3(.034,.019,.009);
  float wisps = fbm(p*4.5+q*2.4), lanes = smoothstep(.30,.68,wisps);
  vec3 c = deep*.6 + teal*pow(smoothstep(.40,.80,a),1.8) + rose*pow(smoothstep(.46,.84,b),2.) + dust*pow(smoothstep(.45,.8,q.x*b*1.9),1.5);
  c *= .16+1.0*lanes*lanes;
  o = vec4(c*.62, 1.);
}`;

// --- sfondo: nebulosa, stelle, luce diffusa nella polvere, atmosfere, griglia dello spazio-tempo
export const BG_FS = HEAD + NOISE + `
in vec2 vUv; uniform sampler2D uNebula, uLight, uScene, uWave;
uniform vec2 uCam, uView, uRcScale; uniform float uTime, uZoom, uWorld, uGrid, uPxRatio; out vec4 o;
vec3 stars(vec2 px, float cell, float seed){
  vec2 g = floor(px/cell), f = px/cell-g; float h = hash(g+seed);
  vec2 c = vec2(hash(g+seed+3.1), hash(g+seed+7.7))*.7+.15; float d = length(f-c)*cell/uPxRatio;
  float m = pow(h, 9.), tw = .8+.2*sin(uTime*(1.+h*2.)+h*60.), tone = hash(g+seed+1.3);
  vec3 col = mix(vec3(1.,.72,.5), vec3(.66,.84,1.), tone);
  return col*m*tw*(exp(-d*d*1.6)*1.5+.045*exp(-d*.8)*m);
}
void main(){
  vec2 w = uCam+(vUv-.5)*uView, scr = (vUv-.5)*uView*uZoom*uPxRatio;
  vec3 c = texture(uNebula, vUv).rgb;
  vec2 cs = uCam*uPxRatio;
  c += stars(scr+cs*.05, 26.*uPxRatio, 1.)*.35 + stars(scr+cs*.09, 58.*uPxRatio, 20.)*.7 + stars(scr+cs*.15, 150.*uPxRatio, 40.)*1.6;
  vec2 ruv = (vUv-.5)*uRcScale+.5;
  vec3 L = texture(uLight, ruv).rgb;
  float neb = .7+.6*vnoise(w*.0035+3.);
  c += L*vec3(.015,.0175,.021)*neb;                                    // raggi di luce e ombre nella polvere
  float halo = textureLod(uScene, ruv, 2.6).a*.7+textureLod(uScene, ruv, 3.8).a*.5;
  c += L*vec3(.10,.20,.24)*smoothstep(.0,.9,halo)*1.1;                // atmosfere
  if(uGrid>.001){
    vec2 wu = w/(2.*uWorld)+.5, e = vec2(1./float(textureSize(uWave,0).x),0.); float ds = 4.*uWorld*e.x;
    float hx = texture(uWave,wu+e.xy).r-texture(uWave,wu-e.xy).r, hy = texture(uWave,wu+e.yx).r-texture(uWave,wu-e.yx).r;
    vec2 g = vec2(hx,hy)/ds; float gm = length(g);
    vec2 q = w + g*1500./(1.+gm*34.);
    vec2 a = q/70., fw = fwidth(a)+1e-5, l = abs(fract(a-.5)-.5)/fw;
    float fine = (1.-min(min(l.x,l.y),1.))*(1.-smoothstep(.10,.3,max(fw.x,fw.y)));
    vec2 b = q/350., fb = fwidth(b)+1e-5, m = abs(fract(b-.5)-.5)/fb;
    float big = 1.-min(min(m.x,m.y),1.);
    float s = clamp(gm*42.,0.,1.), in_ = step(max(abs(w.x),abs(w.y)), uWorld);
    vec3 gc = mix(vec3(.022,.048,.050), vec3(.26,.20,.16), s);
    c += gc*(fine*.55+big*.6)*(.35+1.5*s)*uGrid*in_;
  }
  // confine: oltre questa linea la materia va perduta. Spessori in pixel, così si vede a ogni zoom
  float bd = (max(abs(w.x),abs(w.y))-uWorld)*uZoom;
  c *= mix(1., .22, smoothstep(-1.,1.,bd));
  c += vec3(1.,.36,.17)*(exp(-bd*bd*.35)*.85 + exp(-abs(bd)/(bd<0. ? 30. : 7.))*.055);
  o = vec4(c, 1.);
}`;

export const ZERO_FS = HEAD + `out vec4 o; void main(){ o = vec4(0.); }`;

export const DOWN_FS = HEAD + `
in vec2 vUv; uniform sampler2D uTex; uniform float uFirst; out vec4 o;
vec3 S(vec2 u){ vec3 c = texture(uTex,u).rgb; return uFirst>.5 ? c/(1.+max(c.r,max(c.g,c.b))*.06) : c; }
void main(){ vec2 e = 1./vec2(textureSize(uTex,0));
  vec3 c = S(vUv)*.125 + (S(vUv+e*vec2(-2,-2))+S(vUv+e*vec2(2,-2))+S(vUv+e*vec2(-2,2))+S(vUv+e*vec2(2,2)))*.03125
   + (S(vUv+e*vec2(-2,0))+S(vUv+e*vec2(2,0))+S(vUv+e*vec2(0,-2))+S(vUv+e*vec2(0,2)))*.0625
   + (S(vUv+e*vec2(-1,-1))+S(vUv+e*vec2(1,-1))+S(vUv+e*vec2(-1,1))+S(vUv+e*vec2(1,1)))*.125;
  o = vec4(c,1.); }`;
export const UP_FS = HEAD + `
in vec2 vUv; uniform sampler2D uTex; uniform float uGain; out vec4 o;
void main(){ vec2 e = 1./vec2(textureSize(uTex,0)); vec3 c = texture(uTex,vUv).rgb*4.;
  c += (texture(uTex,vUv+e*vec2(-1,0)).rgb+texture(uTex,vUv+e*vec2(1,0)).rgb+texture(uTex,vUv+e*vec2(0,-1)).rgb+texture(uTex,vUv+e*vec2(0,1)).rgb)*2.;
  c += texture(uTex,vUv-e).rgb+texture(uTex,vUv+e).rgb+texture(uTex,vUv+e*vec2(-1,1)).rgb+texture(uTex,vUv+e*vec2(1,-1)).rgb;
  o = vec4(c/16.*uGain, 1.); }`;

// --- composizione: rifrazione delle onde, lente gravitazionale, bloom, tono
export const FINAL_FS = HEAD + NOISE + `
in vec2 vUv; uniform sampler2D uHdr, uBloom, uWave; uniform vec2 uCam, uView; uniform float uWorld, uTime, uExposure, uWaves;
uniform vec4 uHole[4]; uniform int uHoles; out vec4 o;
vec3 aces(vec3 x){ // approssimazione RRT+ODT di S. Hill
  x = mat3(.59719,.07600,.02840,.35458,.90834,.13383,.04823,.01566,.83777)*x;
  vec3 a = x*(x+.0245786)-.000090537, b = x*(.983729*x+.4329510)+.238081; x = a/b;
  return clamp(mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602)*x,0.,1.);
}
void main(){
  vec2 w = uCam+(vUv-.5)*uView, w0 = w;
  vec2 wu = w/(2.*uWorld)+.5, e = vec2(1.5/float(textureSize(uWave,0).x),0.);
  float vt = texture(uWave,wu).g;
  vec2 g = vec2(texture(uWave,wu+e.xy).g-texture(uWave,wu-e.xy).g, texture(uWave,wu+e.yx).g-texture(uWave,wu-e.yx).g)*uWaves;
  float gl = length(g); g *= 1./(1.+gl*.8);
  vec2 off = g*20.; w += off;
  float dark = 1.; vec3 ring = vec3(0.);
  for(int i=0;i<uHoles;i++){
    vec2 d = w0-uHole[i].xy; float R = uHole[i].z, l = length(d), x = l/R;
    if(x>14.) continue;
    float E = 2.1*R, fall = 1.-smoothstep(5.,14.,x);
    w -= d*(E*E/max(l*l, R*R*.3))*fall;
    dark *= smoothstep(1.02,1.10,x);
    float r1 = exp(-pow((x-1.20)*17.,2.)), r2 = exp(-pow((x-1.42)*8.,2.))*.16, dop = 1.+.65*d.x/(l+1e-3);
    ring += vec3(1.,.80,.58)*(r1*2.4+r2+.05*exp(-abs(x-1.2)*1.4)*step(1.05,x))*dop;
  }
  vec2 u = (w-uCam)/uView+.5, ca = off/uView*.35 + (vUv-.5)*dot(vUv-.5,vUv-.5)*.004;
  vec3 c = vec3(texture(uHdr,u+ca).r, texture(uHdr,u).g, texture(uHdr,u-ca).b);
  c += texture(uBloom,u).rgb*.17;
  c += (vec3(.05,.20,.20)*max(0.,vt)+vec3(.24,.08,.07)*max(0.,-vt))*min(gl,1.2)*.46*uWaves;
  c = c*dark+ring;
  float vg = dot(vUv-.5, vUv-.5); c *= 1.-vg*.75;
  c = aces(c*uExposure*1.6);
  c = pow(c, vec3(1./2.2));
  c += (hash(gl_FragCoord.xy+fract(uTime)*91.)-.5)/160.;
  o = vec4(c, 1.);
}`;
