// Departman kartlarındaki masabaşı animasyonu: her departmanın kendi çalışanı, ekranı ve masa eşyası var.
// Durum: working (rutin çalışıyor) · done (son çıktı hazır) · idle (sırasını bekliyor)
import React from 'react';

export type DeskMood = 'working' | 'done' | 'idle';

const LOOK: Record<string, { shirt: string; hair: string; skin: string; accent: string; poster: string }> = {
  marka: { shirt: '#F3AA00', hair: '#2b2118', skin: '#f2c9a0', accent: '#F3AA00', poster: 'P' },
  icerik: { shirt: '#e85d75', hair: '#3a2a1e', skin: '#e8b98f', accent: '#e85d75', poster: '▶' },
  reklam: { shirt: '#4f7cff', hair: '#1d1d1d', skin: '#f0c7a2', accent: '#4f7cff', poster: '%' },
  satis: { shirt: '#22a06b', hair: '#5a3b22', skin: '#e3b18a', accent: '#22a06b', poster: '☎' },
  analiz: { shirt: '#7c5cff', hair: '#262626', skin: '#f2ccaa', accent: '#7c5cff', poster: '▦' },
  seo: { shirt: '#0ea5b7', hair: '#4a3020', skin: '#eab993', accent: '#0ea5b7', poster: 'G' },
  arge: { shirt: '#f97316', hair: '#1f1a17', skin: '#f1c49d', accent: '#f97316', poster: '?' },
};

function Screen({ k, c }: { k: string; c: string }) {
  // Ekran içeriği (x:156..244, y:56..98)
  switch (k) {
    case 'marka':
      return (
        <g>
          <rect x="162" y="62" width="14" height="14" rx="3" fill="#F3AA00" className="ds-pop" />
          <rect x="180" y="62" width="14" height="14" rx="3" fill="#262626" stroke="#555" className="ds-pop d2" />
          <rect x="198" y="62" width="14" height="14" rx="3" fill="#fff" className="ds-pop d3" />
          <path d="M222 62h6a6 6 0 0 1 0 12h-3M222 61l3 2-3 2 3 2-3 2 3 2-3 2 3 2" fill="none" stroke="#F3AA00" strokeWidth="2.4" strokeLinecap="round" className="ds-draw" />
          <rect x="162" y="84" width="70" height="4" rx="2" fill="#475569" /><rect x="162" y="91" width="48" height="4" rx="2" fill="#334155" />
        </g>
      );
    case 'icerik':
      return (
        <g>
          <rect x="162" y="61" width="76" height="28" rx="3" fill="#334155" />
          <path d="M195 68l10 7-10 7z" fill="#fff" className="ds-blink-soft" />
          <rect x="162" y="92" width="76" height="3" rx="1.5" fill="#475569" />
          <rect x="162" y="92" width="76" height="3" rx="1.5" fill={c} className="ds-progress" />
        </g>
      );
    case 'reklam':
      return (
        <g>
          <rect x="164" y="60" width="44" height="34" rx="4" fill="#fff" />
          <rect x="168" y="64" width="36" height="14" rx="2" fill={c} opacity=".85" />
          <rect x="168" y="82" width="26" height="3" rx="1.5" fill="#94a3b8" /><rect x="168" y="88" width="18" height="3" rx="1.5" fill="#cbd5e1" />
          <g className="ds-spark"><path d="M224 66l2 5 5 2-5 2-2 5-2-5-5-2 5-2z" fill="#F3AA00" /></g>
          <path d="M216 90q8-14 22-20" fill="none" stroke="#22c55e" strokeWidth="2.4" strokeLinecap="round" className="ds-draw" />
        </g>
      );
    case 'satis':
      return (
        <g>
          <rect x="162" y="60" width="44" height="10" rx="5" fill="#475569" className="ds-pop" />
          <rect x="192" y="74" width="46" height="10" rx="5" fill={c} className="ds-pop d2" />
          <rect x="162" y="88" width="34" height="9" rx="4.5" fill="#475569" className="ds-pop d3" />
          <g className="ds-typing"><circle cx="203" cy="92.5" r="1.6" fill="#94a3b8" /><circle cx="209" cy="92.5" r="1.6" fill="#94a3b8" /><circle cx="215" cy="92.5" r="1.6" fill="#94a3b8" /></g>
        </g>
      );
    case 'analiz':
      return (
        <g>
          {[0, 1, 2, 3, 4].map((i) => (
            <rect key={i} x={166 + i * 14} y={64} width="9" height="30" rx="2" fill={i === 4 ? c : '#64748b'} className={`ds-bar b${i}`} />
          ))}
          <path d="M164 95h76" stroke="#475569" strokeWidth="1.5" />
        </g>
      );
    case 'seo':
      return (
        <g>
          <rect x="162" y="60" width="76" height="10" rx="5" fill="#fff" />
          <rect x="166" y="64" width="34" height="2.6" rx="1.3" fill="#94a3b8" />
          {[0, 1, 2].map((i) => (
            <g key={i}><rect x="162" y={75 + i * 8} width={60 - i * 10} height="3" rx="1.5" fill={i === 0 ? c : '#475569'} /></g>
          ))}
          <g className="ds-scan"><circle cx="200" cy="82" r="6" fill="none" stroke="#fff" strokeWidth="2" /><path d="M204 86l5 5" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" /></g>
        </g>
      );
    default:
      return (
        <g>
          {[0, 1, 2, 3, 4].map((i) => (
            <rect key={i} x={162 + (i % 2) * 8} y={61 + i * 7} width={50 - i * 6} height="3" rx="1.5" fill={i === 2 ? c : '#475569'} className={`ds-code c${i}`} />
          ))}
          <g className="ds-bulb"><circle cx="226" cy="74" r="8" fill="#fde68a" /><rect x="222.5" y="82" width="7" height="5" rx="1.5" fill="#94a3b8" /></g>
        </g>
      );
  }
}

function Prop({ k, c }: { k: string; c: string }) {
  // Masa üstü / yanında departmana özgü eşya
  switch (k) {
    case 'marka': // palet + fırça
      return (<g transform="translate(64 96)"><ellipse cx="14" cy="10" rx="14" ry="9" fill="#e9d8b8" /><circle cx="8" cy="8" r="2.4" fill="#F3AA00" /><circle cx="14" cy="5" r="2.4" fill="#262626" /><circle cx="20" cy="9" r="2.4" fill="#e85d75" /><path d="M24 2l10-10" stroke="#7a5a3c" strokeWidth="2.4" strokeLinecap="round" className="ds-wiggle" /></g>);
    case 'icerik': // kamera + kayıt ışığı
      return (<g transform="translate(58 92)"><rect x="0" y="4" width="26" height="16" rx="3" fill="#262626" /><circle cx="13" cy="12" r="5" fill="#475569" /><circle cx="13" cy="12" r="2.5" fill="#94a3b8" /><path d="M26 8l8-4v16l-8-4z" fill="#262626" /><circle cx="4" cy="1" r="2.2" fill="#ef4444" className="ds-rec" /></g>);
    case 'reklam': // megafon + ses dalgası
      return (<g transform="translate(56 92)"><path d="M2 8h6l14-8v24L8 16H2z" fill={c} /><g className="ds-wave" fill="none" stroke={c} strokeWidth="2" strokeLinecap="round"><path d="M26 6q4 6 0 12" /><path d="M31 3q6 9 0 18" /></g></g>);
    case 'satis': // telefon + konuşma balonu
      return (<g transform="translate(60 94)"><rect x="0" y="6" width="14" height="22" rx="3" fill="#262626" /><rect x="2" y="9" width="10" height="14" rx="1" fill="#94a3b8" /><g className="ds-bubble"><rect x="16" y="-10" width="22" height="14" rx="7" fill="#fff" stroke={c} strokeWidth="1.5" /><circle cx="22" cy="-3" r="1.5" fill={c} /><circle cx="27" cy="-3" r="1.5" fill={c} /><circle cx="32" cy="-3" r="1.5" fill={c} /></g></g>);
    case 'analiz': // pasta grafik kâğıdı
      return (<g transform="translate(60 98)"><rect x="0" y="0" width="24" height="16" rx="2" fill="#fff" stroke="#ddd" /><circle cx="12" cy="8" r="5.5" fill="#cbd5e1" /><path d="M12 8V2.5A5.5 5.5 0 0 1 17.5 8z" fill={c} className="ds-blink-soft" /></g>);
    case 'seo': // büyüteç
      return (<g transform="translate(62 96)"><g className="ds-wiggle"><circle cx="10" cy="8" r="7" fill="#e0f2fe" stroke={c} strokeWidth="3" /><path d="M15 13l8 8" stroke="#262626" strokeWidth="4" strokeLinecap="round" /></g></g>);
    default: // kitap yığını
      return (<g transform="translate(58 100)"><rect x="0" y="8" width="30" height="6" rx="1" fill={c} /><rect x="3" y="2" width="26" height="6" rx="1" fill="#4f7cff" /><rect x="1" y="-4" width="28" height="6" rx="1" fill="#22a06b" className="ds-wiggle" /></g>);
  }
}

export function DeskScene({ k, mood }: { k: string; mood: DeskMood }) {
  const L = LOOK[k] ?? LOOK.arge;
  return (
    <svg viewBox="0 0 320 150" className={`desk ${mood}`} role="img" aria-label={mood === 'working' ? 'Çalışıyor' : mood === 'done' ? 'Görev tamamlandı' : 'Sırasını bekliyor'}>
      {/* duvar ve zemin */}
      <rect width="320" height="150" fill="#f6f1e7" />
      <rect y="120" width="320" height="30" fill="#e7dcc8" />
      <rect y="118" width="320" height="3" fill="#d9ccb4" />
      {/* duvar posteri ve saat */}
      <rect x="22" y="18" width="34" height="40" rx="4" fill="#fff" stroke="#e5dccb" />
      <text x="39" y="45" textAnchor="middle" fontSize="18" fontWeight="900" fill={L.accent} fontFamily="system-ui,sans-serif">{L.poster}</text>
      <g transform="translate(280 30)"><circle r="13" fill="#fff" stroke="#e5dccb" strokeWidth="2" /><path d="M0 0V-8" stroke="#262626" strokeWidth="2" strokeLinecap="round" /><path d="M0 0L6 0" stroke="#262626" strokeWidth="2" strokeLinecap="round" className="ds-clock" /></g>
      {/* bitki */}
      <g transform="translate(286 92)"><rect x="-8" y="10" width="16" height="16" rx="3" fill="#c98500" /><path d="M0 10C-10 0-6-12 0-16C6-12 10 0 0 10z" fill="#22a06b" className="ds-leaf" /></g>
      {/* sandalye */}
      <rect x="86" y="70" width="10" height="46" rx="4" fill="#3b3b3b" />
      <rect x="84" y="108" width="44" height="7" rx="3" fill="#3b3b3b" />
      <path d="M106 115v14M96 131h20" stroke="#3b3b3b" strokeWidth="3" strokeLinecap="round" />
      {/* çalışan */}
      <g className="ds-body">
        <rect x="96" y="80" width="36" height="34" rx="12" fill={L.shirt} />
        <rect x="108" y="74" width="10" height="8" rx="3" fill={L.skin} />
        <g className="ds-head">
          <circle cx="114" cy="62" r="15" fill={L.skin} />
          <path d="M99 60c0-12 8-18 16-18s15 5 15 13c-4-4-9-5-14-4-6 1-10 4-17 9z" fill={L.hair} />
          <circle cx="122" cy="63" r="1.8" fill="#262626" className="ds-eye" />
          <path d="M120 70q4 2 7-1" fill="none" stroke="#9a5a3c" strokeWidth="1.6" strokeLinecap="round" />
          <circle cx="126" cy="67" r="2.4" fill="#f59e9e" opacity=".5" />
          {k === 'satis' && <g><path d="M100 60a14 14 0 0 1 28 0" fill="none" stroke="#262626" strokeWidth="2.6" /><rect x="97" y="58" width="6" height="9" rx="2" fill="#262626" /><path d="M100 67q4 8 14 7" fill="none" stroke="#262626" strokeWidth="1.6" /></g>}
        </g>
        {/* kollar: iki kol sırayla klavyeye vuruyor */}
        <g className="ds-arm a1"><path d="M126 88q16 4 32 18" fill="none" stroke={L.shirt} strokeWidth="8" strokeLinecap="round" /><circle cx="160" cy="107" r="4" fill={L.skin} /></g>
        <g className="ds-arm a2"><path d="M122 92q22 6 46 14" fill="none" stroke={L.shirt} strokeWidth="8" strokeLinecap="round" filter="brightness(.9)" /><circle cx="170" cy="107" r="4" fill={L.skin} /></g>
      </g>
      {/* masa */}
      <rect x="54" y="110" width="236" height="8" rx="2" fill="#8a6440" />
      <rect x="62" y="118" width="6" height="22" fill="#6e4f33" /><rect x="276" y="118" width="6" height="22" fill="#6e4f33" />
      {/* monitör */}
      <rect x="150" y="50" width="100" height="54" rx="5" fill="#262626" />
      <rect x="156" y="56" width="88" height="42" rx="2" fill="#1e293b" className="ds-screen" />
      <Screen k={k} c={L.accent} />
      <rect x="194" y="104" width="12" height="6" fill="#262626" />
      <rect x="156" y="106" width="40" height="4" rx="2" fill="#3b3b3b" />
      {/* kupa ve buhar */}
      <g transform="translate(258 96)"><rect x="0" y="0" width="12" height="14" rx="2" fill="#fff" stroke="#ddd" /><path d="M12 4h3a3 3 0 0 1 0 6h-3" fill="none" stroke="#ddd" strokeWidth="2" />
        <g className="ds-steam" fill="none" stroke="#c9bfae" strokeWidth="1.6" strokeLinecap="round"><path d="M3-3q-2-4 1-7" /><path d="M8-3q-2-4 1-7" /></g></g>
      <Prop k={k} c={L.accent} />
      {/* durum balonu */}
      {mood === 'done' && <g className="ds-done" transform="translate(132 30)"><circle r="11" fill="#22c55e" /><path d="M-5 0l3.5 3.5L5-4" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" /></g>}
      {mood === 'idle' && <g className="ds-zz" fill="#94a3b8" fontFamily="system-ui,sans-serif" fontWeight="700"><text x="134" y="44" fontSize="10">z</text><text x="141" y="36" fontSize="8">z</text></g>}
      {mood === 'working' && <g className="ds-gear" transform="translate(136 34)"><circle r="8" fill="none" stroke={L.accent} strokeWidth="3" strokeDasharray="4 3" /><circle r="3" fill={L.accent} /></g>}
    </svg>
  );
}

export const DESK_CSS = `
.desk{width:100%;height:auto;display:block;border-radius:14px;background:#f6f1e7}
.desk *{transform-box:fill-box}
.desk .ds-arm{transform-origin:20% 20%;animation:dsType 1.1s ease-in-out infinite}
.desk .ds-arm.a2{animation-delay:.55s}
.desk.working .ds-arm{animation-duration:.42s}.desk.working .ds-arm.a2{animation-delay:.21s}
.desk.idle .ds-arm{animation:dsType 3.2s ease-in-out infinite}
@keyframes dsType{0%,100%{transform:translateY(0)}50%{transform:translateY(2.4px)}}
.desk .ds-head{transform-origin:50% 90%;animation:dsNod 4s ease-in-out infinite}
.desk.idle .ds-head{animation:dsDoze 5s ease-in-out infinite}
@keyframes dsNod{0%,100%{transform:rotate(0)}40%{transform:rotate(-3deg)}60%{transform:rotate(2deg)}}
@keyframes dsDoze{0%,100%{transform:rotate(0)}50%{transform:rotate(6deg) translateY(1px)}}
.desk .ds-eye{transform-origin:center;animation:dsBlink 4.2s infinite}
@keyframes dsBlink{0%,46%,50%,100%{transform:scaleY(1)}48%{transform:scaleY(.1)}}
.desk .ds-body{animation:dsBreath 3.6s ease-in-out infinite}
@keyframes dsBreath{0%,100%{transform:translateY(0)}50%{transform:translateY(-.8px)}}
.desk .ds-screen{animation:dsGlow 3s ease-in-out infinite}
.desk.working .ds-screen{animation-duration:1.2s}
@keyframes dsGlow{0%,100%{fill:#1e293b}50%{fill:#24324a}}
.desk .ds-pop{transform-origin:center;animation:dsPop 2.8s ease-in-out infinite}
.desk .ds-pop.d2{animation-delay:.35s}.desk .ds-pop.d3{animation-delay:.7s}
@keyframes dsPop{0%,10%{opacity:0;transform:scale(.6)}25%,80%{opacity:1;transform:scale(1)}100%{opacity:0}}
.desk .ds-draw{stroke-dasharray:80;animation:dsDraw 3s ease-in-out infinite}
@keyframes dsDraw{0%{stroke-dashoffset:80}60%,100%{stroke-dashoffset:0}}
.desk .ds-progress{transform-origin:left;animation:dsProg 3.5s linear infinite}
@keyframes dsProg{from{transform:scaleX(0)}to{transform:scaleX(1)}}
.desk .ds-blink-soft{animation:dsSoft 1.6s ease-in-out infinite}
@keyframes dsSoft{50%{opacity:.4}}
.desk .ds-spark{transform-origin:center;animation:dsSpark 1.8s ease-in-out infinite}
@keyframes dsSpark{0%,100%{transform:scale(.6) rotate(0);opacity:.6}50%{transform:scale(1.15) rotate(45deg);opacity:1}}
.desk .ds-typing circle{animation:dsDot 1.2s infinite}.desk .ds-typing circle:nth-child(2){animation-delay:.15s}.desk .ds-typing circle:nth-child(3){animation-delay:.3s}
@keyframes dsDot{0%,60%,100%{transform:translateY(0)}30%{transform:translateY(-2px)}}
.desk .ds-bar{transform-origin:bottom;animation:dsBar 3s ease-in-out infinite}
.desk .ds-bar.b0{animation-delay:0s}.desk .ds-bar.b1{animation-delay:.15s}.desk .ds-bar.b2{animation-delay:.3s}.desk .ds-bar.b3{animation-delay:.45s}.desk .ds-bar.b4{animation-delay:.6s}
@keyframes dsBar{0%{transform:scaleY(.15)}40%,85%{transform:scaleY(var(--h,1))}100%{transform:scaleY(.15)}}
.desk .ds-bar.b0{--h:.45}.desk .ds-bar.b1{--h:.6}.desk .ds-bar.b2{--h:.5}.desk .ds-bar.b3{--h:.75}.desk .ds-bar.b4{--h:1}
.desk .ds-scan{animation:dsScan 3.4s ease-in-out infinite}
@keyframes dsScan{0%,100%{transform:translate(-26px,-6px)}50%{transform:translate(26px,6px)}}
.desk .ds-code{transform-origin:left;animation:dsCode 2.6s ease-in-out infinite}
.desk .ds-code.c1{animation-delay:.2s}.desk .ds-code.c2{animation-delay:.4s}.desk .ds-code.c3{animation-delay:.6s}.desk .ds-code.c4{animation-delay:.8s}
@keyframes dsCode{0%{transform:scaleX(0)}40%,100%{transform:scaleX(1)}}
.desk .ds-bulb{animation:dsBulb 2.6s ease-in-out infinite}
@keyframes dsBulb{0%,100%{opacity:.35}50%{opacity:1;filter:drop-shadow(0 0 4px #fde68a)}}
.desk .ds-rec{animation:dsSoft 1s steps(1) infinite}
.desk .ds-wave path{animation:dsWave 1.4s ease-out infinite}.desk .ds-wave path:nth-child(2){animation-delay:.3s}
@keyframes dsWave{0%{opacity:0}40%{opacity:1}100%{opacity:0}}
.desk .ds-bubble{transform-origin:left bottom;animation:dsPop 3s ease-in-out infinite}
.desk .ds-wiggle{transform-origin:left bottom;animation:dsWig 2.4s ease-in-out infinite}
@keyframes dsWig{0%,100%{transform:rotate(0)}50%{transform:rotate(-8deg)}}
.desk .ds-steam path{animation:dsSteam 2.4s ease-in-out infinite;opacity:0}.desk .ds-steam path:nth-child(2){animation-delay:.8s}
@keyframes dsSteam{0%{opacity:0;transform:translateY(2px)}40%{opacity:.9}100%{opacity:0;transform:translateY(-5px)}}
.desk .ds-leaf{transform-origin:50% 100%;animation:dsWig 5s ease-in-out infinite}
.desk .ds-clock{transform-origin:0% 50%;animation:dsClock 12s linear infinite}
@keyframes dsClock{to{transform:rotate(360deg)}}
.desk .ds-done{animation:dsDone 2.6s ease-in-out infinite}
@keyframes dsDone{0%,100%{opacity:1;transform:translate(132px,30px) scale(1)}50%{transform:translate(132px,27px) scale(1.08)}}
.desk .ds-zz text{animation:dsZz 2.8s ease-in-out infinite}.desk .ds-zz text:nth-child(2){animation-delay:.6s}
@keyframes dsZz{0%{opacity:0;transform:translate(0,4px)}50%{opacity:1}100%{opacity:0;transform:translate(4px,-6px)}}
.desk .ds-gear{animation:dsGear 1.6s linear infinite}
@keyframes dsGear{from{transform:translate(136px,34px) rotate(0)}to{transform:translate(136px,34px) rotate(360deg)}}
@media (prefers-reduced-motion:reduce){.desk *{animation:none!important}}
`;

// Profesyonel 3D izometrik masabaşı videosu (Higgsfield ile üretildi; /app/departman/<key>.mp4)
export function DeskVideo({ k, mood }: { k: string; mood: DeskMood }) {
  const ref = React.useRef<HTMLVideoElement>(null);
  const [failed, setFailed] = React.useState(false);
  React.useEffect(() => {
    const v = ref.current;
    if (!v) return;
    v.playbackRate = mood === 'working' ? 1.15 : mood === 'idle' ? 0.7 : 1;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduce) v.pause(); else v.play().catch(() => {});
  }, [mood]);
  if (failed) return <DeskScene k={k} mood={mood} />;
  return (
    <div className={`dv ${mood}`}>
      <video ref={ref} src={`/app/departman/${k}.mp4`} poster={`/app/departman/${k}.jpg`} autoPlay muted loop playsInline preload="metadata" onError={() => setFailed(true)} aria-label="Departman çalışanı masasında" />
      {mood === 'working' && <span className="dv-live"><i />Çalışıyor</span>}
      {mood === 'done' && <span className="dv-done">✓ Çıktı hazır</span>}
      {mood === 'idle' && <span className="dv-idle">Sırasını bekliyor</span>}
    </div>
  );
}
export const DV_CSS = `
.dv{position:relative;border-radius:16px;overflow:hidden;background:#fbf3ea;aspect-ratio:16/9;box-shadow:inset 0 0 0 1px rgba(0,0,0,.04)}
.dv video{width:100%;height:100%;object-fit:cover;display:block;transform:scale(1.18);transform-origin:50% 52%}
.dv.idle video{filter:saturate(.75) brightness(1.02)}
.dv span{position:absolute;left:10px;top:10px;font-size:11.5px;font-weight:700;border-radius:999px;padding:5px 10px;backdrop-filter:blur(6px);display:flex;align-items:center;gap:6px}
.dv-live{background:rgba(31,31,31,.78);color:#fff}
.dv-live i{width:8px;height:8px;border-radius:50%;background:#22c55e;box-shadow:0 0 0 0 rgba(34,197,94,.7);animation:dvPulse 1.4s infinite}
@keyframes dvPulse{70%{box-shadow:0 0 0 8px rgba(34,197,94,0)}100%{box-shadow:0 0 0 0 rgba(34,197,94,0)}}
.dv-done{background:rgba(34,197,94,.92);color:#fff}
.dv-idle{background:rgba(255,255,255,.85);color:#555}
.dv.working{box-shadow:0 0 0 2px #F3AA00, 0 10px 30px rgba(243,170,0,.25)}
`;
